// Shared native binary ZAP v2 client (`/v1/ws` + `POST /v1/zap`) for `@hanzo/app`.
//
// Wire-identical to `hanzoai/cloud/sdk/zap` (HIP-1501):
//   - Binary duplex WebSocket (`/v1/ws`, `binaryType = "arraybuffer"`)
//   - One-shot binary HTTP/2 RPC & cursor replay (`POST /v1/zap`, `application/x-zap`)
//   - Zero external dependencies (native `WebSocket`, `DataView`, `Uint8Array`,
//     `TextEncoder`, `TextDecoder`, `fetch`).

import {
  EMPTY_BYTES,
  ZAP_CONTENT_TYPE,
  ZAP_PATH,
  ZAP_WIRE_VERSION,
  ZAP_WS_PATH,
  ZapMethod,
  ZapStatusError,
  buildZapRequestEnvelope,
  decodeAuthAck,
  decodeEventPush,
  decodePingAck,
  decodeSubscribeAck,
  encodeAckReq,
  encodeSubscribeReq,
  encodeUnsubscribeReq,
  isPublicZapTopic,
  parseZapHttpFrames,
  parseZapResponseEnvelope,
  zapTopicSubject,
  type ZapAuthAck,
  type ZapEventPush,
  type ZapPingAck,
  type ZapRpcResponse,
} from './zapCodec'

export * from './zapCodec'

const textEnc = new TextEncoder()
const textDec = new TextDecoder()

export type ZapConnectionState = 'connected' | 'reconnecting' | 'unsupported'
export type ZapTokenProvider = () => string | null | Promise<string | null>

export interface ZapClientOptions {
  /** Base HTTP/HTTPS API origin, e.g. `https://api.hanzo.ai`. */
  apiBase: string
  /** IAM bearer token supplier (empty/null permitted only for `zoo.public`). */
  getToken: ZapTokenProvider
  /** Optional WebSocket constructor override for testing / non-browser runtimes. */
  WebSocketImpl?: typeof WebSocket
  /** Optional fetch implementation override for testing / custom transports. */
  fetchImpl?: typeof fetch
  /** Initial reconnect backoff in ms (default: 350). */
  initialBackoffMs?: number
  /** Maximum reconnect backoff in ms (default: 12_000). */
  maxBackoffMs?: number
  /** RPC acknowledgement timeout in ms (default: 15_000). */
  rpcTimeoutMs?: number
}

interface PendingRpc {
  resolve: (resp: ZapRpcResponse) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface ActiveSub {
  subId: number
  topic: string
  cursorSeq: bigint
  autoAck: boolean
  callback: (ev: ZapEventPush) => void
  onStateChange?: (state: ZapConnectionState) => void
}

function toWsBase(apiBase: string): string {
  const clean = apiBase.trim().replace(/\/+$/, '')
  if (clean.startsWith('https://')) return `wss://${clean.slice(8)}`
  if (clean.startsWith('http://')) return `ws://${clean.slice(7)}`
  if (clean.startsWith('wss://') || clean.startsWith('ws://')) return clean
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin
    const wsOrigin = origin.startsWith('https://')
      ? `wss://${origin.slice(8)}`
      : `ws://${origin.replace(/^http:\/\//, '')}`
    return clean.startsWith('/') ? `${wsOrigin}${clean}` : wsOrigin
  }
  return `wss://${clean}`
}

export class ZapClient {
  private readonly opts: ZapClientOptions
  private nextPromise = 1
  private nextSub = 1
  private ws: WebSocket | null = null
  private authInfo: ZapAuthAck | null = null
  private closed = false
  private connecting: Promise<void> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private backoffMs: number
  private readonly initialBackoffMs: number
  private readonly maxBackoffMs: number
  private readonly rpcTimeoutMs: number
  private readonly pending = new Map<number, PendingRpc>()
  private readonly subs = new Map<number, ActiveSub>()

