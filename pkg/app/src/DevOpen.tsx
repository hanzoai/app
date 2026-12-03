'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useIam } from '@hanzo/iam/react'
import { Box, Button, Input, Spinner, Text, XStack, YStack } from '@hanzo/ui'
import {
  ArrowUpRight,
  CheckCircle2,
  Code2,
  ExternalLink,
  Laptop,
  Rocket,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { bearer, org as sessionOrg } from './lib/session'
import { site } from './where'
import {
  applyDevOpenSession,
  buildDesktopDeepLink,
  buildGuestPromptWithContext,
  claimOssAttribution,
  defaultActionPrompt,
  fetchRepoContext,
  OSS_CREDIT_RATE_PCT,
  parseDevOpen,
  recordOssBadgeClick,
  startDevCodingRun,
  targetRouteForAction,
  type DevOpenAction,
  type DevOpenRequest,
  type RepoContext,
} from './lib/dev-open-link'
import { DeployFlowView } from './DeployFlow'

export {
  ACTIVE_REPO_STORAGE_KEY,
  applyDevOpenSession,
  buildCodingRunPayload,
  buildDesktopDeepLink,
  buildGuestPromptWithContext,
  claimOssAttribution,
  detectFrameworkPreset,
  detectRepoStack,
  fetchRepoContext,
  FRAMEWORK_PRESETS,
  isDeployPath,
  isDevOpenPath,
  normalizeRepoSlug,
  OSS_CREDIT_RATE_PCT,
  OSS_REF_STORAGE_KEY,
  parseDevOpen,
  parseGitRepositoryUrl,
  readStoredOssRef,
  recordOssBadgeClick,
  startDevCodingRun,
  targetRouteForAction,
  type CodingRunStarted,
  type DeployConfigOptions,
  type DevOpenAction,
  type DevOpenRequest,
  type FrameworkPreset,
  type RepoContext,
} from './lib/dev-open-link'

const ACTION_META: Record<
  DevOpenAction,
  { title: string; cta: string; subtitle: string; placeholder: string; icon: 'ask' | 'edit' | 'deploy' | 'open' }
> = {
  ask: {
    title: 'Ask AI about this repo',
    cta: 'Launch Codebase Q&A Agent',
    subtitle: 'Clones the repository into a Hanzo sandbox so Enso reads the actual source code and answers your questions.',
    placeholder: 'Optional: ask a specific question about the codebase…',
    icon: 'ask',
  },
  edit: {
    title: 'Build & Edit in Hanzo Dev',
    cta: 'Launch Dev Coding Agent',
    subtitle: 'Clones into a live agentic workspace with code tree, terminal, test runner, and PR workflow.',
    placeholder: 'Optional: describe what to build, fix, or refactor…',
    icon: 'edit',
  },
  deploy: {
    title: 'Deploy OSS to Hanzo Cloud',
    cta: 'Launch Cloud Deploy Agent',
    subtitle: 'Detects hanzo.yml, Dockerfile, or runtime config, verifies the build, and deploys with zero-config TLS.',
    placeholder: 'Optional: target domain, env notes, or deploy instructions…',
    icon: 'deploy',
  },
  open: {
    title: 'Open in Hanzo Dev',
    cta: 'Launch Repo Agent in /dev',
    subtitle: 'Loads the repository into a live sandbox so the agent can explain the code, build features, or deploy it.',
    placeholder: 'Optional: tell the agent what to focus on first…',
    icon: 'open',
  },
}

export function DevOpenRoute({
  pathname,
  search,
  apiBase,
  onNavigate,
}: {
  pathname: string
  search: string
  apiBase: string
  onNavigate: (to: string) => void
}) {
  const { isAuthenticated, isLoading, accessToken } = useIam()
  const initial = useMemo(() => parseDevOpen(pathname, search), [pathname, search])
  const [action, setAction] = useState<DevOpenAction>(initial?.action ?? 'open')
  const [customTask, setCustomTask] = useState('')
  const [repoCtx, setRepoCtx] = useState<RepoContext | null>(null)
  const [loadingCtx, setLoadingCtx] = useState(Boolean(initial?.repoSlug))
  const [launching, setLaunching] = useState(false)
  const [launchStatus, setLaunchStatus] = useState('')
  const [launchError, setLaunchError] = useState('')
  const [attributed, setAttributed] = useState(false)
  const autoStartedRef = useRef(false)

  const req = useMemo<DevOpenRequest>(() => {
    if (!initial) {
      return {
        repoSlug: '',
        repoUrl: '',
        branch: 'main',
        action,
        via: null,
        prompt: defaultActionPrompt(action, '', 'main'),
      }
    }
    return {
      ...initial,
      action,
      prompt:
        action === initial.action
          ? initial.prompt
          : defaultActionPrompt(action, initial.repoSlug, initial.branch),
    }
  }, [initial, action])

  const token = accessToken || bearer() || ''
  const signedIn = isAuthenticated || Boolean(token)

  useEffect(() => {
    let live = true
    if (!req.repoSlug) {
      setRepoCtx(null)
      setLoadingCtx(false)
      return
    }
    setLoadingCtx(true)
    void fetchRepoContext(req.repoSlug, req.branch).then((ctx) => {
      if (!live) return
      setRepoCtx(ctx)
      setLoadingCtx(false)
    })
    return () => {
      live = false
    }
  }, [req.repoSlug, req.branch])

  useEffect(() => {
    applyDevOpenSession(req)
    void recordOssBadgeClick(apiBase, req)
  }, [req, apiBase])

  useEffect(() => {
    if (!signedIn || !token || !req.via) return
    let live = true
    void claimOssAttribution(apiBase, token, sessionOrg(), { code: req.via }).then((res) => {
      if (live && res.attributed) setAttributed(true)
    })
    return () => {
      live = false
    }
  }, [signedIn, token, req.via, apiBase])

  const launchAgent = useCallback(
    async (nextAction: DevOpenAction = req.action, taskOverride?: string) => {
      const nextReq: DevOpenRequest = {
        ...req,
        action: nextAction,
        prompt: defaultActionPrompt(nextAction, req.repoSlug, req.branch),
      }
      const taskText = taskOverride !== undefined ? taskOverride : customTask
      const enrichedGuestPrompt = buildGuestPromptWithContext(nextReq, repoCtx, taskText)
      applyDevOpenSession(nextReq, { promptOverride: enrichedGuestPrompt })

      if (!signedIn || !token) {
        onNavigate(targetRouteForAction(nextAction))
        return
      }

      setLaunching(true)
      setLaunchError('')
      setLaunchStatus(
        nextReq.repoSlug
          ? `Cloning ${nextReq.repoSlug}@${nextReq.branch} & starting Hanzo Dev agent…`
          : 'Starting Hanzo Dev agent…',
      )
      try {
        if (nextReq.via) {
          void claimOssAttribution(apiBase, token, sessionOrg(), { code: nextReq.via })
        }
        const started = await startDevCodingRun(
          apiBase,
          token,
          sessionOrg(),
          nextReq,
          repoCtx,
          taskText,
        )
        onNavigate(`/dev/run/${encodeURIComponent(started.sessionId)}`)
      } catch (err) {
        setLaunching(false)
        setLaunchStatus('')
        setLaunchError(
          err instanceof Error ? err.message : 'Could not start coding run. You can still open Dev directly.',
        )
      }
    },
    [req, customTask, repoCtx, signedIn, token, apiBase, onNavigate],
  )

  useEffect(() => {
    if (isLoading || !signedIn || !token || loadingCtx || autoStartedRef.current) return
    if (req.action === 'deploy') return
    if (new URLSearchParams(search).get('manual') === '1') return
    autoStartedRef.current = true
    void launchAgent(req.action)
  }, [isLoading, signedIn, token, loadingCtx, search, launchAgent, req.action])

  if (req.action === 'deploy') {
    return (
      <DeployFlowView
        req={req}
        repoCtx={repoCtx}
        loadingCtx={loadingCtx}
        signedIn={signedIn}
        token={token}
        attributed={attributed}
        apiBase={apiBase}
        pathname={pathname}
        search={search}
        onNavigate={onNavigate}
        onSwitchToDev={() => setAction('edit')}
      />
    )
  }

  const meta = ACTION_META[req.action]
  const desktopHref = buildDesktopDeepLink(req)
  const currentNext = `${pathname}${search}`
  const signInHref = `/signup?next=${encodeURIComponent(currentNext)}${
    req.via ? `&ref=${encodeURIComponent(req.via)}` : ''
  }`
  const badgeHref = site('/badge') || 'https://hanzo.ai/badge'

  return (
    <YStack
      flex={1}
      minH="100dvh"
      bg="$background"
      items="center"
      justify="center"
      p="$5"
      data-slot="dev-open-launcher"
    >
      <YStack
        width="100%"
        maxW={560}
        p="$6"
        rounded="$5"
        borderWidth={1}
        borderColor="$borderColor"
        bg="$panel"
        gap="$4"
      >
        <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
          <XStack items="center" gap="$2">
            {meta.icon === 'ask' ? (
              <Sparkles size={18} aria-hidden />
            ) : meta.icon === 'deploy' ? (
              <Rocket size={18} aria-hidden />
            ) : (
              <Code2 size={18} aria-hidden />
            )}
            <Text fontSize="$5" fontWeight="600" color="$ink">
              {meta.title}
            </Text>
          </XStack>
          {req.repoSlug ? (
            <Box render={<a href={req.repoUrl} target="_blank" rel="noopener noreferrer" />}>
              <XStack
                items="center"
                gap="$1.5"
                px="$2.5"
                py="$1"
                rounded={999}
                borderWidth={1}
                borderColor="$borderColor"
                bg="$panel"
              >
                <Text fontSize="$2" fontFamily="$mono" color="$ink">
                  {req.repoSlug}
                </Text>
                <Text fontSize="$2" fontFamily="$mono" color="$soft">
                  @{req.branch}
                </Text>
                <ExternalLink size={11} aria-hidden />
              </XStack>
            </Box>
          ) : null}
        </XStack>

        <Text fontSize="$3" color="$soft">
          {meta.subtitle}
        </Text>

        {req.repoSlug ? (
          <YStack
            px="$3"
            py="$2.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            gap="$1.5"
            data-slot="dev-open-context"
          >
            {loadingCtx ? (
              <XStack items="center" gap="$2">
                <Spinner size={15} />
                <Text fontSize="$2" color="$soft">
                  Loading repository tree &amp; README context from GitHub…
                </Text>
              </XStack>
            ) : repoCtx ? (
              <>
                {repoCtx.description ? (
                  <Text fontSize="$2" color="$ink" numberOfLines={2}>
                    {repoCtx.description}
                  </Text>
                ) : null}
                <XStack gap="$2" flexWrap="wrap" items="center">
                  {repoCtx.detectedStack.map((tag) => (
                    <Text
                      key={tag}
                      fontSize="$1"
                      fontFamily="$mono"
                      color="$ink"
                      px="$2"
                      py="$0.5"
                      rounded="$2"
                      bg="$hover"
                    >
                      {tag}
                    </Text>
                  ))}
                  {repoCtx.files.length > 0 ? (
                    <Text fontSize="$1" color="$soft" fontFamily="$mono">
                      {repoCtx.files.length} root entries indexed
                    </Text>
                  ) : null}
                </XStack>
              </>
            ) : (
              <Text fontSize="$2" color="$soft">
                Ready to clone {req.repoSlug} ({req.branch}) directly into Hanzo Dev.
              </Text>
            )}
          </YStack>
        ) : null}

        <XStack gap="$2" flexWrap="wrap">
          {(
            [
              ['ask', '1. Ask AI'],
              ['edit', '2. Build & Edit'],
              ['deploy', '3. Deploy OSS'],
            ] as const
          ).map(([id, label]) => {
            const on = req.action === id || (req.action === 'open' && id === 'edit')
            return (
              <Button
                key={id}
                size="sm"
                variant={on ? 'primary' : 'outline'}
                disabled={launching}
                onClick={() => setAction(id)}
              >
                {label}
              </Button>
            )
          })}
        </XStack>

        <Input
          size="sm"
          value={customTask}
          onChangeText={setCustomTask}
          placeholder={meta.placeholder}
          disabled={launching}
          data-slot="dev-open-task-input"
        />

        {req.via ? (
          <XStack
            px="$3"
            py="$2"
            rounded="$3"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            items="center"
            gap="$2"
            data-slot="dev-open-attribution"
          >
            {attributed ? <CheckCircle2 size={14} aria-hidden /> : <Wallet size={14} aria-hidden />}
            <Text fontSize="$2" color="$soft" flex={1}>
              OSS contributor link active: @{req.via} earns up to {OSS_CREDIT_RATE_PCT}% on AI compute &amp; deployments from this session.
            </Text>
          </XStack>
        ) : null}

        {launching ? (
          <XStack
            px="$3"
            py="$2.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$panel"
            items="center"
            gap="$2.5"
            data-slot="dev-open-launching"
          >
            <Spinner size={15} />
            <Text fontSize="$2" color="$ink" flex={1}>
              {launchStatus}
            </Text>
          </XStack>
        ) : null}

        {launchError ? (
          <YStack
            px="$3"
            py="$2.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$bad"
            bg="$panel"
            gap="$2"
          >
            <Text fontSize="$2" color="$bad">
              {launchError}
            </Text>
            <XStack gap="$2" flexWrap="wrap">
              <Button size="sm" onClick={() => void launchAgent(req.action)}>
                Retry agent launch
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onNavigate(targetRouteForAction(req.action))}
              >
                Open Dev workspace
              </Button>
            </XStack>
          </YStack>
        ) : null}

        <YStack gap="$2" pt="$1">
          {signedIn ? (
            <Button variant="primary" disabled={launching} onClick={() => void launchAgent(req.action)}>
              <XStack items="center" gap="$2">
                <Text fontWeight="600" color="inherit">
                  {launching ? 'Starting live agent…' : meta.cta}
                </Text>
                <ArrowUpRight size={15} aria-hidden />
              </XStack>
            </Button>
          ) : (
            <>
              <Button variant="primary" onClick={() => onNavigate(signInHref)}>
                <XStack items="center" gap="$2">
                  <Text fontWeight="600" color="inherit">
                    Sign in &amp; {meta.cta}
                  </Text>
                  <ArrowUpRight size={15} aria-hidden />
                </XStack>
              </Button>
              <Button variant="outline" onClick={() => void launchAgent('ask')}>
                <XStack items="center" gap="$2">
                  <Sparkles size={14} aria-hidden />
                  <Text color="inherit">Ask AI with repo context (no sign-in)</Text>
                </XStack>
              </Button>
            </>
          )}

          <Box render={<a href={desktopHref} />}>
            <XStack
              items="center"
              justify="center"
              gap="$2"
              height={38}
              rounded="$3"
              borderWidth={1}
              borderColor="$borderColor"
            >
              <Laptop size={14} aria-hidden />
              <Text fontSize="$2" fontWeight="500" color="$ink">
                Open in Hanzo Desktop
              </Text>
            </XStack>
          </Box>
        </YStack>

        <XStack
          justify="space-between"
          items="center"
          pt="$2"
          borderTopWidth={1}
          borderColor="$borderColor"
          flexWrap="wrap"
          gap="$2"
        >
          <Text fontSize="$1" color="$soft">
            Share your OSS &amp; earn {OSS_CREDIT_RATE_PCT}% on AI compute &amp; deploys
          </Text>
          <XStack gap="$3" items="center">
            <Button size="sm" variant="ghost" onClick={() => onNavigate('/settings/referrals')}>
              Connect Payout Wallet
            </Button>
            <Box render={<a href={badgeHref} target="_blank" rel="noopener noreferrer" />}>
              <Text fontSize="$2" color="$soft" textDecorationLine="underline">
                Get badges
              </Text>
            </Box>
          </XStack>
        </XStack>
      </YStack>
    </YStack>
  )
}
