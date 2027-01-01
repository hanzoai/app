'use client'

/**
 * Hanzo Cyber — Native TypeScript `@hanzo/gui` autonomous cyber operations console.
 *
 * Backed entirely by Hanzo Cloud (`/v1/security/cyber/*`) and secured by Hanzo IAM (`hanzo.ai`)
 * plus the `beta.cyber` alpha flag (auto-enabled for Hanzo orgs and SuperAdmins).
 * Zero Python control backend; zero iframes; strictly monochrome `@hanzo/gui` + `@hanzo/ui`.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Input, XStack, YStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import {
  AlertTriangle,
  GitFork,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react'
import { useBetas } from '../Betas'
import { ORG, org as currentOrg } from '../lib/session'
import { CyberApiError, cyberApi } from './api'
import { CyberChat } from './CyberChat'
import { CyberGraph } from './CyberGraph'
import { MetricCard, Pill } from './CyberPrimitives'
import {
  CyberApprovalsView,
  CyberAttackView,
  CyberCoaView,
  CyberFindingsView,
  CyberHardeningView,
  CyberTrafficView,
} from './CyberViews'
import {
  CYBER_TABS,
  CYBER_TAB_LABELS,
  cyberPath,
  parseCyberTab,
  severityOrder,
  type CyberApproval,
  type CyberAttackMatrix,
  type CyberCoaItem,
  type CyberDashboard,
  type CyberEngagement,
  type CyberFinding,
  type CyberGraphNode,
  type CyberHardening,
  type CyberInterceptRule,
  type CyberNodeKind,
  type CyberRuleAction,
  type CyberSandbox,
  type CyberSeverity,
  type CyberTab,
  type CyberTask,
  type CyberTaskGraph,
  type CyberTrafficRecord,
} from './types'

const CYBER_EXPERT_PROMPTS: ReadonlyArray<{ readonly label: string; readonly detail: string; readonly prompt: string }> = [
  {
    label: 'Red-team threat model',
    detail: 'STRIDE + MITRE ATT&CK kill-chain mapping',
    prompt:
      'Act as a principal offensive security researcher. Build a STRIDE + MITRE ATT&CK threat model for this architecture, rank the top 5 exploitable attack paths, and propose verifiable mitigations.',
  },
  {
    label: 'CVE & exploit triage',
    detail: 'Root-cause, reachability & patch diffing',
    prompt:
      'Act as a vulnerability researcher. Analyze this CVE or advisory for real-world reachability, exploitation prerequisites, detection signatures, and minimal patch verification steps.',
  },
  {
    label: 'Zero-trust IAM audit',
    detail: 'Privilege escalation & lateral movement',
    prompt:
      'Act as a cloud security architect. Audit these IAM roles, tokens, and network policies for privilege escalation chains, confused-deputy flaws, and lateral-movement exposure.',
  },
  {
    label: 'Incident forensics & IOCs',
    detail: 'Timeline reconstruction & containment',
    prompt:
      'Act as a DFIR lead. Guide me through reconstructing an incident timeline, extracting high-signal IOCs/YARA rules, and executing a zero-evidence-loss containment playbook.',
  },
]

export function CyberPane({
  path = '/cyber',
  onNavigate,
}: {
  path?: string
  onNavigate?: (to: string) => void
}) {
  const { open: betaOpen } = useBetas()
  const activeTab = useMemo<CyberTab>(
    () => parseCyberTab(path, typeof window !== 'undefined' ? window.location.search : ''),
    [path],
  )
  const alphaAllowed = betaOpen('cyber')

  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)

  const [dashboard, setDashboard] = useState<CyberDashboard | null>(null)
  const [engagements, setEngagements] = useState<CyberEngagement[]>([])
  const [selectedEngId, setSelectedEngId] = useState<string>('')
  const [tasks, setTasks] = useState<CyberTask[]>([])
  const [selectedTaskId, setSelectedTaskId] = useState<string>('')
  const [graph, setGraph] = useState<CyberTaskGraph | null>(null)
  const [selectedNode, setSelectedNode] = useState<CyberGraphNode | null>(null)

  const [findings, setFindings] = useState<CyberFinding[]>([])
  const [severityFilter, setSeverityFilter] = useState<string>('')
  const [selectedFindingId, setSelectedFindingId] = useState<string>('')

  const [traffic, setTraffic] = useState<CyberTrafficRecord[]>([])
  const [selectedTrafficId, setSelectedTrafficId] = useState<string>('')

  const [approvals, setApprovals] = useState<CyberApproval[]>([])
  const [rules, setRules] = useState<CyberInterceptRule[]>([])
  const [attack, setAttack] = useState<CyberAttackMatrix | null>(null)
  const [coa, setCoa] = useState<CyberCoaItem[]>([])
  const [hardening, setHardening] = useState<CyberHardening | null>(null)

  const [showNewEng, setShowNewEng] = useState(false)
  const [newEngName, setNewEngName] = useState('')
  const [newEngTarget, setNewEngTarget] = useState('')
  const [newEngScope, setNewEngScope] = useState('')

  const [newNodeKind, setNewNodeKind] = useState<CyberNodeKind>('hint')
  const [newNodeLabel, setNewNodeLabel] = useState('')
  const [newNodeDetail, setNewNodeDetail] = useState('')

  const [newRuleName, setNewRuleName] = useState('')
  const [newRuleHost, setNewRuleHost] = useState('*.example.test')
  const [newRulePath, setNewRulePath] = useState('/*')
  const [newRuleAction, setNewRuleAction] = useState<CyberRuleAction>('require_approval')

  const [showNewFinding, setShowNewFinding] = useState(false)
  const [newFindingTitle, setNewFindingTitle] = useState('')
  const [newFindingSeverity, setNewFindingSeverity] = useState<CyberSeverity>('high')
  const [newFindingTarget, setNewFindingTarget] = useState('')
  const [newFindingQuote, setNewFindingQuote] = useState('')

  const refresh = useCallback(
    async (engOverride?: string) => {
      if (!alphaAllowed) return
      setLoading(true)
      setError(null)
      setForbidden(false)
      try {
        const engList = await cyberApi.listEngagements()
        setEngagements(engList)
        const activeEng =
          engOverride !== undefined
            ? engOverride
            : selectedEngId && engList.some((e) => e.id === selectedEngId)
              ? selectedEngId
              : engList[0]?.id ?? ''
        if (activeEng !== selectedEngId) {
          setSelectedEngId(activeEng)
        }
        const [dash, tsks, fnds, trfs, aprs, rls, atk, coaList, hard] = await Promise.all([
          cyberApi.dashboard(activeEng || undefined),
          cyberApi.listTasks(activeEng || undefined),
          cyberApi.listFindings({ engagementId: activeEng || undefined }),
          cyberApi.listTraffic({ engagementId: activeEng || undefined }),
          cyberApi.listApprovals({ engagementId: activeEng || undefined }),
          cyberApi.listRules(activeEng || undefined),
          cyberApi.attackMatrix(activeEng || undefined),
          cyberApi.courseOfAction(activeEng || undefined),
          cyberApi.hardening(activeEng || undefined),
        ])
        setDashboard(dash)
        setTasks(tsks)
        setFindings(fnds)
        setTraffic(trfs)
        setApprovals(aprs)
        setRules(rls)
        setAttack(atk)
        setCoa(coaList)
        setHardening(hard)

        const tId = selectedTaskId && tsks.some((t) => t.id === selectedTaskId) ? selectedTaskId : tsks[0]?.id ?? ''
        setSelectedTaskId(tId)
        if (tId) {
          const g = await cyberApi.getTaskGraph(tId)
          setGraph(g)
          setSelectedNode((prev) => (prev && g.nodes.some((n) => n.id === prev.id) ? prev : g.nodes[0] ?? null))
        } else {
          setGraph(null)
          setSelectedNode(null)
        }
        if (fnds.length > 0 && !fnds.some((f) => f.id === selectedFindingId)) {
          setSelectedFindingId(fnds[0]!.id)
        }
        if (trfs.length > 0 && !trfs.some((tr) => tr.id === selectedTrafficId)) {
          setSelectedTrafficId(trfs[0]!.id)
        }
      } catch (err) {
        if (err instanceof CyberApiError && (err.status === 401 || err.status === 403)) {
          setForbidden(true)
          setError(err.message)
        } else {
          setError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        setLoading(false)
      }
    },
    [alphaAllowed, selectedEngId, selectedTaskId, selectedFindingId, selectedTrafficId],
  )

  useEffect(() => {
    void refresh()
  }, [alphaAllowed]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onNew = () => setShowNewEng(true)
    const onOrgChange = () => void refresh('')
    window.addEventListener('hanzo:cyber-new-engagement', onNew)
    window.addEventListener(ORG, onOrgChange)
    return () => {
      window.removeEventListener('hanzo:cyber-new-engagement', onNew)
      window.removeEventListener(ORG, onOrgChange)
    }
  }, [refresh])

  const switchEngagement = async (engId: string) => {
    setSelectedEngId(engId)
    await refresh(engId)
  }

  const selectTask = async (taskId: string) => {
    setSelectedTaskId(taskId)
    try {
      const g = await cyberApi.getTaskGraph(taskId)
      setGraph(g)
      setSelectedNode(g.nodes[0] ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCreateEngagement = async () => {
    if (!newEngName.trim() || !newEngTarget.trim()) return
    setBusy('create-eng')
    setError(null)
    try {
      const scope = newEngScope
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      const created = await cyberApi.createEngagement({
        name: newEngName.trim(),
        target: newEngTarget.trim(),
        scope: scope.length > 0 ? scope : [newEngTarget.trim()],
      })
      setNewEngName('')
      setNewEngTarget('')
      setNewEngScope('')
      setShowNewEng(false)
      await refresh(created.id)
      onNavigate?.(cyberPath('chat'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleSandboxUpdated = (sandbox: CyberSandbox) => {
    setEngagements((prev) =>
      prev.map((eng) =>
        eng.id === sandbox.engagementId
          ? {
              ...eng,
              sandboxId: sandbox.sandboxId,
              sandboxStatus: sandbox.status,
              sandboxImage: sandbox.image,
            }
          : eng,
      ),
    )
  }

  const handleAddNode = async () => {
    if (!selectedTaskId || !newNodeLabel.trim()) return
    setBusy('add-node')
    setError(null)
    try {
      await cyberApi.addGraphNode(selectedTaskId, {
        kind: newNodeKind,
        label: newNodeLabel.trim(),
        detail: newNodeDetail.trim(),
        parentId: selectedNode?.id,
      })
      setNewNodeLabel('')
      setNewNodeDetail('')
      await selectTask(selectedTaskId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleCreateFinding = async () => {
    if (!selectedEngId || !newFindingTitle.trim()) return
    setBusy('create-finding')
    setError(null)
    try {
      const created = await cyberApi.createFinding({
        engagementId: selectedEngId,
        taskId: selectedTaskId || undefined,
        title: newFindingTitle.trim(),
        severity: newFindingSeverity,
        target: newFindingTarget.trim() || engagements.find((e) => e.id === selectedEngId)?.target || '',
        evidenceQuote: newFindingQuote.trim() || undefined,
        trafficId: traffic[0]?.id,
      })
      setNewFindingTitle('')
      setNewFindingTarget('')
      setNewFindingQuote('')
      setShowNewFinding(false)
      setSelectedFindingId(created.id)
      await refresh(selectedEngId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleVerifyFinding = async (finding: CyberFinding) => {
    setBusy(`verify-${finding.id}`)
    setError(null)
    try {
      await cyberApi.verifyFinding(finding.id)
      await refresh(selectedEngId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleDecideApproval = async (id: string, decision: 'approved' | 'denied' | 'always_allow') => {
    setBusy(`decide-${id}`)
    setError(null)
    try {
      await cyberApi.decideApproval(id, decision)
      await refresh(selectedEngId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleCreateRule = async () => {
    if (!newRuleName.trim()) return
    setBusy('create-rule')
    setError(null)
    try {
      await cyberApi.createRule({
        engagementId: selectedEngId || undefined,
        name: newRuleName.trim(),
        matchHost: newRuleHost.trim() || '*',
        matchPath: newRulePath.trim() || '/*',
        action: newRuleAction,
      })
      setNewRuleName('')
      await refresh(selectedEngId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const handleDeleteRule = async (id: string) => {
    setBusy(`del-rule-${id}`)
    setError(null)
    try {
      await cyberApi.deleteRule(id)
      await refresh(selectedEngId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const filteredFindings = useMemo(() => {
    const list = severityFilter ? findings.filter((f) => f.severity === severityFilter) : findings
    return [...list].sort((a, b) => severityOrder(b.severity) - severityOrder(a.severity))
  }, [findings, severityFilter])

  const selectedFinding = useMemo(
    () => filteredFindings.find((f) => f.id === selectedFindingId) ?? filteredFindings[0] ?? null,
    [filteredFindings, selectedFindingId],
  )

  const boundTraffic = useMemo(
    () => (selectedFinding?.trafficId ? traffic.find((t) => t.id === selectedFinding.trafficId) ?? null : null),
    [selectedFinding, traffic],
  )

  const selectedTraffic = useMemo(
    () => traffic.find((t) => t.id === selectedTrafficId) ?? traffic[0] ?? null,
    [traffic, selectedTrafficId],
  )

  const goTab = (tab: CyberTab) => {
    if (onNavigate) onNavigate(cyberPath(tab))
  }

  if (!alphaAllowed || forbidden) {
    return (
      <YStack
        data-slot="cyber-alpha-gate"
        flex={1}
        height="100%"
        items="center"
        justify="center"
        p="$6"
        gap="$4"
        bg="$background"
      >
        <XStack items="center" gap="$2">
          <Shield size={22} aria-hidden />
          <Text fontSize="$6" fontWeight="600" color="$ink">
            Hanzo Cyber
          </Text>
          <Pill label="ALPHA" strong />
        </XStack>
        <Text fontSize="$3" color="$soft" maxW={460} text="center">
          Hanzo Cyber is currently in private alpha for authorized organizations and security evaluators
          (`beta.cyber`). Sign in with an authorized organization account or request alpha access via your
          administrator.
        </Text>
        <XStack gap="$2">
          <Button size="sm" variant="outline" onClick={() => onNavigate?.('/beta')}>
            View Betas &amp; Access
          </Button>
          <Button size="sm" onClick={() => onNavigate?.('/chat')}>
            Back to Workspace
          </Button>
        </XStack>
      </YStack>
    )
  }

  const activeEngagement = engagements.find((e) => e.id === selectedEngId) ?? null
  const activeOrg = dashboard?.org?.trim() || currentOrg()?.trim() || null

  return (
    <YStack data-slot="cyber-pane" flex={1} minH={0} height="100%" bg="$background">
      {/* Header Bar */}
      <XStack
        data-slot="cyber-header"
        items="center"
        justify="space-between"
        px="$4"
        py="$3"
        borderBottomWidth={1}
        borderColor="$edge"
        gap="$3"
        flexWrap="wrap"
      >
        <XStack items="center" gap="$2.5" flexWrap="wrap">
          <Shield size={18} aria-hidden />
          <Text fontSize="$4" fontWeight="600" color="$ink">
            Hanzo Cyber
          </Text>
          <Pill label="ALPHA" strong />
          {activeOrg ? <Pill label={`ORG: ${activeOrg}`} /> : null}
          {activeEngagement ? <Pill label={activeEngagement.name} /> : null}
        </XStack>

        <XStack items="center" gap="$2" flexWrap="wrap">
          {engagements.length > 1 ? (
            <XStack items="center" gap="$1" flexWrap="wrap">
              {engagements.map((eng) => (
                <Button
                  key={eng.id}
                  size="sm"
                  variant={eng.id === selectedEngId ? 'default' : 'outline'}
                  onClick={() => void switchEngagement(eng.id)}
                >
                  {eng.name}
                </Button>
              ))}
            </XStack>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setShowNewEng((v) => !v)}>
            <Plus size={14} aria-hidden />
            New Engagement
          </Button>
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>
            <RefreshCw size={14} aria-hidden />
          </Button>
        </XStack>
      </XStack>

      {/* Sub-navigation Strip */}
      <XStack
        data-slot="cyber-tabs"
        px="$4"
        py="$2"
        gap="$1.5"
        borderBottomWidth={1}
        borderColor="$edge"
        overflowX="auto"
        shrink={0}
      >
        {CYBER_TABS.map((tab) => {
          const active = tab === activeTab
          const badge =
            tab === 'findings' && dashboard?.findingsTotal
              ? ` (${dashboard.findingsTotal})`
              : tab === 'approvals' && dashboard?.pendingApprovals
                ? ` (${dashboard.pendingApprovals})`
                : ''
          return (
            <XStack
              key={tab}
              render="button"
              data-slot={`cyber-tab-${tab}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => goTab(tab)}
              px="$2.5"
              py="$1.5"
              rounded="$2"
              bg={active ? '$raised' : 'transparent'}
              hoverStyle={{ bg: active ? '$raised' : '$hover' }}
              cursor="pointer"
              shrink={0}
            >
              <Text fontSize="$2" fontWeight={active ? '600' : '500'} color={active ? '$ink' : '$soft'}>
                {CYBER_TAB_LABELS[tab]}
                {badge}
              </Text>
            </XStack>
          )
        })}
      </XStack>

      {/* Main Scroll Area */}
      <YStack flex={1} minH={0} overflowY="auto" p="$4" gap="$4">
        {error ? (
          <XStack p="$3" rounded="$3" borderWidth={1} borderColor="$edge" bg="$raised" justify="space-between" items="center">
            <Text fontSize="$2" color="$ink" fontFamily="$mono">
              {error}
            </Text>
            <Button size="sm" variant="ghost" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </XStack>
        ) : null}

        {showNewEng ? (
          <YStack p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2.5">
            <Text fontSize="$3" fontWeight="600" color="$ink">
              Create Authorized Engagement
            </Text>
            <XStack gap="$2" flexWrap="wrap">
              <Input
                flex={1}
                minW={200}
                placeholder="Engagement name (e.g. Production API Review)"
                value={newEngName}
                onChangeText={setNewEngName}
              />
              <Input
                flex={1}
                minW={200}
                placeholder="Primary target host (e.g. api.example.com)"
                value={newEngTarget}
                onChangeText={setNewEngTarget}
              />
              <Input
                flex={1}
                minW={220}
                placeholder="Authorized scope hosts (comma-separated)"
                value={newEngScope}
                onChangeText={setNewEngScope}
              />
            </XStack>
            <XStack gap="$2">
              <Button size="sm" disabled={busy === 'create-eng'} onClick={() => void handleCreateEngagement()}>
                Create Engagement
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowNewEng(false)}>
                Cancel
              </Button>
            </XStack>
          </YStack>
        ) : null}

        {activeTab === 'overview' ? (
          <YStack data-slot="cyber-expert-prompts" gap="$2">
            <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
              <XStack items="center" gap="$1.5">
                <ShieldCheck size={14} aria-hidden />
                <Text fontSize="$2" fontWeight="600" color="$ink">
                  Cyber Security Research &amp; Ops Prompts
                </Text>
              </XStack>
              <Text fontSize="$1" color="$soft">
                Launch an expert security investigation directly in Hanzo
              </Text>
            </XStack>
            <XStack gap="$2" flexWrap="wrap">
              {CYBER_EXPERT_PROMPTS.map((item) => (
                <YStack
                  key={item.label}
                  render={<button type="button" />}
                  onClick={() => onNavigate?.(`/chat?q=${encodeURIComponent(item.prompt)}`)}
                  flex={1}
                  minW={190}
                  p="$2.5"
                  rounded="$3"
                  borderWidth={1}
                  borderColor="$edge"
                  bg="var(--card)"
                  gap="$0.5"
                  items="flex-start"
                  cursor="pointer"
                  hoverStyle={{ bg: '$hover', borderColor: 'var(--border-strong)' }}
                  $platform-web={{ textAlign: 'left' }}
                >
                  <Text fontSize="$2" fontWeight="600" color="$ink">
                    {item.label}
                  </Text>
                  <Text fontSize="$1" color="$soft" numberOfLines={1}>
                    {item.detail}
                  </Text>
                </YStack>
              ))}
            </XStack>
          </YStack>
        ) : null}

        {!loading && engagements.length === 0 ? (
          <YStack p="$6" rounded="$4" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$3" items="flex-start">
            <XStack items="center" gap="$2">
              <ShieldCheck size={18} aria-hidden />
              <Text fontSize="$4" fontWeight="600" color="$ink">
                No cyber engagements yet in this organization
              </Text>
            </XStack>
            <Text fontSize="$3" color="$soft" maxW={640}>
              Create an authorized engagement with explicit Rules of Engagement scope to launch an isolated
              operator sandbox, run recon commands, verify findings with verbatim HTTP proof, and review
              risk-gated action approvals.
            </Text>
            <XStack gap="$2">
              <Button size="sm" onClick={() => setShowNewEng(true)}>
                <Plus size={14} aria-hidden />
                New Engagement
              </Button>
            </XStack>
          </YStack>
        ) : null}

        {activeTab === 'overview' && engagements.length > 0 ? (
          <YStack gap="$4">
            <XStack gap="$3" flexWrap="wrap">
              <MetricCard label="Engagements" value={dashboard?.engagements ?? engagements.length} sub={activeEngagement?.mode ?? 'enclave'} />
              <MetricCard
                label="Findings"
                value={dashboard?.findingsTotal ?? findings.length}
                sub={`${dashboard?.critical ?? 0} crit · ${dashboard?.high ?? 0} high · ${dashboard?.medium ?? 0} med`}
              />
              <MetricCard
                label="Verbatim Verified"
                value={`${dashboard?.verificationRate ?? 0}%`}
                sub={`${dashboard?.findingsVerified ?? 0}/${dashboard?.findingsTotal ?? 0} bound to HTTP proof`}
              />
              <MetricCard
                label="Pending Approvals"
                value={dashboard?.pendingApprovals ?? 0}
                sub={`${dashboard?.rulesCount ?? rules.length} scope rules active`}
              />
              <MetricCard label="Captured Traffic" value={dashboard?.trafficCount ?? traffic.length} sub="HTTP proof corpus" />
            </XStack>

            {activeEngagement ? (
              <XStack
                p="$3.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                bg="var(--card)"
                justify="space-between"
                items="center"
                flexWrap="wrap"
                gap="$2"
              >
                <YStack gap="$0.5">
                  <Text fontSize="$3" fontWeight="600" color="$ink">
                    Operator Chat &amp; Sandbox — {activeEngagement.name}
                  </Text>
                  <Text fontSize="$2" fontFamily="$mono" color="$soft">
                    Target: {activeEngagement.target} · Sandbox: {(activeEngagement.sandboxStatus || 'ready').toUpperCase()}
                  </Text>
                </YStack>
                <Button size="sm" onClick={() => goTab('chat')}>
                  <Terminal size={14} aria-hidden />
                  Open Chat / Sandbox
                </Button>
              </XStack>
            ) : null}

            <XStack gap="$4" flexWrap="wrap" items="flex-start">
              <YStack flex={1} minW={300} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2.5">
                <XStack justify="space-between" items="center">
                  <XStack items="center" gap="$2">
                    <AlertTriangle size={15} aria-hidden />
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Priority Findings
                    </Text>
                  </XStack>
                  <Button size="sm" variant="ghost" onClick={() => goTab('findings')}>
                    All findings
                  </Button>
                </XStack>
                {filteredFindings.slice(0, 5).map((f) => (
                  <XStack
                    key={f.id}
                    render="button"
                    onClick={() => {
                      setSelectedFindingId(f.id)
                      goTab('findings')
                    }}
                    p="$2.5"
                    rounded="$2"
                    borderWidth={1}
                    borderColor="$edge"
                    bg="$background"
                    hoverStyle={{ bg: '$hover' }}
                    justify="space-between"
                    items="center"
                    gap="$2"
                    cursor="pointer"
                  >
                    <YStack flex={1} minW={0} gap="$0.5">
                      <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                        {f.title}
                      </Text>
                      <Text fontSize="$1" fontFamily="$mono" color="$soft" numberOfLines={1}>
                        {f.target} · {f.mitreTechnique || f.cwe || f.category}
                      </Text>
                    </YStack>
                    <XStack gap="$1.5" items="center" shrink={0}>
                      <Pill label={f.severity.toUpperCase()} strong={f.severity === 'critical'} />
                      <Pill label={f.verified ? 'VERIFIED' : 'UNVERIFIED'} strong={f.verified} />
                    </XStack>
                  </XStack>
                ))}
              </YStack>

              <YStack flex={1} minW={300} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2.5">
                <XStack justify="space-between" items="center">
                  <XStack items="center" gap="$2">
                    <ShieldAlert size={15} aria-hidden />
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      Approval Queue
                    </Text>
                  </XStack>
                  <Button size="sm" variant="ghost" onClick={() => goTab('approvals')}>
                    Manage approvals
                  </Button>
                </XStack>
                {approvals.slice(0, 4).map((a) => (
                  <YStack key={a.id} p="$2.5" rounded="$2" borderWidth={1} borderColor="$edge" bg="$background" gap="$1.5">
                    <XStack justify="space-between" items="center" gap="$2">
                      <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1} flex={1}>
                        {a.action}
                      </Text>
                      <Pill label={`RISK ${a.riskScore}/100`} strong={a.riskScore >= 65} />
                    </XStack>
                    <Text fontSize="$1" fontFamily="$mono" color="$soft" numberOfLines={2}>
                      {a.target} · {a.tool} · {a.status.toUpperCase()}
                    </Text>
                    {a.status === 'pending' ? (
                      <XStack gap="$2" pt="$1">
                        <Button size="sm" onClick={() => void handleDecideApproval(a.id, 'approved')}>
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleDecideApproval(a.id, 'denied')}>
                          Deny
                        </Button>
                      </XStack>
                    ) : null}
                  </YStack>
                ))}
              </YStack>
            </XStack>
          </YStack>
        ) : null}

        {activeTab === 'chat' && activeEngagement ? (
          <CyberChat
            engagement={activeEngagement}
            onEngagementUpdated={handleSandboxUpdated}
            onActivity={() => void refresh(activeEngagement.id)}
          />
        ) : null}

        {activeTab === 'graph' && engagements.length > 0 ? (
          <YStack gap="$3">
            <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
              <XStack items="center" gap="$2">
                <GitFork size={16} aria-hidden />
                <Text fontSize="$3" fontWeight="600" color="$ink">
                  Autonomous Reasoning Graph (GOAL → INTENT → FINDING → APPROVAL GATE)
                </Text>
              </XStack>
              {tasks.length > 0 ? (
                <XStack items="center" gap="$1.5" flexWrap="wrap">
                  {tasks.map((t) => (
                    <Button
                      key={t.id}
                      size="sm"
                      variant={t.id === selectedTaskId ? 'default' : 'outline'}
                      onClick={() => void selectTask(t.id)}
                    >
                      {t.title}
                    </Button>
                  ))}
                </XStack>
              ) : null}
            </XStack>

            <CyberGraph
              nodes={graph?.nodes ?? []}
              selectedId={selectedNode?.id ?? null}
              onSelect={setSelectedNode}
            />

            <XStack gap="$3" flexWrap="wrap" items="flex-start">
              <YStack flex={1} minW={280} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$1.5">
                <Text fontSize="$2" fontFamily="$mono" color="$soft">
                  Node inspector
                </Text>
                {selectedNode ? (
                  <>
                    <XStack items="center" gap="$2">
                      <Pill label={selectedNode.kind} strong />
                      <Pill label={selectedNode.status} />
                      {selectedNode.severity ? <Pill label={selectedNode.severity} strong /> : null}
                    </XStack>
                    <Text fontSize="$3" fontWeight="600" color="$ink">
                      {selectedNode.label}
                    </Text>
                    <Text fontSize="$2" color="$soft">
                      {selectedNode.detail || 'No additional detail.'}
                    </Text>
                  </>
                ) : (
                  <Text fontSize="$2" color="$soft">
                    Select any node in the graph to inspect its reasoning trace.
                  </Text>
                )}
              </YStack>

              <YStack flex={1} minW={280} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2">
                <Text fontSize="$2" fontFamily="$mono" color="$soft">
                  Inject operator hint or intent
                </Text>
                <XStack gap="$2">
                  {(['intent', 'hint', 'action'] as const).map((k) => (
                    <Button
                      key={k}
                      size="sm"
                      variant={newNodeKind === k ? 'default' : 'outline'}
                      onClick={() => setNewNodeKind(k)}
                    >
                      {k.toUpperCase()}
                    </Button>
                  ))}
                </XStack>
                <Input placeholder="Node label" value={newNodeLabel} onChangeText={setNewNodeLabel} />
                <Input placeholder="Operator guidance or hypothesis detail" value={newNodeDetail} onChangeText={setNewNodeDetail} />
                <Button size="sm" disabled={busy === 'add-node' || !selectedTaskId} onClick={() => void handleAddNode()}>
                  Append to Selected Node
                </Button>
              </YStack>
            </XStack>
          </YStack>
        ) : null}

        {activeTab === 'findings' && engagements.length > 0 ? (
          <CyberFindingsView
            findings={filteredFindings}
            severityFilter={severityFilter}
            onSeverityFilter={setSeverityFilter}
            selectedFinding={selectedFinding}
            onSelectFinding={setSelectedFindingId}
            boundTraffic={boundTraffic}
            busy={busy}
            showNewFinding={showNewFinding}
            onToggleNewFinding={() => setShowNewFinding((v) => !v)}
            newFindingTitle={newFindingTitle}
            onNewFindingTitle={setNewFindingTitle}
            newFindingSeverity={newFindingSeverity}
            onNewFindingSeverity={setNewFindingSeverity}
            newFindingTarget={newFindingTarget}
            onNewFindingTarget={setNewFindingTarget}
            newFindingQuote={newFindingQuote}
            onNewFindingQuote={setNewFindingQuote}
            onCreateFinding={() => void handleCreateFinding()}
            onVerifyFinding={(finding) => void handleVerifyFinding(finding)}
          />
        ) : null}

        {activeTab === 'approvals' && engagements.length > 0 ? (
          <CyberApprovalsView
            approvals={approvals}
            rules={rules}
            busy={busy}
            onDecideApproval={(id, decision) => void handleDecideApproval(id, decision)}
            newRuleName={newRuleName}
            onNewRuleName={setNewRuleName}
            newRuleHost={newRuleHost}
            onNewRuleHost={setNewRuleHost}
            newRulePath={newRulePath}
            onNewRulePath={setNewRulePath}
            newRuleAction={newRuleAction}
            onNewRuleAction={setNewRuleAction}
            onCreateRule={() => void handleCreateRule()}
            onDeleteRule={(id) => void handleDeleteRule(id)}
          />
        ) : null}

        {activeTab === 'traffic' && engagements.length > 0 ? (
          <CyberTrafficView
            traffic={traffic}
            selectedTraffic={selectedTraffic}
            onSelectTraffic={setSelectedTrafficId}
          />
        ) : null}

        {activeTab === 'attack' && engagements.length > 0 ? <CyberAttackView attack={attack} /> : null}

        {activeTab === 'coa' && engagements.length > 0 ? <CyberCoaView coa={coa} /> : null}

        {activeTab === 'hardening' && engagements.length > 0 ? <CyberHardeningView hardening={hardening} /> : null}
      </YStack>
    </YStack>
  )
}

export default CyberPane
