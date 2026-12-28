// Binary ZAP v2 wire envelope & zero-JSON little-endian payload codecs for `@hanzo/app`.
//
// Wire-identical to `hanzoai/cloud/sdk/zap` (`zap-proto.io/go/rpc` v2 envelope +
// `sdk/zap/ts/codecs.ts`, HIP-1501). Zero external dependencies.

export const ZAP_WIRE_VERSION = 1
export const ZAP_PATH = '/v1/zap'
export const ZAP_WS_PATH = '/v1/ws'
export const ZAP_CONTENT_TYPE = 'application/x-zap'

const ZAP_HEADER_SIZE = 16
const REQ_FIXED_SIZE = 28
const RESP_FIXED_SIZE = 20
const REQ_HEADER_SIZE = ZAP_HEADER_SIZE + REQ_FIXED_SIZE // 44
const RESP_HEADER_SIZE = ZAP_HEADER_SIZE + RESP_FIXED_SIZE // 36
const ZAP_VERSION_2 = 2
const MSG_TYPE_ROUTER_BASE = 200 << 8

export const EMPTY_BYTES = new Uint8Array(0)
const textEnc = new TextEncoder()
const textDec = new TextDecoder()

export const ZapMethod = {
  AUTH: 0x0001,
  PING: 0x0002,
  TICKET: 0x0003,
  SUBSCRIBE: 0x0010,
  UNSUBSCRIBE: 0x0011,
  ACK: 0x0012,
  EVENT_PUSH: 0x0013,
} as const

export type ZapMethodId = (typeof ZapMethod)[keyof typeof ZapMethod]

/** Canonical Hanzo Cloud live event topics served on `/v1/ws` and `/v1/zap`. */
export const ZapTopic = {
  AGENTS_EVENTS: 'agents.events',
  WORKFLOW_EVENTS: 'workflow.events',
  WORKFLOW_GPU: 'workflow.gpu',
  DEPLOY_EVENTS: 'deploy.events',
  TEAM_EVENTS: 'team.events',
  ANALYTICS_EVENTS: 'analytics.events',
  WORLD_EVENTS: 'world.events',
  STUDIO_EVENTS: 'studio.events',
  PUBSUB_EVENTS: 'pubsub.events',
  ZOO_PUBLIC: 'zoo.public',
  ZOO_PRIVATE: 'zoo.private',
} as const

export type ZapTopicName = (typeof ZapTopic)[keyof typeof ZapTopic]

const CLEAN_ORG_RE = /^[a-zA-Z0-9_-]{1,64}$/

/**
 * Qualifies a canonical topic as a tenant-scoped physical subject (`t-<org>-<topic>`)
 * when an explicit valid org slug is supplied, matching `hanzoai/cloud/sdk/zap/topics.go`.
 */
export function zapTopicSubject(topic: string, org?: string | null): string {
  const cleanTopic = topic.trim()
  if (!cleanTopic || cleanTopic.startsWith('t-')) return cleanTopic
  const cleanOrg = (org ?? '').trim()
  if (!cleanOrg || !CLEAN_ORG_RE.test(cleanOrg)) return cleanTopic
  return `t-${cleanOrg}-${cleanTopic}`
}

export function isPublicZapTopic(topic: string): boolean {
  const t = topic.trim()
  return t === ZapTopic.ZOO_PUBLIC || (t.startsWith('t-') && t.endsWith(`-${ZapTopic.ZOO_PUBLIC}`))
}

export interface ZapRpcCall {
  method: number
  promiseId: number
  target?: number
  cap?: Uint8Array
  payload?: Uint8Array
}

export interface ZapRpcResponse {
  status: number
  promiseId: number
  body: Uint8Array
}

export class ZapStatusError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ZapStatusError'
    this.status = status
  }
}

/**
 * Encodes one ZAP v2 RPC request envelope into a single exact-sized `Uint8Array`,
 * bit-for-bit identical to `zap-proto.io/go/rpc.BuildRequest`.
 */
