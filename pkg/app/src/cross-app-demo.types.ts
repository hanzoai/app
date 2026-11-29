/**
 * Type definitions for cross-app demo trace
 */

export interface TraceStep {
  taskId: string
  step: number
  app: 'chat' | 'team' | 'bot'
  actorIdentity: string
  timestamp: string // ISO 8601
  durationMs: number
  input: unknown
  output: unknown
  status: 'success' | 'error'
  error?: string
}

export interface Trace {
  taskId: string
  startedAt: string
  completedAt?: string
  identity: string
  steps: TraceStep[]
  pass?: boolean
}

export interface DemoSummary {
  totalRuns: number
  passed: number
  failed: number
  passRate: string
}

export interface DemoOutput {
  summary: DemoSummary
  traces: Trace[]
}
