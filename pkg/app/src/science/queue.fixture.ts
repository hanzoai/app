/**
 * Invented queue, fleet and device records in the shape the cloud returns them
 * (`activities[]` pages and `/v1/devices` rows). Machine names, ids, submitters
 * and commands are made up; nothing here comes from a real fleet.
 */

export const NOW_ISO = '2026-12-21T19:30:00Z'
export const NOW = Date.parse(NOW_ISO)

const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString().replace(/\.\d+Z$/, 'Z')
const hex = (c: string) => c.repeat(32)

export const DEVICE_IDS = {
  'gpu-a': `dev_${hex('a')}`,
  'gpu-b': `dev_${hex('b')}`,
  'mac-a': `dev_${hex('c')}`,
  'mac-b': `dev_${hex('d')}`,
  'gpu-c': `dev_${hex('e')}`,
} as const

export const wireDevices = Object.entries(DEVICE_IDS).map(([name, id]) => ({ id, name }))

const worker = (
  hostname: string,
  o: {
    version: string
    arch: string
    gpu?: { arch: string; name: string; memoryTotal: string; unified?: boolean }
    memoryGiB: number
    closed?: boolean
    beatMinutesAgo: number
    linked?: boolean
    capabilities?: string[]
  },
) => ({
  attempt: 1,
  execution: { runId: hostname, workflowId: hostname },
  heartbeatTimeout: '120s',
  input: {
    arch: o.arch,
    capabilities: o.capabilities ?? ['hanzod.run', 'research.bench', 'research.tick'],
    cpuModel: 'Fixture CPU',
    cpus: 16,
    gpus: o.gpu ? [{ unified: false, ...o.gpu }] : [],
    hostname,
    jobQueue: 'gpu-jobs',
    memory: o.memoryGiB * 1024 ** 3,
    os: 'linux',
    version: `hanzod/${o.version}`,
    ...(o.linked === undefined ? {} : { deviceLink: { registered: o.linked, revoked: false, status: 200, error: null } }),
  },
  lastHeartbeatTime: at(o.beatMinutesAgo),
  startTime: at(o.beatMinutesAgo + 300),
  ...(o.closed ? { closeTime: at(o.beatMinutesAgo - 1) } : {}),
  status: o.closed ? 'ACTIVITY_TASK_STATE_CANCELED' : 'ACTIVITY_TASK_STATE_STARTED',
  taskQueue: 'fleet',
  type: { name: 'fleet.worker' },
})

export const wireFleet = [
  worker('gpu-a', { version: '0.6.13', arch: 'amd64', gpu: { arch: 'sm_90', name: 'Fixture CUDA 24G', memoryTotal: '24576 MiB' }, memoryGiB: 24, beatMinutesAgo: 0, linked: true }),
  worker('gpu-b', { version: '0.6.13', arch: 'amd64', gpu: { arch: 'gfx1151', name: 'Fixture ROCm 128G', memoryTotal: '131072 MiB', unified: true }, memoryGiB: 128, beatMinutesAgo: 1, linked: true }),
  worker('mac-a', { version: '0.6.12', arch: 'arm64', gpu: { arch: 'metal', name: 'Fixture Metal 64G', memoryTotal: '65536 MiB', unified: true }, memoryGiB: 64, beatMinutesAgo: 0, linked: true }),
  worker('mac-b', { version: '0.6.3', arch: 'arm64', gpu: { arch: 'metal', name: 'Fixture Metal 64G', memoryTotal: '65536 MiB', unified: true }, memoryGiB: 64, beatMinutesAgo: 1, linked: true }),
  worker('gpu-c', { version: '0.6.13', arch: 'amd64', gpu: { arch: 'sm_90', name: 'Fixture CUDA 24G', memoryTotal: '24576 MiB' }, memoryGiB: 24, beatMinutesAgo: 1, linked: false }),
  worker('gpu-d', { version: '0.6.8', arch: 'amd64', memoryGiB: 64, closed: true, beatMinutesAgo: 4300 }),
]

