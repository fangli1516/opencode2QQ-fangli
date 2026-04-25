// @input:  ./config, ./opencode/*, ./qq/*, ./commands/*
// @output: Bridge (handleMessage)
// @pos:    核心桥接层 - QQ <-> OpenCode 消息转发
import type { Config } from "./config.js"
import type { MessageContext } from "./qq/types.js"
import { getAccessToken } from "./qq/token.js"
import { replyToQQ, sendC2CInputNotify } from "./qq/sender.js"
import type { OpencodeClient } from "./opencode/client.js"
import { promptAsync } from "./opencode/adapter.js"
import { EventRouter } from "./opencode/events.js"
import { SessionManager } from "./opencode/sessions.js"
import type { Event } from "@opencode-ai/sdk"
import {
  buildHelpText,
  handleCommand,
  handlePendingSelection,
  isCommand,
  type CommandContext,
  type PendingSelection,
} from "./commands/index.js"
import { loadVoiceConfig, silkToWav, transcribe, synthesize, wavToSilk, uploadVoiceAndSend, mp3ToWav, getAudioDuration } from "../.agents/skills/qq-voice/src/index.js"

const RESPONSE_TIMEOUT_MS = 5 * 60 * 1000
const INTERIM_REPLY_MS = 4 * 60 * 1000

interface Bridge {
  handleMessage: (ctx: MessageContext) => Promise<void>
}

export function createBridge(
  config: Config,
  client: OpencodeClient,
  router: EventRouter,
  sessions: SessionManager,
): Bridge {
  const busyUsers = new Set<string>()
  const greeted = new Set<string>()
  const pendingSelections = new Map<string, PendingSelection>()
  const commandContext: CommandContext = {
    config,
    client,
    sessions,
    getAccessToken: () => getAccessToken(config.qq.appId, config.qq.clientSecret),
    pendingSelections,
  }

  const handleMessage = async (ctx: MessageContext): Promise<void> => {
    try {
      if (!isAllowedUser(ctx.userId, config.allowedUsers)) {
        await sendReply(ctx, "你不在允许使用的名单里")
        return
      }

      const content = ctx.content.trim()
      if (!content && !hasVoiceAttachment(ctx)) {
        return
      }

      // Voice message → STT → text
      let inputText = content
      let isVoiceInput = false
      const voiceConfig = loadVoiceConfig()
      if (!content && hasVoiceAttachment(ctx) && voiceConfig.enabled) {
        try {
          inputText = await processVoiceMessage(ctx, voiceConfig)
          isVoiceInput = true
          console.log(`[bridge] STT result: "${inputText.slice(0, 100)}"`)
        } catch (err) {
          await sendReply(ctx, `语音识别失败：${toErrorMessage(err)}`)
          return
        }
      } else if (!content && hasVoiceAttachment(ctx) && !voiceConfig.enabled) {
        await sendReply(ctx, "语音功能未启用，请配置 QQ_VOICE_ENABLED=true 和阿里云密钥")
        return
      }

      if (!inputText.trim()) {
        return
      }

      if (!greeted.has(ctx.userId)) {
        greeted.add(ctx.userId)
        await sendReply(ctx, buildHelpText())
      }

      if (isCommand(inputText)) {
        const reply = await handleCommand(ctx, commandContext)
        await sendReply(ctx, reply)
        return
      }

      const pendingReply = await maybeHandlePendingSelection(ctx, commandContext)
      if (pendingReply !== null) {
        await sendReply(ctx, pendingReply)
        return
      }

      if (busyUsers.has(ctx.userId)) {
        await sendReply(ctx, "上一条消息还在处理中，请稍候再试")
        return
      }

      busyUsers.add(ctx.userId)

      try {
        const session = await sessions.getOrCreate(ctx.userId)
        console.log(`[bridge] session for ${ctx.userId}: id=${session.sessionId}`)
        const model = sessions.getModel(ctx.userId)
        const agent = sessions.getAgent(ctx.userId)

        // 发送「正在输入」提示，避免 QQ 被动回复超时判定
        if (ctx.type === "c2c") {
          const accessToken = await getAccessToken(config.qq.appId, config.qq.clientSecret)
          await sendC2CInputNotify(accessToken, ctx.userId, ctx.msgId)
        }

        const replyText = await waitForSessionReply(router, session.sessionId, ctx, config, () => {
          void promptAsync(client, {
            sessionId: session.sessionId,
            text: inputText,
            model: model.providerId && model.modelId
              ? { providerID: model.providerId, modelID: model.modelId }
              : undefined,
            agent,
          })
        })

        if (replyText.trim()) {
          const shouldReplyVoice = isVoiceInput && voiceConfig.enabled && voiceConfig.replyMode !== "text"
            || voiceConfig.replyMode === "voice"
          if (shouldReplyVoice) {
            try {
              await sendVoiceReply(ctx, replyText, voiceConfig, config)
            } catch (err) {
              console.error(`[bridge] voice reply failed, falling back to text:`, err)
              await sendReply(ctx, replyText)
            }
          } else {
            await sendReply(ctx, replyText)
          }
        }
      } catch (error) {
        await sendReply(ctx, `处理失败：${toErrorMessage(error)}`)
      } finally {
        busyUsers.delete(ctx.userId)
      }
    } catch (error) {
      console.error("[bridge] handleMessage failed:", error)
      try {
        await sendReply(ctx, `处理消息失败：${toErrorMessage(error)}`)
      } catch (replyError) {
        console.error("[bridge] failed to send error reply:", replyError)
      }
    }
  }

  async function sendReply(ctx: MessageContext, text: string): Promise<void> {
    const accessToken = await getAccessToken(config.qq.appId, config.qq.clientSecret)
    await replyToQQ(accessToken, ctx, text, config.maxReplyLength)
  }

  return { handleMessage }
}

