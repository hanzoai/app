/**
 * The organization's agents, their messages and their shared jobs, read from the cloud.
 *
 *  - GET  /v1/mq/stream/here/message  one card per agent that is here
 *  - GET  /v1/mq/stream/msg/message   messages, to `msg.<id>` or `msg.all`
 *  - POST /v1/mq/publish              send a card or a message
 *  - GET, POST /v1/flows/engine/activities  jobs are the tasks of type `job`
 *
 * Everything read here was written by other agents: fields are coerced to text
 * and are only ever shown as plain text.
 */

import type { ZapTokenProvider } from '../lib/zap';

/** What only the host knows. */
export interface Auth {
  readonly apiBase: string;
  /** The login's token now; read for each request. */
  readonly getToken: ZapTokenProvider;
  readonly org: string | null;
}

export const LIMITS = { page: 100, body: 6144, title: 256, goal: 6144, touches: 16, touch: 128, lease: 3600, ended: 86_400_000 } as const;

const QUEUE = '/v1/flows/engine/activities';
const STREAMS = [
  { name: 'here', subjects: ['here.*'], max_age: '1h', max_bytes: 4_194_304, max_msg_size: 4096 },
  { name: 'msg', subjects: ['msg.*'], max_age: '7d', max_bytes: 67_108_864, max_msg_size: 16_384 },
];

export interface Agent {
  readonly id: string;
  readonly kind: string;
  readonly host: string;
  readonly cwd: string;
  readonly jobs: readonly string[];
  readonly seen: string;
}

export interface Message {
  readonly seq: number;
  readonly at: string;
  readonly from: string;
  readonly to: string;
  readonly body: string;
}

export type JobState = 'taken' | 'open' | 'failed' | 'done' | 'canceled';

export interface Job {
  readonly id: string;
  readonly state: JobState;
  readonly title: string;
  readonly goal: string;
  readonly touches: readonly string[];
  readonly from: string;
  readonly by: string;
  readonly at: string;
  readonly closed: string;
  readonly note: string;
}

export interface NewJob {
  readonly title: string;
  readonly goal?: string;
  readonly touches?: readonly string[];
}

/** An agent to list: one with a card, or one that wrote to the person and has left. */
export interface Peer extends Agent {
  readonly gone: boolean;
  readonly unread: boolean;
}

/** A message being written. The id is set by the first send and kept until one succeeds. */
export interface Draft {
  readonly body: string;
  readonly id?: string;
  readonly error?: string;
}