const SUBMITTERS = { ana: '11111111-aaaa-4bbb-8ccc-000000000001', ben: '22222222-aaaa-4bbb-8ccc-000000000002' }

/** A long inline payload, as a job that unpacks a script from its own command line would carry. */
const PAYLOAD = `H4sIAAAA${'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo'.repeat(24)}AAA=`
const PAYLOAD_COMMAND = `d=$(mktemp -d) && cd "$d" || exit 99; echo '${PAYLOAD}' | base64 -d | gunzip > run.py; python3 run.py --split test`

interface JobSpec {
  id: string
  machine: keyof typeof DEVICE_IDS
  klass?: 'p1' | 'p2' | 'p3' | 'p4'
  status: 'SCHEDULED' | 'STARTED' | 'COMPLETED' | 'FAILED' | 'CANCELED'
  startedMinutesAgo: number
  closedMinutesAgo?: number
  memory: number
  backend?: string
  benchmark: string
  study: string
  submitter?: keyof typeof SUBMITTERS
  command?: string
  limit?: number
  deferCount?: number
  reason?: string
  notBeforeSeconds?: number
  exit?: number
  durationMs?: number
  failure?: string
  artifacts?: { path: string; sha256: string; bytes: number }[]
}

const job = (j: JobSpec) => {
  const klass = j.klass ?? 'p2'
  const limit = j.limit ?? 3600
  return {
    attempt: 1,
    maximumAttempts: 1,
    ...(j.deferCount ? { deferCount: j.deferCount } : {}),
    execution: { runId: j.id, workflowId: j.id },
    heartbeatTimeout: '60s',
    input: {
      _submitter: SUBMITTERS[j.submitter ?? 'ana'],
      benchmark: j.benchmark,
      class: klass,
      command: j.command ?? `python3 bench.py --name ${j.benchmark}`,
      disk_gb: 2,
      max_compute_seconds: limit,
      memory_gb: j.memory,
      study_id: j.study,
      target: DEVICE_IDS[j.machine],
      ...(j.backend ? { required_backend: j.backend } : {}),
    },
    ...(j.reason ? { lastBusyReason: j.reason } : {}),
    ...(j.notBeforeSeconds ? { notBefore: new Date(NOW + j.notBeforeSeconds * 1000).toISOString().replace(/\.\d+Z$/, 'Z') } : {}),
    startToCloseTimeout: `${limit}s`,
    startTime: at(j.startedMinutesAgo),
    ...(j.closedMinutesAgo !== undefined ? { closeTime: at(j.closedMinutesAgo) } : {}),
    ...(j.status === 'STARTED' ? { lastHeartbeatTime: at(0), identity: SUBMITTERS.ana } : {}),
    ...(j.failure ? { failureCause: j.failure } : {}),
    ...(j.exit !== undefined
      ? {
          result: {
            completion: j.exit === 0 ? 'complete' : 'partial',
            duration_ms: j.durationMs,
            exit_code: j.exit,
            system: j.machine,
            artifacts: j.artifacts ?? [],
          },
        }
      : {}),
    status: `ACTIVITY_TASK_STATE_${j.status}`,
    taskQueue: `queue:${DEVICE_IDS[j.machine]}.${klass}`,
    type: { name: 'hanzod.run' },
  }
}

const LOG = [{ path: 'execution.log', sha256: 'f'.repeat(64), bytes: 12 }]

