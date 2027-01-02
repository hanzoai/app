import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  ZAP_CONTENT_TYPE,
  ZAP_PATH,
  ZAP_WIRE_VERSION,
  ZAP_WS_PATH,
  ZapClient,
  ZapMethod,
  ZapStatusError,
  ZapTopic,
  buildZapRequestEnvelope,
  buildZapResponseEnvelope,
  decodeAckReq,
  decodeAuthAck,
  decodeEventPush,
  decodePingAck,
  decodeSubscribeAck,
  decodeSubscribeReq,
  decodeUnsubscribeReq,
  decodeZapPayloadJson,
  encodeAckReq,
  encodeAuthAck,
  encodeEventPush,
  encodePingAck,
  encodeSubscribeAck,
  encodeSubscribeReq,
  encodeUnsubscribeReq,
  parseZapHttpFrames,
  parseZapResponseEnvelope,
  resetSharedZapClients,
  subscribeZapTopic,
  zapTopicSubject,
} from './zap'

const textEnc = new TextEncoder()
const textDec = new TextDecoder()

function parseRequestEnvelopeForTest(raw: Uint8Array): {
  method: number
  promiseId: number
  cap: Uint8Array
  payload: Uint8Array
} {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  expect(textDec.decode(raw.subarray(0, 4))).toBe('ZAP\0')
  expect(dv.getUint16(4, true)).toBe(2)
  expect(dv.getUint16(6, true)).toBe(200 << 8)
  const rootPos = dv.getUint32(8, true)
  expect(rootPos).toBe(16)
  expect(dv.getUint32(12, true)).toBe(raw.byteLength)

  const method = dv.getUint32(16, true)
  const promiseId = dv.getUint32(20, true)
  const capOff = dv.getUint32(28, true)
  const capLen = dv.getUint32(32, true)
  const payOff = dv.getUint32(36, true)
  const payLen = dv.getUint32(40, true)

  const cap = capLen > 0 ? raw.subarray(28 + capOff, 28 + capOff + capLen) : new Uint8Array(0)
  const payload = payLen > 0 ? raw.subarray(36 + payOff, 36 + payOff + payLen) : new Uint8Array(0)
  return { method, promiseId, cap, payload }
}

function concatLengthPrefixed(frames: Uint8Array[]): Uint8Array {
  const total = frames.reduce((sum, f) => sum + 4 + f.byteLength, 0)
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  let off = 0
  for (const f of frames) {
    dv.setUint32(off, f.byteLength, true)
    off += 4
    out.set(f, off)
    off += f.byteLength
  }
  return out
}

class MockZapWebSocket {
  static instances: MockZapWebSocket[] = []
  static onFrame: ((ws: MockZapWebSocket, raw: Uint8Array) => void) | null = null
  static failNext = false

  readonly url: string
  binaryType = 'blob'
  readyState = 0
  readonly sent: Uint8Array[] = []
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>()

  constructor(url: string) {
    this.url = url
    MockZapWebSocket.instances.push(this)
    queueMicrotask(() => {
      if (MockZapWebSocket.failNext) {
        MockZapWebSocket.failNext = false
        this.readyState = 3
        this.emit('error', {})
        this.emit('close', { code: 1006 })
        return
      }
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, cb: (ev: unknown) => void): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(cb)
  }

  removeEventListener(type: string, cb: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(cb)
  }

  send(data: Uint8Array | ArrayBuffer): void {
    const raw = data instanceof Uint8Array ? data : new Uint8Array(data)
    this.sent.push(raw)
    MockZapWebSocket.onFrame?.(this, raw)
  }

  deliver(frame: Uint8Array): void {
    const copy = new Uint8Array(frame.byteLength)
    copy.set(frame)
    this.emit('message', { data: copy.buffer })
  }

  drop(): void {
    this.readyState = 3
    this.emit('close', { code: 1006 })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code: 1000 })
  }

  private emit(type: string, ev: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev)
    }
  }
}

afterEach(() => {
  MockZapWebSocket.instances = []
  MockZapWebSocket.onFrame = null
  MockZapWebSocket.failNext = false
  resetSharedZapClients()
})