export function buildZapRequestEnvelope(call: ZapRpcCall): Uint8Array {
  const cap = call.cap ?? EMPTY_BYTES
  const payload = call.payload ?? EMPTY_BYTES
  const total = REQ_HEADER_SIZE + cap.byteLength + payload.byteLength
  const buf = new Uint8Array(total)
  const dv = new DataView(buf.buffer)

  // 16-byte ZAP v2 header: "ZAP\0", ver=2, flags=200<<8, root=16, total
  buf[0] = 0x5a // 'Z'
  buf[1] = 0x41 // 'A'
  buf[2] = 0x50 // 'P'
  buf[3] = 0x00
  dv.setUint16(4, ZAP_VERSION_2, true)
  dv.setUint16(6, MSG_TYPE_ROUTER_BASE, true)
  dv.setUint32(8, ZAP_HEADER_SIZE, true)
  dv.setUint32(12, total, true)

  // 28-byte fixed Request struct at rootPos = 16
  dv.setUint32(16, call.method >>> 0, true)
  dv.setUint32(20, call.promiseId >>> 0, true)
  dv.setUint32(24, (call.target ?? 0) >>> 0, true)

  let dataPos = REQ_HEADER_SIZE
  if (cap.byteLength > 0) {
    const fieldAbs = 16 + 12 // 28
    dv.setUint32(fieldAbs, dataPos - fieldAbs, true)
    dv.setUint32(fieldAbs + 4, cap.byteLength, true)
    buf.set(cap, dataPos)
    dataPos += cap.byteLength
  }
  if (payload.byteLength > 0) {
    const fieldAbs = 16 + 20 // 36
    dv.setUint32(fieldAbs, dataPos - fieldAbs, true)
    dv.setUint32(fieldAbs + 4, payload.byteLength, true)
    buf.set(payload, dataPos)
  }
  return buf
}

/**
 * Encodes one ZAP v2 RPC response envelope, matching `zap-proto.io/go/rpc.BuildResponse`.
 */
export function buildZapResponseEnvelope(
  status: number,
  promiseId: number,
  body: Uint8Array = EMPTY_BYTES,
): Uint8Array {
  const total = RESP_HEADER_SIZE + body.byteLength
  const buf = new Uint8Array(total)
  const dv = new DataView(buf.buffer)

  buf[0] = 0x5a
  buf[1] = 0x41
  buf[2] = 0x50
  buf[3] = 0x00
  dv.setUint16(4, ZAP_VERSION_2, true)
  dv.setUint16(6, MSG_TYPE_ROUTER_BASE, true)
  dv.setUint32(8, ZAP_HEADER_SIZE, true)
  dv.setUint32(12, total, true)

  // 20-byte fixed Response struct at rootPos = 16
  dv.setUint32(16, status >>> 0, true)
  dv.setUint32(20, promiseId >>> 0, true)
  dv.setUint32(24, 0, true)
  if (body.byteLength > 0) {
    const bodyFieldAbs = 16 + 12 // 28
    dv.setUint32(bodyFieldAbs, RESP_HEADER_SIZE - bodyFieldAbs, true)
    dv.setUint32(bodyFieldAbs + 4, body.byteLength, true)
    buf.set(body, RESP_HEADER_SIZE)
  }
  return buf
}

