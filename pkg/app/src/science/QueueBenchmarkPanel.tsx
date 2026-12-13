'use client'

import { useEffect, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { XStack, YStack } from '@hanzo/gui'
import { Button, Input, Text } from '@hanzo/ui'
import { CheckCircle2, Layers, Play, ShieldAlert, X } from 'lucide-react'
import { activeProject, enqueueResearchJob } from './api'
import {
  RESEARCH_MODEL_PRESETS,
  type BenchmarkRecord,
  type LinkedMachine,
  type ResearchExecutionMode,
  type ResearchProgramSummary,
  type ResearchQueueItem,
  type ResearchQueuePriority,
  type StudyRecord,
} from './types'

const BENCHMARK_PRESETS: readonly { id: string; dataset: string; command: string }[] = [
  { id: 'eval-suite', dataset: 'hf://hanzoai/eval-suite', command: 'hanzo-research bench --suite eval --json' },
  { id: 'swe-bench', dataset: 'hf://princeton-nlp/SWE-bench_Verified', command: 'hanzo-research bench --benchmark swe-bench --json' },
  { id: 'kernel-bench', dataset: 'hf://ScalingIntelligence/KernelBench', command: 'hanzo-research bench --benchmark kernel-bench --json' },
  { id: 'mmlu-pro', dataset: 'hf://TIGER-Lab/MMLU-Pro', command: 'hanzo-research bench --benchmark mmlu-pro --json' },
]

export interface QueueBenchmarkPanelProps {
  programs?: readonly ResearchProgramSummary[]
  studies?: readonly StudyRecord[]
  benchmarks?: readonly BenchmarkRecord[]
  machines?: readonly LinkedMachine[]
  defaultProgram?: string
  defaultStudy?: string
  defaultTargetDevice?: string
  onEnqueued?: (item: ResearchQueueItem) => void
  onClose?: () => void
}

export function QueueBenchmarkPanel({
  programs = [],
  studies = [],
  benchmarks = [],
  machines = [],
  defaultProgram,
  defaultStudy,
  defaultTargetDevice,
  onEnqueued,
  onClose,
}: QueueBenchmarkPanelProps) {
  const { t } = useI18n()

  const [program, setProgram] = useState(defaultProgram ?? activeProject())
  const [study, setStudy] = useState(defaultStudy ?? '')
  const [benchmark, setBenchmark] = useState('eval-suite')
  const [command, setCommand] = useState('')
  const [dataset, setDataset] = useState('hf://hanzoai/eval-suite')
  const [split, setSplit] = useState('test')
  const [maxSamples, setMaxSamples] = useState('')
  const [paramsJson, setParamsJson] = useState('')
  const [model, setModel] = useState<string>('zen7')
  const [priority, setPriority] = useState<ResearchQueuePriority>('normal')
  const [executionMode, setExecutionMode] = useState<ResearchExecutionMode>('weave')
  const [targetDevice, setTargetDevice] = useState(defaultTargetDevice ?? 'any')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (defaultProgram !== undefined) setProgram(defaultProgram)
  }, [defaultProgram])

  useEffect(() => {
    if (defaultStudy !== undefined) setStudy(defaultStudy)
  }, [defaultStudy])

  useEffect(() => {
    if (defaultTargetDevice !== undefined) setTargetDevice(defaultTargetDevice)
  }, [defaultTargetDevice])

  const selectBenchmarkPreset = (id: string, suggestedDataset?: string, suggestedCmd?: string) => {
    setBenchmark(id)
    if (suggestedDataset) setDataset(suggestedDataset)
    if (suggestedCmd !== undefined) setCommand(suggestedCmd)
  }

  const handleSubmit = async () => {
    setError(null)
    setNotice(null)

    if (!benchmark.trim() && !command.trim()) {
      setError(t('Enter a benchmark ID or custom command.'))
      return
    }
    if (!dataset.trim()) {
      setError(t('Enter a dataset URI, HuggingFace ID, S3 path, or local path.'))
      return
    }
    if (!model.trim()) {
      setError(t('Select a Zen7 model or enter a custom checkpoint/model ID.'))
      return
    }

    let parsedMaxSamples: number | null = null
    if (maxSamples.trim()) {
      const n = Number(maxSamples.trim())
      if (!Number.isFinite(n) || n <= 0) {
        setError(t('max_samples must be a positive integer.'))
        return
      }
      parsedMaxSamples = Math.floor(n)
    }

    let parsedParams: Record<string, unknown> | undefined
    if (paramsJson.trim()) {
      try {
        const val = JSON.parse(paramsJson.trim()) as unknown
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          setError(t('Params JSON must be a JSON object (e.g. {"temperature": 0}).'))
          return
        }
        parsedParams = val as Record<string, unknown>
      } catch {
        setError(t('Invalid Params JSON syntax.'))
        return
      }
    }

    setBusy(true)
    try {
      const queued = await enqueueResearchJob({
        project: program.trim() || activeProject(),
        program: program.trim() || undefined,
        study: study.trim() || undefined,
        benchmark: benchmark.trim() || 'custom',
        command: command.trim() || undefined,
        dataset: dataset.trim(),
        split: split.trim() || 'test',
        max_samples: parsedMaxSamples,
        params: parsedParams,
        model: model.trim(),
        priority,
        execution_mode: executionMode,
        target_device: targetDevice.trim() || 'any',
      })
      setNotice(
        `Queued ${queued.id} (${queued.model} · ${queued.benchmark} · ${queued.priority} · ${queued.execution_mode} → ${queued.target_device})`,
      )
      onEnqueued?.(queued)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <YStack
      data-slot="queue-benchmark-panel"
      p="$4"
      rounded="$4"
      borderWidth={1}
      borderColor="var(--border-strong)"
      bg="$panel"
      gap="$3.5"
    >
      <XStack items="center" justify="space-between" flexWrap="wrap" gap="$2">
        <XStack items="center" gap="$2">
          <Layers size={16} aria-hidden />
          <YStack>
            <Text fontSize="$3" fontWeight="600" color="$ink">
              {t('Queue Next Test / Benchmark')}
            </Text>
            <Text fontSize="$1" color="$quiet">
              {t('Schedule an arbitrary dataset + Zen7 / custom model run into the orderly GPU weaving queue')}
            </Text>
          </YStack>
        </XStack>
        {onClose ? (
          <Button size="sm" variant="ghost" data-slot="queue-panel-close" onPress={onClose}>
            <X size={14} aria-hidden />
            {t('Close')}
          </Button>
        ) : null}
      </XStack>

      {error ? (
        <XStack p="$2.5" rounded="$3" bg="$hover" items="center" gap="$2" data-slot="queue-panel-error">
          <ShieldAlert size={14} aria-hidden />
          <Text fontSize="$1" color="$ink">
            {error}
          </Text>
        </XStack>
      ) : null}

      {notice ? (
        <XStack p="$2.5" rounded="$3" bg="$raised" items="center" gap="$2" data-slot="queue-panel-notice">
          <CheckCircle2 size={14} aria-hidden />
          <Text fontSize="$1" color="$ink">
            {notice}
          </Text>
        </XStack>
      ) : null}

      {/* Program / Project + Study */}
      <XStack gap="$2.5" flexWrap="wrap">
        <YStack flex={1} minW={200} gap="$1">
          <Text fontSize="$1" fontWeight="500" color="$quiet">
            {t('Program / Project')}
          </Text>
          <Input
            data-slot="queue-program-input"
            placeholder={t('Program or project slug')}
            value={program}
            onChangeText={setProgram}
          />
          {programs.length > 0 ? (
            <XStack gap="$1" flexWrap="wrap" pt="$0.5">
              {programs.slice(0, 4).map((p) => (
                <XStack
                  key={p.id}
                  render="button"
                  onClick={() => setProgram(p.project || p.id)}
                  px="$2"
                  py={2}
                  rounded="$2"
                  borderWidth={1}
                  borderColor={program === (p.project || p.id) ? 'var(--border-strong)' : '$edge'}
                  bg={program === (p.project || p.id) ? '$raised' : 'transparent'}
                  cursor="pointer"
                >
                  <Text fontSize="$1" fontFamily="$mono" color="$soft">
                    {p.title || p.id}
                  </Text>
                </XStack>
              ))}
            </XStack>
          ) : null}
        </YStack>

        <YStack flex={1} minW={200} gap="$1">
          <Text fontSize="$1" fontWeight="500" color="$quiet">
            {t('Study (optional)')}
          </Text>
          <Input
            data-slot="queue-study-input"
            placeholder={t('Optional study ID')}
            value={study}
            onChangeText={setStudy}
          />
          {studies.length > 0 ? (
            <XStack gap="$1" flexWrap="wrap" pt="$0.5">
              {studies.slice(0, 4).map((s) => (
                <XStack
                  key={s.id}
                  render="button"
                  onClick={() => setStudy(s.id)}
                  px="$2"
                  py={2}
                  rounded="$2"
                  borderWidth={1}
                  borderColor={study === s.id ? 'var(--border-strong)' : '$edge'}
                  bg={study === s.id ? '$raised' : 'transparent'}
                  cursor="pointer"
                >
                  <Text fontSize="$1" fontFamily="$mono" color="$soft">
                    {s.id}
                  </Text>
                </XStack>
              ))}
            </XStack>
          ) : null}
        </YStack>
      </XStack>

      {/* Benchmark ID / Harness Preset & Custom Command */}
      <YStack gap="$1.5">
        <Text fontSize="$1" fontWeight="500" color="$quiet">
          {t('Benchmark ID / Harness Preset')}
        </Text>
        <XStack gap="$1.5" flexWrap="wrap">
          {BENCHMARK_PRESETS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={benchmark === p.id ? 'outline' : 'ghost'}
              bg={benchmark === p.id ? '$raised' : 'transparent'}
              data-slot={`queue-benchmark-preset-${p.id}`}
              onPress={() => selectBenchmarkPreset(p.id, p.dataset, p.command)}
            >
              {p.id}
            </Button>
          ))}
          {benchmarks
            .filter((b) => !BENCHMARK_PRESETS.some((p) => p.id === b.id))
            .slice(0, 4)
            .map((b) => (
              <Button
                key={b.id}
                size="sm"
                variant={benchmark === b.id ? 'outline' : 'ghost'}
                bg={benchmark === b.id ? '$raised' : 'transparent'}
                onPress={() => selectBenchmarkPreset(b.id, b.dataset || undefined)}
              >
                {b.id}
              </Button>
            ))}
          <Button
            size="sm"
            variant={benchmark === 'custom' ? 'outline' : 'ghost'}
            bg={benchmark === 'custom' ? '$raised' : 'transparent'}
            data-slot="queue-benchmark-preset-custom"
            onPress={() => selectBenchmarkPreset('custom', undefined, '')}
          >
            {t('custom')}
          </Button>
        </XStack>
        <XStack gap="$2.5" flexWrap="wrap">
          <YStack flex={1} minW={180}>
            <Input
              data-slot="queue-benchmark-input"
              placeholder={t('Benchmark ID (e.g. eval-suite, custom-eval)')}
              value={benchmark}
              onChangeText={setBenchmark}
            />
          </YStack>
          <YStack flex={2} minW={240}>
            <Input
              data-slot="queue-command-input"
              placeholder={t('Custom harness command (optional, e.g. python3 eval.py --json)')}
              value={command}
              onChangeText={setCommand}
            />
          </YStack>
        </XStack>
      </YStack>

      {/* Arbitrary Dataset URI + Split + Max Samples + Params JSON */}
      <YStack gap="$1.5">
        <Text fontSize="$1" fontWeight="500" color="$quiet">
          {t('Dataset URI / HuggingFace ID / S3 Path / Local Path')}
        </Text>
        <XStack gap="$2.5" flexWrap="wrap">
          <YStack flex={3} minW={260}>
            <Input
              data-slot="queue-dataset-input"
              placeholder={t('hf://org/dataset, s3://bucket/path, https://..., or /data/eval.jsonl')}
              value={dataset}
              onChangeText={setDataset}
            />
          </YStack>
          <YStack width={110}>
            <Input
              data-slot="queue-split-input"
              placeholder={t('Split (test)')}
              value={split}
              onChangeText={setSplit}
            />
          </YStack>
          <YStack width={130}>
            <Input
              data-slot="queue-max-samples-input"
              placeholder={t('Max samples')}
              value={maxSamples}
              onChangeText={setMaxSamples}
            />
          </YStack>
        </XStack>
        <Input
          data-slot="queue-params-input"
          placeholder={t('Optional params JSON (e.g. {"temperature": 0, "top_p": 0.95})')}
          value={paramsJson}
          onChangeText={setParamsJson}
        />
      </YStack>

      {/* Model Selector (Zen7 family + custom checkpoint) */}
      <YStack gap="$1.5">
        <Text fontSize="$1" fontWeight="500" color="$quiet">
          {t('Model / Checkpoint')}
        </Text>
        <XStack gap="$1.5" flexWrap="wrap" items="center">
          {RESEARCH_MODEL_PRESETS.map((preset) => (
            <Button
              key={preset}
              size="sm"
              variant={model === preset ? 'outline' : 'ghost'}
              bg={model === preset ? '$raised' : 'transparent'}
              data-slot={`queue-model-preset-${preset}`}
              aria-pressed={model === preset}
              onPress={() => setModel(preset)}
            >
              {preset}
            </Button>
          ))}
          <YStack flex={1} minW={220}>
            <Input
              data-slot="queue-model-input"
              placeholder={t('Model or custom checkpoint ID (e.g. zen7, hf://org/ckpt)')}
              value={model}
              onChangeText={setModel}
            />
          </YStack>
        </XStack>
      </YStack>

      {/* Priority, Execution Mode, Target Linked Device */}
      <XStack gap="$4" flexWrap="wrap" items="flex-start">
        <YStack gap="$1">
          <Text fontSize="$1" fontWeight="500" color="$quiet">
            {t('Priority')}
          </Text>
          <XStack gap="$1.5">
            {(['high', 'normal', 'low'] as const).map((p) => (
              <Button
                key={p}
                size="sm"
                variant={priority === p ? 'outline' : 'ghost'}
                bg={priority === p ? '$raised' : 'transparent'}
                data-slot={`queue-priority-${p}`}
                aria-pressed={priority === p}
                onPress={() => setPriority(p)}
              >
                {p}
              </Button>
            ))}
          </XStack>
        </YStack>

        <YStack gap="$1">
          <Text fontSize="$1" fontWeight="500" color="$quiet">
            {t('Execution Mode')}
          </Text>
          <XStack gap="$1.5" flexWrap="wrap">
            <Button
              size="sm"
              variant={executionMode === 'weave' ? 'outline' : 'ghost'}
              bg={executionMode === 'weave' ? '$raised' : 'transparent'}
              data-slot="queue-mode-weave"
              aria-pressed={executionMode === 'weave'}
              onPress={() => setExecutionMode('weave')}
            >
              {t('Weave on live served endpoint')}
            </Button>
            <Button
              size="sm"
              variant={executionMode === 'dedicated' ? 'outline' : 'ghost'}
              bg={executionMode === 'dedicated' ? '$raised' : 'transparent'}
              data-slot="queue-mode-dedicated"
              aria-pressed={executionMode === 'dedicated'}
              onPress={() => setExecutionMode('dedicated')}
            >
              {t('Dedicated GPU headroom')}
            </Button>
          </XStack>
        </YStack>
      </XStack>

      <YStack gap="$1.5">
        <Text fontSize="$1" fontWeight="500" color="$quiet">
          {t('Target Linked Device')}
        </Text>
        <XStack gap="$1.5" flexWrap="wrap" items="center">
          <Button
            size="sm"
            variant={targetDevice === 'any' ? 'outline' : 'ghost'}
            bg={targetDevice === 'any' ? '$raised' : 'transparent'}
            data-slot="queue-target-any"
            onPress={() => setTargetDevice('any')}
          >
            any
          </Button>
          {machines.map((m) => (
            <Button
              key={m.id}
              size="sm"
              variant={targetDevice === m.id ? 'outline' : 'ghost'}
              bg={targetDevice === m.id ? '$raised' : 'transparent'}
              data-slot={`queue-target-${m.id}`}
              onPress={() => setTargetDevice(m.id)}
            >
              {m.id}
            </Button>
          ))}
          <YStack width={200}>
            <Input
              data-slot="queue-target-input"
              placeholder={t('Device ID or any')}
              value={targetDevice}
              onChangeText={setTargetDevice}
            />
          </YStack>
        </XStack>
      </YStack>

      <XStack justify="flex-end" pt="$1">
        <Button
          size="sm"
          data-slot="queue-submit-btn"
          disabled={busy}
          onPress={() => void handleSubmit()}
        >
          <Play size={14} aria-hidden />
          {busy ? t('Queueing…') : t('Queue Benchmark Job')}
        </Button>
      </XStack>
    </YStack>
  )
}
