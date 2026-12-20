'use client'

import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@hanzo/i18n/react'
import { ArrowLeft, CalendarClock, ChevronRight, FileText, Plus, RefreshCw, Search } from 'lucide-react'
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Spinner, Text, Textarea, XStack, YStack } from '@hanzo/ui'
import { useOrg } from '../host'
import { BAD, GOOD } from '../lib/mix'
import { bearer } from '../lib/session'
import { cms, due, fieldOf, labels, maxRows, move, outcome, queue, read, save, types, type Doc, type Graph, type Item, type Kind, type State } from './editorial'

const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)
const value = (d: Doc, key: string) => typeof d[key] === 'string' ? d[key] as string : ''
const date = (when: number | string) => new Date(when).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const kinds = Object.keys(types) as Kind[]
const actions = { draft: 'Return to draft', in_review: 'Send for review', approved: 'Approve', queued: 'Queue', published: 'Publish', archived: 'Archive' }

function KindPicker({ selected, choose, all }: { selected: string; choose: (v: string) => void; all?: boolean }) {
  const { t } = useI18n()
  return <Select value={selected} onValueChange={choose}>
    <SelectTrigger aria-label={t('Content type')} width="100%"><SelectValue /></SelectTrigger>
    <SelectContent>
      {all && <SelectItem value="all">{t('All types')}</SelectItem>}
      {kinds.map(k => <SelectItem key={k} value={k}>{t(types[k])}</SelectItem>)}
    </SelectContent>
  </Select>
}

export function EditorialQueue() {
  const org = useOrg()
  const { t } = useI18n()
  if (!org.id || !bearer()) return <YStack p="$5" data-slot="cms-access">
    <Text color="$soft">{t('Sign in and choose a workspace to view the publish queue.')}</Text>
  </YStack>
  return <Queue key={org.id} org={org.id} workspace={org.name || org.id} />
}

