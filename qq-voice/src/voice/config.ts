import type { Config } from "../../../qq-bot/src/config.js"

export interface VoiceConfig {
  enabled: boolean
  alibabaAccessKeyId: string
  alibabaAccessKeySecret: string
  ttsVoice: string
  replyMode: "auto" | "text" | "voice"
  maxLength: number
}

const DEFAULT_VOICE: Partial<VoiceConfig> = {
  enabled: false,
  ttsVoice: "zhimiao_emo",
  replyMode: "auto",
  maxLength: 60,
}

export function loadVoiceConfig(): VoiceConfig {
  return {
    enabled: process.env.QQ_VOICE_ENABLED === "true",
    alibabaAccessKeyId: process.env.ALIBABA_ACCESS_KEY_ID ?? "",
    alibabaAccessKeySecret: process.env.ALIBABA_ACCESS_KEY_SECRET ?? "",
    ttsVoice: process.env.ALIBABA_TTS_VOICE ?? DEFAULT_VOICE.ttsVoice!,
    replyMode: (process.env.QQ_VOICE_REPLY_MODE as VoiceConfig["replyMode"]) ?? DEFAULT_VOICE.replyMode!,
    maxLength: parseInt(process.env.QQ_VOICE_MAX_LENGTH ?? String(DEFAULT_VOICE.maxLength), 10),
  }
}