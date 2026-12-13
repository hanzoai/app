'use client'

import { useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Button, Text } from '@hanzo/ui'
import {
  Activity,
  ArrowRight,
  Award,
  BookOpen,
  CalendarClock,
  Cpu,
  FlaskConical,
  Layers,
  Lightbulb,
  Plus,
  Server,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { CatalogAppIcon } from '../CatalogAppIcon'
import { QueueBenchmarkPanel } from './QueueBenchmarkPanel'
import { ResearchBriefingPanels } from './ResearchBriefingPanels'
import {
  classifyVerdict,
  verdictLabel,
  type BenchmarkRecord,
  type ExperimentRecord,
  type LinkedMachine,
  type OpportunityItem,
  type ResearchProgramSummary,
  type ResearchQueueItem,
  type ResearchSummaryData,
  type ScienceTab,
  type StudyRecord,
} from './types'

export function OverviewTab({
  summary,
  experiments,
  opportunities,
  machines,
  programs = [],
  studies = [],
  benchmarks = [],
  queue = [],
  onNavigateTab,
  onInspectExperiment,
  onLaunchOpportunity,
  onQueueEnqueued,
}: {
  summary: ResearchSummaryData
  experiments: readonly ExperimentRecord[]
  opportunities: readonly OpportunityItem[]
  machines: readonly LinkedMachine[]
  programs?: readonly ResearchProgramSummary[]
  studies?: readonly StudyRecord[]
  benchmarks?: readonly BenchmarkRecord[]
  queue?: readonly ResearchQueueItem[]
  onNavigateTab: (tab: ScienceTab) => void
  onInspectExperiment: (exp: ExperimentRecord) => void
  onLaunchOpportunity: (op: OpportunityItem) => void
  onQueueEnqueued?: (item: ResearchQueueItem) => void
}) {
  const { t } = useI18n()
  const [queuePanelOpen, setQueuePanelOpen] = useState(false)
  const [selectedProgramForQueue, setSelectedProgramForQueue] = useState<string | undefined>(undefined)

  const qualifiedDiscoveries = experiments.filter((e) => classifyVerdict(e) === 'proven').slice(0, 5)
  const promisingLeads = experiments.filter((e) => classifyVerdict(e) === 'promising_inconclusive').slice(0, 5)
  const refutedFindings = experiments.filter((e) => classifyVerdict(e) === 'refuted').slice(0, 5)
  const topOpportunities = opportunities.filter((o) => o.status === 'open').slice(0, 5)

  const metricCard = (
    slot: string,
    label: string,
    value: string | number,
    sub: string,
    icon: React.ReactNode,
    onClick?: () => void,
  ) => (
    <YStack
      key={slot}
      data-slot={slot}
      render={onClick ? 'button' : undefined}
      onClick={onClick}
      p="$3.5"
      rounded="$4"
      borderWidth={1}
      borderColor="$edge"
      bg="transparent"
      gap="$1.5"
      flexBasis={150}
      minW={140}
      maxW="100%"
      flex={1}
      items="flex-start"
      cursor={onClick ? 'pointer' : undefined}
      hoverStyle={onClick ? { bg: '$hover' } : undefined}
      $platform-web={{ textAlign: 'left' }}
    >
      <XStack width="100%" items="center" justify="space-between" gap="$2">
        <Text fontSize="$1" fontWeight="500" color="$quiet" shrink={1}>
          {label}
        </Text>
        <XStack opacity={0.75} shrink={0}>{icon}</XStack>
      </XStack>
      <Text fontSize="$6" fontWeight="600" color="$ink" fontFamily="$mono">
        {value}
      </Text>
      <Text fontSize="$1" color="$quiet" numberOfLines={2} width="100%">
        {sub}
      </Text>
    </YStack>
  )

  return (
    <YStack data-slot="science-overview" gap="$5">
      {/* Hanzo Research Labs — Decentralized Training Header */}
      <XStack
        data-slot="research-labs-banner"
        items="center"
        justify="space-between"
        flexWrap="wrap"
        gap="$3"
        p="$3.5"
        rounded="$4"
        borderWidth={1}
        borderColor="$edge"
        bg="$panel"
      >
        <XStack items="center" gap="$3" flex={1} minW={220}>
          <CatalogAppIcon id="science" size={36} framed decorative />
          <YStack gap="$0.5" flex={1} minW={0}>
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {t('Hanzo Research Labs · Decentralized Training')}
            </Text>
            <Text fontSize="$1" color="$soft">
              {t('{online} online nodes · {gpus} GPUs · {active} active decentralized training & evaluation runs', {
                online: summary.onlineMachines,
                gpus: summary.totalGpus,
                active: summary.activeRuns,
              })}
            </Text>
          </YStack>
        </XStack>
        <Button size="sm" variant="outline" onPress={() => onNavigateTab('machines')}>
          <Server size={14} aria-hidden />
          {t('Training Nodes')}
        </Button>
      </XStack>

      {/* Live Metrics Band */}
      <XStack gap="$3" flexWrap="wrap">
        {metricCard(
          'metric-active-runs',
          t('Active runs'),
          summary.activeRuns,
          `${summary.totalRuns} recorded runs · ${summary.totalStudies} studies`,
          <Activity size={14} aria-hidden />,
          () => onNavigateTab('autonomy'),
        )}
        {metricCard(
          'metric-total-experiments',
          t('Total experiments'),
          summary.totalExperiments,
          `${summary.retainedExperiments} retained versions · ${summary.totalBenchmarks} benchmarks`,
          <FlaskConical size={14} aria-hidden />,
          () => onNavigateTab('studies'),
        )}
        {metricCard(
          'metric-qualified-wins',
          t('Qualified wins'),
          summary.qualifiedWins,
          t('verdict = proven (benchmark-qualified)'),
          <Award size={14} aria-hidden />,
          () => onNavigateTab('studies'),
        )}
        {metricCard(
          'metric-promising-leads',
          t('Promising leads'),
          summary.promisingLeads,
          t('Screening / dev lifts · Unqualified (never counted as wins)'),
          <Lightbulb size={14} aria-hidden />,
          () => onNavigateTab('studies'),
        )}
        {metricCard(
          'metric-refutations',
          t('Refutations'),
          summary.refutedCount,
          t("Preserved knowledge · Don't re-chase"),
          <ShieldAlert size={14} aria-hidden />,
          () => onNavigateTab('studies'),
        )}
        {metricCard(
          'metric-compute-fleet',
          t('Compute & GPUs'),
          `$${summary.totalCostUsd.toFixed(2)}`,
          `${summary.onlineMachines}/${machines.length} machines online · ${summary.totalGpus} GPUs · ${summary.totalGpuHours}h`,
          <Cpu size={14} aria-hidden />,
          () => onNavigateTab('machines'),
        )}
      </XStack>

      {/* Executive Research Briefing: 2x2 KPIs, Before/After Bars, Ledger Table & Release Gates */}
      <ResearchBriefingPanels
        summary={summary}
        experiments={experiments}
        onNavigateTab={onNavigateTab}
        onInspectExperiment={onInspectExperiment}
      />

      {/* Research Programs & Progress */}
      <YStack
        data-slot="overview-research-programs"
        p="$4"
        rounded="$4"
        borderWidth={1}
        borderColor="$edge"
        gap="$3"
      >
        <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
          <XStack items="center" gap="$2">
            <Layers size={16} aria-hidden />
            <YStack gap={2}>
              <Text fontSize="$3" fontWeight="600" color="$ink">
                {t('Research Programs & Progress')} ({programs.length})
              </Text>
              <Text fontSize="$1" color="$quiet">
                {t('Active programs, benchmarks, datasets, and run completion across the research queue')}
                {queue.length > 0 ? ` · ${queue.filter((q) => q.status === 'queued' || q.status === 'running' || q.status === 'deferred').length} active in queue` : ''}
              </Text>
            </YStack>
          </XStack>
          <Button
            size="sm"
            data-slot="overview-queue-toggle"
            onPress={() => {
              setSelectedProgramForQueue(undefined)
              setQueuePanelOpen((prev) => !prev)
            }}
          >
            <Plus size={14} aria-hidden />
            {queuePanelOpen ? t('Hide Queue Composer') : t('Queue Next Test / Benchmark')}
          </Button>
        </XStack>

        {queuePanelOpen ? (
          <QueueBenchmarkPanel
            programs={programs}
            studies={studies}
            benchmarks={benchmarks}
            machines={machines}
            defaultProgram={selectedProgramForQueue}
            onEnqueued={(item) => {
              onQueueEnqueued?.(item)
            }}
            onClose={() => setQueuePanelOpen(false)}
          />
        ) : null}

        {programs.length === 0 ? (
          <Text fontSize="$2" color="$quiet">
            {t('No research programs recorded yet. Queue a benchmark or run a study to initialize program tracking.')}
          </Text>
        ) : (
          <XStack gap="$3" flexWrap="wrap">
            {programs.map((prog) => (
              <YStack
                key={prog.id}
                data-slot={`program-card-${prog.id}`}
                flex={1}
                flexBasis={280}
                minW={260}
                p="$3.5"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                gap="$2"
              >
                <XStack items="center" justify="space-between" gap="$2">
                  <YStack flex={1} minW={0}>
                    <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                      {prog.title}
                    </Text>
                    <Text fontSize="$1" color="$quiet" fontFamily="$mono">
                      project={prog.project} · {prog.progress_pct}% complete
                    </Text>
                  </YStack>
                  <Button
                    size="sm"
                    variant="outline"
                    data-slot={`program-queue-${prog.id}`}
                    onPress={() => {
                      setSelectedProgramForQueue(prog.project || prog.id)
                      setQueuePanelOpen(true)
                    }}
                  >
                    {t('Queue Test')}
                  </Button>
                </XStack>

                {prog.description ? (
                  <Text fontSize="$1" color="$soft" numberOfLines={2}>
                    {prog.description}
                  </Text>
                ) : null}

                {/* Progress Bar */}
                <YStack
                  data-slot={`program-progress-${prog.id}`}
                  width="100%"
                  height={6}
                  rounded="$2"
                  bg="$hover"
                  overflow="hidden"
                >
                  <YStack
                    height={6}
                    bg="$ink"
                    width={`${Math.max(0, Math.min(100, prog.progress_pct))}%`}
                  />
                </YStack>

                <Text fontSize="$1" color="$soft" fontFamily="$mono">
                  {prog.completed_runs} completed · {prog.running_runs} running · {prog.queued_runs} queued
                  {prog.failed_runs > 0 ? ` · ${prog.failed_runs} failed` : ''}
                </Text>

                {prog.benchmarks.length > 0 || prog.datasets.length > 0 ? (
                  <XStack gap="$1.5" flexWrap="wrap">
                    {prog.benchmarks.slice(0, 4).map((b) => (
                      <XStack key={`bm-${b}`} px="$1.5" py={1} rounded="$2" bg="$hover">
                        <Text fontSize="$1" fontFamily="$mono" color="$ink">
                          bench:{b}
                        </Text>
                      </XStack>
                    ))}
                    {prog.datasets.slice(0, 3).map((d) => (
                      <XStack key={`ds-${d}`} px="$1.5" py={1} rounded="$2" bg="$hover">
                        <Text fontSize="$1" fontFamily="$mono" color="$soft" numberOfLines={1}>
                          data:{d}
                        </Text>
                      </XStack>
                    ))}
                  </XStack>
                ) : null}
              </YStack>
            ))}
          </XStack>
        )}
      </YStack>

      {/* Quick-Jump Actions */}
      <XStack
        data-slot="science-quick-actions"
        p="$3"
        rounded="$4"
        borderWidth={1}
        borderColor="$edge"
        items="center"
        justify="space-between"
        flexWrap="wrap"
        gap="$2.5"
      >
        <Text fontSize="$2" fontWeight="500" color="$soft">
          {t('Jump into workspace surfaces')}
        </Text>
        <XStack gap="$2" flexWrap="wrap">
          <Button size="sm" variant="outline" data-slot="jump-studies" onPress={() => onNavigateTab('studies')}>
            <BookOpen size={14} aria-hidden />
            {t('Browse Studies & Compare')}
          </Button>
          <Button size="sm" data-slot="jump-autonomy" onPress={() => onNavigateTab('autonomy')}>
            <Sparkles size={14} aria-hidden />
            {t('Pre-register & Launch')}
          </Button>
          <Button size="sm" variant="outline" data-slot="jump-machines" onPress={() => onNavigateTab('machines')}>
            <Server size={14} aria-hidden />
            {t('Dispatch on Machines')}
          </Button>
          <Button size="sm" variant="outline" data-slot="jump-schedules" onPress={() => onNavigateTab('schedules')}>
            <CalendarClock size={14} aria-hidden />
            {t('Autonomous Schedules')}
          </Button>
        </XStack>
      </XStack>

      {/* Discoveries & Promising Leads vs Preserved Refutations */}
      <XStack gap="$4" flexWrap="wrap" items="stretch">
        <YStack
          data-slot="overview-discoveries"
          flex={1}
          flexBasis={280}
          minW={0}
          maxW="100%"
          p="$4"
          rounded="$4"
          borderWidth={1}
          borderColor="$edge"
          gap="$3"
        >
          <XStack items="flex-start" justify="space-between" gap="$2">
            <YStack flex={1} minW={0} gap={2}>
              <Text fontSize="$3" fontWeight="600" color="$ink">
                {t('Latest Qualified Discoveries & Screening Leads')}
              </Text>
              <Text fontSize="$1" color="$quiet">
                {t('Strictly separates benchmark-qualified wins from unqualified development lifts')}
              </Text>
            </YStack>
            <Button size="sm" variant="ghost" shrink={0} onPress={() => onNavigateTab('studies')}>
              {t('All')}
              <ArrowRight size={13} aria-hidden />
            </Button>
          </XStack>

          {qualifiedDiscoveries.length === 0 && promisingLeads.length === 0 ? (
            <Text fontSize="$2" color="$quiet">
              {t('No qualified discoveries or screening leads recorded in this org yet.')}
            </Text>
          ) : (
            <YStack gap="$2">
              {[...qualifiedDiscoveries, ...promisingLeads].slice(0, 6).map((exp) => {
                const v = classifyVerdict(exp)
                return (
                  <YStack
                    key={exp.id}
                    render="button"
                    data-slot={`discovery-row-${exp.id}`}
                    data-verdict={v}
                    onClick={() => onInspectExperiment(exp)}
                    p="$3"
                    rounded="$3"
                    borderWidth={1}
                    borderColor="$edge"
                    bg="transparent"
                    gap="$1"
                    items="flex-start"
                    cursor="pointer"
                    hoverStyle={{ bg: '$hover' }}
                  >
                    <XStack width="100%" items="center" justify="space-between" gap="$2">
                      <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                        {exp.id}
                      </Text>
                      <XStack px="$2" py={2} rounded="$2" bg={v === 'proven' ? '$raised' : '$hover'}>
                        <Text fontSize="$1" fontWeight="600" color={v === 'proven' ? '$ink' : '$soft'}>
                          {verdictLabel(v)}
                        </Text>
                      </XStack>
                    </XStack>
                    <Text fontSize="$2" color="$soft" numberOfLines={2}>
                      {String(exp.meta?.conclusion || exp.meta?.hypothesis || `${exp.subject} on ${exp.task}`)}
                    </Text>
                    <Text fontSize="$1" color="$quiet" fontFamily="$mono">
                      {exp.metric}={exp.value} (n={exp.n})
                      {exp.git_sha ? ` · ${exp.git_sha.slice(0, 10)}` : ''}
                    </Text>
                  </YStack>
                )
              })}
            </YStack>
          )}
        </YStack>

        {/* First-class Refutations ("Don't Re-Chase") */}
        <YStack
          data-slot="overview-refutations"
          flex={1}
          flexBasis={280}
          minW={0}
          maxW="100%"
          p="$4"
          rounded="$4"
          borderWidth={1}
          borderColor="$edge"
          gap="$3"
        >
          <XStack items="flex-start" justify="space-between" gap="$2">
            <YStack flex={1} minW={0} gap={2}>
              <Text fontSize="$3" fontWeight="600" color="$ink">
                {t("Preserved Refutations · Don't Re-Chase")}
              </Text>
              <Text fontSize="$1" color="$quiet">
                {t('Negative findings retained as institutional scientific memory')}
              </Text>
            </YStack>
            <XStack px="$2" py={2} rounded="$2" bg="$hover" shrink={0}>
              <Text fontSize="$1" fontWeight="600" color="$quiet" fontFamily="$mono">
                {summary.refutedCount}
              </Text>
            </XStack>
          </XStack>

          {refutedFindings.length === 0 ? (
            <Text fontSize="$2" color="$quiet">
              {t('No refuted hypotheses recorded yet. Failed replications and regressions are preserved here so autonomous loops never re-run dead ends.')}
            </Text>
          ) : (
            <YStack gap="$2">
              {refutedFindings.map((exp) => (
                <YStack
                  key={exp.id}
                  render="button"
                  data-slot={`refuted-row-${exp.id}`}
                  onClick={() => onInspectExperiment(exp)}
                  p="$3"
                  rounded="$3"
                  borderWidth={1}
                  borderColor="$edge"
                  bg="transparent"
                  gap="$1"
                  items="flex-start"
                  cursor="pointer"
                  hoverStyle={{ bg: '$hover' }}
                >
                  <XStack width="100%" items="center" justify="space-between" gap="$2">
                    <Text fontSize="$2" fontWeight="600" color="$ink" numberOfLines={1}>
                      {exp.id}
                    </Text>
                    <XStack px="$2" py={2} rounded="$2" bg="$hover">
                      <Text fontSize="$1" fontWeight="600" color="$quiet">
                        {t("Refuted · Don't re-chase")}
                      </Text>
                    </XStack>
                  </XStack>
                  <Text fontSize="$2" color="$soft" numberOfLines={2}>
                    {String(exp.meta?.failure_diagnosis || exp.meta?.because || exp.meta?.conclusion || 'Negative finding')}
                  </Text>
                  <Text fontSize="$1" color="$quiet" fontFamily="$mono">
                    {exp.subject} · {exp.metric}={exp.value}
                    {exp.git_sha ? ` · ${exp.git_sha.slice(0, 10)}` : ''}
                  </Text>
                </YStack>
              ))}
            </YStack>
          )}
        </YStack>
      </XStack>

      {/* Top Ranked Next Opportunities */}
      <YStack
        data-slot="overview-opportunities"
        p="$4"
        rounded="$4"
        borderWidth={1}
        borderColor="$edge"
        gap="$3"
      >
        <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
          <YStack gap={2}>
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {t('Top Ranked Next Opportunities')}
            </Text>
            <Text fontSize="$1" color="$quiet">
              {t('Prioritized by expected improvement per unit compute cost across scaling axes')}
            </Text>
          </YStack>
          <Button size="sm" variant="ghost" onPress={() => onNavigateTab('autonomy')}>
            {t('Open Autonomy Queue')}
            <ArrowRight size={13} aria-hidden />
          </Button>
        </XStack>

        {topOpportunities.length === 0 ? (
          <Text fontSize="$2" color="$quiet">
            {t('No open opportunities queued yet. Pre-register a hypothesis or record an experiment with next_hypothesis to populate the autonomous queue.')}
          </Text>
        ) : (
          <YStack gap="$2">
            {topOpportunities.map((op) => (
              <XStack
                key={op.opportunity_id}
                data-slot={`opportunity-card-${op.opportunity_id}`}
                p="$3"
                rounded="$3"
                borderWidth={1}
                borderColor="$edge"
                items="center"
                justify="space-between"
                flexWrap="wrap"
                gap="$3"
              >
                <YStack flex={1} minW={220} gap="$1">
                  <XStack items="center" gap="$2" flexWrap="wrap">
                    <Text fontSize="$2" fontWeight="600" color="$ink">
                      {op.domain}
                    </Text>
                    <XStack px="$2" py={2} rounded="$2" bg="$hover">
                      <Text fontSize="$1" fontFamily="$mono" color="$soft">
                        {op.axis}
                      </Text>
                    </XStack>
                    <Text fontSize="$1" fontFamily="$mono" color="$quiet">
                      +{Math.round(op.expected_improvement * 100)}% expected · score {op.priority_score.toFixed(2)}
                    </Text>
                  </XStack>
                  <Text fontSize="$2" color="$soft">
                    {op.proposed_approach}
                  </Text>
                </YStack>
                <Button size="sm" variant="outline" onPress={() => onLaunchOpportunity(op)}>
                  {t('Pre-register & Run')}
                </Button>
              </XStack>
            ))}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}
