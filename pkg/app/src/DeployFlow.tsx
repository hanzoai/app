'use client'

import { useEffect, useMemo, useState } from 'react'
import { Box, Button, Input, Spinner, Text, XStack, YStack } from '@hanzo/ui'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  Folder,
  GitBranch,
  Laptop,
  Mail,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react'
import { bearer, org as sessionOrg, orgs as sessionOrgs } from './lib/session'
import { brand, site } from './where'
import {
  buildDesktopDeepLink,
  claimOssAttribution,
  detectFrameworkPreset,
  FRAMEWORK_PRESETS,
  OSS_CREDIT_RATE_PCT,
  startDevCodingRun,
  type DevOpenRequest,
  type RepoContext,
} from './lib/dev-open-link'

interface EnvEntry {
  id: string
  key: string
  value: string
  required?: boolean
}

function GitHubIcon({ size = 15 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M8 0.2A8 8 0 0 0 5.47 15.79c.4.07.55-.17.55-.38v-1.34c-2.23.49-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.81.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.55 7.55 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8.01 8.01 0 0 0 8 0.2Z" />
    </svg>
  )
}

type Session = {
  status: 'running' | 'paused' | 'done' | 'error'
  error?: string
  progress?: { activity?: string; estimated?: boolean }
}

function Deployment({
  session,
  apiBase,
  org,
  token,
  onNavigate,
}: {
  session: string
  apiBase: string
  org: string
  token: string
  onNavigate: (to: string) => void
}) {
  const [run, setRun] = useState<Session>()
  const [failure, setFailure] = useState('')
  const [url, setUrl] = useState('')

  useEffect(() => {
    const stop = new AbortController()
    const headers = { Authorization: `Bearer ${token}`, 'X-Org-Id': org }
    const base = apiBase.replace(/\/$/, '')
    const id = encodeURIComponent(session)
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      let terminal = false
      try {
        const res = await fetch(`${base}/v1/agent/sessions/${id}?limit=1`, { headers, signal: stop.signal })
        if (!res.ok) throw new Error('Could not read the deployment run.')
        const data = (await res.json()) as Session
        if (stop.signal.aborted) return
        setRun(data)
        setFailure('')
        if (data.status === 'done') {
          const result = await fetch(`${base}/v1/agent/coding/${id}/artifacts`, { headers, signal: stop.signal })
          if (!result.ok) throw new Error('Could not read deployment artifacts.')
          const { artifacts } = (await result.json()) as { artifacts: { kind: string; url?: string }[] }
          const live = artifacts.find((artifact) => artifact.kind === 'deploy' && artifact.url?.startsWith('https://'))
          if (!stop.signal.aborted) setUrl(live?.url ?? '')
        }
        terminal = data.status === 'done' || data.status === 'error'
      } catch (error) {
        if (!stop.signal.aborted) {
          setFailure(error instanceof Error ? error.message : 'Could not read deployment progress.')
        }
      }
      if (!terminal && !stop.signal.aborted) timer = setTimeout(poll, 3000)
    }
    void poll()
    return () => {
      stop.abort()
      clearTimeout(timer)
    }
  }, [session, apiBase, org, token])

  const state = run?.status
  const status =
    state === 'error'
      ? 'Run failed'
      : state === 'done'
        ? 'Run finished'
        : state === 'paused'
          ? 'Run paused'
          : state === 'running'
            ? 'Run in progress'
            : 'Connecting to run'

  return (
    <YStack
      data-slot="deploy-progress-card"
      p="$5"
      gap="$4"
      rounded="$4"
      borderWidth={1}
      borderColor="$borderColor"
      bg="$panel"
    >
      <Text fontSize="$6" fontWeight="600" color="$ink">
        Deployment
      </Text>
      <YStack gap="$2.5" role="status">
        <XStack items="center" gap="$2.5" px="$3.5" py="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel">
          <CircleCheck size={16} aria-hidden />
          <Text fontSize="$3" color="$ink">
            Run accepted
          </Text>
        </XStack>
        <XStack items="center" gap="$2.5" px="$3.5" py="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel">
          {state === 'running' ? <Spinner size={16} /> : <CloudUpload size={16} aria-hidden />}
          <Text fontSize="$3" color="$ink">
            {status}
          </Text>
        </XStack>
        {run?.progress?.activity && state === 'running' ? (
          <Text fontSize="$2" color="$soft">
            {run.progress.activity}
            {run.progress.estimated ? ' (estimated)' : ''}
          </Text>
        ) : null}
        {run?.error || failure ? (
          <Text fontSize="$2" color="$bad">
            {run?.error || failure}
          </Text>
        ) : null}
        {state === 'done' && !url && !failure ? (
          <Text fontSize="$2" color="$soft">
            No published deployment URL was recorded.
          </Text>
        ) : null}
        {url ? (
          <Box render={<a href={url} target="_blank" rel="noopener noreferrer" />}>
            <XStack items="center" gap="$2.5" px="$3.5" py="$3" rounded="$3" borderWidth={1} borderColor="$borderColor" bg="$panel">
              <CircleCheck size={16} aria-hidden />
              <Text fontSize="$3" color="$ink">
                Open published deployment
              </Text>
              <ArrowUpRight size={14} aria-hidden />
            </XStack>
          </Box>
        ) : null}
      </YStack>
      <Button size="sm" variant="outline" onClick={() => onNavigate(`/dev/run/${encodeURIComponent(session)}`)}>
        <XStack items="center" gap="$1.5">
          <Text color="inherit">Open live build console</Text>
          <ArrowUpRight size={14} aria-hidden />
        </XStack>
      </Button>
    </YStack>
  )
}