  constructor(opts: ZapClientOptions) {
    this.opts = opts
    this.initialBackoffMs = opts.initialBackoffMs ?? 350
    this.maxBackoffMs = opts.maxBackoffMs ?? 12_000
    this.rpcTimeoutMs = opts.rpcTimeoutMs ?? 15_000
    this.backoffMs = this.initialBackoffMs
  }

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === 1
  }

  get session(): ZapAuthAck | null {
    return this.authInfo
  }

  get subscriptionCount(): number {
    return this.subs.size
  }

  private allocPromise(): number {
    const p = this.nextPromise++
    if (this.nextPromise > 0x7fffffff) this.nextPromise = 1
    return p
  }

  /** Opens `/v1/ws`, authenticates via `0x0001` AUTH (when a token is present), and replays active subs. */
  async connect(allowPublic = false): Promise<ZapAuthAck | null> {
    if (this.closed) this.closed = false
    if (this.connected && (this.authInfo || allowPublic)) return this.authInfo
    if (!this.connecting) {
      this.connecting = this.establish(allowPublic).finally(() => {
        this.connecting = null
      })
    }
    await this.connecting
    return this.authInfo
  }

  /** Binary `0x0002` Ping keepalive returning server UTC unix nanos. */
  async ping(): Promise<ZapPingAck> {
    const resp = await this.call(ZapMethod.PING)
    if (resp.status !== 200) throw new ZapStatusError(resp.status, `zap ping failed (${resp.status})`)
    return decodePingAck(resp.body)
  }

  /** Binary `0x0012` explicit event sequence acknowledgment. */
  async ack(seq: bigint): Promise<void> {
    const resp = await this.call(ZapMethod.ACK, encodeAckReq({ version: ZAP_WIRE_VERSION, seq }))
    if (resp.status !== 200) throw new ZapStatusError(resp.status, `zap ack failed (${resp.status})`)
  }

  /**
   * One-shot binary HTTP/2 cursor replay via `POST /v1/zap` (`Content-Type: application/x-zap`).
   * Sends `0x0010` Subscribe with `cap = bearer` and returns `{ latestSeq, events }`.
   */
  async replay(
    topic: string,
    cursorSeq = 0n,
    signal?: AbortSignal,
  ): Promise<{ latestSeq: bigint; events: ZapEventPush[] }> {
    const token = (await this.opts.getToken())?.trim() ?? ''
    const subId = this.nextSub++
    const promiseId = this.allocPromise()
    const env = buildZapRequestEnvelope({
      method: ZapMethod.SUBSCRIBE,
      promiseId,
      cap: token ? textEnc.encode(token) : EMPTY_BYTES,
      payload: encodeSubscribeReq({ version: ZAP_WIRE_VERSION, subId, cursorSeq, topic }),
    })
    const fetchFn = this.opts.fetchImpl ?? globalThis.fetch
    const url = `${this.opts.apiBase.trim().replace(/\/+$/, '')}${ZAP_PATH}`
    const headers: Record<string, string> = { 'Content-Type': ZAP_CONTENT_TYPE }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: env as unknown as BodyInit,
      signal,
    })
    if (!res.ok) throw new ZapStatusError(res.status, `zap http ${res.status}`)

    const frames = parseZapHttpFrames(new Uint8Array(await res.arrayBuffer()))
    let latestSeq = cursorSeq
    const events: ZapEventPush[] = []
    for (const frame of frames) {
      if (frame.status !== 200) {
        throw new ZapStatusError(
          frame.status,
          `zap replay(${topic}) rejected (${frame.status}): ${textDec.decode(frame.body)}`,
        )
      }
      if (frame.body.byteLength >= 5) {
        const op = new DataView(frame.body.buffer, frame.body.byteOffset, 4).getUint32(0, true)
        if (op === ZapMethod.EVENT_PUSH) {
          const ev = decodeEventPush(frame.body)
          if (ev.seq > latestSeq) latestSeq = ev.seq
          events.push(ev)
          continue
        }
      }
      if (frame.body.byteLength >= 13 && frame.body[0] === ZAP_WIRE_VERSION) {
        const ack = decodeSubscribeAck(frame.body)
        if (ack.latestSeq > latestSeq) latestSeq = ack.latestSeq
      }
    }
    return { latestSeq, events }
  }

  /** Multiplexed binary ZAP RPC over `/v1/ws` correlated by monotonic `promiseId`. */
  async call(method: number, payload: Uint8Array = EMPTY_BYTES, allowPublic = false): Promise<ZapRpcResponse> {
    if (!this.connected) await this.connect(allowPublic)
    const promiseId = this.allocPromise()
    return this.sendAndAwait(promiseId, buildZapRequestEnvelope({ method, promiseId, payload }), this.rpcTimeoutMs)
  }

  /**
   * Subscribes to a durable Cloud event topic over the shared binary `/v1/ws` session.
   * Tracks `cursorSeq` per subscription and automatically replays missed events after reconnect.
   */
  async subscribe(
    topic: string,
    callback: (ev: ZapEventPush) => void,
    options: {
      cursorSeq?: bigint
      autoAck?: boolean
      onStateChange?: (state: ZapConnectionState) => void
    } = {},
  ): Promise<() => Promise<void>> {
    const allowPublic = isPublicZapTopic(topic)
    await this.connect(allowPublic)
    const subId = this.nextSub++
    const sub: ActiveSub = {
      subId,
      topic,
      cursorSeq: options.cursorSeq ?? 0n,
      autoAck: options.autoAck ?? false,
      callback,
      onStateChange: options.onStateChange,
    }
    this.subs.set(subId, sub)

    try {
      const resp = await this.call(
        ZapMethod.SUBSCRIBE,
        encodeSubscribeReq({ version: ZAP_WIRE_VERSION, subId, cursorSeq: sub.cursorSeq, topic }),
        allowPublic,
      )
      if (resp.status !== 200) {
        this.subs.delete(subId)
        throw new ZapStatusError(
          resp.status,
          `zap subscribe(${topic}) failed (${resp.status}): ${textDec.decode(resp.body)}`,
        )
      }
      const ack = decodeSubscribeAck(resp.body)
      if ((options.cursorSeq ?? 0n) === 0n && ack.latestSeq > sub.cursorSeq) {
        sub.cursorSeq = ack.latestSeq
      }
      sub.onStateChange?.('connected')
    } catch (err) {
      this.subs.delete(subId)
      if (this.subs.size === 0) this.close()
      throw err
    }

    return async () => {
      if (!this.subs.delete(subId)) return
      if (this.connected) {
        if (this.subs.size === 0) {
          // Last subscriber: emit binary UNSUBSCRIBE frame and close cleanly without blocking unmount.
          const promiseId = this.allocPromise()
          try {
            this.ws?.send(
              buildZapRequestEnvelope({
                method: ZapMethod.UNSUBSCRIBE,
                promiseId,
                payload: encodeUnsubscribeReq({ version: ZAP_WIRE_VERSION, subId }),
              }) as BufferSource,
            )
          } catch {
            // ignore send errors during teardown
          }
        } else {
          const promiseId = this.allocPromise()
          await this.sendAndAwait(
            promiseId,
            buildZapRequestEnvelope({
              method: ZapMethod.UNSUBSCRIBE,
              promiseId,
              payload: encodeUnsubscribeReq({ version: ZAP_WIRE_VERSION, subId }),
            }),
            Math.min(this.rpcTimeoutMs, 2_000),
          ).catch(() => {})
        }
      }
      if (this.subs.size === 0) this.close()
    }
  }

  close(): void {
    this.closed = true
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const sock = this.ws
    this.ws = null
    this.authInfo = null
    if (sock) {
      try { sock.close() } catch { /* ignore close errors */ }
    }
    this.failAllPending(new Error('zap client closed'))
  }

  private async establish(allowPublic: boolean): Promise<void> {
    const WS = this.opts.WebSocketImpl ?? globalThis.WebSocket
    if (typeof WS !== 'function') throw new Error('zap: WebSocket is unavailable in this environment')
    const token = (await this.opts.getToken())?.trim() ?? ''
    if (!token && !allowPublic) throw new ZapStatusError(401, 'zap: IAM bearer token required')

    const sock = await this.openSocket(WS, `${toWsBase(this.opts.apiBase)}${ZAP_WS_PATH}`)
    this.ws = sock
    this.backoffMs = this.initialBackoffMs

    if (token) {
      const authPromise = this.allocPromise()
      const authEnv = buildZapRequestEnvelope({
        method: ZapMethod.AUTH,
        promiseId: authPromise,
        cap: textEnc.encode(token),
      })
      const authResp = await this.sendAndAwait(authPromise, authEnv, this.rpcTimeoutMs)
      if (authResp.status !== 200) {
        this.ws = null
        try { sock.close() } catch {}
        throw new ZapStatusError(
          authResp.status,
          `zap auth rejected (${authResp.status}): ${textDec.decode(authResp.body)}`,
        )
      }
      this.authInfo = decodeAuthAck(authResp.body)
    } else {
      this.authInfo = null
    }

    for (const sub of this.subs.values()) {
      const p = this.allocPromise()
      const env = buildZapRequestEnvelope({
        method: ZapMethod.SUBSCRIBE,
        promiseId: p,
        payload: encodeSubscribeReq({
          version: ZAP_WIRE_VERSION,
          subId: sub.subId,
          cursorSeq: sub.cursorSeq,
          topic: sub.topic,
        }),
      })
      try {
        const ackResp = await this.sendAndAwait(p, env, this.rpcTimeoutMs)
        if (ackResp.status === 200) {
          const ack = decodeSubscribeAck(ackResp.body)
          if (sub.cursorSeq === 0n && ack.latestSeq > sub.cursorSeq) sub.cursorSeq = ack.latestSeq
          sub.onStateChange?.('connected')
        }
      } catch {
        // reconnect loop handles transient resubscribe failure
      }
    }
  }

  private openSocket(WS: typeof WebSocket, url: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WS(url)
      ws.binaryType = 'arraybuffer'
      let settled = false

      ws.addEventListener('open', () => {
        settled = true
        resolve(ws)
      })
      ws.addEventListener('message', (ev: MessageEvent) => {
        if (ev.data instanceof ArrayBuffer) {
          this.handleIncoming(new Uint8Array(ev.data))
        } else if (ArrayBuffer.isView(ev.data)) {
          this.handleIncoming(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength))
        }
      })
      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true
          reject(new Error(`zap ws connect failed: ${url}`))
        }
      })
      ws.addEventListener('close', () => {
        if (!settled) {
          settled = true
          reject(new Error(`zap ws closed before open: ${url}`))
          return
        }
        if (this.ws === ws) this.onDisconnect()
      })
    })
  }

  private sendAndAwait(promiseId: number, frame: Uint8Array, timeoutMs: number): Promise<ZapRpcResponse> {
    const sock = this.ws
    if (!sock || sock.readyState !== 1) return Promise.reject(new Error('zap: not connected'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(promiseId)
        reject(new Error(`zap rpc timeout (promise=${promiseId})`))
      }, timeoutMs)
      this.pending.set(promiseId, { resolve, reject, timer })
      try {
        sock.send(frame as BufferSource)
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(promiseId)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  private handleIncoming(raw: Uint8Array): void {
    let resp: ZapRpcResponse
    try {
      resp = parseZapResponseEnvelope(raw)
    } catch {
      return
    }

    const waiter = this.pending.get(resp.promiseId)
    if (waiter) {
      clearTimeout(waiter.timer)
      this.pending.delete(resp.promiseId)
      waiter.resolve(resp)
      return
    }

    if (resp.status === 200 && resp.body.byteLength >= 5) {
      const op = new DataView(resp.body.buffer, resp.body.byteOffset, 4).getUint32(0, true)
      if (op === ZapMethod.EVENT_PUSH) {
        try {
          const ev = decodeEventPush(resp.body)
          const sub = this.subs.get(ev.subId)
          if (sub) {
            if (ev.seq > sub.cursorSeq) sub.cursorSeq = ev.seq
            sub.callback(ev)
            if (sub.autoAck && ev.seq > 0n && this.connected) {
              void this.ack(ev.seq).catch(() => {})
            }
          }
        } catch {
          // ignore malformed server push frame
        }
      }
    }
  }

  private onDisconnect(): void {
    this.ws = null
    this.authInfo = null
    this.failAllPending(new Error('zap connection closed'))
    if (this.closed || this.subs.size === 0) return
    for (const sub of this.subs.values()) sub.onStateChange?.('reconnecting')
    if (this.reconnectTimer !== null) return
    const jitter = Math.floor(Math.random() * Math.max(1, this.backoffMs / 4))
    const delay = this.backoffMs + jitter
    this.backoffMs = Math.min(this.backoffMs * 2, this.maxBackoffMs)
    const allowPublic = [...this.subs.values()].every((s) => isPublicZapTopic(s.topic))
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.closed || this.subs.size === 0) return
      this.connect(allowPublic).catch(() => this.onDisconnect())
    }, delay)
  }

  private failAllPending(err: Error): void {
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer)
      this.pending.delete(id)
      p.reject(err)
    }
  }
}