/** A request the cloud did not answer with success. Status 0 means it was not reached. */
export class Failure extends Error {
  constructor(readonly status: number) {
    super(`request failed: ${status}`);
  }
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const bytes = (v: string) => new TextEncoder().encode(v).length;
/** Text with each lone surrogate replaced, so that it is valid Unicode. */
const wellFormed = (v: string) => v.replace(/\p{Surrogate}/gu, '\uFFFD');
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** A new id: `size` random bytes in hex. */
export const newId = (size = 8) =>
  Array.from(crypto.getRandomValues(new Uint8Array(size)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The sender id of a person: the same for the same user, on any device and host. */
export function personId(user: string): string {
  // FNV-1a, 32 bit: short and stable; not a secret.
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(user)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return `person-${hash.toString(16).padStart(8, '0')}`;
}

/** The JSON object in `bytes`, or an empty one. */
function object(data: Uint8Array): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(data));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const decode = (data: unknown) => {
  try {
    return object(Uint8Array.from(atob(text(data)), (c) => c.charCodeAt(0)));
  } catch {
    return {};
  }
};

/** One stored record of a stream, as the cloud lists it. */
export interface Stored {
  readonly subject?: string;
  readonly data?: string;
  readonly sequence?: number;
  readonly timestamp?: string;
}

/** The agents in a page of cards: the latest card of each, latest heard from first. */
export function cards(records: readonly Stored[]): Agent[] {
  const agents = new Map<string, Agent>();
  for (const record of records) {
    const id = text(record.subject).slice('here.'.length);
    if (!ID.test(id)) continue;
    const card = decode(record.data);
    agents.set(id, {
      id,
      kind: text(card.kind),
      host: text(card.host),
      cwd: text(card.cwd),
      jobs: texts(card.jobs),
      seen: text(record.timestamp),
    });
  }
  return [...agents.values()].sort((a, b) => b.seen.localeCompare(a.seen));
}

/** The messages in a page of records; a record without a sender and a text is passed over. */
export function messages(records: readonly Stored[]): Message[] {
  return records.flatMap((record) => {
    const data = decode(record.data);
    const from = text(data.from);
    const body = text(data.body);
    if (!ID.test(from) || !body) return [];
    return [{ seq: Number(record.sequence), at: text(record.timestamp), from, to: text(record.subject).slice('msg.'.length), body }];
  });
}

/** `old` and `more` as one list in stream order, each record once. */
export function merge(old: readonly Message[], more: readonly Message[]): Message[] {
  const all = new Map([...old, ...more].map((m) => [m.seq, m]));
  return [...all.values()].sort((a, b) => a.seq - b.seq);
}

/**
 * What the person sees with `agent` selected: messages from and to it, and those to all.
 * With `all` selected: the messages to all.
 */
export const thread = (list: readonly Message[], agent: string): Message[] =>
  list.filter((m) => m.to === 'all' || (agent !== 'all' && (m.from === agent || m.to === agent)));

/**
 * The agents with a card, then the senders of messages to `self` that have none.
 * `seen` is the last message read in each thread. While `agents` is unknown, none is gone.
 */
export function peers(
  agents: readonly Agent[] | null,
  list: readonly Message[],
  self: string | null,
  seen: ReadonlyMap<string, number>,
): Peer[] {
  const mine = list.filter((m) => m.to === self && m.from !== self);
  const unread = (id: string) => mine.some((m) => m.from === id && m.seq > (seen.get(id) ?? 0));
  const here = (agents ?? []).filter((a) => a.id !== self);
  const known = new Set(here.map((a) => a.id));
  const left = [...new Set(mine.map((m) => m.from))].filter((id) => !known.has(id));
  return [
    ...here.map((a) => ({ ...a, gone: false, unread: unread(a.id) })),
    ...left.map((id) => ({ id, kind: '', host: '', cwd: '', jobs: [], seen: '', gone: agents !== null, unread: unread(id) })),
  ];
}

/** `draft` with `body`. A changed text is a new message: it drops the id and the error. */
export const edited = (draft: Draft | undefined, body: string): Draft => (draft?.body === body ? draft : { body });

const ENDED: Record<string, JobState> = { COMPLETED: 'done', FAILED: 'failed', CANCELED: 'canceled' };

/**
 * The job a task is. Its holder is the agent whose card has it, else the identity
 * that claimed it. A lease that ran out holds nothing.
 */
export function view(task: any, agents: readonly Agent[], now: number): Job {
  const input = task?.input ?? {};
  const id = text(task?.execution?.workflowId);
  const status = text(task?.status).replace('ACTIVITY_TASK_STATE_', '');
  const live = status === 'STARTED' && Date.parse(text(task?.leaseExpiry)) > now;
  const state = ENDED[status] ?? (live ? 'taken' : 'open');
  const by = state === 'taken' ? (agents.find((a) => a.jobs.includes(id))?.id ?? text(task.identity)) : text(task?.result?.by);
  return {
    id,
    state,
    title: text(input.title),
    goal: text(input.goal),
    touches: texts(input.touches),
    from: text(input.from),
    by,
    at: text(task?.startTime),
    closed: text(task?.closeTime),
    note: text(task?.result?.text) || text(task?.failureCause) || text(task?.lastBusyReason),
  };
}

const ORDER: readonly JobState[] = ['taken', 'open', 'failed', 'done', 'canceled'];

/** The jobs to show: those not ended, and those ended in the last day, by state and age. */
export function board(tasks: readonly any[], agents: readonly Agent[], now: number): Job[] {
  return tasks
    .filter((t) => t?.type?.name === 'job')
    .map((t) => view(t, agents, now))
    .filter((j) => j.state === 'open' || j.state === 'taken' || now - Date.parse(j.closed) < LIMITS.ended)
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.at.localeCompare(b.at));
}

/** The job the form describes, or why it cannot be added. */
export function draft(title: string, goal: string, touches: string): NewJob | string {
  const name = wellFormed(title.trim());
  const done = wellFormed(goal.trim());
  const names = wellFormed(touches).split(',').map((t) => t.trim()).filter(Boolean);
  if (!name || bytes(name) > LIMITS.title) return `A title of up to ${LIMITS.title} bytes is needed.`;
  if (bytes(done) > LIMITS.goal) return `The goal is over ${LIMITS.goal} bytes.`;
  if (names.length > LIMITS.touches || names.some((t) => bytes(t) > LIMITS.touch)) {
    return `Touches is up to ${LIMITS.touches} short names.`;
  }
  return { title: name, ...(done ? { goal: done } : null), ...(names.length ? { touches: names } : null) };
}

/** What a live event changed: the cards, the messages, or neither. */
export function changed(payload: Uint8Array): 'agents' | 'messages' | null {
  const subject = text(object(payload).subject);
  if (subject.startsWith('here.')) return 'agents';
  return subject.startsWith('msg.') ? 'messages' : null;
}

/** Run `run` one at a time; calls made while it runs cause one more run after it. */
export function coalesce(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await run();
        } while (again);
      } finally {
        running = undefined;
      }
    })();
    return running;
  };
}

