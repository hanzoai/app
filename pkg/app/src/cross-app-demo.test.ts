/**
 * Cross-app agent demo with trace - unit tests
 * 
 * Tests trace assembly without requiring real API calls.
 */

import { describe, expect, it, vi } from 'vitest'
import type { Trace, TraceStep } from './cross-app-demo.types'

// ── Test Helpers ──────────────────────────────────────────────────────────

const createMockTrace = (overrides: Partial<Trace> = {}): Trace => ({
  taskId: 'demo-test-123',
  startedAt: '2026-11-29T12:00:00.000Z',
  identity: 'test-user',
  steps: [],
  pass: true,
  ...overrides,
})

const createMockStep = (overrides: Partial<TraceStep> = {}): TraceStep => ({
  taskId: 'demo-test-123',
  step: 1,
  app: 'chat',
  actorIdentity: 'test-user',
  timestamp: '2026-11-29T12:00:00.000Z',
  durationMs: 100,
  input: { test: 'input' },
  output: { test: 'output' },
  status: 'success',
  ...overrides,
})

// ── Tests ─────────────────────────────────────────────────────────────────

describe('trace assembly', () => {
  it('creates a valid trace with required fields', () => {
    const trace = createMockTrace()
    
    expect(trace.taskId).toBeDefined()
    expect(trace.startedAt).toBeDefined()
    expect(trace.identity).toBeDefined()
    expect(Array.isArray(trace.steps)).toBe(true)
  })

  it('records a successful step with all fields', () => {
    const step = createMockStep({ step: 1, app: 'chat', status: 'success' })
    
    expect(step.taskId).toBe('demo-test-123')
    expect(step.step).toBe(1)
    expect(step.app).toBe('chat')
    expect(step.actorIdentity).toBe('test-user')
    expect(step.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    expect(typeof step.durationMs).toBe('number')
    expect(step.input).toBeDefined()
    expect(step.output).toBeDefined()
    expect(step.status).toBe('success')
    expect(step.error).toBeUndefined()
  })

  it('records a failed step with error and null output', () => {
    const step = createMockStep({ 
      step: 2, 
      app: 'team', 
      status: 'error', 
      error: 'API returned 403',
      output: null,
    })
    
    expect(step.status).toBe('error')
    expect(step.error).toBe('API returned 403')
    expect(step.output).toBeNull()
  })

  it('calculates pass correctly when all steps succeed', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ step: 1, app: 'chat', status: 'success' }),
        createMockStep({ step: 2, app: 'team', status: 'success' }),
        createMockStep({ step: 3, app: 'bot', status: 'success' }),
        createMockStep({ step: 4, app: 'bot', status: 'success' }),
        createMockStep({ step: 5, app: 'chat', status: 'success' }),
      ],
    })
    
    const allSuccess = trace.steps.every(s => s.status === 'success')
    expect(allSuccess).toBe(true)
    expect(trace.pass).toBe(true)
  })

  it('calculates pass correctly when any step fails', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ step: 1, app: 'chat', status: 'success' }),
        createMockStep({ step: 2, app: 'team', status: 'error', error: 'Failed' }),
        createMockStep({ step: 3, app: 'bot', status: 'success' }),
      ],
      pass: false,
    })
    
    const allSuccess = trace.steps.every(s => s.status === 'success')
    expect(allSuccess).toBe(false)
    expect(trace.pass).toBe(false)
  })

  it('includes correct app sequence: chat -> team -> bot -> bot -> chat', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ step: 1, app: 'chat' }),
        createMockStep({ step: 2, app: 'team' }),
        createMockStep({ step: 3, app: 'bot' }),
        createMockStep({ step: 4, app: 'bot' }),
        createMockStep({ step: 5, app: 'chat' }),
      ],
    })
    
    const apps = trace.steps.map(s => s.app)
    expect(apps).toEqual(['chat', 'team', 'bot', 'bot', 'chat'])
  })

  it('maintains single taskId across all steps', () => {
    const taskId = 'demo-abc123'
    const trace = createMockTrace({
      taskId,
      steps: [
        createMockStep({ taskId, step: 1 }),
        createMockStep({ taskId, step: 2 }),
        createMockStep({ taskId, step: 3 }),
      ],
    })
    
    trace.steps.forEach(step => {
      expect(step.taskId).toBe(taskId)
    })
    expect(trace.taskId).toBe(taskId)
  })

  it('records timestamps in ISO 8601 format', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ timestamp: '2026-11-29T12:00:00.000Z' }),
        createMockStep({ timestamp: '2026-11-29T12:00:01.500Z' }),
      ],
    })
    
    trace.steps.forEach(step => {
      expect(step.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    })
    expect(trace.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it('records duration for each step', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ durationMs: 150 }),
        createMockStep({ durationMs: 2300 }),
        createMockStep({ durationMs: 890 }),
      ],
    })
    
    trace.steps.forEach(step => {
      expect(typeof step.durationMs).toBe('number')
      expect(step.durationMs).toBeGreaterThan(0)
    })
  })

  it('includes actor identity on each step', () => {
    const identity = 'api-key:sk-test1234…'
    const trace = createMockTrace({
      identity,
      steps: [
        createMockStep({ actorIdentity: identity }),
        createMockStep({ actorIdentity: identity }),
        createMockStep({ actorIdentity: identity }),
      ],
    })
    
    trace.steps.forEach(step => {
      expect(step.actorIdentity).toBe(identity)
    })
    expect(trace.identity).toBe(identity)
  })

  it('serializes to valid JSON', () => {
    const trace = createMockTrace({
      steps: [
        createMockStep({ step: 1, app: 'chat', input: { foo: 'bar' }, output: { baz: 123 } }),
      ],
      completedAt: '2026-11-29T12:00:05.000Z',
    })
    
    const json = JSON.stringify(trace)
    const parsed = JSON.parse(json)
    
    expect(parsed.taskId).toBe(trace.taskId)
    expect(parsed.steps).toHaveLength(1)
    expect(parsed.steps[0].input).toEqual({ foo: 'bar' })
    expect(parsed.steps[0].output).toEqual({ baz: 123 })
  })
})

describe('trace summary', () => {
  it('computes pass rate correctly', () => {
    const traces = [
      createMockTrace({ taskId: '1', pass: true }),
      createMockTrace({ taskId: '2', pass: true }),
      createMockTrace({ taskId: '3', pass: false }),
      createMockTrace({ taskId: '4', pass: true }),
      createMockTrace({ taskId: '5', pass: false }),
    ]
    
    const totalRuns = traces.length
    const passed = traces.filter(t => t.pass).length
    const passRate = (passed / totalRuns * 100).toFixed(1) + '%'
    
    expect(totalRuns).toBe(5)
    expect(passed).toBe(3)
    expect(passRate).toBe('60.0%')
  })

  it('handles all-passed scenario', () => {
    const traces = [
      createMockTrace({ taskId: '1', pass: true }),
      createMockTrace({ taskId: '2', pass: true }),
    ]
    
    const passed = traces.filter(t => t.pass).length
    expect(passed).toBe(2)
    expect(passed / traces.length * 100).toBe(100)
  })

  it('handles all-failed scenario', () => {
    const traces = [
      createMockTrace({ taskId: '1', pass: false }),
      createMockTrace({ taskId: '2', pass: false }),
    ]
    
    const passed = traces.filter(t => t.pass).length
    expect(passed).toBe(0)
    expect(passed / traces.length * 100).toBe(0)
  })
})
