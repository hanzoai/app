'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Server } from 'lucide-react'
import { useAi } from '@hanzo/ai/react'
import { useIam, useOrganizations } from '@hanzo/iam/react'
import type { AppModContext, AppModPaneProps } from '@hanzo/mod'
import { Button, Spinner, Text, XStack, YStack } from '@hanzo/ui'
import { fetchClusterSnapshot, resolveClusterApiBase, runClusterDiagnostic } from './api'
import { ClusterTopBar } from './ClusterTopBar'
import type { ClusterSnapshot, DiagnosticResult } from './types'

export interface ClusterModPaneProps extends AppModPaneProps {
  /** Optional initial snapshot for deterministic SSR / unit tests. */
  initialSnapshot?: ClusterSnapshot
  /** Optional custom fetch function for tests. */
  fetchFn?: typeof fetch
  /** Disable automatic initial fetch on mount (useful for controlled tests). */
  autoLoad?: boolean
}

function useOptionalAiClient() {
  try {
    return useAi()
  } catch {
    return null
  }
}

export function ClusterModPane({
  context,
  initialSnapshot,
  fetchFn,
  autoLoad = true,
}: ClusterModPaneProps) {
  const iam = useIam()
  const { currentOrg } = useOrganizations()
  const aiClient = useOptionalAiClient()

  const resolvedOrg = currentOrg as { id?: string; name?: string; displayName?: string } | null
  const effectiveContext = useMemo<AppModContext>(() => {
    const apiBase = resolveClusterApiBase(context.apiBase)
    return {
      ...context,
      apiBase,
      accessToken: context.accessToken ?? iam.accessToken ?? null,
      orgId: context.orgId ?? resolvedOrg?.id ?? resolvedOrg?.name,
      orgName: context.orgName ?? resolvedOrg?.displayName ?? resolvedOrg?.name,
    }
  }, [context, iam.accessToken, resolvedOrg?.id, resolvedOrg?.name, resolvedOrg?.displayName])

  const [snapshot, setSnapshot] = useState<ClusterSnapshot | null>(initialSnapshot ?? null)
  const [loading, setLoading] = useState<boolean>(!initialSnapshot && autoLoad)
  const [diagnosing, setDiagnosing] = useState<boolean>(false)
  const [diagnostic, setDiagnostic] = useState<DiagnosticResult | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    const next = await fetchClusterSnapshot({
      apiBase: effectiveContext.apiBase,
      accessToken: effectiveContext.accessToken,
      orgId: effectiveContext.orgId,
      fetchFn,
    })
    setSnapshot(next)
    setLoading(false)
  }, [effectiveContext.apiBase, effectiveContext.accessToken, effectiveContext.orgId, fetchFn])

  useEffect(() => {
    if (!autoLoad || initialSnapshot) return
    let active = true
    setLoading(true)
    void fetchClusterSnapshot({
      apiBase: effectiveContext.apiBase,
      accessToken: effectiveContext.accessToken,
      orgId: effectiveContext.orgId,
      fetchFn,
    }).then((next) => {
      if (!active) return
      setSnapshot(next)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [autoLoad, initialSnapshot, effectiveContext.apiBase, effectiveContext.accessToken, effectiveContext.orgId, fetchFn])

  const handleDiagnose = useCallback(async () => {
    if (!snapshot) return
    setDiagnosing(true)
    const checkedAt = new Date().toISOString()
    try {
      if (aiClient && !fetchFn) {
        const completion = await aiClient.chat.completions.create({
          model: 'enso-auto',
          messages: [
            { role: 'system', content: 'You are a concise site reliability assistant.' },
            {
              role: 'user',
              content: `Summarize this live Hanzo cluster snapshot in 2-3 sentences: ${JSON.stringify({
                status: snapshot.status,
                error: snapshot.error,
                partialError: snapshot.partialError,
                nodes: snapshot.nodes,
                services: snapshot.services,
              })}`,
            },
          ],
          max_tokens: 180,
        })
        const content = completion.choices?.[0]?.message?.content
        const text = typeof content === 'string' ? content.trim() : ''
        if (!text) {
          setDiagnostic({ ok: false, summary: null, error: 'AI diagnostic returned an empty response.', checkedAt })
        } else {
          setDiagnostic({ ok: true, summary: text, error: null, checkedAt })
        }
      } else {
        const res = await runClusterDiagnostic(snapshot, {
          apiBase: effectiveContext.apiBase,
          accessToken: effectiveContext.accessToken,
          orgId: effectiveContext.orgId,
          fetchFn,
        })
        setDiagnostic(res)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setDiagnostic({
        ok: false,
        summary: null,
        error: `AI diagnostic error: ${msg || 'request failed'}`,
        checkedAt,
      })
    } finally {
      setDiagnosing(false)
    }
  }, [aiClient, effectiveContext.accessToken, effectiveContext.apiBase, effectiveContext.orgId, fetchFn, snapshot])

  const status = loading && !snapshot ? 'loading' : (snapshot?.status ?? 'idle')
  const onlineNodes = snapshot ? snapshot.nodes.filter((n) => n.health === 'online').length : undefined
  const totalNodes = snapshot ? snapshot.nodes.length : undefined

  return (
    <YStack flex={1} minH={0} data-slot="cluster-mod-pane" data-status={status}>
      <ClusterTopBar
        context={effectiveContext}
        status={status}
        onlineNodes={onlineNodes}
        totalNodes={totalNodes}
        latencyMs={snapshot?.latencyMs ?? null}
        onRefresh={refresh}
        refreshing={loading}
        onDiagnose={snapshot ? handleDiagnose : undefined}
        diagnosing={diagnosing}
      />

      <YStack flex={1} minH={0} p="$4" gap="$4" overflow="scroll">
        {loading && !snapshot ? (
          <YStack items="center" justify="center" gap="$2" py="$6" data-slot="cluster-loading">
            <Spinner size={24} color="$color10" />
            <Text fontSize="$3" color="$color10">
              Querying live runtime telemetry…
            </Text>
          </YStack>
        ) : null}

        {snapshot?.status === 'unauthenticated' ? (
          <YStack gap="$2" p="$4" borderWidth={1} borderColor="$borderColor" rounded="$3" data-slot="cluster-unauthenticated">
            <Text fontSize="$4" fontWeight="600" color="$color12">
              Authentication required
            </Text>
            <Text fontSize="$3" color="$color11">
              {snapshot.error ?? 'Sign in to inspect live cluster and runtime status.'}
            </Text>
          </YStack>
        ) : null}

        {snapshot?.status === 'error' ? (
          <YStack gap="$2" p="$4" borderWidth={1} borderColor="$borderColor" rounded="$3" data-slot="cluster-error">
            <Text fontSize="$4" fontWeight="600" color="$color12">
              Cluster telemetry unavailable
            </Text>
            <Text fontSize="$3" color="$color11">
              {snapshot.error ?? 'Failed to load cluster telemetry.'}
            </Text>
            <XStack pt="$1">
              <Button size="sm" rounded={999} onPress={refresh}>
                Retry
              </Button>
            </XStack>
          </YStack>
        ) : null}

        {snapshot?.partialError ? (
          <YStack gap="$1" p="$3" borderWidth={1} borderColor="$borderColor" rounded="$3" data-slot="cluster-partial-error">
            <Text fontSize="$3" fontWeight="600" color="$color12">
              Partial telemetry warning
            </Text>
            <Text fontSize="$2" color="$color11">
              {snapshot.partialError}
            </Text>
          </YStack>
        ) : null}

        {diagnostic ? (
          <YStack
            gap="$1"
            p="$3"
            borderWidth={1}
            borderColor="$borderColor"
            rounded="$3"
            data-slot={diagnostic.ok ? 'cluster-diagnostic-ok' : 'cluster-diagnostic-error'}
          >
            <Text fontSize="$3" fontWeight="600" color="$color12">
              {diagnostic.ok ? 'AI Runtime Diagnostic' : 'AI Diagnostic Failed'}
            </Text>
            <Text fontSize="$3" color="$color11">
              {diagnostic.ok ? diagnostic.summary : diagnostic.error}
            </Text>
          </YStack>
        ) : null}

        {snapshot && (snapshot.status === 'connected' || snapshot.status === 'degraded') ? (
          <>
            <YStack gap="$2" data-slot="cluster-nodes-section">
              <Text fontSize="$4" fontWeight="600" color="$color12">
                Fleet Workers ({snapshot.nodes.length})
              </Text>
              {snapshot.nodes.length === 0 ? (
                <Text fontSize="$3" color="$color10">
                  No live fleet workers reported by /v1/fleet/workers.
                </Text>
              ) : (
                <YStack gap="$2">
                  {snapshot.nodes.map((node) => (
                    <XStack
                      key={node.id}
                      items="center"
                      gap="$3"
                      p="$3"
                      borderWidth={1}
                      borderColor="$borderColor"
                      rounded="$3"
                      data-slot="cluster-node-row"
                      data-health={node.health}
                    >
                      <Server size={16} aria-hidden />
                      <YStack flex={1} minW={0}>
                        <Text fontSize="$3" fontWeight="500" color="$color12" numberOfLines={1}>
                          {node.name}
                        </Text>
                        <Text fontSize="$2" color="$color10" numberOfLines={1}>
                          {[node.role, node.backend, node.region].filter(Boolean).join(' · ') || node.id}
                        </Text>
                      </YStack>
                      <Text fontSize="$2" color="$color11">
                        {node.health}
                      </Text>
                    </XStack>
                  ))}
                </YStack>
              )}
            </YStack>

            <YStack gap="$2" data-slot="cluster-services-section">
              <Text fontSize="$4" fontWeight="600" color="$color12">
                Platform Services ({snapshot.services.length})
              </Text>
              {snapshot.services.length === 0 ? (
                <Text fontSize="$3" color="$color10">
                  No service checks returned by /v1/platform/health.
                </Text>
              ) : (
                <YStack gap="$2">
                  {snapshot.services.map((svc) => (
                    <XStack
                      key={svc.id}
                      items="center"
                      gap="$3"
                      p="$3"
                      borderWidth={1}
                      borderColor="$borderColor"
                      rounded="$3"
                      data-slot="cluster-service-row"
                      data-health={svc.health}
                    >
                      <YStack flex={1} minW={0}>
                        <Text fontSize="$3" fontWeight="500" color="$color12">
                          {svc.name}
                        </Text>
                        {svc.detail ? (
                          <Text fontSize="$2" color="$color10">
                            {svc.detail}
                          </Text>
                        ) : null}
                      </YStack>
                      <Text fontSize="$2" color="$color11">
                        {svc.health}
                      </Text>
                    </XStack>
                  ))}
                </YStack>
              )}
            </YStack>
          </>
        ) : null}

        <Text fontSize="$2" color="$color10" data-slot="cluster-api-origin">
          Gateway: {effectiveContext.apiBase}
        </Text>
      </YStack>
    </YStack>
  )
}