// ── Shared Client Pool & High-Level Topic Subscription Helper ────────────────

const sharedClients = new Map<string, { client: ZapClient; getToken: ZapTokenProvider }>()

/**
 * Returns ONE shared multiplexed `ZapClient` per `apiBase` origin so every
 * live-event surface in `@hanzo/app` shares a single `/v1/ws` session.
 */
export function getSharedZapClient(apiBase: string, getToken: ZapTokenProvider): ZapClient {
  const key = apiBase.trim().replace(/\/+$/, '')
  const existing = sharedClients.get(key)
  if (existing) {
    existing.getToken = getToken
    return existing.client
  }
  const entry = { getToken, client: null as unknown as ZapClient }
  entry.client = new ZapClient({ apiBase: key, getToken: () => entry.getToken() })
  sharedClients.set(key, entry)
  return entry.client
}

/** Closes and clears pooled ZAP clients (useful on sign-out or test teardown). */
export function resetSharedZapClients(): void {
  for (const entry of sharedClients.values()) entry.client.close()
  sharedClients.clear()
}

export interface SubscribeZapTopicOptions {
  apiBase: string
  topic: string
  org?: string | null
  token?: string | null | ZapTokenProvider
  signal: AbortSignal
  cursorSeq?: bigint
  autoAck?: boolean
  onEvent: (ev: ZapEventPush) => void
  onConnectionChange?: (state: ZapConnectionState) => void
  WebSocketImpl?: typeof WebSocket
  fetchImpl?: typeof fetch
  initialBackoffMs?: number
  maxBackoffMs?: number
}

