import { writeDevHomeDraft, type StorageLike } from './seed-prompt'

export type DevOpenAction = 'open' | 'ask' | 'edit' | 'deploy'

export interface DevOpenRequest {
  repoSlug: string
  repoUrl: string
  branch: string
  action: DevOpenAction
  via: string | null
  prompt: string
  projectName?: string
  rootDirectory?: string
  requiredEnv?: string[]
  envDescription?: string
  envLink?: string
  buildCommand?: string
  outputDirectory?: string
  installCommand?: string
}

export interface FrameworkPreset {
  id: string
  label: string
  buildCommand: string
  outputDirectory: string
  installCommand: string
}

export interface DeployConfigOptions {
  projectName?: string
  rootDirectory?: string
  preset?: string
  buildCommand?: string
  outputDirectory?: string
  installCommand?: string
  envKeys?: string[]
}

export interface RepoContext {
  description: string
  language: string
  stars: number
  defaultBranch: string
  files: string[]
  detectedStack: string[]
  readmeExcerpt: string
}

export interface CodingRunStarted {
  sessionId: string
  repo: string
  branch: string
}

export const OSS_REF_STORAGE_KEY = 'hz_oss_ref'
export const ACTIVE_REPO_STORAGE_KEY = 'hz_active_repo'
export const OSS_CREDIT_RATE_PCT = 20

const COMMON_BRANCHES = new Set(['main', 'master', 'develop', 'dev', 'next', 'canary', 'trunk', 'release'])

