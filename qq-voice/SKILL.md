---
name: qq-voice
description: |
  QQ voice chat skill for OpenCode AI — send voice messages to chat with AI via QQ. Handles: SILK audio decode/encode, Speech-to-Text (STT) via Alibaba ASR, Text-to-Speech (TTS) via Alibaba TTS, QQ rich media upload/send. Automatically transcribes incoming voice messages and can reply with voice. Triggers: "qq voice", "qq语音", "语音交互", "语音聊天", "voice chat", "语音消息".
---

# qq-voice — QQ Voice Chat for OpenCode AI

Adds voice message support to the QQ Bot bridge. Users can send voice messages in QQ and receive voice replies from AI.

## How It Works

### Receiving Voice (STT Pipeline)
```
QQ Voice (SILK) → Download → SILK→WAV → Alibaba ASR → Text → OpenCode AI
```

### Sending Voice (TTS Pipeline)
```
AI Text Response → Alibaba TTS → MP3/WAV → WAV→SILK → QQ Rich Media Upload → Voice Message
```

## Prerequisites

- **Bun runtime** (already installed with opencode2QQ-fangli)
- **Alibaba Cloud API Key** for ASR/TTS (https://nls-portal.console.aliyun.com/)
- **silk-sdk** — SILK v3 encoder/decoder (bundled as WASM)
- **ffmpeg** — audio format conversion (`brew install ffmpeg`)

## Configuration

Add to `~/.openqq/.env`:

```env
# Voice settings
QQ_VOICE_ENABLED=true

# Alibaba Cloud NLS (for STT + TTS)
ALIBABA_ACCESS_KEY_ID=your_key_id
ALIBABA_ACCESS_KEY_SECRET=your_key_secret
ALIBABA_TTS_VOICE=zhimiao_emo  # optional: voice character

# Voice behavior
QQ_VOICE_REPLY_MODE=auto  # auto|text|voice — auto=voice if input was voice
QQ_VOICE_MAX_LENGTH=60    # max TTS duration in seconds
```

## Usage

In QQ, simply:
1. **Send a voice message** → bot transcribes and processes it as text
2. **Bot replies with voice** — if your message was voice, reply is also voice
3. **Type `/voice`** → toggle voice-only mode for the session
4. **Type `/text`** → toggle text-only mode (default)

## Audio Format Details

QQ uses SILK v3 codec with a custom header (0x02 prefix + `#!SILK_V3`). This skill handles:
- SILK → WAV decoding (for STT input)
- WAV/MP3 → SILK encoding (for TTS output)
- QQ Rich Media API upload (`file_type=3` for voice)
- Supported input formats: silk, wav, mp3, flac, ogg

## STT (Speech-to-Text) Providers

| Provider | Quality | Latency | Cost |
|----------|---------|---------|------|
| Alibaba Paraformer | ★★★★☆ | ~1s | Free tier available |
| OpenAI Whisper | ★★★★★ | ~3s | $0.006/min |

Default: Alibaba Paraformer (best for Chinese, free tier, low latency)

## TTS (Text-to-Speech) Providers

| Provider | Quality | Latency | Cost |
|----------|---------|---------|------|
| Alibaba CosyVoice | ★★★★☆ | ~500ms | Free tier available |
| OpenAI TTS | ★★★★☆ | ~1s | $0.015/1K chars |

Default: Alibaba CosyVoice (natural Chinese voice, free tier)

## Files

- `src/index.ts` — Skill entry, hooks into opencode2QQ-fangli bridge
- `src/voice/codec.ts` — SILK encode/decode (WASM wrapper)
- `src/voice/stt.ts` — Speech-to-Text (Alibaba Paraformer + Whisper fallback)
- `src/voice/tts.ts` — Text-to-Speech (Alibaba CosyVoice + OpenAI fallback)
- `src/voice/ffmpeg.ts` — Audio format conversion (ffmpeg wrapper)
- `src/voice/qq-media.ts` — QQ Rich Media upload for voice messages
- `src/voice/config.ts` — Voice configuration loader