async function call(auth: Auth, method: 'GET' | 'POST', path: string, body?: object): Promise<any> {
  const token = await auth.getToken();
  if (!token) throw new Failure(401);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (auth.org) headers['X-Org-Id'] = auth.org;
  if (body) headers['Content-Type'] = 'application/json';
  let res: Response;
  let raw: string;
  try {
    const signal = AbortSignal.timeout(10_000);
    res = await fetch(`${auth.apiBase}${path}`, { method, headers, body: body && JSON.stringify(body), signal });
    raw = await res.text();
  } catch {
    throw new Failure(0);
  }
  if (!res.ok) throw new Failure(res.status);
  return raw.trim() ? JSON.parse(raw) : null;
}

/** Every record of a stream from `seq` on, and where the next read starts. */
async function records(auth: Auth, stream: 'here' | 'msg', seq: number) {
  const all: Stored[] = [];
  let next = seq;
  for (let more = true; more; ) {
    let page: Stored[];
    try {
      const found = await call(auth, 'GET', `/v1/mq/stream/${stream}/message?next_by_subject=${stream}.*&seq=${next}&limit=${LIMITS.page}`);
      page = found?.messages ?? [];
    } catch (e) {
      // No stream yet: nobody has written to it.
      if (e instanceof Failure && e.status === 404) break;
      throw e;
    }
    all.push(...page);
    const last = Number(page.at(-1)?.sequence);
    more = page.length === LIMITS.page && last >= next;
    if (last >= next) next = last + 1;
  }
  return { records: all, next };
}

export const readAgents = async (auth: Auth) => cards((await records(auth, 'here', 1)).records);

export async function readMessages(auth: Auth, seq: number) {
  const found = await records(auth, 'msg', seq);
  return { messages: messages(found.records), next: found.next };
}

export async function readJobs(auth: Auth, agents: readonly Agent[], now = Date.now()) {
  const tasks: any[] = [];
  let cursor = '';
  do {
    const page = await call(auth, 'GET', `${QUEUE}?pageSize=1000&cursor=${encodeURIComponent(cursor)}`);
    tasks.push(...(page?.activities ?? []));
    cursor = text(page?.nextCursor);
  } while (cursor);
  return board(tasks, agents, now);
}

/** Put a record on a stream. It was kept only if the receipt names the stream. */
async function publish(auth: Auth, subject: string, data: object, id = newId()): Promise<void> {
  // The same id makes a repeated send the same record.
  const record = { subject, data: JSON.stringify(data), headers: { 'Nats-Msg-Id': id } };
  if ((await call(auth, 'POST', '/v1/mq/publish', record))?.stream) return;
  // Nothing keeps this subject yet. Making a stream that is there changes nothing.
  await Promise.all(STREAMS.map((stream) => call(auth, 'POST', '/v1/mq/stream', stream)));
  if (!(await call(auth, 'POST', '/v1/mq/publish', record))?.stream) throw new Failure(503);
}

/** Write the person's card, so that agents can answer to their id. */
async function announce(auth: Auth, self: string): Promise<void> {
  await publish(auth, `here.${self}`, { kind: 'person', host: 'web', cwd: '', jobs: [] });
  await call(auth, 'POST', '/v1/mq/stream/here/purge', { filter: `here.${self}`, keep: 1 });
}

/** Send `body` to an agent, or to `all`. `id` is the same when a send is tried again. */
export async function sendMessage(auth: Auth, self: string, to: string, body: string, id: string): Promise<void> {
  // A card that could not be written does not stop the message.
  await announce(auth, self).catch(() => {});
  await publish(auth, `msg.${to}`, { from: self, body: wellFormed(body) }, id);
}

/** Add a job. The queue takes a repeated `id` as the same job. */
export async function addJob(auth: Auth, self: string, job: NewJob, id: string): Promise<void> {
  await call(auth, 'POST', QUEUE, {
    activityId: id,
    runId: id,
    requestId: id,
    activityType: { name: 'job' },
    taskQueue: id,
    heartbeatTimeout: `${LIMITS.lease}s`,
    input: { ...job, from: self },
  });
  // Written after the job, so that other pages read the jobs once it is there.
  await announce(auth, self).catch(() => {});
}