function Queue({ org, workspace }: { org: string; workspace: string }) {
  const { t } = useI18n()
  const [data, setData] = useState<Awaited<ReturnType<typeof queue>>>()
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [selection, open] = useState<Item | 'new'>()
  const [filter, setFilter] = useState<State | 'all'>('all')
  const [type, setType] = useState('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  useEffect(() => {
    const ctl = new AbortController()
    setError('')
    setData(undefined)
    queue(org, ctl.signal).then(next => {
      if (!ctl.signal.aborted) setData(next)
    }).catch(e => { if (!ctl.signal.aborted) setError(errorText(e)) })
    return () => ctl.abort()
  }, [org, reload])
  const refresh = () => setReload(n => n + 1)
  const rows = (data?.items || []).filter(r => (type === 'all' || r.doctype === type) &&
    [r.name, r.title, r.project].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const shown = rows.filter(r => filter === 'all' || r.status === filter)
  function done(result?: string) {
    open(undefined)
    if (result) {
      setMessage(result)
      setFilter('all')
      setQuery('')
      setType('all')
      refresh()
    }
  }
  return <YStack key={selection ? 'editor' : 'list'} flex={1} minW={0} minH={0} overflowY="auto" overflowX="hidden" data-slot="cms-queue">
    <YStack width="100%" maxW={1040} self="center" p="$4" gap="$4">
      {selection && data ? <Editor org={org} workspace={workspace} graph={data.graph} item={selection === 'new' ? undefined : selection}
        initialKind={type === 'all' ? 'cms.Post' : type as Kind} done={done} /> : <>
        <XStack items="center" justify="space-between" flexWrap="wrap" gap="$3">
          <YStack gap="$1" minW={0}>
            <Text fontSize="$2" color="$soft" numberOfLines={1}>{workspace} · CMS</Text>
            <Text fontSize="$7" fontWeight="600" color="$ink">{t('Publish queue')}</Text>
          </YStack>
          <XStack items="center" gap="$2">
            <Button variant="ghost" aria-label={t('Refresh queue')} data-slot="cms-refresh" onPress={refresh}>
              <RefreshCw size={16} aria-hidden />
            </Button>
            <Button rounded={999} disabled={!data} onPress={() => open('new')} data-slot="cms-create">
              <Plus size={16} aria-hidden />{t('New draft')}
            </Button>
          </XStack>
        </XStack>
        {message ? <Text role="status" color="$ink" fontSize="$3">{message}</Text> : null}
        {error ? <Text role="alert" color={BAD}>{error}</Text> : !data ? <Spinner size={24} /> : <>
          <XStack gap="$2" items="center" flexWrap="wrap">
            <XStack flex={1} flexBasis={230} minW={0} items="center" gap="$2" borderWidth={1} borderColor="$edge" rounded="$3" px="$3">
              <Search size={15} aria-hidden />
              <Input flex={1} minW={0} bg="transparent" borderWidth={0} aria-label={t('Search content')}
                placeholder={t('Find a title, name or project')} value={query} onChangeText={setQuery} />
            </XStack>
            <YStack width={185} maxW="100%"><KindPicker selected={type} choose={setType} all /></YStack>
          </XStack>
          <XStack gap="$1.5" flexWrap="wrap" role="group" aria-label={t('Review state')}>
            {(['all' as const, ...data.graph.states]).map(s =>
              <Button key={s} data-slot={'cms-filter-' + s} size="sm" rounded={999} variant={filter === s ? 'secondary' : 'ghost'}
                aria-pressed={filter === s} onPress={() => { setFilter(s); setLimit(40) }}>
                {s === 'all' ? t('All') : t(labels[s])} · {s === 'all' ? rows.length : rows.filter(r => r.status === s).length}
              </Button>)}
          </XStack>
          {data.items.length === maxRows ? <Text color="$soft" fontSize="$2">{t('Showing the 1,000 most recently updated items.')}</Text> : null}
          {shown.length ? <YStack borderWidth={1} borderColor="$edge" rounded="$4" overflow="hidden">
            {shown.slice(0, limit).map((r, i) => <XStack key={JSON.stringify([r.doctype, r.name])}
              render="button" data-slot="cms-item" onClick={() => open(r)} hoverStyle={{ bg: '$hover' }}
              bg="transparent" cursor="pointer" items="center" flexWrap="wrap" gap="$3" p="$3.5"
              borderTopWidth={i ? 1 : 0} borderColor="$edge" $platform-web={{ textAlign: 'left' }}>
              <YStack flex={1} flexBasis={250} minW={0} maxW="100%" gap="$1">
                <Text fontWeight="600" fontSize="$3" color="$ink" numberOfLines={2}>{r.title || r.name}</Text>
                <Text fontSize="$2" color="$soft" numberOfLines={1}>{[t(types[r.doctype]), r.project, date(r.updatedAt * 1000)].filter(Boolean).join(' · ')}</Text>
              </YStack>
              <XStack items="center" gap="$2" flexWrap="wrap" maxW="100%">
                {r.status === 'queued' ? <Text color="$soft" fontSize="$2">
                  {r.scheduleAt ? date(r.scheduleAt) : t('No date set')}
                </Text> : null}
                <XStack px="$2.5" py="$1" rounded={999} bg="$hover">
                  <Text fontSize="$2" color={due(r) || r.status === 'published' ? GOOD : '$ink'}>
                    {due(r) ? t('Due now') : t(labels[r.status])}
                  </Text>
                </XStack>
                <ChevronRight size={15} aria-hidden />
              </XStack>
            </XStack>)}
          </YStack> : <YStack py="$8" items="center" gap="$3">
            <FileText size={24} aria-hidden />
            <Text color="$soft">{data.items.length ? t('No content matches these filters.') : t('No content in this workspace yet.')}</Text>
          </YStack>}
          {shown.length > limit ? <Button variant="outline" onPress={() => setLimit(n => n + 40)}>{t('Show more')}</Button> : null}
          <Text color="$soft" fontSize="$2">{t('Scheduled items stay queued until an editor publishes them. Times use your local time zone.')}</Text>
        </>}
      </>}
    </YStack>
  </YStack>
}

