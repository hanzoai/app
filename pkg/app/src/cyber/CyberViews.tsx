'use client'

import { Input, XStack, YStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import {
  Activity,
  CheckCircle2,
  Crosshair,
  ListChecks,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { Pill } from './CyberPrimitives'
import {
  formatTime,
  type CyberApproval,
  type CyberAttackMatrix,
  type CyberCoaItem,
  type CyberFinding,
  type CyberHardening,
  type CyberInterceptRule,
  type CyberRuleAction,
  type CyberSeverity,
  type CyberTrafficRecord,
} from './types'

export function CyberFindingsView({
  findings,
  severityFilter,
  onSeverityFilter,
  selectedFinding,
  onSelectFinding,
  boundTraffic,
  busy,
  showNewFinding,
  onToggleNewFinding,
  newFindingTitle,
  onNewFindingTitle,
  newFindingSeverity,
  onNewFindingSeverity,
  newFindingTarget,
  onNewFindingTarget,
  newFindingQuote,
  onNewFindingQuote,
  onCreateFinding,
  onVerifyFinding,
}: {
  findings: readonly CyberFinding[]
  severityFilter: string
  onSeverityFilter: (sev: string) => void
  selectedFinding: CyberFinding | null
  onSelectFinding: (id: string) => void
  boundTraffic: CyberTrafficRecord | null
  busy: string | null
  showNewFinding: boolean
  onToggleNewFinding: () => void
  newFindingTitle: string
  onNewFindingTitle: (v: string) => void
  newFindingSeverity: CyberSeverity
  onNewFindingSeverity: (v: CyberSeverity) => void
  newFindingTarget: string
  onNewFindingTarget: (v: string) => void
  newFindingQuote: string
  onNewFindingQuote: (v: string) => void
  onCreateFinding: () => void
  onVerifyFinding: (finding: CyberFinding) => void
}) {
  return (
    <YStack gap="$3">
      <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
        <XStack gap="$1.5" flexWrap="wrap">
          {['', 'critical', 'high', 'medium', 'low'].map((sev) => (
            <Button
              key={sev || 'all'}
              size="sm"
              variant={severityFilter === sev ? 'default' : 'outline'}
              onClick={() => onSeverityFilter(sev)}
            >
              {sev ? sev.toUpperCase() : 'ALL'}
            </Button>
          ))}
        </XStack>
        <Button size="sm" variant="outline" onClick={onToggleNewFinding}>
          <Plus size={14} aria-hidden />
          Record Finding
        </Button>
      </XStack>

      {showNewFinding ? (
        <YStack p="$3" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2">
          <XStack gap="$2" flexWrap="wrap">
            <Input flex={2} minW={220} placeholder="Finding title" value={newFindingTitle} onChangeText={onNewFindingTitle} />
            <XStack items="center" gap="$1">
              {(['critical', 'high', 'medium', 'low'] as const).map((sev) => (
                <Button
                  key={sev}
                  size="sm"
                  variant={newFindingSeverity === sev ? 'default' : 'outline'}
                  onClick={() => onNewFindingSeverity(sev)}
                >
                  {sev}
                </Button>
              ))}
            </XStack>
          </XStack>
          <XStack gap="$2" flexWrap="wrap">
            <Input flex={1} minW={200} placeholder="Affected endpoint URL" value={newFindingTarget} onChangeText={onNewFindingTarget} />
            <Input flex={1} minW={220} placeholder="Exact verbatim quote from HTTP response" value={newFindingQuote} onChangeText={onNewFindingQuote} />
          </XStack>
          <XStack gap="$2">
            <Button size="sm" disabled={busy === 'create-finding'} onClick={onCreateFinding}>
              Save Finding
            </Button>
            <Button size="sm" variant="outline" onClick={onToggleNewFinding}>
              Cancel
            </Button>
          </XStack>
        </YStack>
      ) : null}

      <XStack gap="$3" flexWrap="wrap" items="flex-start">
        <YStack flex={1} minW={300} gap="$2">
          {findings.map((f) => {
            const active = selectedFinding?.id === f.id
            return (
              <YStack
                key={f.id}
                render="button"
                onClick={() => onSelectFinding(f.id)}
                p="$3"
                rounded="$3"
                borderWidth={1}
                borderColor={active ? '$ink' : '$edge'}
                bg={active ? '$raised' : 'var(--card)'}
                hoverStyle={{ bg: '$hover' }}
                gap="$1.5"
                cursor="pointer"
              >
                <XStack justify="space-between" items="center" width="100%" gap="$2">
                  <Text fontSize="$3" fontWeight="600" color="$ink" numberOfLines={1} flex={1}>
                    {f.title}
                  </Text>
                  <Pill label={f.severity.toUpperCase()} strong={f.severity === 'critical'} />
                </XStack>
                <XStack items="center" gap="$2" flexWrap="wrap">
                  <Pill label={f.verified ? 'VERBATIM VERIFIED' : 'UNVERIFIED'} strong={f.verified} />
                  {f.cwe ? <Pill label={f.cwe} /> : null}
                  {f.mitreTechnique ? <Pill label={f.mitreTechnique} /> : null}
                </XStack>
              </YStack>
            )
          })}
        </YStack>

        {selectedFinding ? (
          <YStack flex={1.3} minW={340} p="$4" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$3">
            <XStack justify="space-between" items="flex-start" gap="$2">
              <YStack gap="$1" flex={1}>
                <Text fontSize="$4" fontWeight="600" color="$ink">
                  {selectedFinding.title}
                </Text>
                <Text fontSize="$2" fontFamily="$mono" color="$soft">
                  {selectedFinding.target}
                </Text>
              </YStack>
              <Button
                size="sm"
                disabled={busy === `verify-${selectedFinding.id}` || !selectedFinding.trafficId}
                onClick={() => onVerifyFinding(selectedFinding)}
              >
                <CheckCircle2 size={14} aria-hidden />
                {busy === `verify-${selectedFinding.id}` ? 'Verifying…' : 'Verify Proof'}
              </Button>
            </XStack>

            <XStack gap="$2" flexWrap="wrap">
              <Pill label={selectedFinding.severity.toUpperCase()} strong />
              <Pill label={selectedFinding.status.toUpperCase()} />
              {selectedFinding.cwe ? <Pill label={selectedFinding.cwe} /> : null}
              {selectedFinding.mitreTechnique ? (
                <Pill label={`${selectedFinding.mitreTechnique} · ${selectedFinding.mitreTactic ?? ''}`} />
              ) : null}
            </XStack>

            <YStack p="$3" rounded="$2" borderWidth={1} borderColor="$edge" bg="$background" gap="$1">
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                VERBATIM EVIDENCE QUOTE ({selectedFinding.verified ? 'CONFIRMED' : 'PENDING'})
              </Text>
              <Text fontSize="$2" fontFamily="$mono" color="$ink">
                {selectedFinding.evidenceQuote || 'No quote bound'}
              </Text>
              {selectedFinding.verificationNote ? (
                <Text fontSize="$1" color="$soft">
                  {selectedFinding.verificationNote}
                </Text>
              ) : null}
            </YStack>

            {boundTraffic ? (
              <YStack p="$3" rounded="$2" borderWidth={1} borderColor="$edge" bg="$background" gap="$1">
                <Text fontSize="$1" fontFamily="$mono" color="$soft">
                  BOUND CAPTURED HTTP TRAFFIC · {boundTraffic.method} {boundTraffic.url} ({boundTraffic.statusCode})
                </Text>
                <Text fontSize="$1" fontFamily="$mono" color="$ink">
                  {boundTraffic.responseBody}
                </Text>
              </YStack>
            ) : null}

            <YStack gap="$1">
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                Remediation
              </Text>
              <Text fontSize="$2" color="$ink">
                {selectedFinding.remediation || 'No remediation recorded yet.'}
              </Text>
            </YStack>
          </YStack>
        ) : null}
      </XStack>
    </YStack>
  )
}

export function CyberApprovalsView({
  approvals,
  rules,
  busy,
  onDecideApproval,
  newRuleName,
  onNewRuleName,
  newRuleHost,
  onNewRuleHost,
  newRulePath,
  onNewRulePath,
  newRuleAction,
  onNewRuleAction,
  onCreateRule,
  onDeleteRule,
}: {
  approvals: readonly CyberApproval[]
  rules: readonly CyberInterceptRule[]
  busy: string | null
  onDecideApproval: (id: string, decision: 'approved' | 'denied' | 'always_allow') => void
  newRuleName: string
  onNewRuleName: (v: string) => void
  newRuleHost: string
  onNewRuleHost: (v: string) => void
  newRulePath: string
  onNewRulePath: (v: string) => void
  newRuleAction: CyberRuleAction
  onNewRuleAction: (v: CyberRuleAction) => void
  onCreateRule: () => void
  onDeleteRule: (id: string) => void
}) {
  return (
    <YStack gap="$4">
      <YStack gap="$2">
        <XStack items="center" gap="$2">
          <ShieldCheck size={16} aria-hidden />
          <Text fontSize="$3" fontWeight="600" color="$ink">
            Risk-Gated Action Approvals
          </Text>
        </XStack>
        {approvals.map((a) => (
          <YStack key={a.id} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$2">
            <XStack justify="space-between" items="center" flexWrap="wrap" gap="$2">
              <Text fontSize="$3" fontWeight="600" color="$ink">
                {a.action}
              </Text>
              <XStack gap="$1.5">
                <Pill label={`RISK ${a.riskScore}/100 (${a.riskLevel.toUpperCase()})`} strong={a.riskScore >= 65} />
                <Pill label={a.status.toUpperCase()} strong={a.status === 'pending'} />
              </XStack>
            </XStack>
            <Text fontSize="$2" fontFamily="$mono" color="$soft">
              Target: {a.target} · Tool: {a.tool}
            </Text>
            <Text fontSize="$2" color="$soft">
              {a.rationale ?? a.kaiRationale}
            </Text>
            {a.status === 'pending' ? (
              <XStack gap="$2" pt="$1">
                <Button
                  size="sm"
                  disabled={busy === `decide-${a.id}`}
                  onClick={() => onDecideApproval(a.id, 'approved')}
                >
                  Approve Once
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === `decide-${a.id}`}
                  onClick={() => onDecideApproval(a.id, 'always_allow')}
                >
                  Always Allow Target
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === `decide-${a.id}`}
                  onClick={() => onDecideApproval(a.id, 'denied')}
                >
                  Deny
                </Button>
              </XStack>
            ) : (
              <Text fontSize="$1" fontFamily="$mono" color="$soft">
                Decided by {a.decidedBy || 'operator'} at {formatTime(a.decidedAt ?? 0)}
              </Text>
            )}
          </YStack>
        ))}
      </YStack>

      <YStack p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$3">
        <Text fontSize="$3" fontWeight="600" color="$ink">
          Rules of Engagement · Scope &amp; Intercept Guardrails
        </Text>
        <XStack gap="$2" flexWrap="wrap">
          <Input flex={1.5} minW={180} placeholder="Rule name" value={newRuleName} onChangeText={onNewRuleName} />
          <Input flex={1} minW={140} placeholder="Match host" value={newRuleHost} onChangeText={onNewRuleHost} />
          <Input flex={1} minW={120} placeholder="Match path" value={newRulePath} onChangeText={onNewRulePath} />
          <XStack items="center" gap="$1" flexWrap="wrap">
            {(
              [
                ['require_approval', 'Require approval'],
                ['allow', 'Allow'],
                ['block', 'Block'],
                ['tag', 'Tag'],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                size="sm"
                variant={newRuleAction === val ? 'default' : 'outline'}
                onClick={() => onNewRuleAction(val)}
              >
                {label}
              </Button>
            ))}
          </XStack>
          <Button size="sm" disabled={busy === 'create-rule'} onClick={onCreateRule}>
            Add Rule
          </Button>
        </XStack>
        <YStack gap="$2">
          {rules.map((r) => (
            <XStack
              key={r.id}
              p="$2.5"
              rounded="$2"
              borderWidth={1}
              borderColor="$edge"
              bg="$background"
              justify="space-between"
              items="center"
              gap="$2"
            >
              <YStack flex={1} minW={0}>
                <Text fontSize="$2" fontWeight="600" color="$ink">
                  {r.name}
                </Text>
                <Text fontSize="$1" fontFamily="$mono" color="$soft">
                  {r.matchHost} {r.matchPath}
                </Text>
              </YStack>
              <XStack items="center" gap="$2">
                <Pill label={r.action.toUpperCase()} strong={r.action === 'block' || r.action === 'require_approval'} />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === `del-rule-${r.id}`}
                  onClick={() => onDeleteRule(r.id)}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              </XStack>
            </XStack>
          ))}
        </YStack>
      </YStack>
    </YStack>
  )
}

