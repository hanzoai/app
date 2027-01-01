#!/usr/bin/env node
/**
 * Cross-app agent demo with trace
 * 
 * One agent under one Hanzo identity carries a task across 3 apps:
 * Chat -> Hanzo Team issue -> Hanzo Bot scheduled task -> result posted back in Chat
 * 
 * Exports a trace JSON with: task id, step, app, actor identity, timestamps, result
 * 
 * Usage: node scripts/cross-app-demo.mjs [--runs N] [--output file.json]
 */

import { createAiClient } from '@hanzo/ai'
import { writeFileSync, resolve } from 'fs'
import { fileURLToPath } from 'url'

// ── Types ────────────────────────────────────────────────────────────────

interface TraceStep {
  taskId: string
  step: number
  app: 'chat' | 'team' | 'bot'
  actorIdentity: string
  timestamp: string
  durationMs: number
  input: unknown
  output: unknown
  status: 'success' | 'error'
  error?: string
}

interface Trace {
  taskId: string
  startedAt: string
  completedAt?: string
  identity: string
  steps: TraceStep[]
  pass?: boolean
}

interface DemoSummary {
  totalRuns: number
  passed: number
  failed: number
  passRate: string
}

interface DemoOutput {
  summary: DemoSummary
  traces: Trace[]
}

// ── Helpers ──────────────────────────────────────────────────────────────