function Editor({ org, workspace, graph, item, initialKind, done }: {
  org: string; workspace: string; graph: Graph; item?: Item; initialKind: Kind; done: (result?: string) => void
}) {
  const { t } = useI18n()
  const [kind, setKind] = useState(item?.doctype || initialKind)
  const [doc, setDoc] = useState<Doc>(item ? undefined : {})
  const [changes, edit] = useState<Record<string, string>>({})
  const [scheduleAt, setSchedule] = useState('')
  const [pending, confirm] = useState<State>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, clock] = useState(Date.now)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    controller.current = ctl
    if (item) read(org, item, ctl.signal).then(d => {
      if (!ctl.signal.aborted) setDoc(d)
    }).catch(e => { if (!ctl.signal.aborted) setError(errorText(e)) })
    return () => ctl.abort()
  }, [item, org])
  useEffect(() => {
    if (item?.status !== 'queued' || !item.scheduleAt) return
    const ms = Date.parse(item.scheduleAt) - Date.now()
    if (ms > 0 && ms <= 2147483647) {
      const timer = setTimeout(() => clock(Date.now()), ms + 1)
      return () => clearTimeout(timer)
    }
  }, [item])
  const editable = !item || item.status === graph.initial
  const dirty = !!Object.keys(changes).length
  const get = (key: string) => changes[key] ?? value(doc || {}, key)
  async function perform(to?: State) {
    const ctl = controller.current
    if (!ctl || !doc || busy || ctl.signal.aborted) return
    setBusy(true)
    setError('')
    try {
      if (to && item) {
        const receipt = await move(org, graph, item, doc, to, scheduleAt, ctl.signal)
        if (!ctl.signal.aborted) done(outcome(receipt))
      } else {
        const patch = { ...changes, title: get('title').trim() }
        if (!item && cms(kind) && !get('slug').trim()) throw Error(t('Enter a URL slug.'))
        if (!item && !cms(kind) && !get('name').trim()) throw Error(t('Enter a document name.'))
        const saved = await save(org, kind, patch, ctl.signal, item, doc)
        if (!ctl.signal.aborted) done(t('Draft saved') + ' · ' + saved.name)
      }
    } catch (e) {
      if (!ctl.signal.aborted) { setError(errorText(e)); confirm(undefined); setBusy(false) }
    }
  }
  function field(key: string, label: string, rows?: number) {
    const attrs = { value: get(key), 'aria-label': t(label), disabled: busy,
      onChangeText: (v: string) => edit(prev => ({ ...prev, [key]: v })) }
    return <YStack key={key} gap="$1.5" minW={0}>
      <Text fontSize="$2" color="$soft">{t(label)}</Text>
      {editable && !(item && key === 'slug') ? rows ? <Textarea {...attrs} rows={rows} /> : <Input {...attrs} />
        : <Text color="$ink" selectable whiteSpace="pre-wrap">{get(key) || '—'}</Text>}
    </YStack>
  }
  return <YStack gap="$4" width="100%" maxW={760} self="center" minW={0} data-slot="cms-editor">
    <XStack justify="space-between" items="center" flexWrap="wrap" gap="$2">
      <Button variant="ghost" disabled={busy} onPress={() => {
        if (!dirty || window.confirm(t('Discard unsaved edits?'))) done()
      }}><ArrowLeft size={16} aria-hidden />{t('Queue')}</Button>
      <Text color="$soft" fontSize="$2">{workspace} · {item ? t(labels[item.status]) : t('New draft')}</Text>
    </XStack>
    {item ? <YStack gap="$1">
      <Text fontSize="$6" color="$ink" fontWeight="600">{item.title || item.name}</Text>
      <Text fontSize="$2" color="$soft">{t(types[item.doctype])} · {item.name} · {date(item.updatedAt * 1000)}</Text>
      {item.publishedAt && <Text color="$soft">{t('Published')} · {date(item.publishedAt)}</Text>}
    </YStack> : <KindPicker selected={kind} choose={k => {
      if (!busy && (!dirty || window.confirm(t('Discard edits and switch content type?')))) { setKind(k as Kind); edit({}) }
    }} />}
    {doc ? <>
      {field('title', 'Title')}
      {cms(kind) ? field('slug', 'URL slug') : !item && field('name', 'Document name')}
      {field('project', 'Project')}
      {cms(kind) && field('excerpt', 'Excerpt', 2)}
      {field(fieldOf(kind), cms(kind) ? 'Body' : kind === 'marketing.Campaign' ? 'Brief' : 'Caption', 10)}
      {kind === 'marketing.SocialPost' && field('channels', 'Channels, separated by commas')}
      {kind === 'marketing.Asset' && field('file', 'Asset URL')}
      {editable && <Button data-slot="cms-save" disabled={busy || !dirty} onPress={() => void perform()}>{t('Save draft')}</Button>}
      {item && <YStack borderTopWidth={1} borderColor="$edge" pt="$4" gap="$3">
        {graph.transitions[item.status].includes('queued') && <YStack gap="$2">
          <XStack items="center" gap="$2"><CalendarClock size={16} aria-hidden /><Text color="$ink">{t('Queue date and time (optional)')}</Text></XStack>
          <Text render={<input type="datetime-local" aria-label={t('Queue date and time')} value={scheduleAt}
            disabled={busy || !!pending} onChange={e => setSchedule(e.currentTarget.value)} />}
            borderWidth={1} borderColor="$edge" rounded="$3" p="$2" color="$ink" bg="transparent" />
          <Text fontSize="$2" color="$soft">{t('Use local time. An editor must publish manually when due.')}</Text>
        </YStack>}
        {item.status === 'queued' && <Text color="$soft">{due(item, now) ? t('Ready for manual publication') : t('Publication available from')} · {item.scheduleAt ? date(item.scheduleAt) : t('No date set')}</Text>}
        {dirty && <Text color="$soft">{t('Save changes before sending this draft for review.')}</Text>}
        {pending ? <YStack role="group" data-slot="cms-confirm" bg="$hover" p="$3" rounded="$3" gap="$3">
          <Text color="$ink" fontWeight="600">{t(actions[pending])} · {item.title || item.name}</Text>
          <Text color="$soft">{pending !== graph.live
            ? item.status === graph.live ? t('This removes the item from published content. Posts already sent to external channels may remain visible.')
              : t('This moves the item out of the active queue. You can restore it to draft later.')
            : cms(kind) ? t('This makes the CMS source visible to readers. Static sites require a separate deployment.')
              : t('Publication may send this item to external channels and update storefront imagery.')}
          </Text>
          {pending === graph.live && scheduleAt && <Text color={BAD}>{t('Publishing now bypasses the unsaved queue date.')}</Text>}
          {pending === graph.live && !cms(kind) && <Text color="$ink">{t('Destinations')} · {get('channels') || t('All connected, enabled channels')}</Text>}
          <XStack gap="$2" flexWrap="wrap">
            <Button data-slot="cms-confirm-action" disabled={busy} onPress={() => void perform(pending)}>{t('Confirm')} · {t(actions[pending])}</Button>
            <Button variant="outline" disabled={busy} onPress={() => confirm(undefined)}>{t('Cancel')}</Button>
          </XStack>
        </YStack> : <XStack flexWrap="wrap" gap="$2">
          {graph.transitions[item.status].map(to => <Button key={to} data-slot={'cms-move-' + to}
            variant={to === 'archived' || to === 'draft' ? 'outline' : 'secondary'}
            disabled={busy || dirty || (to === graph.live && item.status === 'queued' && !due(item, now))}
            onPress={() => {
              if (to === graph.live || item.status === graph.live || to === 'archived') confirm(to)
              else void perform(to)
            }}>{to === 'approved' && item.status === 'queued' ? t('Remove from queue') : t(actions[to])}</Button>)}
        </XStack>}
      </YStack>}
    </> : !error && <Spinner size={24} />}
    {error && <Text color={BAD} role="alert">{error}</Text>}
  </YStack>
}