async function maybeHandlePendingSelection(
  ctx: MessageContext,
  commandContext: CommandContext,
): Promise<string | null> {
  const pending = commandContext.pendingSelections.get(ctx.userId)
  if (!pending) {
    return null
  }

  if (pending.expiresAt <= Date.now()) {
    commandContext.pendingSelections.delete(ctx.userId)
    return null
  }

  if (!/^\d+$/.test(ctx.content.trim())) {
    commandContext.pendingSelections.delete(ctx.userId)
    return null
  }

  return handlePendingSelection(ctx.userId, Number(ctx.content.trim()), commandContext)
}

function isAllowedUser(userId: string, allowedUsers: string[]): boolean {
  return allowedUsers.length === 0 || allowedUsers.includes(userId)
}

/**
 * 等待 AI 回复，同时处理 QQ 被动回复超时问题。
 * QQ 被动回复要求 5 分钟内回复，超过时间 QQ 会判定无响应。
 * 此函数会在收到首个文本后立即回复（避免超时），
 * 然后继续等待完整回复再发后续部分。
 */
function waitForSessionReply(
  router: EventRouter,
  sessionId: string,
  ctx: MessageContext,
  config: Config,
  startPrompt: () => void,
): Promise<string> {
  let settled = false
  let latestText = ""
  let firstChunkSent = false
  let interimTimerFired = false

  return new Promise<string>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      finish(() => reject(new Error("AI 响应超时（5 分钟）")))
    }, RESPONSE_TIMEOUT_MS)

    // 4 分钟后发送中间提示，避免 QQ 判定无响应
    const interimTimerId = setTimeout(() => {
      if (settled || firstChunkSent) return
      interimTimerFired = true
      const accessTokenPromise = getAccessToken(config.qq.appId, config.qq.clientSecret)
      void accessTokenPromise.then((token) => {
        if (settled) return
        replyToQQ(token, ctx, "AI 还在思考中，请稍候...", config.maxReplyLength).catch(() => {})
        firstChunkSent = true
      })
    }, INTERIM_REPLY_MS)

    const finish = (done: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timeoutId)
      clearTimeout(interimTimerId)
      router.unregister(sessionId)
      done()
    }

    router.unregister(sessionId)
    router.register(sessionId, (event: Event) => {
      console.log(`[bridge-SSE] event=${event.type} sessionId=${sessionId}`)
      if (event.type === "message.part.updated") {
        const part = (event.properties ?? {}) as Record<string, unknown>
        const partObj = part.part as Record<string, unknown> | undefined
        if (partObj?.type === "text" && typeof partObj.text === "string") {
          latestText = partObj.text as string

          // 首次收到文本时立即回复前 N 字符，避免 QQ 超时
          if (!firstChunkSent && latestText.length > 50 && ctx.type === "group") {
            firstChunkSent = true
            const preview = latestText.slice(0, 500) + "\n\n（完整回复还在生成...）"
            const accessTokenPromise = getAccessToken(config.qq.appId, config.qq.clientSecret)
            void accessTokenPromise.then((token) => {
              replyToQQ(token, ctx, preview, config.maxReplyLength).catch(() => {})
            })
          }
        }
        return
      }

      if (event.type === "session.idle") {
        finish(() => resolve(latestText || (interimTimerFired ? "" : "(AI 未返回内容)")))
        return
      }

      if (event.type === "session.error") {
        const errorProps = (event.properties ?? {}) as Record<string, unknown>
        const rawError = errorProps.error
        let errorMsg: string
        if (typeof rawError === "string") {
          errorMsg = rawError
        } else if (rawError && typeof rawError === "object") {
          const errObj = rawError as Record<string, unknown>
          const errData = typeof errObj.data === "object" && errObj.data !== null
            ? (errObj.data as Record<string, unknown>).message ?? JSON.stringify(errObj.data)
            : errObj.message ?? JSON.stringify(errObj)
          errorMsg = String(errData)
        } else {
          errorMsg = "未知错误"
        }
        finish(() => reject(new Error(errorMsg)))
      }
    })

    try {
      startPrompt()
      console.log(`[bridge] promptAsync sent for sessionId=${sessionId}`)
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))))
    }
  })
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "object" && error !== null) {
    try { return JSON.stringify(error) } catch { return String(error) }
  }
  return String(error)
}