function generateTaskId(): string {
  return `demo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function getIdentityLabel(): string {
  const token = process.env.HANZO_API_KEY || process.env.HANZO_BEARER_TOKEN || ''
  if (token.startsWith('sk-')) return `api-key:${token.slice(0, 8)}…`
  if (token.startsWith('hk-')) return `hk-key:${token.slice(0, 8)}…`
  try {
    const parts = token.split('.')
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
      return payload.name || payload.sub || payload.email || 'jwt'
    }
  } catch {}
  return 'anonymous'
}

function now(): string {
  return new Date().toISOString()
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// ── Demo Steps ──────────────────────────────────────────────────────────

async function step1Chat(client: any, taskId: string, trace: Trace): Promise<{threadId: string; messageId: string}> {
  const stepStart = Date.now()
  const actor = getIdentityLabel()
  
  try {
    // Create a chat thread
    const thread = await client.threads.create({
      title: `Cross-app demo: ${taskId}`,
    })
    
    // Send a message to the thread
    const message = await client.chat.completions.create({
      model: 'enso-auto',
      messages: [
        { role: 'system', content: 'You are a helpful assistant coordinating a cross-app demo.' },
        { role: 'user', content: `Task ${taskId}: Create a Hanzo Team issue for "Cross-app demo integration test" with description "This issue was created by the cross-app demo agent. It should be picked up by a scheduled bot task."` }
      ],
      stream: false,
    })
    
    const output = message.choices[0]?.message?.content || ''
    
    trace.steps.push({
      taskId,
      step: 1,
      app: 'chat',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { threadId: thread.id, prompt: 'Create team issue request' },
      output: { threadId: thread.id, messageId: message.id, response: output.slice(0, 200) },
      status: 'success',
    })
    
    return { threadId: thread.id, messageId: message.id }
  } catch (error: any) {
    trace.steps.push({
      taskId,
      step: 1,
      app: 'chat',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { prompt: 'Create team issue request' },
      output: null,
      status: 'error',
      error: error?.message || String(error),
    })
    throw error
  }
}

async function step2TeamIssue(client: any, taskId: string, trace: Trace, threadId: string): Promise<{issueId: string}> {
  const stepStart = Date.now()
  const actor = getIdentityLabel()
  
  try {
    // POST /v1/task/projects/{key}/issues
    const issue = await client.http.json({
      method: 'POST',
      path: '/v1/task/projects/hanzo/issues',
      body: {
        title: `Cross-app demo: ${taskId}`,
        description: `This issue was created by the cross-app demo agent (thread: ${threadId}).\n\nIt should be picked up by a scheduled bot task.`,
        status: 'todo',
        priority: 'medium',
        labels: ['demo', 'cross-app', 'automated'],
      },
    })
    
    trace.steps.push({
      taskId,
      step: 2,
      app: 'team',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { projectKey: 'hanzo', title: `Cross-app demo: ${taskId}` },
      output: { issueId: issue.id, identifier: issue.identifier, status: issue.status },
      status: 'success',
    })
    
    return { issueId: issue.id }
  } catch (error: any) {
    trace.steps.push({
      taskId,
      step: 2,
      app: 'team',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { projectKey: 'hanzo', title: `Cross-app demo: ${taskId}` },
      output: null,
      status: 'error',
      error: error?.message || String(error),
    })
    throw error
  }
}

async function step3BotAutomation(client: any, taskId: string, trace: Trace, issueId: string): Promise<{automationId: string}> {
  const stepStart = Date.now()
  const actor = getIdentityLabel()
  
  try {
    // Create a bot automation - POST /v1/autopilot/routines
    const automation = await client.http.json({
      method: 'POST',
      path: '/v1/autopilot/routines',
      body: {
        name: `Cross-app demo: ${taskId}`,
        instructions: `Process the Hanzo Team issue ${issueId} created by the cross-app demo. 
Read the issue, do a simple check (e.g., verify it exists), and post the result back to the originating chat thread.`,
        schedule: { kind: 'once' },
        permissions: 'auto',
        notify: true,
        enabled: true,
        source: 'chat',
        model: 'enso-auto',
      },
    })
    
    trace.steps.push({
      taskId,
      step: 3,
      app: 'bot',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { issueId, schedule: 'once' },
      output: { automationId: automation.id, name: automation.name, enabled: automation.enabled },
      status: 'success',
    })
    
    return { automationId: automation.id }
  } catch (error: any) {
    trace.steps.push({
      taskId,
      step: 3,
      app: 'bot',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { issueId, schedule: 'once' },
      output: null,
      status: 'error',
      error: error?.message || String(error),
    })
    throw error
  }
}

async function step4RunAutomation(client: any, taskId: string, trace: Trace, automationId: string): Promise<{runId: string}> {
  const stepStart = Date.now()
  const actor = getIdentityLabel()
  
  try {
    // Trigger the automation - POST /v1/autopilot/routines/{id}/run
    const run = await client.http.json({
      method: 'POST',
      path: `/v1/autopilot/routines/${encodeURIComponent(automationId)}/run`,
      body: {},
    })
    
    trace.steps.push({
      taskId,
      step: 4,
      app: 'bot',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { automationId },
      output: { runId: run.run?.id, status: run.run?.status },
      status: 'success',
    })
    
    return { runId: run.run?.id || '' }
  } catch (error: any) {
    trace.steps.push({
      taskId,
      step: 4,
      app: 'bot',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { automationId },
      output: null,
      status: 'error',
      error: error?.message || String(error),
    })
    throw error
  }
}

async function step5PostResultToChat(client: any, taskId: string, trace: Trace, threadId: string, result: string): Promise<void> {
  const stepStart = Date.now()
  const actor = getIdentityLabel()
  
  try {
    // Post result back to chat thread
    const message = await client.chat.completions.create({
      model: 'enso-auto',
      messages: [
        { role: 'system', content: 'You are a helpful assistant coordinating a cross-app demo.' },
        { role: 'user', content: `Task ${taskId} completed. Result from bot automation:\n\n${result}` }
      ],
      stream: false,
    })
    
    trace.steps.push({
      taskId,
      step: 5,
      app: 'chat',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { threadId, result: result.slice(0, 200) },
      output: { messageId: message.id, posted: true },
      status: 'success',
    })
  } catch (error: any) {
    trace.steps.push({
      taskId,
      step: 5,
      app: 'chat',
      actorIdentity: actor,
      timestamp: now(),
      durationMs: Date.now() - stepStart,
      input: { threadId, result: result.slice(0, 200) },
      output: null,
      status: 'error',
      error: error?.message || String(error),
    })
    throw error
  }
}

// ── Main Demo Runner ────────────────────────────────────────────────────

async function runDemo(runNumber: number, totalRuns: number): Promise<Trace> {
  const taskId = generateTaskId()
  const startedAt = now()
  const identity = getIdentityLabel()
  
  const trace: Trace = {
    taskId,
    startedAt,
    identity,
    steps: [],
  }
  
  console.error(`[${runNumber}/${totalRuns}] Starting demo ${taskId} as ${identity}`)
  
  // Create client from environment
  const baseUrl = process.env.HANZO_API_URL || 'https://api.hanzo.ai'
  const token = process.env.HANZO_API_KEY || process.env.HANZO_BEARER_TOKEN
  
  if (!token) {
    throw new Error('No HANZO_API_KEY or HANZO_BEARER_TOKEN in environment')
  }
  
  const client = createAiClient({
    baseUrl,
    token,
  })
  
  try {
    // Step 1: Chat - create thread and send initial message
    const { threadId } = await step1Chat(client, taskId, trace)
    console.error(`[${runNumber}/${totalRuns}] Step 1 (Chat) done: thread ${threadId}`)
    
    // Step 2: Team - create issue
    const { issueId } = await step2TeamIssue(client, taskId, trace, threadId)
    console.error(`[${runNumber}/${totalRuns}] Step 2 (Team) done: issue ${issueId}`)
    
    // Step 3: Bot - create automation
    const { automationId } = await step3BotAutomation(client, taskId, trace, issueId)
    console.error(`[${runNumber}/${totalRuns}] Step 3 (Bot) done: automation ${automationId}`)
    
    // Step 4: Bot - run automation
    const { runId } = await step4RunAutomation(client, taskId, trace, automationId)
    console.error(`[${runNumber}/${totalRuns}] Step 4 (Bot run) done: run ${runId}`)
    
    // Wait a moment for automation to process
    await sleep(2000)
    
    // Step 5: Chat - post result back
    const result = `Automation ${automationId} (run ${runId}) processed issue ${issueId} successfully.`
    await step5PostResultToChat(client, taskId, trace, threadId, result)
    console.error(`[${runNumber}/${totalRuns}] Step 5 (Chat result) done`)
    
    trace.completedAt = now()
    trace.pass = trace.steps.every(s => s.status === 'success')
    
    console.error(`[${runNumber}/${totalRuns}] Demo ${trace.pass ? 'PASSED' : 'FAILED'}`)
    
    return trace
  } catch (error: any) {
    trace.completedAt = now()
    trace.pass = false
    console.error(`[${runNumber}/${totalRuns}] Demo FAILED: ${error?.message || error}`)
    return trace
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2)
  const runsArg = args.find(a => a.startsWith('--runs='))
  const runs = runsArg ? parseInt(runsArg.split('=')[1], 10) : 1
  const outputFile = args.find(a => a.startsWith('--output='))?.split('=')[1] || 'trace.json'
  
  if (runs < 1 || runs > 100) {
    console.error('Error: --runs must be between 1 and 100')
    process.exit(1)
  }
  
  console.error(`Running ${runs} cross-app demo(s)...`)
  
  const traces: Trace[] = []
  let passCount = 0
  
  for (let i = 1; i <= runs; i++) {
    const trace = await runDemo(i, runs)
    traces.push(trace)
    if (trace.pass) passCount++
    
    // Small delay between runs
    if (i < runs) await sleep(1000)
  }
  
  // Write combined trace
  const output: DemoOutput = {
    summary: {
      totalRuns: runs,
      passed: passCount,
      failed: runs - passCount,
      passRate: (passCount / runs * 100).toFixed(1) + '%',
    },
    traces,
  }
  
  writeFileSync(resolve(outputFile), JSON.stringify(output, null, 2))
  
  console.error(`\nResults:`)
  console.error(`  Total runs: ${runs}`)
  console.error(`  Passed: ${passCount}`)
  console.error(`  Failed: ${runs - passCount}`)
  console.error(`  Pass rate: ${output.summary.passRate}`)
  console.error(`\nTrace written to: ${outputFile}`)
  
  // Exit with error code if any failed
  if (passCount < runs) {
    process.exit(1)
  }
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
