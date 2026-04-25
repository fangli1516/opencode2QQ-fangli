import type { OpencodeClient } from "./client.js"
import { createSession } from "./adapter.js"

interface UserSession {
  sessionId: string
  title?: string
  modelId?: string
  providerId?: string
  agentId?: string
}

const DEFAULT_PROVIDER = "alibaba-cn"
const DEFAULT_MODEL = "glm-5"

export class SessionManager {
  private sessions = new Map<string, UserSession>()
  private userSessionHistory = new Map<string, Array<{ id: string; title: string }>>()
  private client: OpencodeClient

  constructor(client: OpencodeClient) {
    this.client = client
  }

  async getOrCreate(userId: string): Promise<UserSession> {
    const existing = this.sessions.get(userId)
    if (existing) return existing

    const created = await createSession(this.client)
    const session: UserSession = {
      sessionId: created.id,
      title: created.title,
      providerId: DEFAULT_PROVIDER,
      modelId: DEFAULT_MODEL,
    }
    this.sessions.set(userId, session)
    this.trackSession(userId, created.id, created.title)
    return session
  }

  async createNew(userId: string): Promise<UserSession> {
    const created = await createSession(this.client)
    const session: UserSession = {
      sessionId: created.id,
      title: created.title,
      providerId: DEFAULT_PROVIDER,
      modelId: DEFAULT_MODEL,
    }
    this.sessions.set(userId, session)
    this.trackSession(userId, created.id, created.title)
    return session
  }

  getUserSessions(userId: string): Array<{ id: string; title: string }> {
    return this.userSessionHistory.get(userId) ?? []
  }

  switchSession(userId: string, sessionId: string, title?: string): void {
    this.sessions.set(userId, {
      ...this.sessions.get(userId),
      sessionId,
      title,
    })
  }

  getSession(userId: string): UserSession | undefined {
    return this.sessions.get(userId)
  }

  setModel(userId: string, providerId: string, modelId: string): void {
    const s = this.sessions.get(userId)
    if (s) {
      s.providerId = providerId
      s.modelId = modelId
    }
  }

  setAgent(userId: string, agentId: string): void {
    const s = this.sessions.get(userId)
    if (s) {
      s.agentId = agentId
    }
  }

  getModel(userId: string): { providerId?: string; modelId?: string } {
    const s = this.sessions.get(userId)
    return { providerId: s?.providerId, modelId: s?.modelId }
  }

  getAgent(userId: string): string | undefined {
    return this.sessions.get(userId)?.agentId
  }

  updateSessionTitle(userId: string, sessionId: string, title: string): void {
    const history = this.userSessionHistory.get(userId)
    if (history) {
      const entry = history.find((h) => h.id === sessionId)
      if (entry) entry.title = title
    }
    const current = this.sessions.get(userId)
    if (current && current.sessionId === sessionId) {
      current.title = title
    }
  }

  private trackSession(userId: string, sessionId: string, title: string): void {
    const history = this.userSessionHistory.get(userId) ?? []
    if (!history.some((h) => h.id === sessionId)) {
      history.push({ id: sessionId, title })
      this.userSessionHistory.set(userId, history)
    }
  }
}

export type { UserSession }