export function CyberTrafficView({
  traffic,
  selectedTraffic,
  onSelectTraffic,
}: {
  traffic: readonly CyberTrafficRecord[]
  selectedTraffic: CyberTrafficRecord | null
  onSelectTraffic: (id: string) => void
}) {
  return (
    <XStack gap="$3" flexWrap="wrap" items="flex-start">
      <YStack flex={1} minW={280} gap="$2">
        <XStack items="center" gap="$2">
          <Activity size={15} aria-hidden />
          <Text fontSize="$3" fontWeight="600" color="$ink">
            Captured HTTP Exchanges ({traffic.length})
          </Text>
        </XStack>
        {traffic.map((tr) => {
          const active = selectedTraffic?.id === tr.id
          return (
            <YStack
              key={tr.id}
              render="button"
              onClick={() => onSelectTraffic(tr.id)}
              p="$2.5"
              rounded="$3"
              borderWidth={1}
              borderColor={active ? '$ink' : '$edge'}
              bg={active ? '$raised' : 'var(--card)'}
              hoverStyle={{ bg: '$hover' }}
              gap="$1"
              cursor="pointer"
            >
              <XStack justify="space-between" items="center" width="100%">
                <Pill label={`${tr.method} · ${tr.statusCode}`} strong />
                <Text fontSize="$1" fontFamily="$mono" color="$soft">
                  {tr.latencyMs}ms
                </Text>
              </XStack>
              <Text fontSize="$2" fontFamily="$mono" color="$ink" numberOfLines={1}>
                {tr.url}
              </Text>
            </YStack>
          )
        })}
      </YStack>

      {selectedTraffic ? (
        <YStack flex={1.5} minW={340} p="$4" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$3">
          <Text fontSize="$3" fontWeight="600" fontFamily="$mono" color="$ink">
            {selectedTraffic.method} {selectedTraffic.url}
          </Text>
          <YStack p="$3" rounded="$2" borderWidth={1} borderColor="$edge" bg="$background" gap="$1">
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              Request
            </Text>
            <Text fontSize="$1" fontFamily="$mono" color="$ink">
              {selectedTraffic.requestHeaders}
              {selectedTraffic.requestBody ? `\n\n${selectedTraffic.requestBody}` : ''}
            </Text>
          </YStack>
          <YStack p="$3" rounded="$2" borderWidth={1} borderColor="$edge" bg="$background" gap="$1">
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              RESPONSE ({selectedTraffic.statusCode})
            </Text>
            <Text fontSize="$1" fontFamily="$mono" color="$ink">
              {selectedTraffic.responseHeaders}
              {selectedTraffic.responseBody ? `\n\n${selectedTraffic.responseBody}` : ''}
            </Text>
          </YStack>
        </YStack>
      ) : null}
    </XStack>
  )
}

