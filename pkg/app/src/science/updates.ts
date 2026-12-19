import type { WorkflowSseEvent } from './types'

export type StreamState = 'connected' | 'reconnecting' | 'unsupported' | 'paused'
export type RefreshScope = 'queue' | 'results' | 'snapshot'

const rank: Record<RefreshScope, number> = { queue: 1, results: 2, snapshot: 3 }

/**
 * One dirty bit per workspace. Coalesce a burst, including changes that arrive
 * during a read. The host calls resume() on visibility and request settlement.
 * No clock, transport or writes. Only snapshots can change scientific results.
 */
export function scienceUpdates(options: {
  blocked: () => boolean
  refresh: (scope: RefreshScope) => Promise<void>
  failed: (error: unknown) => void
}) {
  let pending: RefreshScope | undefined
  let active = false
  let scheduled = false
  let closed = false
  const terminal = new Map<string, string>()

  function resume() {
    if (closed || scheduled || active || !pending || options.blocked()) return
    scheduled = true
    queueMicrotask(async () => {
      scheduled = false
      if (closed || active || !pending || options.blocked()) return
      const scope = pending
      pending = undefined
      active = true
      try {
        await options.refresh(scope)
      } catch (error) {
        if (!closed) options.failed(error)
      } finally {
        active = false
        resume()
      }
    })
  }

  function change(scope: RefreshScope) {
    if (!pending || rank[scope] > rank[pending]) pending = scope
    resume()
  }

  function event(ev: WorkflowSseEvent) {
    if (closed || ev.namespace !== 'gpu-jobs') return false
    // A lease renewal changes no queue membership or scientific result.
    if (ev.kind === 'activity.heartbeat') return false
    const final = /^(activity|workflow)\.(completed|failed|canceled|terminated|timed_out)$/.test(ev.kind)
    if (final && ev.activityId && ev.runId) {
      const key = JSON.stringify([ev.activityId, ev.runId])
      // Distinct attempts may finish with the same status. Only coalesce an
      // exact duplicate, keeping memory bounded across a long-lived tab.
      const stamp = JSON.stringify([ev.kind, ev.timestamp, ev.raw?.at])
      if (terminal.get(key) === stamp) return false
      terminal.delete(key)
      terminal.set(key, stamp)
      if (terminal.size > 512) terminal.delete(terminal.keys().next().value!)
    }
    change(ev.kind.startsWith('research.') ? 'snapshot' : final ? 'results' : 'queue')
    return true
  }

  function close() {
    closed = true
    pending = undefined
    terminal.clear()
  }

  return { event, change, resume, close }
}
