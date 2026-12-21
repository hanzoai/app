import { expect, test } from 'vitest'
import { collapseCommand, explainFailure, explainReason } from './reasons'

test('the reasons seen on a real queue become sentences and keep the raw text', () => {
  expect(explainReason('gpu_lease_held')).toMatchObject({ kind: 'lease', raw: 'gpu_lease_held' })
  expect(explainReason('gpu_lease_held')?.sentence).toContain('GPU jobs wait')
  const mem = explainReason('headroom:memory: 11 GiB available, needs 20 GiB plus 0 GiB headroom')
  expect(mem).toMatchObject({ kind: 'memory', freeGib: 11, needsGib: 20 })
  expect(mem?.sentence).toBe('Not enough free memory: 11 GB free, the job needs 20 GB.')
  expect(explainReason('outside_cpu_study')?.kind).toBe('cpu-study')
})

test('the daemon’s other refusals are named too', () => {
  const kinds = ['cpu_slots_full', 'local_gpu_lock_held', 'active_dev_session', 'active_research_run', 'gpu_utilization_high', 'research_capacity', 'capacity: no cpus or memory scheduled', 'storage_admission: 2 GiB free']
  expect(kinds.map((k) => explainReason(k)?.kind)).toEqual(['cpu-slots', 'local-lock', 'dev-session', 'research-run', 'gpu-busy', 'capacity', 'capacity', 'storage'])
  expect(explainReason('headroom: unknown')?.kind).toBe('memory')
})

test('an unknown reason is shown humanized, never dropped; empty is nothing', () => {
  expect(explainReason('some_new_reason')).toMatchObject({ kind: 'other', sentence: 'Some new reason', raw: 'some_new_reason' })
  expect(explainReason('   ')).toBeNull()
})

test('a failure cause loses its task id and says what happened', () => {
  expect(explainFailure('task_x-1 (attempt 1): command exited with status 52')).toMatchObject({ sentence: 'The command exited with status 52.', exitCode: 52 })
  expect(explainFailure('task_x-1 (attempt 3): command exited with status 1')?.sentence).toBe('The command exited with status 1 (attempt 3).')
  expect(explainFailure('task_x-1 (attempt 1): timed out after 3600s')?.sentence).toBe('The job ran past its 3600 s time limit.')
  expect(explainFailure('')).toBeNull()
})

test('a long inline payload folds to a marker; short commands are untouched', () => {
  const blob = 'QUJD'.repeat(100)
  const c = collapseCommand(`echo '${blob}' | base64 -d`)
  expect(c.folded).toBe(true)
  expect(c.short).toBe("echo '‹inline payload, 400 bytes›' | base64 -d")
  expect(c.full).toContain(blob)
  expect(collapseCommand('python3 run.py --split test')).toMatchObject({ folded: false, short: 'python3 run.py --split test' })
})
