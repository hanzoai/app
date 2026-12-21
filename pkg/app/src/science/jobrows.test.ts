import { expect, test } from 'vitest'
import { parseWorkflowActivity } from './api'
import { fleetWorker } from './fleet'
import { attentionList, buildRow, jobState, sortRows, type QueueRow } from './jobrows'
import { buildMachines, olderThan } from './machines'
import { NOW, wireDevices, wireFleet, wireJobs } from './queue.fixture'

const jobs = wireJobs.map((j) => parseWorkflowActivity(j))
const workers = wireFleet.map((w) => fleetWorker(parseWorkflowActivity(w)))
const machines = buildMachines(workers, wireDevices, jobs, NOW)
const rows = jobs.map((j) => buildRow(j, machines, NOW))
const row = (id: string) => rows.find((r) => r.id === id) as QueueRow

test('every wire status maps to one plain state', () => {
  expect(rows.map((r) => [r.id, r.state]).filter(([id]) => ['job-001', 'job-003', 'job-010', 'job-011', 'job-013'].includes(id as string))).toEqual([
    ['job-001', 'running'], ['job-003', 'waiting'], ['job-010', 'completed'], ['job-011', 'failed'], ['job-013', 'cancelled'],
  ])
  expect(jobState({ ...jobs[0]!, status: 'ACTIVITY_TASK_STATE_TIMED_OUT' })).toBe('failed')
  expect(jobState({ ...jobs[0]!, status: 'SOMETHING_NEW' })).toBe('unknown')
})

test('a row carries what the table shows', () => {
  const r = row('job-003')
  expect(r).toMatchObject({ target: 'gpu-b', klass: 'p3', memoryGb: 8, backend: 'ROCM', deferCount: 640, benchmark: 'code-bench', study: 'study-alpha', cpuOnly: false })
  expect(r.reason?.kind).toBe('lease')
  expect(r.sinceMs).toBe(410 * 60_000)
  const done = row('job-010')
  expect(done).toMatchObject({ exitCode: 0, durationMs: 4196, cpuOnly: true })
  expect(done.log).toMatchObject({ path: 'execution.log', bytes: 12 })
  expect(row('job-011').failure).toMatchObject({ sentence: 'The command exited with status 52.', exitCode: 52 })
})

test('the machine a job is aimed at is found by device id', () => {
  expect(row('job-005').machine?.name).toBe('gpu-a')
  const unknown = buildRow({ ...jobs[0]!, taskQueue: 'queue:dev_0000.p2', input: { ...jobs[0]!.input, target: 'dev_0000' } }, machines, NOW)
  expect(unknown).toMatchObject({ machine: null, target: 'dev_0000', targetKnown: false })
  const shared = buildRow({ ...jobs[0]!, taskQueue: 'queue:any.p2', input: { ...jobs[0]!.input, target: 'any' } }, machines, NOW)
  expect(shared).toMatchObject({ target: 'any machine', targetKnown: true })
})

test('needs attention: what can never be admitted, what is stuck, and why', () => {
  const list = attentionList(rows)
  const kinds = Object.fromEntries(list.map((a) => [a.row.id, a.kind]))
  expect(kinds).toEqual({ 'job-005': 'never', 'job-007': 'never', 'job-009': 'machine', 'job-004': 'memory', 'job-003': 'stuck', 'job-008': 'stuck' })
  expect(list.map((a) => a.kind)).toEqual(['never', 'never', 'machine', 'memory', 'stuck', 'stuck'])
  const big = list.find((a) => a.row.id === 'job-005')!
  expect(big.why).toBe('Asks for 64 GB, but gpu-a has 24 GB in total, so it can never be admitted there.')
  expect(big.fix).toContain('keep the request at its real peak')
  expect(list.find((a) => a.row.id === 'job-007')!.why).toContain('Needs CUDA, but mac-a runs Metal')
  expect(list.find((a) => a.row.id === 'job-009')!.why).toContain('older daemon (0.6.3)')
  const held = list.find((a) => a.row.id === 'job-003')!
  expect(held.why).toBe('Turned away 640 times in 6 h 50 min: Another job holds this machine’s GPU. GPU jobs wait for it; CPU-only jobs start anyway.')
  expect(held.fix).toContain('the running GPU job (job-001) on gpu-b')
})