/** Decodes a ZAP v2 RPC response envelope with zero copy (body is a subarray view). */
export function parseZapResponseEnvelope(raw: Uint8Array): ZapRpcResponse {
  if (raw.byteLength < RESP_HEADER_SIZE) {
    throw new RangeError('zap: truncated response envelope')
  }
  if (raw[0] !== 0x5a || raw[1] !== 0x41 || raw[2] !== 0x50 || raw[3] !== 0x00) {
    throw new Error('zap: invalid magic')
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const rootPos = dv.getUint32(8, true)
  if (rootPos + RESP_FIXED_SIZE > raw.byteLength) {
    throw new RangeError('zap: invalid response root offset')
  }
  const status = dv.getUint32(rootPos, true)
  const promiseId = dv.getUint32(rootPos + 4, true)
  const bodyFieldAbs = rootPos + 12
  const relOff = dv.getUint32(bodyFieldAbs, true)
  const bodyLen = dv.getUint32(bodyFieldAbs + 4, true)
  if (bodyLen === 0) {
    return { status, promiseId, body: EMPTY_BYTES }
  }
  const bodyStart = bodyFieldAbs + relOff
  if (bodyStart + bodyLen > raw.byteLength) {
    throw new RangeError('zap: response body out of bounds')
  }
  return { status, promiseId, body: raw.subarray(bodyStart, bodyStart + bodyLen) }
}

/**
 * Parses a binary `POST /v1/zap` response body, which is either:
 * - a single raw ZAP v2 response envelope (`"ZAP\0"...`), or
 * - a batch of length-prefixed `[u32 LE len][ZAP response envelope]...` frames
 *   (returned by `MethodSubscribe` with cursor replay).
 */
export function parseZapHttpFrames(raw: Uint8Array): ZapRpcResponse[] {
  if (raw.byteLength === 0) return []
  if (
    raw.byteLength >= RESP_HEADER_SIZE &&
    raw[0] === 0x5a &&
    raw[1] === 0x41 &&
    raw[2] === 0x50 &&
    raw[3] === 0x00
  ) {
    return [parseZapResponseEnvelope(raw)]
  }
  const frames: ZapRpcResponse[] = []
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  let off = 0
  while (off + 4 <= raw.byteLength) {
    const len = dv.getUint32(off, true)
    off += 4
    if (len === 0 || off + len > raw.byteLength) {
      throw new RangeError('zap: truncated length-prefixed HTTP frame')
    }
    frames.push(parseZapResponseEnvelope(raw.subarray(off, off + len)))
    off += len
  }
  if (off !== raw.byteLength) {
    throw new RangeError('zap: trailing bytes in HTTP frame batch')
  }
  return frames
}

// ── Binary little-endian payload codecs (matching sdk/zap/ts/codecs.ts) ──────

class BinWriter {
  private buf: Uint8Array
  private view: DataView
  private off = 0

  constructor(cap = 64) {
    this.buf = new Uint8Array(cap)
    this.view = new DataView(this.buf.buffer)
  }

  private grow(extra: number): void {
    const need = this.off + extra
    if (need <= this.buf.byteLength) return
    let next = this.buf.byteLength * 2
    while (next < need) next *= 2
    const out = new Uint8Array(next)
    out.set(this.buf.subarray(0, this.off))
    this.buf = out
    this.view = new DataView(this.buf.buffer)
  }

  u8(v: number): void { this.grow(1); this.view.setUint8(this.off, v); this.off += 1 }
  u16(v: number): void { this.grow(2); this.view.setUint16(this.off, v, true); this.off += 2 }
  u32(v: number): void { this.grow(4); this.view.setUint32(this.off, v >>> 0, true); this.off += 4 }
  u64(v: bigint): void { this.grow(8); this.view.setBigUint64(this.off, v, true); this.off += 8 }
  i64(v: bigint): void { this.grow(8); this.view.setBigInt64(this.off, v, true); this.off += 8 }
  str(s: string): void {
    const raw = textEnc.encode(s)
    const n = Math.min(raw.byteLength, 0xffff)
    this.u16(n)
    this.grow(n)
    this.buf.set(raw.subarray(0, n), this.off)
    this.off += n
  }
  bytes(raw: Uint8Array): void {
    this.u32(raw.byteLength)
    this.grow(raw.byteLength)
    this.buf.set(raw, this.off)
    this.off += raw.byteLength
  }
  finish(): Uint8Array { return this.buf.subarray(0, this.off) }
}

class BinReader {
  private readonly buf: Uint8Array
  private readonly view: DataView
  private off = 0

  constructor(buf: Uint8Array) {
    this.buf = buf
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  }

  private need(n: number): void {
    if (this.off + n > this.buf.byteLength) {
      throw new RangeError('zap: truncated binary payload')
    }
  }

  u8(): number { this.need(1); const v = this.view.getUint8(this.off); this.off += 1; return v }
  u16(): number { this.need(2); const v = this.view.getUint16(this.off, true); this.off += 2; return v }
  u32(): number { this.need(4); const v = this.view.getUint32(this.off, true); this.off += 4; return v }
  u64(): bigint { this.need(8); const v = this.view.getBigUint64(this.off, true); this.off += 8; return v }
  i64(): bigint { this.need(8); const v = this.view.getBigInt64(this.off, true); this.off += 8; return v }
  str(): string {
    const n = this.u16()
    this.need(n)
    const out = textDec.decode(this.buf.subarray(this.off, this.off + n))
    this.off += n
    return out
  }
  bytes(): Uint8Array {
    const n = this.u32()
    this.need(n)
    const out = this.buf.subarray(this.off, this.off + n)
    this.off += n
    return out
  }
}

export interface ZapAuthAck {
  version: number
  sessionId: bigint
  org: string
  subject: string
}

export function encodeAuthAck(v: ZapAuthAck): Uint8Array {
  const w = new BinWriter()
  w.u8(v.version)
  w.u64(v.sessionId)
  w.str(v.org)
  w.str(v.subject)
  return w.finish()
}

export function decodeAuthAck(raw: Uint8Array): ZapAuthAck {
  const r = new BinReader(raw)
  return { version: r.u8(), sessionId: r.u64(), org: r.str(), subject: r.str() }
}

export interface ZapPingAck {
  version: number
  serverNs: bigint
}

export function encodePingAck(v: ZapPingAck): Uint8Array {
  const w = new BinWriter(9)
  w.u8(v.version)
  w.i64(v.serverNs)
  return w.finish()
}

export function decodePingAck(raw: Uint8Array): ZapPingAck {
  const r = new BinReader(raw)
  return { version: r.u8(), serverNs: r.i64() }
}

export interface ZapSubscribeReq {
  version: number
  subId: number
  cursorSeq: bigint
  topic: string
}

/** Encodes `0x0010` Subscribe: `[u8 1][u32 sub_id][u64 cursor_seq][u16 topic_len][topic]`. */
export function encodeSubscribeReq(v: ZapSubscribeReq): Uint8Array {
  const w = new BinWriter(15 + v.topic.length)
  w.u8(v.version)
  w.u32(v.subId)
  w.u64(v.cursorSeq)
  w.str(v.topic)
  return w.finish()
}

export function decodeSubscribeReq(raw: Uint8Array): ZapSubscribeReq {
  const r = new BinReader(raw)
  return { version: r.u8(), subId: r.u32(), cursorSeq: r.u64(), topic: r.str() }
}

export interface ZapSubscribeAck {
  version: number
  subId: number
  latestSeq: bigint
}

export function encodeSubscribeAck(v: ZapSubscribeAck): Uint8Array {
  const w = new BinWriter(13)
  w.u8(v.version)
  w.u32(v.subId)
  w.u64(v.latestSeq)
  return w.finish()
}

export function decodeSubscribeAck(raw: Uint8Array): ZapSubscribeAck {
  const r = new BinReader(raw)
  return { version: r.u8(), subId: r.u32(), latestSeq: r.u64() }
}

export interface ZapUnsubscribeReq {
  version: number
  subId: number
}

/** Encodes `0x0011` Unsubscribe: `[u8 1][u32 sub_id]`. */
export function encodeUnsubscribeReq(v: ZapUnsubscribeReq): Uint8Array {
  const w = new BinWriter(5)
  w.u8(v.version)
  w.u32(v.subId)
  return w.finish()
}

export function decodeUnsubscribeReq(raw: Uint8Array): ZapUnsubscribeReq {
  const r = new BinReader(raw)
  return { version: r.u8(), subId: r.u32() }
}

export interface ZapAckReq {
  version: number
  seq: bigint
}

/** Encodes `0x0012` Ack: `[u8 1][u64 seq]`. */
export function encodeAckReq(v: ZapAckReq): Uint8Array {
  const w = new BinWriter(9)
  w.u8(v.version)
  w.u64(v.seq)
  return w.finish()
}

export function decodeAckReq(raw: Uint8Array): ZapAckReq {
  const r = new BinReader(raw)
  return { version: r.u8(), seq: r.u64() }
}

export interface ZapEventPush {
  opcode: number
  version: number
  seq: bigint
  subId: number
  topic: string
  payload: Uint8Array
}

/**
 * Encodes `0x0013` EventPush:
 * `[u32 0x0013][u8 1][u64 seq][u32 sub_id][u16 topic_len][topic][u32 payload_len][payload]`.
 */
export function encodeEventPush(v: ZapEventPush): Uint8Array {
  const w = new BinWriter(23 + v.topic.length + v.payload.byteLength)
  w.u32(v.opcode)
  w.u8(v.version)
  w.u64(v.seq)
  w.u32(v.subId)
  w.str(v.topic)
  w.bytes(v.payload)
  return w.finish()
}

export function decodeEventPush(raw: Uint8Array): ZapEventPush {
  const r = new BinReader(raw)
  return {
    opcode: r.u32(),
    version: r.u8(),
    seq: r.u64(),
    subId: r.u32(),
    topic: r.str(),
    payload: r.bytes(),
  }
}

export function decodeZapPayloadText(payload: Uint8Array): string {
  return textDec.decode(payload)
}

export function decodeZapPayloadJson<T = Record<string, unknown>>(payload: Uint8Array): T | null {
  if (payload.byteLength === 0) return null
  try {
    return JSON.parse(textDec.decode(payload)) as T
  } catch {
    return null
  }
}
