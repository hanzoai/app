'use client'

/**
 * Who is here, messages with one of them, and the shared jobs.
 * Text from agents is shown as plain text only.
 *
 *   <Here apiBase={api} getToken={token} org={org} user={userId} />
 */

import { Badge, Button, Card, Input, Text, Textarea, XStack, YStack } from '@hanzo/ui'
import { RefreshCw, Send } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { subscribeZapTopic, ZapTopic } from '../lib/zap'
import {
  addJob,
  changed,
  coalesce,
  draft,
  edited,
  Failure,
  LIMITS,
  merge,
  newId,
  peers,
  personId,
  readAgents,
  readJobs,
  readMessages,
  sendMessage,
  thread,
  type Agent,
  type Auth,
  type Draft,
  type Job,
  type Message,
} from './api'

export interface HereProps extends Auth {
  /** The signed-in person's id (the IAM subject). */
  readonly user: string;
}

const statusOf = (e: unknown) => (e instanceof Failure ? e.status : -1);

function failureText(status: number, what: string) {
  return status === 401 ? `Signed out. Sign in to see ${what}.` : `Could not load ${what}.`;
}

function Note({ children, bad = false }: { readonly children: string; readonly bad?: boolean }) {
  return (
    <Text fontSize="$2" color={bad ? 'var(--destructive)' : '$soft'} role={bad ? 'alert' : 'status'}>
      {children}
    </Text>
  );
}