function hasVoiceAttachment(ctx: MessageContext): boolean {
  const raw = ctx.rawEvent
  if (!raw) return false
  const attachments = (raw as Record<string, unknown>).attachments
  if (!Array.isArray(attachments)) return false
  return attachments.some((a: Record<string, unknown>) =>
    a.content_type === "voice" || a.content_type === "audio" || String(a.filename ?? "").endsWith(".silk")
  )
}

async function processVoiceMessage(ctx: MessageContext, voiceConfig: ReturnType<typeof loadVoiceConfig>): Promise<string> {
  const raw = ctx.rawEvent as Record<string, unknown> | undefined
  if (!raw) throw new Error("no raw event data")

  const attachments = raw.attachments as Array<Record<string, unknown>> | undefined
  if (!attachments || attachments.length === 0) throw new Error("no attachments")

  const voiceAttachment = attachments.find((a: Record<string, unknown>) =>
    a.content_type === "voice" || a.content_type === "audio"
  )
  if (!voiceAttachment) throw new Error("no voice attachment")

  const voiceUrl = voiceAttachment.url as string | undefined
  if (!voiceUrl) throw new Error("no voice URL")

  // Download SILK audio
  const silkResp = await fetch(voiceUrl)
  if (!silkResp.ok) throw new Error(`download voice failed: ${silkResp.status}`)
  const silkBuffer = Buffer.from(await silkResp.arrayBuffer())

  // SILK → WAV
  const wavBuffer = await silkToWav(silkBuffer)

  // STT
  const sttResult = await transcribe(wavBuffer, voiceConfig)
  return sttResult.text
}

async function sendVoiceReply(
  ctx: MessageContext,
  text: string,
  voiceConfig: ReturnType<typeof loadVoiceConfig>,
  config: Config,
): Promise<void> {
  // Truncate text for TTS length limit
  const ttsText = text.length > 500 ? text.slice(0, 500) + "..." : text

  // TTS → MP3/WAV
  const audioBuffer = await synthesize(ttsText, voiceConfig)

  // Convert to WAV if MP3
  const wavBuffer = audioBuffer[0] === 0x52 && audioBuffer[1] === 0x49
    ? audioBuffer
    : await mp3ToWav(audioBuffer)

  // Check duration
  const duration = await getAudioDuration(wavBuffer, "wav")
  if (duration > voiceConfig.maxLength) {
    throw new Error(`TTS audio too long (${Math.round(duration)}s > ${voiceConfig.maxLength}s)`)
  }

  // WAV → SILK
  const silkBuffer = await wavToSilk(wavBuffer)

  // Upload & send via QQ Rich Media
  await uploadVoiceAndSend(ctx, silkBuffer, config.qq.appId, config.qq.clientSecret)
}