describe('binary ZAP v2 wire codec (hanzoai/cloud/sdk/zap parity)', () => {
  test('encodes and decodes ZAP v2 envelopes with exact header layout and zero-copy body view', () => {
    const req = buildZapRequestEnvelope({
      method: ZapMethod.SUBSCRIBE,
      promiseId: 7,
      cap: textEnc.encode('tok-abc'),
      payload: encodeSubscribeReq({
        version: ZAP_WIRE_VERSION,
        subId: 3,
        cursorSeq: 99n,
        topic: ZapTopic.WORKFLOW_EVENTS,
      }),
    })
    const parsedReq = parseRequestEnvelopeForTest(req)
    expect(parsedReq.method).toBe(0x0010)
    expect(parsedReq.promiseId).toBe(7)
    expect(textDec.decode(parsedReq.cap)).toBe('tok-abc')
    expect(decodeSubscribeReq(parsedReq.payload)).toEqual({
      version: 1,
      subId: 3,
      cursorSeq: 99n,
      topic: 'workflow.events',
    })

    const body = encodeSubscribeAck({ version: 1, subId: 3, latestSeq: 120n })
    const respEnv = buildZapResponseEnvelope(200, 7, body)
    const parsedResp = parseZapResponseEnvelope(respEnv)
    expect(parsedResp.status).toBe(200)
    expect(parsedResp.promiseId).toBe(7)
    expect(decodeSubscribeAck(parsedResp.body)).toEqual({
      version: 1,
      subId: 3,
      latestSeq: 120n,
    })

    expect(() => parseZapResponseEnvelope(new Uint8Array(10))).toThrow(RangeError)
    const badMagic = new Uint8Array(40)
    expect(() => parseZapResponseEnvelope(badMagic)).toThrow('invalid magic')
  })

  test('verifies exact byte layout for Subscribe (0x0010), Unsubscribe (0x0011), Ack (0x0012), EventPush (0x0013), AuthAck, PingAck', () => {
    // Subscribe: [u8 1][u32 sub_id][u64 cursor_seq][u16 topic_len][topic]
    const subBytes = encodeSubscribeReq({
      version: 1,
      subId: 42,
      cursorSeq: 0x0102030405060708n,
      topic: 'agents.events',
    })
    expect(subBytes.byteLength).toBe(1 + 4 + 8 + 2 + 'agents.events'.length)
    expect(subBytes[0]).toBe(1)
    const subDv = new DataView(subBytes.buffer, subBytes.byteOffset, subBytes.byteLength)
    expect(subDv.getUint32(1, true)).toBe(42)
    expect(subDv.getBigUint64(5, true)).toBe(0x0102030405060708n)
    expect(subDv.getUint16(13, true)).toBe('agents.events'.length)
    expect(decodeSubscribeReq(subBytes)).toEqual({
      version: 1,
      subId: 42,
      cursorSeq: 0x0102030405060708n,
      topic: 'agents.events',
    })

    // Unsubscribe: [u8 1][u32 sub_id]
    const unsubBytes = encodeUnsubscribeReq({ version: 1, subId: 42 })
    expect(unsubBytes.byteLength).toBe(5)
    expect(decodeUnsubscribeReq(unsubBytes)).toEqual({ version: 1, subId: 42 })

    // Ack: [u8 1][u64 seq]
    const ackBytes = encodeAckReq({ version: 1, seq: 9007199254740993n })
    expect(ackBytes.byteLength).toBe(9)
    expect(ackBytes[0]).toBe(1)
    expect(decodeAckReq(ackBytes)).toEqual({ version: 1, seq: 9007199254740993n })

    // EventPush: [u32 0x0013][u8 1][u64 seq][u32 sub_id][u16 topic_len][topic][u32 payload_len][payload]
    const jsonBytes = textEnc.encode('{"kind":"activity.started"}')
    const pushBytes = encodeEventPush({
      opcode: ZapMethod.EVENT_PUSH,
      version: 1,
      seq: 55n,
      subId: 9,
      topic: ZapTopic.WORKFLOW_EVENTS,
      payload: jsonBytes,
    })
    expect(new DataView(pushBytes.buffer, pushBytes.byteOffset, 4).getUint32(0, true)).toBe(0x0013)
    const decodedPush = decodeEventPush(pushBytes)
    expect(decodedPush.opcode).toBe(0x0013)
    expect(decodedPush.version).toBe(1)
    expect(decodedPush.seq).toBe(55n)
    expect(decodedPush.subId).toBe(9)
    expect(decodedPush.topic).toBe('workflow.events')
    expect(decodeZapPayloadJson(decodedPush.payload)).toEqual({ kind: 'activity.started' })

    // AuthAck & PingAck
    const authAck = decodeAuthAck(encodeAuthAck({ version: 1, sessionId: 777n, org: 'hanzo', subject: 'usr-1' }))
    expect(authAck).toEqual({ version: 1, sessionId: 777n, org: 'hanzo', subject: 'usr-1' })

    const pingAck = decodePingAck(encodePingAck({ version: 1, serverNs: 1735382400000000000n }))
    expect(pingAck).toEqual({ version: 1, serverNs: 1735382400000000000n })
  })

  test('qualifies canonical topics with org prefix and preserves already-qualified subjects', () => {
    expect(Object.values(ZapTopic)).toEqual([
      'agents.events',
      'workflow.events',
      'workflow.gpu',
      'deploy.events',
      'team.events',
      'analytics.events',
      'world.events',
      'studio.events',
      'pubsub.events',
      'zoo.public',
      'zoo.private',
    ])
    expect(zapTopicSubject(ZapTopic.WORKFLOW_EVENTS, 'hanzo')).toBe('t-hanzo-workflow.events')
    expect(zapTopicSubject(ZapTopic.AGENTS_EVENTS, 'my-acme')).toBe('t-my-acme-agents.events')
    expect(zapTopicSubject('t-hanzo-deploy.events', 'other')).toBe('t-hanzo-deploy.events')
    expect(zapTopicSubject(ZapTopic.TEAM_EVENTS, null)).toBe('team.events')
    expect(zapTopicSubject(ZapTopic.TEAM_EVENTS, 'bad org!')).toBe('team.events')
  })

  test('parses single raw ZAP HTTP response AND length-prefixed replay frame batches', () => {
    const single = buildZapResponseEnvelope(401, 1, textEnc.encode('IAM bearer required'))
    expect(parseZapHttpFrames(single)).toHaveLength(1)
    expect(parseZapHttpFrames(single)[0]!.status).toBe(401)

    const f1 = buildZapResponseEnvelope(200, 1, encodeSubscribeAck({ version: 1, subId: 1, latestSeq: 12n }))
    const f2 = buildZapResponseEnvelope(
      200,
      1,
      encodeEventPush({
        opcode: ZapMethod.EVENT_PUSH,
        version: 1,
        seq: 11n,
        subId: 1,
        topic: ZapTopic.WORKFLOW_EVENTS,
        payload: textEnc.encode('{"event":"run.queued"}'),
      }),
    )
    const f3 = buildZapResponseEnvelope(
      200,
      1,
      encodeEventPush({
        opcode: ZapMethod.EVENT_PUSH,
        version: 1,
        seq: 12n,
        subId: 1,
        topic: ZapTopic.WORKFLOW_EVENTS,
        payload: textEnc.encode('{"event":"run.done"}'),
      }),
    )
    const batch = parseZapHttpFrames(concatLengthPrefixed([f1, f2, f3]))
    expect(batch).toHaveLength(3)
    expect(decodeSubscribeAck(batch[0]!.body).latestSeq).toBe(12n)
    expect(decodeEventPush(batch[1]!.body).seq).toBe(11n)
    expect(decodeEventPush(batch[2]!.body).seq).toBe(12n)
  })
})