/** A refusal or a missing route: asking again answers the same. */
function isFinal(status: number): boolean {
  return [401, 403, 404, 405, 501].includes(status)
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Subscribes to a canonical Hanzo Cloud topic over binary ZAP v2 (`/v1/ws`,
 * with one-shot `POST /v1/zap` cursor replay fallback when WebSocket is unavailable)
 * and keeps the subscription active until `signal` aborts.
 */
export async function subscribeZapTopic(options: SubscribeZapTopicOptions): Promise<void> {
  if (options.signal.aborted) return
  const subject = zapTopicSubject(options.topic, options.org)
  const rawToken = options.token
  const getToken: ZapTokenProvider =
    typeof rawToken === 'function' ? rawToken : () => rawToken ?? null
  const isolated = Boolean(
    options.WebSocketImpl ||
    options.fetchImpl ||
    options.initialBackoffMs !== undefined ||
    options.maxBackoffMs !== undefined,
  )
  const client = isolated
    ? new ZapClient({
        apiBase: options.apiBase,
        getToken,
        WebSocketImpl: options.WebSocketImpl,
        fetchImpl: options.fetchImpl,
        initialBackoffMs: options.initialBackoffMs,
        maxBackoffMs: options.maxBackoffMs,
      })
    : getSharedZapClient(options.apiBase, getToken)

  let cursorSeq = options.cursorSeq ?? 0n
  const deliver = (ev: ZapEventPush) => {
    if (options.signal.aborted) return
    if (ev.seq > cursorSeq) cursorSeq = ev.seq
    options.onEvent(ev)
  }

  const WS = options.WebSocketImpl ?? globalThis.WebSocket
  if (typeof WS !== 'function') {
    try {
      const replayed = await client.replay(subject, cursorSeq, options.signal)
      if (options.signal.aborted) return
      options.onConnectionChange?.('connected')
      for (const ev of replayed.events) deliver(ev)
    } catch (err) {
      if (options.signal.aborted) return
      if (err instanceof ZapStatusError && isFinal(err.status)) {
        options.onConnectionChange?.('unsupported')
        return
      }
      throw err
    } finally {
      if (isolated) client.close()
    }
    return
  }

  let attempt = 0
  const baseBackoff = options.initialBackoffMs ?? 350
  const maxBackoff = options.maxBackoffMs ?? 12_000

  try {
    while (!options.signal.aborted) {
      try {
        const unsubscribe = await client.subscribe(subject, deliver, {
          cursorSeq,
          autoAck: options.autoAck,
          onStateChange: options.onConnectionChange,
        })
        await new Promise<void>((resolve) => {
          if (options.signal.aborted) {
            resolve()
            return
          }
          options.signal.addEventListener('abort', () => resolve(), { once: true })
        })
        await unsubscribe()
        return
      } catch (err) {
        if (options.signal.aborted) return
        if (err instanceof ZapStatusError && isFinal(err.status)) {
          options.onConnectionChange?.('unsupported')
          return
        }
        try {
          const replayed = await client.replay(subject, cursorSeq, options.signal)
          if (options.signal.aborted) return
          if (replayed.latestSeq > cursorSeq) cursorSeq = replayed.latestSeq
          for (const ev of replayed.events) deliver(ev)
        } catch (replayErr) {
          if (options.signal.aborted) return
          if (replayErr instanceof ZapStatusError && isFinal(replayErr.status)) {
            options.onConnectionChange?.('unsupported')
            return
          }
        }
        attempt += 1
        options.onConnectionChange?.('reconnecting')
        await abortableSleep(Math.min(maxBackoff, baseBackoff * 2 ** Math.min(attempt, 5)), options.signal)
      }
    }
  } finally {
    if (isolated) client.close()
  }
}