test('ordinary waiting, finished jobs and a CPU job behind a held GPU are not flagged', () => {
  const quiet = ['job-006', 'job-001', 'job-002', 'job-010', 'job-011', 'job-013', 'job-014']
  expect(attentionList(rows).filter((a) => quiet.includes(a.row.id))).toEqual([])
})

test('an offline target is a machine problem, not a stuck job', () => {
  const gone = buildMachines(workers, wireDevices, jobs, NOW + 10 * 60_000)
  expect(gone.find((m) => m.name === 'gpu-a')?.online).toBe(false)
  const waiting = buildRow(jobs.find((j) => j.activityId === 'job-006')!, gone, NOW + 10 * 60_000)
  expect(attentionList([waiting])[0]).toMatchObject({ kind: 'machine' })
  expect(attentionList([waiting])[0]!.why).toBe('gpu-a is offline, so nothing there takes this job.')
})

test('fleet: newest record per machine, stale or closed means offline, old daemons and unlinked are named', () => {
  const by = Object.fromEntries(machines.map((m) => [m.name, m]))
  expect(machines.map((m) => m.name)).toEqual(['gpu-a', 'gpu-b', 'gpu-c', 'mac-a', 'mac-b', 'gpu-d'])
  expect(by['gpu-d']).toMatchObject({ online: false, problems: ['offline'], accepting: false })
  expect(by['gpu-c']).toMatchObject({ online: true, problems: ['unlinked'], accepting: false })
  expect(by['mac-b']).toMatchObject({ problems: ['old-daemon'], accepting: true })
  expect(by['mac-a']).toMatchObject({ problems: ['old-daemon'] })
  expect(by['gpu-b']).toMatchObject({ backend: 'ROCm', leaseHeld: true, lastFreeGib: 11, memoryBytes: 128 * 1024 ** 3 })
  expect(by['gpu-b']!.gpuJobs.map((j) => j.activityId)).toEqual(['job-001'])
  expect(by['gpu-b']!.cpuJobs.map((j) => j.activityId)).toEqual(['job-002'])
  expect(by['gpu-a']).toMatchObject({ leaseHeld: true, gpuJobs: [], lastFreeGib: 21 })
  expect(by['gpu-a']!.problems).toEqual([])
})

test('a re-registered machine shows once, with its newest record', () => {
  const older = { ...wireFleet[0]!, startTime: '2026-12-01T00:00:00Z', status: 'ACTIVITY_TASK_STATE_CANCELED', closeTime: '2026-12-02T00:00:00Z' }
  const all = [older, ...wireFleet].map((w) => fleetWorker(parseWorkflowActivity(w)))
  expect(buildMachines(all, wireDevices, [], NOW).filter((m) => m.name === 'gpu-a')).toHaveLength(1)
  expect(buildMachines(all, wireDevices, [], NOW).find((m) => m.name === 'gpu-a')?.online).toBe(true)
})

test('versions compare by number, not by text', () => {
  expect(olderThan('hanzod/0.6.3', 'hanzod/0.6.13')).toBe(true)
  expect(olderThan('hanzod/0.6.13', 'hanzod/0.6.3')).toBe(false)
  expect(olderThan('', 'hanzod/0.6.3')).toBe(false)
})

test('the table lists running first, then the longest-waiting, then newest finished', () => {
  expect(sortRows(rows).map((r) => r.id).slice(0, 4)).toEqual(['job-001', 'job-002', 'job-003', 'job-004'])
})