export function normalizeRepoSlug(raw: string | null | undefined): string {
  const s = (raw ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  const parts = s.split('/').filter(Boolean)
  if (parts.length >= 2 && /^[A-Za-z0-9_.-]+$/.test(parts[0]!) && /^[A-Za-z0-9_.-]+$/.test(parts[1]!)) {
    return `${parts[0]}/${parts[1]}`
  }
  return ''
}

export function defaultActionPrompt(action: DevOpenAction, repoSlug: string, branch: string): string {
  const target = repoSlug ? `github.com/${repoSlug} (branch ${branch})` : 'this repository'
  switch (action) {
    case 'ask':
      return `Inspect ${target}. Read the README and key source files, explain the architecture and core modules, show how to run and test it locally, and be ready to answer any follow-up questions about the codebase.`
    case 'deploy':
      return `Inspect ${target}, detect its build and runtime configuration (hanzo.yml, Dockerfile, compose.yml, package.json, go.mod, pyproject.toml, or Cargo.toml), verify it builds cleanly, and prepare and deploy it on Hanzo Cloud.`
    case 'edit':
      return `Inspect ${target}, map out the repository structure and test suite, verify the current build/tests, and get ready to build new features, fix issues, and open a pull request.`
    case 'open':
    default:
      return `Inspect ${target} — summarize the codebase architecture, key entry points, and test commands, and offer concrete next steps to answer questions, build features, or deploy it on Hanzo Cloud.`
  }
}

export function isDeployPath(pathname: string): boolean {
  const clean = pathname.split(/[?#]/)[0]?.replace(/\/+$/, '') || '/'
  return clean === '/deploy' || clean === '/new' || clean === '/new/clone'
}

export function isDevOpenPath(pathname: string): boolean {
  const clean = pathname.split(/[?#]/)[0]?.replace(/\/+$/, '') || '/'
  return clean === '/dev/open' || clean === '/open' || isDeployPath(clean)
}

/**
 * Parse a GitHub repository URL including optional `/tree/<branch>/<subdir>` path.
 */
export function parseGitRepositoryUrl(raw: string | null | undefined): {
  repoSlug: string
  branch: string
  rootDirectory: string
} {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { repoSlug: '', branch: '', rootDirectory: '' }
  const stripped = trimmed
    .replace(/^https?:\/\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  const parts = stripped.split('/').filter(Boolean)
  if (parts.length < 2) return { repoSlug: '', branch: '', rootDirectory: '' }
  const repoSlug = normalizeRepoSlug(`${parts[0]}/${parts[1]}`)
  if (!repoSlug) return { repoSlug: '', branch: '', rootDirectory: '' }
  let branch = ''
  let rootDirectory = ''
  if (parts[2] === 'tree' && parts[3]) {
    branch = parts[3]
    if (parts.length > 4) {
      rootDirectory = parts.slice(4).join('/')
    }
  }
  return { repoSlug, branch, rootDirectory }
}

/**
 * Parse `/dev/open?repo=github.com/owner/repo&branch=main&action=ask|edit|deploy|open&via=<handle>`
 * and `/deploy?repository-url=...&project-name=...&root-directory=...&env=A,B`.
 */
export function parseDevOpen(pathname: string, search: string): DevOpenRequest | null {
  if (!isDevOpenPath(pathname)) return null
  const qs = search.startsWith('?') ? search.slice(1) : search
  const params = new URLSearchParams(qs)
  const deployRoute = isDeployPath(pathname)

  const parsedUrl = parseGitRepositoryUrl(params.get('repository-url') ?? params.get('repo'))
  const repoSlug = parsedUrl.repoSlug || normalizeRepoSlug(params.get('repo'))
  const rawAction = (params.get('action') ?? (deployRoute ? 'deploy' : 'open')).trim().toLowerCase()
  const action: DevOpenAction =
    rawAction === 'ask' || rawAction === 'edit' || rawAction === 'deploy' || rawAction === 'open'
      ? rawAction
      : deployRoute
        ? 'deploy'
        : 'open'

  const explicitBranch = (params.get('branch') ?? '').trim()
  const rawRef = (params.get('ref') ?? '').trim().replace(/^@/, '')
  const explicitVia = (params.get('via') ?? params.get('referrer') ?? params.get('affiliate') ?? '')
    .trim()
    .replace(/^@/, '')

  let branch = explicitBranch || parsedUrl.branch || 'main'
  let via: string | null = explicitVia || null

  if (rawRef) {
    if (!explicitBranch && !parsedUrl.branch && COMMON_BRANCHES.has(rawRef.toLowerCase())) {
      branch = rawRef
    } else if (!via) {
      via = rawRef
    }
  }

  const rootDirRaw = (params.get('root-directory') ?? params.get('rootDir') ?? parsedUrl.rootDirectory ?? '').trim()
  const rootDirectory = rootDirRaw ? (rootDirRaw.startsWith('./') ? rootDirRaw : `./${rootDirRaw.replace(/^\/+/, '')}`) : './'
  const defaultProjectName = repoSlug ? repoSlug.split('/')[1] || 'hanzo-app' : 'hanzo-app'
  const projectName = (params.get('project-name') ?? params.get('projectName') ?? '').trim() || defaultProjectName
  const requiredEnv = (params.get('env') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
  const envDescription = (params.get('envDescription') ?? params.get('env-description') ?? '').trim()
  const envLink = (params.get('envLink') ?? params.get('env-link') ?? '').trim()
  const buildCommand = (params.get('build-command') ?? '').trim()
  const outputDirectory = (params.get('output-directory') ?? '').trim()
  const installCommand = (params.get('install-command') ?? '').trim()

  const customPrompt = (params.get('prompt') ?? params.get('q') ?? '').trim()
  const prompt = customPrompt || defaultActionPrompt(action, repoSlug, branch)
  const repoUrl = repoSlug ? `https://github.com/${repoSlug}` : ''

  return {
    repoSlug,
    repoUrl,
    branch,
    action,
    via,
    prompt,
    projectName,
    rootDirectory,
    requiredEnv,
    envDescription,
    envLink,
    buildCommand,
    outputDirectory,
    installCommand,
  }
}

export const FRAMEWORK_PRESETS: readonly FrameworkPreset[] = [
  { id: 'nextjs', label: 'Next.js', buildCommand: 'npm run build', outputDirectory: '.next', installCommand: 'npm install' },
  { id: 'vite', label: 'Vite', buildCommand: 'npm run build', outputDirectory: 'dist', installCommand: 'npm install' },
  { id: 'astro', label: 'Astro', buildCommand: 'npm run build', outputDirectory: 'dist', installCommand: 'npm install' },
  { id: 'go', label: 'Go Service', buildCommand: 'go build ./...', outputDirectory: 'bin', installCommand: 'go mod download' },
  { id: 'rust', label: 'Rust', buildCommand: 'cargo build --release', outputDirectory: 'target/release', installCommand: 'cargo fetch' },
  { id: 'python', label: 'Python / FastAPI', buildCommand: 'uv sync', outputDirectory: '.', installCommand: 'uv sync' },
  { id: 'docker', label: 'Docker / Container', buildCommand: 'docker build .', outputDirectory: '.', installCommand: '' },
  { id: 'static', label: 'Static Site', buildCommand: '', outputDirectory: '.', installCommand: '' },
  { id: 'other', label: 'Other', buildCommand: '', outputDirectory: '', installCommand: '' },
]

export function detectFrameworkPreset(files: readonly string[], language = ''): FrameworkPreset {
  const lower = new Set(files.map((f) => f.toLowerCase()))
  if (lower.has('next.config.js') || lower.has('next.config.mjs') || lower.has('next.config.ts')) {
    return FRAMEWORK_PRESETS[0]!
  }
  if (lower.has('vite.config.ts') || lower.has('vite.config.js') || lower.has('vite.config.mjs')) {
    return FRAMEWORK_PRESETS[1]!
  }
  if (lower.has('astro.config.mjs') || lower.has('astro.config.ts')) {
    return FRAMEWORK_PRESETS[2]!
  }
  if (lower.has('go.mod') || language.toLowerCase() === 'go') {
    return FRAMEWORK_PRESETS[3]!
  }
  if (lower.has('cargo.toml') || language.toLowerCase() === 'rust') {
    return FRAMEWORK_PRESETS[4]!
  }
  if (lower.has('pyproject.toml') || lower.has('requirements.txt') || language.toLowerCase() === 'python') {
    return FRAMEWORK_PRESETS[5]!
  }
  if (lower.has('dockerfile') || lower.has('compose.yml') || lower.has('hanzo.yml')) {
    return FRAMEWORK_PRESETS[6]!
  }
  if (lower.has('index.html')) {
    return FRAMEWORK_PRESETS[7]!
  }
  return FRAMEWORK_PRESETS[8]!
}

export function buildDesktopDeepLink(req: DevOpenRequest): string {
  const q = new URLSearchParams()
  if (req.repoSlug) q.set('repo', `github.com/${req.repoSlug}`)
  if (req.branch) q.set('branch', req.branch)
  q.set('action', req.action)
  if (req.via) q.set('via', req.via)
  return `hanzo://dev/open?${q.toString()}`
}

export function targetRouteForAction(action: DevOpenAction): string {
  return action === 'ask' ? '/chat' : '/dev'
}

const STACK_SIGNALS: Array<[string, string]> = [
  ['hanzo.yml', 'Hanzo CI'],
  ['Dockerfile', 'Docker'],
  ['compose.yml', 'Compose'],
  ['docker-compose.yml', 'Compose'],
  ['go.mod', 'Go'],
  ['package.json', 'Node / TypeScript'],
  ['Cargo.toml', 'Rust'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['Makefile', 'Make'],
  ['foundry.toml', 'Foundry'],
]

export function detectRepoStack(files: readonly string[], language = ''): string[] {
  const set = new Set(files.map((f) => f.toLowerCase()))
  const out: string[] = []
  if (language) out.push(language)
  for (const [file, label] of STACK_SIGNALS) {
    if (set.has(file.toLowerCase()) && !out.includes(label)) {
      out.push(label)
    }
  }
  return out
}

/**
 * Fetch lightweight public GitHub repo metadata, root file tree, and README excerpt.
 */
export async function fetchRepoContext(
  repoSlug: string,
  branch: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RepoContext | null> {
  if (!repoSlug) return null
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null
  const signal = ctrl?.signal
  const ghHeaders = { Accept: 'application/vnd.github+json' }
  const ghRawHeaders = { Accept: 'application/vnd.github.raw+json' }

  try {
    const [metaRes, treeRes, readmeRes] = await Promise.allSettled([
      fetchImpl(`https://api.github.com/repos/${repoSlug}`, { headers: ghHeaders, signal }),
      fetchImpl(
        `https://api.github.com/repos/${repoSlug}/contents?ref=${encodeURIComponent(branch)}`,
        { headers: ghHeaders, signal },
      ),
      fetchImpl(
        `https://api.github.com/repos/${repoSlug}/readme?ref=${encodeURIComponent(branch)}`,
        { headers: ghRawHeaders, signal },
      ),
    ])

    let description = ''
    let language = ''
    let stars = 0
    let defaultBranch = branch || 'main'
    if (metaRes.status === 'fulfilled' && metaRes.value.ok) {
      const meta = (await metaRes.value.json().catch(() => ({}))) as {
        description?: string
        language?: string
        stargazers_count?: number
        default_branch?: string
      }
      description = typeof meta.description === 'string' ? meta.description : ''
      language = typeof meta.language === 'string' ? meta.language : ''
      stars = typeof meta.stargazers_count === 'number' ? meta.stargazers_count : 0
      if (typeof meta.default_branch === 'string' && meta.default_branch) {
        defaultBranch = meta.default_branch
      }
    }

    let files: string[] = []
    if (treeRes.status === 'fulfilled' && treeRes.value.ok) {
      const items = (await treeRes.value.json().catch(() => [])) as Array<{
        name?: string
        type?: string
      }>
      if (Array.isArray(items)) {
        files = items
          .filter((it) => typeof it?.name === 'string')
          .slice(0, 40)
          .map((it) => (it.type === 'dir' ? `${it.name}/` : it.name!))
      }
    }

    let readmeExcerpt = ''
    if (readmeRes.status === 'fulfilled' && readmeRes.value.ok) {
      const contentType = readmeRes.value.headers?.get?.('content-type') ?? ''
      const raw = await readmeRes.value.text().catch(() => '')
      if (contentType.includes('application/json') && raw.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { content?: string; encoding?: string }
          if (typeof parsed.content === 'string' && parsed.encoding === 'base64' && typeof atob === 'function') {
            readmeExcerpt = atob(parsed.content.replace(/\s+/g, '')).trim().slice(0, 3200)
          } else {
            readmeExcerpt = raw.trim().slice(0, 3200)
          }
        } catch {
          readmeExcerpt = raw.trim().slice(0, 3200)
        }
      } else {
        readmeExcerpt = raw.trim().slice(0, 3200)
      }
    }

    if (!description && !language && files.length === 0 && !readmeExcerpt) {
      return null
    }

    return {
      description,
      language,
      stars,
      defaultBranch,
      files,
      detectedStack: detectRepoStack(files, language),
      readmeExcerpt,
    }
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Build the `POST /v1/agent/coding` request body (`agent.CodingStartIn`).
 */
export function buildCodingRunPayload(
  req: DevOpenRequest,
  ctx?: RepoContext | null,
  customTask?: string,
  requestId?: string,
  deployOpts?: DeployConfigOptions,
): Record<string, unknown> {
  const userTask = (customTask ?? '').trim()
  const basePrompt = userTask
    ? `${req.action === 'ask' ? 'Answer this question about' : req.action === 'deploy' ? 'Deploy' : 'Work on'} github.com/${req.repoSlug || 'this repository'} (branch ${req.branch}): ${userTask}`
    : req.prompt

  const mode = req.action === 'ask' ? 'plan' : 'build'
  const contextLines: string[] = []
  if (req.repoSlug) contextLines.push(`Repository: https://github.com/${req.repoSlug} (branch ${req.branch})`)
  if (ctx?.description) contextLines.push(`Description: ${ctx.description}`)
  if (ctx?.detectedStack?.length) contextLines.push(`Detected stack: ${ctx.detectedStack.join(', ')}`)
  if (ctx?.files?.length) contextLines.push(`Root files: ${ctx.files.slice(0, 25).join(', ')}`)
  if (req.via) contextLines.push(`OSS contributor attribution: @${req.via}`)
  if (deployOpts?.projectName) contextLines.push(`Project name: ${deployOpts.projectName}`)
  if (deployOpts?.rootDirectory && deployOpts.rootDirectory !== './') {
    contextLines.push(`Root directory: ${deployOpts.rootDirectory}`)
  }
  if (deployOpts?.preset) contextLines.push(`Application preset: ${deployOpts.preset}`)
  if (deployOpts?.installCommand) contextLines.push(`Install command: ${deployOpts.installCommand}`)
  if (deployOpts?.buildCommand) contextLines.push(`Build command: ${deployOpts.buildCommand}`)
  if (deployOpts?.outputDirectory) contextLines.push(`Output directory: ${deployOpts.outputDirectory}`)
  if (deployOpts?.envKeys?.length) {
    contextLines.push(`Configured environment variable keys: ${deployOpts.envKeys.join(', ')}`)
  }
  if (req.action === 'ask') {
    contextLines.push(
      'Mode: Read-only codebase Q&A & architecture guide. Ground every answer in actual files from the cloned repository with file paths.',
    )
  } else if (req.action === 'deploy') {
    contextLines.push(
      'Mode: OSS Cloud Deploy. Inspect build config (hanzo.yml, Dockerfile, compose.yml, package.json, go.mod), verify build/tests, and deploy to Hanzo Cloud.',
    )
  } else {
    contextLines.push(
      'Mode: Active Dev Workspace. Inspect repo structure, run tests, and execute the requested build/edit task.',
    )
  }

  const out: Record<string, unknown> = {
    prompt: basePrompt,
    mode,
    desktop: true,
    requestId:
      requestId ||
      (typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `oss_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`),
  }
  if (req.repoSlug) out.repo = `github.com/${req.repoSlug}`
  if (req.branch) out.base = req.branch
  if (contextLines.length) out.developerInstructions = contextLines.join('\n')
  return out
}

/**
 * Start a coding run on `POST /v1/agent/coding` -> returns `{ sessionId }`.
 */
export async function startDevCodingRun(
  apiBase: string,
  token: string,
  orgId: string | null | undefined,
  req: DevOpenRequest,
  ctx?: RepoContext | null,
  customTask?: string,
  fetchImpl: typeof fetch = fetch,
  deployOpts?: DeployConfigOptions,
): Promise<CodingRunStarted> {
  const payload = buildCodingRunPayload(req, ctx, customTask, undefined, deployOpts)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }
  if (orgId) headers['X-Org-Id'] = orgId
  if (typeof payload.requestId === 'string') headers['Idempotency-Key'] = payload.requestId

  const res = await fetchImpl(`${apiBase.replace(/\/$/, '')}/v1/agent/coding`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
  const body = (await res.json().catch(() => ({}))) as {
    sessionId?: string
    repo?: string
    branch?: string
    detail?: string
    title?: string
    error?: { message?: string } | string
  }
  if (!res.ok || !body.sessionId) {
    const errMsg =
      body.detail ||
      body.title ||
      (typeof body.error === 'string' ? body.error : body.error?.message) ||
      `Could not start coding run (HTTP ${res.status})`
    throw new Error(errMsg)
  }
  return {
    sessionId: body.sessionId,
    repo: body.repo || (req.repoSlug ? `github.com/${req.repoSlug}` : ''),
    branch: body.branch || req.branch,
  }
}

/**
 * Pack fetched GitHub README + root file tree into the guest Q&A prompt.
 */
export function buildGuestPromptWithContext(
  req: DevOpenRequest,
  ctx?: RepoContext | null,
  customTask?: string,
): string {
  const task = (customTask ?? '').trim() || req.prompt
  if (!ctx) return task
  const parts = [task, '', `--- Repository Context: https://github.com/${req.repoSlug} (@${req.branch}) ---`]
  if (ctx.description) parts.push(`Description: ${ctx.description}`)
  if (ctx.detectedStack.length) parts.push(`Stack: ${ctx.detectedStack.join(', ')}`)
  if (ctx.files.length) parts.push(`Root files: ${ctx.files.slice(0, 30).join(', ')}`)
  if (ctx.readmeExcerpt) parts.push('', 'README excerpt:', ctx.readmeExcerpt)
  return parts.join('\n')
}

/**
 * Persist OSS contributor referral attribution and seed the repo action prompt
 * into both DevHome composer and guest chat storage.
 */
export function applyDevOpenSession(
  req: DevOpenRequest,
  opts?: {
    local?: StorageLike | null
    session?: StorageLike | null
    setCookie?: (cookie: string) => void
    promptOverride?: string
  },
): void {
  const local = opts?.local !== undefined ? opts.local : typeof localStorage !== 'undefined' ? localStorage : null
  const session = opts?.session !== undefined ? opts.session : typeof sessionStorage !== 'undefined' ? sessionStorage : null
  const prompt = opts?.promptOverride || req.prompt

  if (local) {
    writeDevHomeDraft(prompt, local)
    try {
      local.setItem(
        ACTIVE_REPO_STORAGE_KEY,
        JSON.stringify({
          repo: req.repoSlug,
          url: req.repoUrl,
          branch: req.branch,
          action: req.action,
          via: req.via,
          ts: Date.now(),
        }),
      )
      if (req.via) {
        let prevAttributedAt: number | undefined
        try {
          const prev = JSON.parse(local.getItem(OSS_REF_STORAGE_KEY) || '{}') as {
            ref?: string
            attributedAt?: number
          }
          if (prev.ref === req.via && typeof prev.attributedAt === 'number') {
            prevAttributedAt = prev.attributedAt
          }
        } catch {
          // ignore malformed prior value
        }
        local.setItem(
          OSS_REF_STORAGE_KEY,
          JSON.stringify({
            ref: req.via,
            repo: req.repoSlug,
            action: req.action,
            creditRatePct: OSS_CREDIT_RATE_PCT,
            ts: Date.now(),
            ...(prevAttributedAt ? { attributedAt: prevAttributedAt } : {}),
          }),
        )
      }
    } catch {
      // Ignore private browsing / storage quota errors.
    }
  }

  if (session) {
    try {
      session.setItem('hz_prompt', prompt)
      if (req.via) session.setItem('hz_ref', req.via)
    } catch {
      // ignore storage errors
    }
  }

  if (req.via) {
    const cookieLine = `hz_ref=${encodeURIComponent(req.via)}; Path=/; Max-Age=2592000; SameSite=Lax${
      typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : ''
    }`
    if (opts?.setCookie) {
      opts.setCookie(cookieLine)
    } else if (typeof document !== 'undefined') {
      try {
        document.cookie = cookieLine
      } catch {
        // ignore cookie write errors
      }
    }
  }
}

/** Read any stored OSS/referral handle from localStorage, sessionStorage, or `hz_ref` cookie. */
export function readStoredOssRef(opts?: {
  local?: StorageLike | null
  session?: StorageLike | null
  cookieString?: string
}): { code: string; attributedAt?: number } | null {
  const local = opts?.local !== undefined ? opts.local : typeof localStorage !== 'undefined' ? localStorage : null
  const session = opts?.session !== undefined ? opts.session : typeof sessionStorage !== 'undefined' ? sessionStorage : null

  if (local) {
    try {
      const raw = local.getItem(OSS_REF_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { ref?: string; attributedAt?: number }
        if (typeof parsed.ref === 'string' && parsed.ref.trim()) {
          return { code: parsed.ref.trim(), attributedAt: parsed.attributedAt }
        }
      }
    } catch {
      // ignore malformed json
    }
  }
  if (session) {
    try {
      const s = session.getItem('hz_ref')?.trim()
      if (s) return { code: s }
    } catch {
      // ignore
    }
  }
  const cookies = opts?.cookieString ?? (typeof document !== 'undefined' ? document.cookie : '')
  const m = /(?:^|;\s*)hz_ref=([^;]+)/.exec(cookies)
  if (m?.[1]) {
    try {
      const code = decodeURIComponent(m[1]).trim()
      if (code) return { code }
    } catch {
      // ignore
    }
  }
  return null
}

/**
 * Public click telemetry (`POST /v1/commerce/affiliate/click`).
 */
export async function recordOssBadgeClick(
  apiBase: string,
  req: DevOpenRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!req.via) return
  try {
    await fetchImpl(`${apiBase.replace(/\/$/, '')}/v1/commerce/affiliate/click`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: req.via }),
      keepalive: true,
    })
  } catch {
    // Non-blocking best-effort click tracking.
  }
}

/**
 * First-touch attribution for signed-in visitors (`POST /v1/commerce/affiliate/attribute` + `POST /v1/commerce/referral/claim`).
 */
export async function claimOssAttribution(
  apiBase: string,
  token: string,
  orgId: string | null | undefined,
  opts?: {
    code?: string | null
    local?: StorageLike | null
    session?: StorageLike | null
    cookieString?: string
    fetchImpl?: typeof fetch
  },
): Promise<{ attributed: boolean; code: string | null }> {
  const stored = readStoredOssRef(opts)
  const code = (opts?.code ?? stored?.code ?? '').trim()
  if (!code || !token) return { attributed: false, code: null }
  if (stored?.code === code && stored.attributedAt) {
    return { attributed: true, code }
  }

  const fetchImpl = opts?.fetchImpl ?? fetch
  const base = apiBase.replace(/\/$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }
  if (orgId) headers['X-Org-Id'] = orgId

  const [affRes, refRes] = await Promise.allSettled([
    fetchImpl(`${base}/v1/commerce/affiliate/attribute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
    }),
    fetchImpl(`${base}/v1/commerce/referral/claim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
    }),
  ])

  const okStatus = (r: PromiseSettledResult<Response>) =>
    r.status === 'fulfilled' && (r.value.ok || r.value.status === 409)
  const attributed = okStatus(affRes) || okStatus(refRes)

  const local = opts?.local !== undefined ? opts.local : typeof localStorage !== 'undefined' ? localStorage : null
  if (attributed && local) {
    try {
      const prev = JSON.parse(local.getItem(OSS_REF_STORAGE_KEY) || '{}') as Record<string, unknown>
      local.setItem(
        OSS_REF_STORAGE_KEY,
        JSON.stringify({ ...prev, ref: code, attributedAt: Date.now() }),
      )
    } catch {
      // ignore storage errors
    }
  }

  return { attributed, code }
}