function when(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return iso;
  return new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Panel({ title, aside, children }: { readonly title: string; readonly aside?: ReactNode; readonly children: ReactNode }) {
  return (
    <Card p="$4" gap="$3" rounded="$4" bg="$panel" borderWidth={1} borderColor="$edge">
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        <Text render="h2" m={0} fontSize="$4" fontWeight="600" color="$ink">
          {title}
        </Text>
        {aside}
      </XStack>
      {children}
    </Card>
  );
}

/** Another user, organization or API starts over: nothing read for one is shown to the next. */
export function Here(props: HereProps) {
  return <View key={JSON.stringify([props.apiBase, props.org, props.user])} {...props} />;
}

function View({ apiBase, getToken, org, user }: HereProps) {
  const auth = useMemo<Auth>(() => ({ apiBase, getToken, org }), [apiBase, getToken, org]);
  const self = personId(user);

  const [agents, setAgents] = useState<readonly Agent[] | null>(null);
  const [jobs, setJobs] = useState<readonly Job[] | null>(null);
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [agentsFailed, setAgentsFailed] = useState<number | null>(null);
  const [jobsFailed, setJobsFailed] = useState<number | null>(null);
  const [messagesFailed, setMessagesFailed] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [stopped, setStopped] = useState(false);
  const cards = useRef<readonly Agent[]>([]);
  const next = useRef(1);

  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [seen, setSeen] = useState<ReadonlyMap<string, number>>(new Map());
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const [form, setForm] = useState<{ title: string; goal: string; touches: string; id?: string }>({ title: '', goal: '', touches: '' });
  const [adding, setAdding] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);

  // Cards, then jobs: a job's holder is read from the cards, and taking or ending one rewrites a card.
  const reloadAgents = useMemo(
    () =>
      coalesce(async () => {
        try {
          cards.current = await readAgents(auth);
          setAgents(cards.current);
          setAgentsFailed(null);
        } catch (e) {
          setAgentsFailed(statusOf(e));
        }
        try {
          setJobs(await readJobs(auth, cards.current));
          setJobsFailed(null);
        } catch (e) {
          setJobsFailed(statusOf(e));
        }
      }),
    [auth],
  );

  const reloadMessages = useMemo(
    () =>
      coalesce(async () => {
        try {
          const found = await readMessages(auth, next.current);
          next.current = found.next;
          setMessages((old) => merge(old, found.messages));
          setMessagesFailed(null);
        } catch (e) {
          setMessagesFailed(statusOf(e));
        }
      }),
    [auth],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    await Promise.all([reloadAgents(), reloadMessages()]);
    setLoading(false);
  }, [reloadAgents, reloadMessages]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Live: read what an event changed, and everything after a reconnect.
  useEffect(() => {
    const stop = new AbortController();
    void subscribeZapTopic({
      apiBase,
      topic: ZapTopic.PUBSUB_EVENTS,
      org,
      token: getToken,
      signal: stop.signal,
      onEvent: (event) => {
        const what = changed(event.payload);
        if (what === 'agents') void reloadAgents();
        if (what === 'messages') void reloadMessages();
      },
      onConnectionChange: (state) => {
        setStopped(state !== 'connected');
        if (state === 'connected') void reload();
      },
    }).catch(() => setStopped(true));
    return () => stop.abort();
  }, [apiBase, org, getToken, reload, reloadAgents, reloadMessages]);

  useEffect(() => {
    if (selected) box.current?.focus();
  }, [selected]);

  const others = peers(agents, messages, self, seen);
  const shown = selected ? thread(messages, selected).slice(-LIMITS.page) : [];
  const newest = shown.at(-1)?.seq ?? 0;
  const newToAll = messages.some((m) => m.to === 'all' && m.from !== self && m.seq > (seen.get('all') ?? 0));
  const gone = Boolean(selected && selected !== 'all' && agents && !agents.some((a) => a.id === selected));
  const current = (selected ? drafts.get(selected) : undefined) ?? { body: '' };
  const jobName = (id: string) => jobs?.find((j) => j.id === id)?.title || id;
  const name = (id: string) => (id === self ? 'You' : id);

  // What is on screen is read.
  useEffect(() => {
    if (selected && newest > (seen.get(selected) ?? 0)) setSeen((old) => new Map(old).set(selected, newest));
  }, [selected, newest, seen]);

  // Show the newest message of a thread, and follow new ones while at the bottom.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [selected, newest]);

  const scrolled = (e: { currentTarget: HTMLElement }) => {
    const el = e.currentTarget;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const select = (id: string) => {
    if (id === selected) return;
    atBottom.current = true;
    setSelected(id);
  };

  const put = (to: string, change: (old: Draft | undefined) => Draft) =>
    setDrafts((old) => new Map(old).set(to, change(old.get(to))));

  const send = async () => {
    const to = selected;
    const message = current.body.trim();
    if (!to || !message || sending || gone) return;
    if (new TextEncoder().encode(message).length > LIMITS.body) {
      put(to, () => ({ body: current.body, error: `The message is over ${LIMITS.body} bytes.` }));
      return;
    }
    const id = current.id ?? newId();
    put(to, () => ({ body: current.body, id }));
    setSending(true);
    atBottom.current = true;
    try {
      await sendMessage(auth, self, to, message, id);
      // Text typed meanwhile has no id and stays.
      put(to, (old) => (old && old.id !== id ? old : { body: '' }));
      await reloadMessages();
    } catch (e) {
      const error = statusOf(e) === 401 ? 'Signed out. Sign in to send.' : 'Not sent. Try again.';
      put(to, (old) => (old?.id === id ? { ...old, error } : (old ?? { body: '' })));
    }
    setSending(false);
  };

  const add = async () => {
    if (adding) return;
    const job = draft(form.title, form.goal, form.touches);
    if (typeof job === 'string') {
      setJobError(job);
      return;
    }
    const id = form.id ?? `job-${newId(4)}`;
    setForm((old) => ({ ...old, id }));
    setAdding(true);
    setJobError(null);
    try {
      await addJob(auth, self, job, id);
      setForm((old) => (old.id === id ? { title: '', goal: '', touches: '' } : old));
      await reloadAgents();
    } catch (e) {
      setJobError(statusOf(e) === 401 ? 'Signed out. Sign in to add a job.' : 'Not added. Try again.');
    }
    setAdding(false);
  };

  // A changed form is a new job: it drops the id.
  const write = (field: 'title' | 'goal' | 'touches', value: string) =>
    setForm(({ id: _, ...old }) => ({ ...old, [field]: value }));

  return (
    <XStack gap="$4" flexWrap="wrap" items="flex-start" data-slot="here">
      <YStack flex={1} flexBasis={420} minW={290}>
        <Panel
          title="Agents"
          aside={
            <XStack gap="$1.5" flexWrap="wrap">
              <Button
                size="sm"
                variant={selected === 'all' ? 'primary' : 'outline'}
                aria-pressed={selected === 'all'}
                onClick={() => select('all')}
              >
                {newToAll && selected !== 'all' ? 'Message all (unread)' : 'Message all'}
              </Button>
              <Button size="sm" variant="ghost" disabled={loading} aria-label="Refresh agents" onClick={() => void reload()}>
                <RefreshCw size={13} aria-hidden />
                Refresh
              </Button>
            </XStack>
          }
        >
          {agentsFailed !== null ? <Note bad>{failureText(agentsFailed, 'agents')}</Note> : null}
          {stopped ? <Note>Live updates stopped. Use Refresh.</Note> : null}
          {agents === null && agentsFailed === null ? <Note>Loading agents…</Note> : null}
          {agents !== null && others.length === 0 ? <Note>No agents are here.</Note> : null}
          {others.length > 0 ? (
            <YStack gap="$2">
              {others.map((agent) => (
                <Card key={agent.id} p="$3" gap="$1.5" rounded="$3" bg="$sunken" borderWidth={1} borderColor={selected === agent.id ? '$ink' : '$edge'}>
                  <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
                    <XStack items="center" gap="$2" flex={1} minW={160} flexWrap="wrap">
                      <Text fontSize="$3" fontWeight="600" color="$ink">
                        {agent.id}
                      </Text>
                      {agent.kind ? <Badge variant="outline">{agent.kind}</Badge> : null}
                      {agent.gone ? <Badge variant="outline">gone</Badge> : null}
                      {agent.unread && selected !== agent.id ? <Badge variant="default">Unread</Badge> : null}
                    </XStack>
                    <Button
                      size="sm"
                      variant={selected === agent.id ? 'primary' : 'outline'}
                      aria-pressed={selected === agent.id}
                      aria-label={`Messages with ${agent.id}`}
                      onClick={() => select(agent.id)}
                    >
                      Messages
                    </Button>
                  </XStack>
                  <Text fontSize="$1" color="$soft">
                    {[agent.host, agent.cwd, agent.seen ? `seen ${when(agent.seen)}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                  {agent.jobs.length > 0 ? (
                    <Text fontSize="$1" color="$ink">
                      {`Jobs: ${agent.jobs.map(jobName).join(', ')}`}
                    </Text>
                  ) : null}
                </Card>
              ))}
            </YStack>
          ) : null}

          {selected ? (
            <YStack gap="$2" pt="$2" borderTopWidth={1} borderColor="$edge" data-slot="here-thread">
              <Text render="h3" m={0} fontSize="$3" fontWeight="600" color="$ink">
                {selected === 'all' ? 'Messages to all' : `Messages with ${selected}`}
              </Text>
              {messagesFailed !== null ? <Note bad>{failureText(messagesFailed, 'messages')}</Note> : null}
              <YStack
                ref={log as never}
                role="log"
                aria-label="Messages"
                tabIndex={0}
                gap="$2"
                maxH={360}
                overflowY="auto"
                {...({ onScroll: scrolled } as object)}
              >
                {shown.length === 0 ? (
                  <Note>No messages yet.</Note>
                ) : (
                  shown.map((m) => (
                    <YStack key={m.seq} gap="$1">
                      <Text fontSize="$1" color="$soft">
                        {`${name(m.from)} to ${name(m.to)} · ${when(m.at)}`}
                      </Text>
                      <Text fontSize="$2" color="$ink" whiteSpace="pre-wrap">
                        {m.body}
                      </Text>
                    </YStack>
                  ))
                )}
              </YStack>
              {gone ? <Note>This agent has left. It cannot be sent to.</Note> : null}
              <Textarea
                ref={box}
                size="sm"
                rows={3}
                aria-label={selected === 'all' ? 'Message to all' : `Message to ${selected}`}
                placeholder="Write a message"
                value={current.body}
                onChangeText={(body: string) => put(selected, (old) => edited(old, body))}
              />
              {current.error ? <Note bad>{current.error}</Note> : null}
              <XStack justify="flex-end">
                <Button size="sm" variant="primary" disabled={sending || gone || !current.body.trim()} onClick={() => void send()}>
                  <Send size={12} aria-hidden />
                  {sending ? 'Sending…' : 'Send'}
                </Button>
              </XStack>
            </YStack>
          ) : null}
        </Panel>
      </YStack>

      <YStack flex={1} flexBasis={460} minW={300}>
        <Panel title="Jobs">
          {jobsFailed !== null ? <Note bad>{failureText(jobsFailed, 'jobs')}</Note> : null}
          {jobs === null ? (
            jobsFailed === null ? <Note>Loading jobs…</Note> : null
          ) : jobs.length === 0 ? (
            <Note>No jobs yet.</Note>
          ) : (
            <YStack gap="$2">
              {jobs.map((job) => (
                <Card key={job.id} p="$3" gap="$1.5" rounded="$3" bg="$sunken" borderWidth={1} borderColor="$edge">
                  <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
                    <Text fontSize="$3" fontWeight="600" color="$ink" flex={1} minW={160}>
                      {job.title || job.id}
                    </Text>
                    <Badge variant="outline">{job.state}</Badge>
                  </XStack>
                  {job.goal ? (
                    <Text fontSize="$2" color="$soft" whiteSpace="pre-wrap">
                      {job.goal}
                    </Text>
                  ) : null}
                  <Text fontSize="$1" color="$soft">
                    {[
                      job.by ? `${job.state === 'taken' ? 'has it' : 'ended by'}: ${name(job.by)}` : '',
                      job.touches.length > 0 ? `touches: ${job.touches.join(', ')}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {job.note ? (
                    <Text fontSize="$1" color="$soft" whiteSpace="pre-wrap">
                      {job.note}
                    </Text>
                  ) : null}
                </Card>
              ))}
            </YStack>
          )}

          <YStack gap="$2" pt="$2" borderTopWidth={1} borderColor="$edge">
            <Input size="sm" aria-label="Job title" placeholder="Title" value={form.title} onChangeText={(value: string) => write('title', value)} />
            <Input size="sm" aria-label="Job goal" placeholder="Goal: what done looks like" value={form.goal} onChangeText={(value: string) => write('goal', value)} />
            <Input size="sm" aria-label="Job touches" placeholder="Touches: names, separated by commas" value={form.touches} onChangeText={(value: string) => write('touches', value)} />
            {jobError ? <Note bad>{jobError}</Note> : null}
            <XStack justify="flex-end">
              <Button size="sm" variant="primary" disabled={adding || !form.title.trim()} onClick={() => void add()}>
                {adding ? 'Adding…' : 'Add job'}
              </Button>
            </XStack>
          </YStack>
        </Panel>
      </YStack>
    </XStack>
  );
}