export const wireJobs = [
  // gpu-b: one GPU job holds the lease for hours; a CPU-only job still runs beside it.
  job({ id: 'job-001', machine: 'gpu-b', status: 'STARTED', startedMinutesAgo: 252, memory: 24, backend: 'ROCM', benchmark: 'code-bench', study: 'study-alpha', limit: 21600 }),
  job({ id: 'job-002', machine: 'gpu-b', status: 'STARTED', startedMinutesAgo: 3, memory: 1, backend: 'CPU', benchmark: 'guard-check', study: 'study-alpha', limit: 120, submitter: 'ben' }),
  job({ id: 'job-003', machine: 'gpu-b', klass: 'p3', status: 'SCHEDULED', startedMinutesAgo: 410, memory: 8, backend: 'ROCM', benchmark: 'code-bench', study: 'study-alpha', limit: 3600, deferCount: 640, reason: 'gpu_lease_held', notBeforeSeconds: 8, submitter: 'ben' }),
  job({ id: 'job-004', machine: 'gpu-b', status: 'SCHEDULED', startedMinutesAgo: 95, memory: 20, backend: 'ROCM', benchmark: 'math-bench', study: 'study-beta', limit: 7200, deferCount: 143, reason: 'headroom:memory: 11 GiB available, needs 20 GiB plus 0 GiB headroom', notBeforeSeconds: 6 }),
  // gpu-a: asks for more memory than the machine has.
  job({ id: 'job-005', machine: 'gpu-a', status: 'SCHEDULED', startedMinutesAgo: 40, memory: 64, backend: 'CUDA', benchmark: 'long-context', study: 'study-beta', limit: 14400, deferCount: 12, reason: 'headroom:memory: 21 GiB available, needs 64 GiB plus 0 GiB headroom', notBeforeSeconds: 9, command: PAYLOAD_COMMAND }),
  job({ id: 'job-006', machine: 'gpu-a', status: 'SCHEDULED', startedMinutesAgo: 6, memory: 4, backend: 'CUDA', benchmark: 'code-bench', study: 'study-alpha', deferCount: 3, reason: 'gpu_lease_held', notBeforeSeconds: 7 }),
  // mac-a: a CUDA job sent to a Metal machine, and a job outside the CPU study.
  job({ id: 'job-007', machine: 'mac-a', status: 'SCHEDULED', startedMinutesAgo: 22, memory: 8, backend: 'CUDA', benchmark: 'vision-bench', study: 'study-gamma', deferCount: 5, reason: 'gpu_lease_held', notBeforeSeconds: 5, submitter: 'ben' }),
  job({ id: 'job-008', machine: 'mac-a', status: 'SCHEDULED', startedMinutesAgo: 70, memory: 2, backend: 'CPU', benchmark: 'guard-check', study: 'study-delta', limit: 120, deferCount: 28, reason: 'outside_cpu_study', notBeforeSeconds: 10 }),
  // mac-b: the daemon is old and has stopped taking work.
  job({ id: 'job-009', machine: 'mac-b', status: 'SCHEDULED', startedMinutesAgo: 55, memory: 4, benchmark: 'math-bench', study: 'study-beta' }),
  // Finished work.
  job({ id: 'job-010', machine: 'gpu-b', klass: 'p1', status: 'COMPLETED', startedMinutesAgo: 20, closedMinutesAgo: 19, memory: 1, backend: 'CPU', benchmark: 'guard-check', study: 'study-alpha', limit: 120, exit: 0, durationMs: 4196, artifacts: LOG }),
  job({ id: 'job-011', machine: 'gpu-a', status: 'FAILED', startedMinutesAgo: 130, closedMinutesAgo: 118, memory: 4, backend: 'CUDA', benchmark: 'code-bench', study: 'study-alpha', exit: 52, durationMs: 41_000, failure: 'task_job-011 (attempt 1): command exited with status 52', artifacts: LOG }),
  job({ id: 'job-012', machine: 'mac-a', status: 'COMPLETED', startedMinutesAgo: 300, closedMinutesAgo: 240, memory: 16, backend: 'METAL', benchmark: 'vision-bench', study: 'study-gamma', exit: 0, durationMs: 3_540_000, artifacts: LOG, submitter: 'ben' }),
  job({ id: 'job-013', machine: 'gpu-a', status: 'CANCELED', startedMinutesAgo: 200, closedMinutesAgo: 190, memory: 4, backend: 'CUDA', benchmark: 'math-bench', study: 'study-beta' }),
  job({ id: 'job-014', machine: 'gpu-b', status: 'FAILED', startedMinutesAgo: 600, closedMinutesAgo: 540, memory: 8, backend: 'ROCM', benchmark: 'code-bench', study: 'study-alpha', limit: 3600, failure: 'task_job-014 (attempt 1): timed out after 3600s' }),
]