describe('ZapClient live /v1/ws multiplexing, reconnect cursor replay, and POST /v1/zap replay', () => {
  test('authenticates (0x0001), pings (0x0002), subscribes (0x0010), auto-acks (0x0012), and replays from cursor after drop', async () => {
    const seenMethods: number[] = []
    const seenSubscribeCursors: bigint[] = []
    const seenAcks: bigint[] = []

    MockZapWebSocket.onFrame = (ws, raw) => {
      const req = parseRequestEnvelopeForTest(raw)
      seenMethods.push(req.method)
      if (req.method === ZapMethod.AUTH) {
        expect(textDec.decode(req.cap)).toBe('iam-jwt-123')
        ws.deliver(
          buildZapResponseEnvelope(
            200,
            req.promiseId,
            encodeAuthAck({ version: 1, sessionId: 99n, org: 'hanzo', subject: 'alice' }),
          ),
        )
        return
      }
      if (req.method === ZapMethod.PING) {
        ws.deliver(buildZapResponseEnvelope(200, req.promiseId, encodePingAck({ version: 1, serverNs: 123456n })))
        return
      }
      if (req.method === ZapMethod.SUBSCRIBE) {
        const sub = decodeSubscribeReq(req.payload)
        seenSubscribeCursors.push(sub.cursorSeq)
        ws.deliver(
          buildZapResponseEnvelope(
            200,
            req.promiseId,
            encodeSubscribeAck({ version: 1, subId: sub.subId, latestSeq: 41n }),
          ),
        )
        if (sub.cursorSeq === 42n) {
          // Replay missed event seq 43 after reconnect!
          ws.deliver(
            buildZapResponseEnvelope(
              200,
              req.promiseId,
              encodeEventPush({
                opcode: ZapMethod.EVENT_PUSH,
                version: 1,
                seq: 43n,
                subId: sub.subId,
                topic: ZapTopic.WORKFLOW_EVENTS,
                payload: textEnc.encode('{"kind":"activity.completed","activityId":"job-43"}'),
              }),
            ),
          )
        }
        return
      }
      if (req.method === ZapMethod.ACK) {
        seenAcks.push(decodeAckReq(req.payload).seq)
        ws.deliver(buildZapResponseEnvelope(200, req.promiseId, new Uint8Array([1, 1])))
        return
      }
      if (req.method === ZapMethod.UNSUBSCRIBE) {
        ws.deliver(buildZapResponseEnvelope(200, req.promiseId, new Uint8Array([1, 1])))
      }
    }

    const client = new ZapClient({
      apiBase: 'https://api.hanzo.ai',
      getToken: () => 'iam-jwt-123',
      WebSocketImpl: MockZapWebSocket as unknown as typeof WebSocket,
      initialBackoffMs: 15,
      maxBackoffMs: 50,
    })

    const receivedSeqs: bigint[] = []
    const states: string[] = []
    const unsub = await client.subscribe(
      zapTopicSubject(ZapTopic.WORKFLOW_EVENTS, 'hanzo'),
      (ev) => receivedSeqs.push(ev.seq),
      { autoAck: true, onStateChange: (s) => states.push(s) },
    )

    expect(MockZapWebSocket.instances).toHaveLength(1)
    expect(MockZapWebSocket.instances[0]!.url).toBe(`wss://api.hanzo.ai${ZAP_WS_PATH}`)
    expect(MockZapWebSocket.instances[0]!.binaryType).toBe('arraybuffer')
    expect(client.session).toEqual({ version: 1, sessionId: 99n, org: 'hanzo', subject: 'alice' })

    // Verify Ping RPC
    const pong = await client.ping()
    expect(pong.serverNs).toBe(123456n)

    // Deliver live EventPush seq 42
    MockZapWebSocket.instances[0]!.deliver(
      buildZapResponseEnvelope(
        200,
        0,
        encodeEventPush({
          opcode: ZapMethod.EVENT_PUSH,
          version: 1,
          seq: 42n,
          subId: 1,
          topic: ZapTopic.WORKFLOW_EVENTS,
          payload: textEnc.encode('{"kind":"activity.started","activityId":"job-42"}'),
        }),
      ),
    )
    await vi.waitFor(() => expect(seenAcks).toContain(42n))
    expect(receivedSeqs).toEqual([42n])

    // Simulate network drop -> client auto-reconnects and re-subscribes from cursorSeq=42n
    MockZapWebSocket.instances[0]!.drop()
    await vi.waitFor(() => expect(MockZapWebSocket.instances).toHaveLength(2), { timeout: 2000 })
    await vi.waitFor(() => expect(receivedSeqs).toEqual([42n, 43n]), { timeout: 2000 })

    expect(seenSubscribeCursors).toEqual([0n, 42n])
    expect(states).toContain('connected')
    expect(states).toContain('reconnecting')

    await unsub()
    expect(seenMethods).toContain(ZapMethod.UNSUBSCRIBE)
    expect(client.connected).toBe(false)
  })

  test('stops on a refused subscription and closes the socket', async () => {
    let asked = 0
    MockZapWebSocket.onFrame = (ws, raw) => {
      const req = parseRequestEnvelopeForTest(raw)
      if (req.method === ZapMethod.AUTH) {
        ws.deliver(buildZapResponseEnvelope(200, req.promiseId, encodeAuthAck({ version: 1, sessionId: 1n, org: 'hanzo', subject: 'alice' })))
        return
      }
      asked++
      ws.deliver(buildZapResponseEnvelope(403, req.promiseId, textEnc.encode('another organization')))
    }
    const client = new ZapClient({ apiBase: 'https://api.hanzo.ai', getToken: () => 't', WebSocketImpl: MockZapWebSocket as unknown as typeof WebSocket })
    await expect(client.subscribe('t-other-pubsub.events', () => {})).rejects.toThrow(ZapStatusError)
    expect(client.connected).toBe(false)

    const states: string[] = []
    await subscribeZapTopic({
      apiBase: 'https://api.hanzo.ai',
      topic: ZapTopic.PUBSUB_EVENTS,
      org: 'other',
      token: 't',
      signal: new AbortController().signal,
      WebSocketImpl: MockZapWebSocket as unknown as typeof WebSocket,
      onConnectionChange: (s) => states.push(s),
    })
    expect(states).toEqual(['unsupported'])
    expect(asked).toBe(2)
  })

  test('executes one-shot POST /v1/zap binary cursor replay and handles 404 unsupported cleanly', async () => {
    let capturedUrl = ''
    let capturedContentType = ''
    let capturedCursor = -1n
    let capturedTopic = ''

    const fetchImpl: typeof fetch = async (input, init) => {
      capturedUrl = String(input)
      const headers = (init?.headers ?? {}) as Record<string, string>
      capturedContentType = headers['Content-Type'] ?? ''
      const body = init?.body as Uint8Array
      const req = parseRequestEnvelopeForTest(body)
      expect(req.method).toBe(ZapMethod.SUBSCRIBE)
      expect(textDec.decode(req.cap)).toBe('iam-replay-tok')
      const sub = decodeSubscribeReq(req.payload)
      capturedCursor = sub.cursorSeq
      capturedTopic = sub.topic

      const batch = concatLengthPrefixed([
        buildZapResponseEnvelope(200, req.promiseId, encodeSubscribeAck({ version: 1, subId: sub.subId, latestSeq: 8n })),
        buildZapResponseEnvelope(
          200,
          req.promiseId,
          encodeEventPush({
            opcode: ZapMethod.EVENT_PUSH,
            version: 1,
            seq: 8n,
            subId: sub.subId,
            topic: ZapTopic.DEPLOY_EVENTS,
            payload: textEnc.encode('{"app":"hanzo-web","phase":"Synced"}'),
          }),
        ),
      ])
      const copy = new Uint8Array(batch.byteLength)
      copy.set(batch)
      return new Response(copy.buffer, { status: 200, headers: { 'Content-Type': ZAP_CONTENT_TYPE } })
    }

    const client = new ZapClient({
      apiBase: 'https://api.hanzo.ai/',
      getToken: () => 'iam-replay-tok',
      fetchImpl,
    })

    const res = await client.replay(zapTopicSubject(ZapTopic.DEPLOY_EVENTS, 'hanzo'), 7n)
    expect(capturedUrl).toBe(`https://api.hanzo.ai${ZAP_PATH}`)
    expect(capturedContentType).toBe(ZAP_CONTENT_TYPE)
    expect(capturedCursor).toBe(7n)
    expect(capturedTopic).toBe('t-hanzo-deploy.events')
    expect(res.latestSeq).toBe(8n)
    expect(res.events).toHaveLength(1)
    expect(decodeZapPayloadJson(res.events[0]!.payload)).toEqual({ app: 'hanzo-web', phase: 'Synced' })

    // Verify 404 from POST /v1/zap produces ZapStatusError(404) & 'unsupported' in subscribeZapTopic
    const notFoundFetch: typeof fetch = async () => new Response('not found', { status: 404 })
    const errClient = new ZapClient({ apiBase: 'https://api.hanzo.ai', getToken: () => 't', fetchImpl: notFoundFetch })
    await expect(errClient.replay(ZapTopic.WORKFLOW_EVENTS)).rejects.toBeInstanceOf(ZapStatusError)

    MockZapWebSocket.failNext = true
    const states: string[] = []
    const ctrl = new AbortController()
    await subscribeZapTopic({
      apiBase: 'https://api.hanzo.ai',
      topic: ZapTopic.WORKFLOW_EVENTS,
      token: 't',
      signal: ctrl.signal,
      WebSocketImpl: MockZapWebSocket as unknown as typeof WebSocket,
      fetchImpl: notFoundFetch,
      onEvent: () => {},
      onConnectionChange: (s) => states.push(s),
    })
    expect(states).toEqual(['unsupported'])
  })

  test('multiplexes workflow.events and agents.events onto ONE shared /v1/ws WebSocket connection', async () => {
    const subscribedTopics: string[] = []
    MockZapWebSocket.onFrame = (ws, raw) => {
      const req = parseRequestEnvelopeForTest(raw)
      if (req.method === ZapMethod.AUTH) {
        ws.deliver(
          buildZapResponseEnvelope(
            200,
            req.promiseId,
            encodeAuthAck({ version: 1, sessionId: 7n, org: 'hanzo', subject: 'alice' }),
          ),
        )
      } else if (req.method === ZapMethod.SUBSCRIBE) {
        const sub = decodeSubscribeReq(req.payload)
        subscribedTopics.push(sub.topic)
        ws.deliver(
          buildZapResponseEnvelope(
            200,
            req.promiseId,
            encodeSubscribeAck({ version: 1, subId: sub.subId, latestSeq: 1n }),
          ),
        )
        if (sub.topic.endsWith(ZapTopic.AGENTS_EVENTS)) {
          ws.deliver(
            buildZapResponseEnvelope(
              200,
              0,
              encodeEventPush({
                opcode: ZapMethod.EVENT_PUSH,
                version: 1,
                seq: 2n,
                subId: sub.subId,
                topic: ZapTopic.AGENTS_EVENTS,
                payload: textEnc.encode(
                  JSON.stringify({
                    org: 'hanzo',
                    root: 'sess_root_1',
                    type: 'event',
                    event: { id: 'evt_1', sessionId: 'sess_root_1', seq: 1, kind: 'message', payload: { text: 'ok' } },
                  }),
                ),
              }),
            ),
          )
        }
      } else if (req.method === ZapMethod.UNSUBSCRIBE) {
        ws.deliver(buildZapResponseEnvelope(200, req.promiseId, new Uint8Array([1, 1])))
      }
    }

    const client = new ZapClient({
      apiBase: 'https://api.hanzo.ai',
      getToken: () => 'iam-shared-tok',
      WebSocketImpl: MockZapWebSocket as unknown as typeof WebSocket,
    })

    const agentEvents: unknown[] = []
    const unsubWf = await client.subscribe(zapTopicSubject(ZapTopic.WORKFLOW_EVENTS, 'hanzo'), () => {})
    const unsubAg = await client.subscribe(zapTopicSubject(ZapTopic.AGENTS_EVENTS, 'hanzo'), (ev) => {
      agentEvents.push(decodeZapPayloadJson(ev.payload))
    })

    expect(MockZapWebSocket.instances).toHaveLength(1)
    expect(subscribedTopics).toEqual(['t-hanzo-workflow.events', 't-hanzo-agents.events'])
    expect(client.subscriptionCount).toBe(2)
    expect(agentEvents).toHaveLength(1)
    expect(agentEvents[0]).toMatchObject({ root: 'sess_root_1', type: 'event' })

    // Unsubscribing one topic keeps the shared socket open for the second.
    await unsubWf()
    expect(client.subscriptionCount).toBe(1)
    expect(client.connected).toBe(true)

    // Unsubscribing the last topic closes the shared socket cleanly.
    await unsubAg()
    expect(client.subscriptionCount).toBe(0)
    expect(client.connected).toBe(false)
  })
})
