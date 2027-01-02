import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';

import {
  addJob,
  board,
  cards,
  changed,
  coalesce,
  draft,
  edited,
  merge,
  messages,
  peers,
  personId,
  readAgents,
  readMessages,
  sendMessage,
  thread,
  view,
} from './api';

const pack = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64');
const NOW = Date.parse('2026-12-10T12:00:00Z');

const task = (id: string, status: string, more: object = {}) => ({
  type: { name: 'job' },
  execution: { workflowId: id },
  status: `ACTIVITY_TASK_STATE_${status}`,
  input: { title: `title ${id}`, touches: ['web'], from: 'a-1' },
  ...more,
});

describe('agents data', () => {
  it('reads the latest card of each agent and drops what is not text', () => {
    const list = cards([
      { subject: 'here.a-1', data: pack({ kind: 'old' }), sequence: 1, timestamp: '2026-12-10T10:00:00Z' },
      { subject: 'here.b-2', data: 'not base64!', sequence: 2, timestamp: '2026-12-10T10:30:00Z' },
      { subject: 'here.a-1', data: pack({ kind: 'code', host: 'box', cwd: '/w/é', jobs: ['job-1', 7] }), sequence: 3, timestamp: '2026-12-10T11:00:00Z' },
      { subject: 'here.bad id', data: pack({}), sequence: 4 },
    ]);
    assert.deepEqual(list.map((a) => a.id), ['a-1', 'b-2']);
    assert.deepEqual(list[0], { id: 'a-1', kind: 'code', host: 'box', cwd: '/w/é', jobs: ['job-1'], seen: '2026-12-10T11:00:00Z' });
    assert.equal(list[1]?.kind, '');
  });

  it('builds message threads', () => {
    const list = messages([
      { subject: 'msg.person-1', data: pack({ from: 'a-1', body: 'hi' }), sequence: 1 },
      { subject: 'msg.a-1', data: pack({ from: 'person-1', body: 'go' }), sequence: 2 },
      { subject: 'msg.all', data: pack({ from: 'b-2', body: '<b>x</b>' }), sequence: 3 },
      { subject: 'msg.b-2', data: pack({ from: 'c-3', body: 'other' }), sequence: 4 },
      { subject: 'msg.a-1', data: pack({ from: 'a-1', body: { not: 'text' } }), sequence: 5 },
      { subject: 'msg.all', data: pack({ from: 'not an id', body: 'x' }), sequence: 6 },
    ]);
    assert.deepEqual(list.map((m) => m.seq), [1, 2, 3, 4]);
    assert.deepEqual(thread(list, 'a-1').map((m) => m.seq), [1, 2, 3]);
    assert.deepEqual(thread(list, 'all').map((m) => m.seq), [3]);
    assert.deepEqual(merge(list.slice(2), list.slice(0, 3)).map((m) => m.seq), [1, 2, 3, 4]);
  });

  it('lists senders that have left and marks unread threads', () => {
    const agents = cards([{ subject: 'here.a-1', data: pack({}) }, { subject: 'here.person-1', data: pack({}) }]);
    const list = messages([
      { subject: 'msg.person-1', data: pack({ from: 'a-1', body: 'x' }), sequence: 1 },
      { subject: 'msg.person-1', data: pack({ from: 'z-9', body: 'y' }), sequence: 2 },
      { subject: 'msg.all', data: pack({ from: 'b-2', body: 'z' }), sequence: 3 },
    ]);
    const found = peers(agents, list, 'person-1', new Map([['a-1', 1]]));
    assert.deepEqual(found.map((p) => [p.id, p.gone, p.unread]), [['a-1', false, false], ['z-9', true, true]]);
    assert.equal(peers(null, list, 'person-1', new Map())[0]?.gone, false);
  });

  it('keeps the send id until the text changes', () => {
    const tried = { body: 'go', id: 'abc', error: 'Not sent. Try again.' };
    assert.equal(edited(tried, 'go'), tried);
    assert.deepEqual(edited(tried, 'go on'), { body: 'go on' });
    assert.deepEqual(edited(undefined, 'x'), { body: 'x' });
  });

  it('shows a job as taken only while its lease runs', () => {
    const agents = cards([{ subject: 'here.a-1', data: pack({ jobs: ['j1'] }) }]);
    const live = view(task('j1', 'STARTED', { identity: 'x', leaseExpiry: '2026-12-10T12:30:00Z' }), agents, NOW);
    assert.equal(live.state, 'taken');
    assert.equal(live.by, 'a-1');
    const ran = view(task('j1', 'STARTED', { identity: 'x', leaseExpiry: '2026-12-10T11:00:00Z' }), agents, NOW);
    assert.equal(ran.state, 'open');
    assert.equal(ran.by, '');
    const done = view(task('j2', 'COMPLETED', { result: { text: 'abc123', by: 'a-1' } }), [], NOW);
    assert.deepEqual([done.state, done.by, done.note], ['done', 'a-1', 'abc123']);
  });

  it('lists jobs by state and leaves out old and foreign tasks', () => {
    const jobs = board(
      [
        task('old', 'COMPLETED', { closeTime: '2026-12-08T12:00:00Z' }),
        task('new', 'FAILED', { closeTime: '2026-12-10T11:00:00Z' }),
        task('free', 'SCHEDULED'),
        task('held', 'STARTED', { leaseExpiry: '2026-12-10T13:00:00Z' }),
        { ...task('other', 'SCHEDULED'), type: { name: 'flow' } },
      ],
      [],
      NOW,
    );
    assert.deepEqual(jobs.map((j) => j.id), ['held', 'free', 'new']);
  });

  it('checks a new job against the limits', () => {
    assert.deepEqual(draft(' Fix ', '', 'a, b ,'), { title: 'Fix', touches: ['a', 'b'] });
    assert.deepEqual(draft('Fix', ' ', ' , '), { title: 'Fix' });
    assert.equal(typeof draft('', '', ''), 'string');
    assert.equal(typeof draft('x'.repeat(257), '', ''), 'string');
    assert.equal(typeof draft('t', '', Array(17).fill('a').join(',')), 'string');
  });

  it('gives a person a short stable id', () => {
    assert.match(personId('usr_1'), /^person-[0-9a-f]{8}$/);
    assert.equal(personId('usr_1'), personId('usr_1'));
    assert.notEqual(personId('usr_1'), personId('usr_2'));
  });

  it('knows what a live event changed', () => {
    const event = (subject: string) => new TextEncoder().encode(JSON.stringify({ subject }));
    assert.equal(changed(event('msg.all')), 'messages');
    assert.equal(changed(event('here.a-1')), 'agents');
    assert.equal(changed(event('orders.created')), null);
    assert.equal(changed(new Uint8Array([1])), null);
  });

  it('runs one read at a time and once more for calls made meanwhile', async () => {
    let runs = 0;
    const run = coalesce(async () => {
      runs += 1;
      await Promise.resolve();
    });
    await Promise.all([run(), run(), run()]);
    assert.equal(runs, 2);
  });

  const auth = { apiBase: 'https://x.test', getToken: () => 't', org: 'acme' };
  afterEach(() => vi.unstubAllGlobals());

  it('reads no stream as nobody, and pages through a long one', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    assert.deepEqual(await readAgents(auth), []);
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      seen.push(url);
      const from = Number(new URL(url).searchParams.get('seq'));
      const count = from === 1 ? 100 : 1;
      const list = Array.from({ length: count }, (_, i) => ({ subject: 'msg.all', data: pack({ from: 'a', body: 'b' }), sequence: from + i }));
      return new Response(JSON.stringify({ messages: list }));
    });
    const found = await readMessages(auth, 1);
    assert.deepEqual([found.messages.length, found.next, seen.length], [101, 102, 2]);
  });

  it('sends a message, and fails when the receipt names no stream', async () => {
    const posts: { url: string; body: any; headers: any }[] = [];
    const answer = (receipt: object) =>
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        posts.push({ url, body: JSON.parse(String(init?.body)), headers: init?.headers });
        return new Response(JSON.stringify(receipt));
      });
    answer({ ok: true, stream: 'msg' });
    await sendMessage(auth, 'person-1', 'a-1', 'hello', 'id-1');
    const sent = posts.at(-1)!;
    assert.equal(sent.body.subject, 'msg.a-1');
    assert.deepEqual(JSON.parse(sent.body.data), { from: 'person-1', body: 'hello' });
    assert.equal(sent.body.headers['Nats-Msg-Id'], 'id-1');
    assert.deepEqual([sent.headers.Authorization, sent.headers['X-Org-Id']], ['Bearer t', 'acme']);

    posts.length = 0;
    await addJob(auth, 'person-1', { title: 'T' }, 'job-1');
    await addJob(auth, 'person-1', { title: 'T' }, 'job-1');
    const both = posts.filter((p) => p.url.endsWith('/activities'));
    assert.deepEqual(both.map((p) => p.body.requestId), ['job-1', 'job-1']);
    const added = both[0]!;
    assert.deepEqual(added.body.input, { title: 'T', from: 'person-1' });
    assert.equal(added.url, 'https://x.test/v1/flows/engine/activities');
    assert.deepEqual(added.body.activityType, { name: 'job' });
    assert.equal(added.body.taskQueue, added.body.activityId);

    answer({ ok: true });
    await assert.rejects(sendMessage(auth, 'person-1', 'a-1', 'hello', 'id-1'));
  });
});