/**
 * Deployment flow for `/deploy`, `/new`, and `/dev/open?action=deploy`.
 * Renders signed-out clone/sign-in gate OR signed-in New Project + live Deployment progress.
 */
export function DeployFlowView({
  req,
  repoCtx,
  loadingCtx,
  signedIn,
  token,
  attributed,
  apiBase,
  pathname,
  search,
  onNavigate,
  onSwitchToDev,
}: {
  req: DevOpenRequest
  repoCtx: RepoContext | null
  loadingCtx: boolean
  signedIn: boolean
  token: string
  attributed: boolean
  apiBase: string
  pathname: string
  search: string
  onNavigate: (to: string) => void
  onSwitchToDev: () => void
}) {
  const detectedPreset = useMemo(
    () => detectFrameworkPreset(repoCtx?.files ?? [], repoCtx?.language ?? ''),
    [repoCtx],
  )
  const availableOrgs = useMemo(() => {
    const list = sessionOrgs()
    const cur = sessionOrg()
    const set = new Set<string>(list)
    if (cur) set.add(cur)
    if (set.size === 0) set.add('hanzo')
    return [...set]
  }, [])

  const [selectedOrg, setSelectedOrg] = useState(() => sessionOrg() || availableOrgs[0] || 'hanzo')
  const [projectName, setProjectName] = useState(req.projectName || req.repoSlug.split('/')[1] || 'hanzo-app')
  const [rootDir, setRootDir] = useState(req.rootDirectory || './')
  const [presetId, setPresetId] = useState(detectedPreset.id)
  const [buildOpen, setBuildOpen] = useState(Boolean(req.buildCommand || req.outputDirectory || req.installCommand))
  const [buildCommand, setBuildCommand] = useState(req.buildCommand || detectedPreset.buildCommand)
  const [outputDir, setOutputDir] = useState(req.outputDirectory || detectedPreset.outputDirectory)
  const [installCommand, setInstallCommand] = useState(req.installCommand || detectedPreset.installCommand)

  const [envOpen, setEnvOpen] = useState(Boolean(req.requiredEnv?.length))
  const [envVars, setEnvVars] = useState<EnvEntry[]>(() =>
    (req.requiredEnv ?? []).map((k, i) => ({ id: `req-${i}`, key: k, value: '', required: true })),
  )

  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState('')
  const params = new URLSearchParams(search)
  const session = params.get('run')
  const resultOrg = params.get('runOrg') || selectedOrg

  useEffect(() => {
    setPresetId(detectedPreset.id)
    if (!req.buildCommand) setBuildCommand(detectedPreset.buildCommand)
    if (!req.outputDirectory) setOutputDir(detectedPreset.outputDirectory)
    if (!req.installCommand) setInstallCommand(detectedPreset.installCommand)
  }, [detectedPreset, req.buildCommand, req.outputDirectory, req.installCommand])

  const currentNext = `${pathname}${search}`
  const loginHref = `/login?next=${encodeURIComponent(currentNext)}${req.via ? `&ref=${encodeURIComponent(req.via)}` : ''}`
  const signupHref = `/signup?next=${encodeURIComponent(currentNext)}${req.via ? `&ref=${encodeURIComponent(req.via)}` : ''}`
  const desktopHref = buildDesktopDeepLink(req)
  const siteHomeHref = site('/') || 'https://hanzo.ai/'

  const startSocialSignIn = (provider: 'github' | 'google') => {
    const q = new URLSearchParams({ provider, next: currentNext })
    if (req.via) q.set('ref', req.via)
    onNavigate(`/signup?${q.toString()}`)
  }

  const handlePresetChange = (id: string) => {
    setPresetId(id)
    const found = FRAMEWORK_PRESETS.find((p) => p.id === id)
    if (found) {
      setBuildCommand(found.buildCommand)
      setOutputDir(found.outputDirectory)
      setInstallCommand(found.installCommand)
    }
  }

  const addEnvRow = () => {
    setEnvVars((prev) => [...prev, { id: `env-${Date.now()}-${prev.length}`, key: '', value: '' }])
  }

  const handleDeploy = async () => {
    if (deploying) return
    const activeToken = token || bearer() || ''
    if (!signedIn || !activeToken) {
      onNavigate(loginHref)
      return
    }
    setDeploying(true)
    setDeployError('')
    const presetLabel = FRAMEWORK_PRESETS.find((p) => p.id === presetId)?.label || 'Other'
    const configuredKeys = envVars.map((e) => e.key.trim()).filter(Boolean)
    try {
      if (req.via) {
        void claimOssAttribution(apiBase, activeToken, selectedOrg, { code: req.via })
      }
      const started = await startDevCodingRun(
        apiBase,
        activeToken,
        selectedOrg,
        { ...req, action: 'deploy' },
        repoCtx,
        `Deploy project "${projectName}" (root ${rootDir}, preset ${presetLabel}) to Hanzo Cloud and return the live HTTPS URL.`,
        fetch,
        {
          projectName,
          rootDirectory: rootDir,
          preset: presetLabel,
          buildCommand,
          outputDirectory: outputDir,
          installCommand,
          envKeys: configuredKeys,
        },
      )
      params.set('run', started.sessionId)
      params.set('runOrg', selectedOrg)
      onNavigate(`${pathname}?${params}`)
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Could not start Hanzo Cloud deployment.')
    } finally {
      setDeploying(false)
    }
  }

  return (
    <YStack
      data-slot="deploy-flow-page"
      height="100dvh"
      minH={0}
      width="100%"
      bg="$background"
      overflowY="auto"
      overflowX="hidden"
    >
      <XStack
        height={60}
        px="$5"
        borderBottomWidth={1}
        borderColor="$borderColor"
        items="center"
        justify="space-between"
        shrink={0}
      >
        <Box render={<a href={siteHomeHref} aria-label={brand()} />}>
          <Text fontSize="$6" fontWeight="700" color="$ink">
            {brand().toLowerCase().split(' ')[0]}
          </Text>
        </Box>
        <Text fontSize="$3" color="$soft" fontWeight="500">
          {session ? 'Deployment' : 'New Project'}
        </Text>
        <XStack items="center" gap="$2">
          {signedIn ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => (session ? onNavigate(`/dev/run/${encodeURIComponent(session)}`) : onSwitchToDev())}
            >
              Open in Dev
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={() => onNavigate(loginHref)}>
                Login
              </Button>
              <Button size="sm" variant="primary" onClick={() => onNavigate(signupHref)}>
                Sign Up
              </Button>
            </>
          )}
        </XStack>
      </XStack>

      <YStack
        flex={1}
        width="100%"
        maxW={620}
        mx="auto"
        px="$4"
        py="$6"
        gap="$4"
      >
        {session && signedIn && token ? (
          <Deployment
            key={session}
            session={session}
            apiBase={apiBase}
            org={resultOrg}
            token={token}
            onNavigate={onNavigate}
          />
        ) : (
          <YStack
            data-slot="deploy-new-project-card"
            rounded="$4"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            p="$5"
            gap="$4"
          >
            <Text fontSize="$6" fontWeight="600" color="$ink">
              New Project
            </Text>

            <YStack
              data-slot="deploy-source-strip"
              p="$3.5"
              rounded="$3"
              borderWidth={1}
              borderColor="$borderColor"
              bg="$panel"
              gap="$1.5"
            >
              <Text fontSize="$1" color="$soft">
                {signedIn ? 'Importing from GitHub' : 'Cloning from GitHub'}
              </Text>
              <XStack flexWrap="wrap" items="center" gap="$3">
                <XStack items="center" gap="$1.5">
                  <GitHubIcon size={15} />
                  <Text fontSize="$3" fontWeight="500" color="$ink">
                    {req.repoSlug || 'Select a repository'}
                  </Text>
                </XStack>
                <XStack items="center" gap="$1">
                  <GitBranch size={13} aria-hidden />
                  <Text fontSize="$2" fontFamily="$mono" color="$soft">
                    {req.branch}
                  </Text>
                </XStack>
                {rootDir && rootDir !== './' ? (
                  <XStack items="center" gap="$1">
                    <Folder size={13} aria-hidden />
                    <Text fontSize="$2" fontFamily="$mono" color="$soft">
                      {rootDir.replace(/^\.\//, '')}
                    </Text>
                  </XStack>
                ) : null}
              </XStack>
              {loadingCtx ? (
                <XStack items="center" gap="$2" pt="$1">
                  <Spinner size={13} />
                  <Text fontSize="$2" color="$soft">
                    Inspecting repository stack &amp; build config…
                  </Text>
                </XStack>
              ) : repoCtx?.description ? (
                <Text fontSize="$2" color="$soft">
                  {repoCtx.description}
                </Text>
              ) : null}
            </YStack>

            {req.via ? (
              <XStack
                data-slot="deploy-oss-attribution"
                items="center"
                gap="$2"
                px="$3"
                py="$2.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$borderColor"
                bg="$panel"
              >
                {attributed ? <CircleCheck size={14} aria-hidden /> : <Wallet size={14} aria-hidden />}
                <Text fontSize="$2" color="$soft" flex={1}>
                  OSS contributor link active: @{req.via} earns up to {OSS_CREDIT_RATE_PCT}% on deployments &amp; AI compute.
                </Text>
              </XStack>
            ) : null}

            {!signedIn ? (
              <YStack gap="$3.5">
                <Text fontSize="$3" color="$soft">
                  Hanzo Cloud deploys AI apps and open-source repositories with zero-config TLS. Sign in to clone and deploy.
                </Text>
                <YStack borderTopWidth={1} borderColor="$borderColor" pt="$3.5" gap="$2" maxW={320} width="100%" mx="auto">
                  <Button
                    size="sm"
                    variant="primary"
                    data-slot="deploy-auth-github"
                    onClick={() => startSocialSignIn('github')}
                  >
                    <XStack items="center" gap="$2">
                      <GitHubIcon size={15} />
                      <Text color="inherit" fontWeight="600">
                        Continue with GitHub
                      </Text>
                    </XStack>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-slot="deploy-auth-google"
                    onClick={() => startSocialSignIn('google')}
                  >
                    Continue with Google
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-slot="deploy-auth-email"
                    onClick={() => onNavigate(signupHref)}
                  >
                    <XStack items="center" gap="$2">
                      <Mail size={14} aria-hidden />
                      <Text color="inherit">Continue with Email</Text>
                    </XStack>
                  </Button>
                </YStack>
                <XStack justify="center" pt="$1">
                  <Box render={<a href={desktopHref} />}>
                    <XStack items="center" gap="$1.5">
                      <Laptop size={13} aria-hidden />
                      <Text fontSize="$2" color="$soft">
                        Or deploy locally in Hanzo Desktop
                      </Text>
                    </XStack>
                  </Box>
                </XStack>
              </YStack>
            ) : (
              <YStack gap="$3.5">
                <Text fontSize="$2" color="$soft">
                  Choose where you want to create the project and give it a name.
                </Text>

                <XStack gap="$3" flexWrap="wrap">
                  <YStack flex={1} minW={200} gap="$1.5">
                    <Text fontSize="$2" color="$soft">
                      Hanzo Organization
                    </Text>
                    <XStack gap="$1.5" flexWrap="wrap" data-slot="deploy-org-select">
                      {availableOrgs.map((o) => (
                        <Button
                          key={o}
                          size="sm"
                          variant={selectedOrg === o ? 'primary' : 'outline'}
                          onClick={() => setSelectedOrg(o)}
                        >
                          {o}
                        </Button>
                      ))}
                    </XStack>
                  </YStack>

                  <YStack flex={1} minW={200} gap="$1.5">
                    <Text fontSize="$2" color="$soft">
                      Project Name
                    </Text>
                    <Input
                      size="sm"
                      value={projectName}
                      onChangeText={setProjectName}
                      placeholder="my-project"
                      data-slot="deploy-project-name"
                    />
                  </YStack>
                </XStack>

                <XStack gap="$3" flexWrap="wrap">
                  <YStack flex={1} minW={200} gap="$1.5">
                    <Text fontSize="$2" color="$soft">
                      Root Directory
                    </Text>
                    <Input
                      size="sm"
                      value={rootDir}
                      onChangeText={setRootDir}
                      placeholder="./"
                      data-slot="deploy-root-dir"
                    />
                  </YStack>

                  <YStack flex={1} minW={200} gap="$1.5">
                    <Text fontSize="$2" color="$soft">
                      Application Preset
                    </Text>
                    <XStack gap="$1.5" flexWrap="wrap" data-slot="deploy-preset-select">
                      {FRAMEWORK_PRESETS.map((p) => (
                        <Button
                          key={p.id}
                          size="sm"
                          variant={presetId === p.id ? 'primary' : 'outline'}
                          onClick={() => handlePresetChange(p.id)}
                        >
                          {p.label}
                        </Button>
                      ))}
                    </XStack>
                  </YStack>
                </XStack>

                <YStack rounded="$3" borderWidth={1} borderColor="$borderColor" overflow="hidden">
                  <Button
                    size="sm"
                    variant="ghost"
                    data-slot="deploy-build-toggle"
                    onClick={() => setBuildOpen((v) => !v)}
                  >
                    <XStack items="center" gap="$2" width="100%">
                      {buildOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                      <Text fontSize="$2" fontWeight="500" color="$ink">
                        Build and Output Settings
                      </Text>
                    </XStack>
                  </Button>
                  {buildOpen ? (
                    <YStack px="$3" pb="$3" gap="$2.5">
                      <YStack gap="$1">
                        <Text fontSize="$1" color="$soft">
                          Build Command
                        </Text>
                        <Input size="sm" value={buildCommand} onChangeText={setBuildCommand} placeholder="npm run build" />
                      </YStack>
                      <YStack gap="$1">
                        <Text fontSize="$1" color="$soft">
                          Output Directory
                        </Text>
                        <Input size="sm" value={outputDir} onChangeText={setOutputDir} placeholder="dist" />
                      </YStack>
                      <YStack gap="$1">
                        <Text fontSize="$1" color="$soft">
                          Install Command
                        </Text>
                        <Input size="sm" value={installCommand} onChangeText={setInstallCommand} placeholder="npm install" />
                      </YStack>
                    </YStack>
                  ) : null}
                </YStack>

                <YStack rounded="$3" borderWidth={1} borderColor="$borderColor" overflow="hidden">
                  <Button
                    size="sm"
                    variant="ghost"
                    data-slot="deploy-env-toggle"
                    onClick={() => setEnvOpen((v) => !v)}
                  >
                    <XStack items="center" justify="space-between" width="100%">
                      <XStack items="center" gap="$2">
                        {envOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                        <Text fontSize="$2" fontWeight="500" color="$ink">
                          Environment Variables
                        </Text>
                      </XStack>
                      {envVars.length > 0 ? (
                        <Text fontSize="$1" color="$soft">
                          {envVars.length} configured
                        </Text>
                      ) : null}
                    </XStack>
                  </Button>
                  {envOpen ? (
                    <YStack px="$3" pb="$3" gap="$2.5">
                      {req.envDescription ? (
                        <Text fontSize="$2" color="$soft">
                          {req.envDescription}
                        </Text>
                      ) : null}
                      {envVars.map((row) => (
                        <XStack key={row.id} gap="$2" items="center">
                          <Input
                            size="sm"
                            flex={1}
                            value={row.key}
                            placeholder="KEY_NAME"
                            onChangeText={(val: string) =>
                              setEnvVars((prev) => prev.map((it) => (it.id === row.id ? { ...it, key: val } : it)))
                            }
                          />
                          <Input
                            size="sm"
                            flex={1}
                            type="password"
                            value={row.value}
                            placeholder={row.required ? 'Required value' : 'Value'}
                            onChangeText={(val: string) =>
                              setEnvVars((prev) => prev.map((it) => (it.id === row.id ? { ...it, value: val } : it)))
                            }
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Remove environment variable"
                            onClick={() => setEnvVars((prev) => prev.filter((it) => it.id !== row.id))}
                          >
                            <Trash2 size={14} aria-hidden />
                          </Button>
                        </XStack>
                      ))}
                      <XStack>
                        <Button size="sm" variant="outline" onClick={addEnvRow}>
                          <XStack items="center" gap="$1.5">
                            <Plus size={13} aria-hidden />
                            <Text color="inherit">Add Variable</Text>
                          </XStack>
                        </Button>
                      </XStack>
                    </YStack>
                  ) : null}
                </YStack>

                {deployError ? (
                  <YStack px="$3" py="$2.5" rounded="$3" borderWidth={1} borderColor="$bad" bg="$panel">
                    <Text fontSize="$2" color="$bad">
                      {deployError}
                    </Text>
                  </YStack>
                ) : null}

                <Button
                  size="default"
                  variant="primary"
                  data-slot="deploy-submit-btn"
                  disabled={deploying}
                  onClick={() => void handleDeploy()}
                >
                  <XStack items="center" gap="$2">
                    {deploying ? <Spinner size={15} /> : null}
                    <Text color="inherit" fontWeight="600">
                      {deploying ? 'Starting deployment…' : 'Deploy'}
                    </Text>
                  </XStack>
                </Button>
              </YStack>
            )}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}
