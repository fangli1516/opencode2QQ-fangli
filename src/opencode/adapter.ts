// @input:  @opencode-ai/sdk (OpencodeClient)
// @output: AdapterSession, AdapterModel, AdapterAgent, createSession, listSessions, etc.
// @pos:    opencode层 - SDK 响应适配层 (兼容 {data,error} 格式)
import type { OpencodeClient } from "./client.js"

export interface AdapterSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}

export interface AdapterModel {
  id: string
  providerId: string
  modelId: string
  label: string
}

export interface AdapterAgent {
  id: string
  label: string
}

export interface PromptParams {
  sessionId: string
  text: string
  model?: { providerID: string; modelID: string }
  agent?: string
}

function unwrapSdkResponse<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null

  const rec = raw as Record<string, unknown>

  // SDK v1.3+ 返回 { data: T | null, error?: ..., request?: ..., response?: {} }
  // 只要顶层有 data 字段就认为是 wrapper 格式，提取 data
  if ("data" in rec) {
    if (rec.error) {
      const errMsg = typeof rec.error === "object" && rec.error !== null
        ? (rec.error as Record<string, unknown>).message ?? JSON.stringify(rec.error)
        : String(rec.error)
      throw new Error(`SDK error: ${errMsg}`)
    }
    return (rec.data as T) ?? null
  }

  return raw as T
}

function toAdapterSession(raw: unknown): AdapterSession | null {
  const session = unwrapSdkResponse<Record<string, unknown>>(raw)
  if (!session) return null

  const id = typeof session.id === "string" ? session.id : undefined
  if (!id) return null

  const timeObj = typeof session.time === "object" && session.time !== null
    ? session.time as Record<string, unknown>
    : {}

  return {
    id,
    title: typeof session.title === "string" ? session.title : id,
    createdAt: Number(timeObj.created ?? 0),
    updatedAt: Number(timeObj.updated ?? 0),
  }
}

export async function createSession(client: OpencodeClient): Promise<AdapterSession> {
  const result = await client.session.create({})
  const session = toAdapterSession(result)
  if (!session) throw new Error(`session.create returned invalid data: ${JSON.stringify(result)}`)
  return session
}

export async function listSessions(client: OpencodeClient): Promise<AdapterSession[]> {
  const result = await client.session.list()
  const unwrapped = unwrapSdkResponse<unknown[]>(result)
  const arr = Array.isArray(unwrapped) ? unwrapped : []
  return arr.map(toAdapterSession).filter((s): s is AdapterSession => s !== null)
}

export async function abortSession(client: OpencodeClient, sessionId: string): Promise<void> {
  const result = await client.session.abort({ path: { id: sessionId } })
  const unwrapped = unwrapSdkResponse<unknown>(result)
  // abort 返回 boolean 或空对象，忽略具体值
  if (!unwrapped) console.log(`[adapter] session.abort returned null for ${sessionId}`)
}

export async function updateSessionTitle(client: OpencodeClient, sessionId: string, title: string): Promise<AdapterSession> {
  const result = await client.session.update({ path: { id: sessionId }, body: { title } })
  const session = toAdapterSession(result)
  if (!session) throw new Error(`session.update returned invalid data: ${JSON.stringify(result)}`)
  return session
}

export async function promptAsync(client: OpencodeClient, params: PromptParams): Promise<void> {
  console.log(`[adapter] promptAsync: sessionId=${params.sessionId} text="${params.text.slice(0, 50)}" model=${params.model ? `${params.model.providerID}/${params.model.modelID}` : "default"} agent=${params.agent ?? "default"}`)
  const result = await client.session.promptAsync({
    path: { id: params.sessionId },
    body: {
      parts: [{ type: "text", text: params.text }],
      ...(params.model ? { model: params.model } : {}),
      ...(params.agent ? { agent: params.agent } : {}),
    },
  })
  console.log(`[adapter] promptAsync result:`, JSON.stringify(result).slice(0, 200))
}

export async function listProviderModels(client: OpencodeClient): Promise<AdapterModel[]> {
  // SDK v1.3+ 用 config.providers() 而非 provider.list()
  const result = await client.config.providers()
  const unwrapped = unwrapSdkResponse<Record<string, unknown>>(result)
  if (!unwrapped) return []

  // providers 可能是 { all: Provider[] } 或 { providers: Provider[] } 或直接 Provider[]
  let allProviders: Record<string, unknown>[] = []

  if (Array.isArray(unwrapped.all)) {
    allProviders = unwrapped.all as Record<string, unknown>[]
  } else if (Array.isArray(unwrapped.providers)) {
    allProviders = unwrapped.providers as Record<string, unknown>[]
  } else if (Array.isArray(unwrapped)) {
    allProviders = unwrapped as Record<string, unknown>[]
  }

  const models: AdapterModel[] = []

  for (const provider of allProviders) {
    const providerId = typeof provider.id === "string" ? provider.id : undefined
    if (!providerId) continue

    const rawModels = provider.models
    if (!rawModels || typeof rawModels !== "object") continue

    // models 可能是 { [name]: Model } 对象 或 Model[] 数组
    const entries = Array.isArray(rawModels)
      ? rawModels as Record<string, unknown>[]
      : Object.values(rawModels as Record<string, Record<string, unknown>>)

    for (const m of entries) {
      if (!m || typeof m !== "object") continue
      const rec = m as Record<string, unknown>
      const modelId = typeof rec.id === "string" ? rec.id : undefined
      if (!modelId) continue
      const modelName = typeof rec.name === "string" ? rec.name : modelId
      models.push({
        id: `${providerId}/${modelId}`,
        providerId,
        modelId,
        label: `${providerId} / ${modelName}`,
      })
    }
  }

  return models
}

export async function listAgents(client: OpencodeClient): Promise<AdapterAgent[]> {
  const result = await client.app.agents()
  const unwrapped = unwrapSdkResponse<unknown[]>(result)
  const arr = Array.isArray(unwrapped) ? unwrapped : []
  return (arr as Record<string, unknown>[])
    .map((a) => {
      // agent 的标识可能是 name 或 id
      const id = typeof a.name === "string" ? a.name : typeof a.id === "string" ? a.id : undefined
      if (!id) return null
      const desc = typeof a.description === "string" ? a.description : undefined
      return { id, label: desc ? `${id} - ${desc}` : id }
    })
    .filter((a): a is AdapterAgent => a !== null)
}

export async function healthCheck(client: OpencodeClient): Promise<void> {
  try {
    await client.session.list()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`OpenCode server unreachable: ${msg}`)
  }
}