export function CyberAttackView({ attack }: { attack: CyberAttackMatrix | null }) {
  return (
    <YStack gap="$3">
      <XStack items="center" gap="$2">
        <Crosshair size={16} aria-hidden />
        <Text fontSize="$3" fontWeight="600" color="$ink">
          MITRE ATT&amp;CK Technique Coverage
        </Text>
      </XStack>
      <XStack gap="$3" flexWrap="wrap">
        {(attack?.techniques ?? []).map((tech) => (
          <YStack
            key={tech.techniqueId}
            minW={240}
            flex={1}
            p="$3.5"
            rounded="$3"
            borderWidth={1}
            borderColor="$edge"
            bg="var(--card)"
            gap="$1.5"
          >
            <XStack justify="space-between" items="center">
              <Pill label={tech.techniqueId} strong />
              <Pill label={tech.maxSeverity.toUpperCase()} />
            </XStack>
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {tech.name}
            </Text>
            <Text fontSize="$1" fontFamily="$mono" color="$soft">
              Tactic: {tech.tactic} · {tech.verifiedCount}/{tech.findingCount} verified
            </Text>
          </YStack>
        ))}
      </XStack>
    </YStack>
  )
}

export function CyberCoaView({ coa }: { coa: readonly CyberCoaItem[] }) {
  return (
    <YStack gap="$3">
      <XStack items="center" gap="$2">
        <ListChecks size={16} aria-hidden />
        <Text fontSize="$3" fontWeight="600" color="$ink">
          Prioritized Courses of Action
        </Text>
      </XStack>
      {coa.map((item) => (
        <YStack key={item.id} p="$3.5" rounded="$3" borderWidth={1} borderColor="$edge" bg="var(--card)" gap="$1.5">
          <XStack justify="space-between" items="center" flexWrap="wrap" gap="$2">
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {item.title}
            </Text>
            <XStack gap="$1.5">
              <Pill label={item.priority} strong={item.priority === 'P0'} />
              <Pill label={`-${item.riskReduction}% RISK`} />
              <Pill label={`EFFORT: ${item.effort.toUpperCase()}`} />
            </XStack>
          </XStack>
          <Text fontSize="$2" color="$soft">
            {item.summary}
          </Text>
        </YStack>
      ))}
    </YStack>
  )
}

export function CyberHardeningView({ hardening }: { hardening: CyberHardening | null }) {
  return (
    <YStack gap="$3">
      <XStack items="center" justify="space-between">
        <XStack items="center" gap="$2">
          <Lock size={16} aria-hidden />
          <Text fontSize="$3" fontWeight="600" color="$ink">
            Enclave Hardening &amp; Governance Posture
          </Text>
        </XStack>
        <Pill label={`SCORE ${hardening?.score ?? 0}/100`} strong />
      </XStack>
      {(hardening?.checks ?? []).map((chk) => (
        <XStack
          key={chk.id}
          p="$3"
          rounded="$3"
          borderWidth={1}
          borderColor="$edge"
          bg="var(--card)"
          justify="space-between"
          items="center"
          gap="$3"
        >
          <YStack flex={1} gap="$0.5">
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {chk.control}
            </Text>
            <Text fontSize="$2" color="$soft">
              {chk.detail}
            </Text>
          </YStack>
          <Pill label={chk.status.toUpperCase()} strong={chk.status !== 'pass'} />
        </XStack>
      ))}
    </YStack>
  )
}
