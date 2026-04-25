// @input:  @opencode-ai/sdk (Event, SSE stream), ./client (OpencodeClient)
// @output: EventRouter, EventCallback
// @pos:    opencode层 - 全局 SSE 事件订阅 + 按 sessionId 分发
import type { OpencodeClient } from "./client.js"
import type { Event } from "@opencode-ai/sdk"

export type EventCallback = (event: Event) => void

export class EventRouter {
  private listeners = new Map<string, EventCallback>()
  private running = false
  private client: OpencodeClient

  constructor(client: OpencodeClient) {
    this.client = client
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.consume()
  }

  stop(): void {
    this.running = false
  }

  register(sessionId: string, callback: EventCallback): void {
    this.listeners.set(sessionId, callback)
  }

  unregister(sessionId: string): void {
    this.listeners.delete(sessionId)
  }

  private async consume(): Promise<void> {
    while (this.running) {
      try {
        const result = await this.client.event.subscribe()
        const stream = result.stream ?? (result as unknown as { stream: AsyncIterable<Event> }).stream

        for await (const event of stream) {
          if (!this.running) break
          const sessionId = this.extractSessionId(event)
          console.log(`[events] type=${event.type} sessionId=${sessionId ?? "none"} listeners=${this.listeners.size}`)
          if (sessionId) {
            const cb = this.listeners.get(sessionId)
            if (cb) cb(event)
            else console.log(`[events] no listener for sessionId=${sessionId}`)
          }
        }
        this.resetBackoff()
      } catch (err) {
        if (!this.running) break
        const msg = err instanceof Error ? err.message : String(err)
        console.error(`[events] SSE connection error: ${msg}`)
        await this.backoff()
      }
    }
  }

  private extractSessionId(event: Event): string | undefined {
    const props = (event.properties ?? {}) as Record<string, unknown>
    const part = props.part as Record<string, unknown> | undefined
    const info = props.info as Record<string, unknown> | undefined

    switch (event.type) {
      case "message.part.updated":
        return part?.sessionID as string | undefined
      case "message.updated":
        return info?.sessionID as string | undefined
      case "session.idle":
      case "session.compacted":
      case "session.status":
      case "session.error":
      case "message.removed":
        return props.sessionID as string | undefined
      default:
        // 兜底：尝试从 properties 任意层级找 sessionID / sessionId
        return this.deepFindSessionId(props)
    }
  }

  private deepFindSessionId(obj: Record<string, unknown>): string | undefined {
    if (typeof obj.sessionID === "string") return obj.sessionID
    if (typeof obj.sessionId === "string") return obj.sessionId
    for (const val of Object.values(obj)) {
      if (typeof val === "object" && val !== null) {
        const found = this.deepFindSessionId(val as Record<string, unknown>)
        if (found) return found
      }
    }
    return undefined
  }

  private reconnectDelay = 1000
  private async backoff(): Promise<void> {
    await new Promise((r) => setTimeout(r, this.reconnectDelay))
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000)
  }

  resetBackoff(): void {
    this.reconnectDelay = 1000
  }
}