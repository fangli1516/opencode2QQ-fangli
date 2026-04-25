---
name: opencode2QQ-fangli
description: |
  QQ Bot bridge for OpenCode AI — chat with your AI coding assistant via QQ private chat or group chat. Sets up a QQ Official Bot that connects to your local OpenCode server via WebSocket Gateway and SSE event stream. Supports: text conversation, /new (new session), /stop (abort AI), /status, /model (switch model), /agent (switch agent), /sessions (switch session), /rename. Handles QQ passive reply timeout with intermediate "thinking" messages. Triggers: "qq bot", "qq机器人", "opencode qq", "qq连接", "qq chat", "QQ交互".
---

# opencode2QQ-fangli — QQ Bot for OpenCode AI

Chat with your AI coding assistant via QQ. This skill deploys a QQ Official Bot that bridges QQ messages to your OpenCode server, letting you interact with AI from your phone.

## Prerequisites

- **Bun runtime** — `curl -fsSL https://bun.sh/install | bash` (if not installed)
- **OpenCode server** running on `localhost:4096` (or specify `OPENCODE_BASE_URL`)
- **QQ Official Bot** credentials from https://q.qq.com → 开发设置 (AppID + AppSecret)
- **QQ sandbox test users** added on q.qq.com (沙箱测试名单)

## Setup

### Step 1: Get QQ Bot Credentials

1. Go to https://q.qq.com and create a bot
2. Navigate to 开发设置 → get **App ID** and **App Secret**
3. Add your QQ number to 沙箱测试名单
4. Enable 群聊/私聊 permissions as needed

### Step 2: Configure

Run the bot for the first time — it will prompt for credentials interactively:

```bash
bun run src/index.ts
```

Or manually create `~/.openqq/.env`:

```env
QQ_APP_ID=your_app_id
QQ_APP_SECRET=your_app_secret
QQ_SANDBOX=true
# OPENCODE_BASE_URL=http://localhost:4096
ALLOWED_USERS=
MAX_REPLY_LENGTH=3000
```

Set `QQ_SANDBOX=true` during testing (uses sandbox API endpoint). Set to `false` once your bot passes review and goes live.

Set `ALLOWED_USERS` to comma-separated `user_openid` values to restrict access. Leave empty to allow everyone.

### Step 3: Run

```bash
cd ~/.agents/skills/opencode2QQ-fangli
bun install
bun run src/index.ts
```

The bot will:
- Connect to OpenCode server (embedded or external)
- Obtain QQ access token and WebSocket gateway
- Start listening for QQ messages

### Step 4: Chat in QQ

- **Private chat**: Find your bot in QQ, add as friend, send messages
- **Group chat**: Add bot to a QQ group, @bot to send messages

First message triggers a help greeting. After that:
- Send any text → AI responds
- `/new` or `nw` → Create new session
- `/stop` or `st` → Abort current AI generation
- `/status` or `ss` → Check bot + server status
- `/model` or `md` → List/switch AI models
- `/agent` or `ag` → List/switch AI agents
- `/sessions` or `sn` → Switch between sessions
- `/rename <name>` or `rn` → Rename current session

## Architecture

```
QQ User ──→ QQ Gateway (WebSocket) ──→ Bot ──→ OpenCode Server (HTTP + SSE)
                                                   ↓
                                              AI Model Response
                                                   ↓
Bot ──→ QQ REST API ──→ QQ User (reply)
```

Key design decisions:
- **SSE event stream** for real-time AI response delivery
- **QQ passive reply timeout handling**: sends "thinking" intermediate message at 4 minutes to avoid QQ's 5-minute no-response penalty
- **Session-per-user model**: each QQ user gets their own OpenCode session
- **SDK response wrapper compatibility**: handles `{data, error}` format from @opencode-ai/sdk v1.3+
- **Default model**: `alibaba-cn/glm-5` (region-available model, switchable via /model)

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Failed to start server on port 4096` | An OpenCode server is already running; the bot will fall back to connecting externally |
| `This model is not available in your region` | Switch model via `/model` command to a region-available model like `alibaba-cn/glm-5` |
| `session.create returned invalid data` | SDK version mismatch — ensure `@opencode-ai/sdk ^1.3.9` |
| QQ shows no response after 5 min | AI took too long; bot sends intermediate "thinking" message at 4 min |
| `机器人已下架` / `机器人已封禁` | Check bot status on q.qq.com platform |
| Sandbox gateway 404 error | This skill uses the correct `sandbox.api.sgroup.qq.com` base URL with `/gateway` path (not `/sandbox/gateway`) |

## Files

- `src/index.ts` — Entry point, startup orchestration
- `src/bridge.ts` — QQ ↔ OpenCode message bridge, timeout handling
- `src/config.ts` — Environment config, first-run interactive setup
- `src/opencode/adapter.ts` — SDK response adapter (handles `{data,error}` format)
- `src/opencode/client.ts` — OpenCode SDK client initialization
- `src/opencode/events.ts` — SSE event router (session-based dispatch)
- `src/opencode/sessions.ts` — Per-user session manager
- `src/qq/gateway.ts` — QQ WebSocket Gateway state machine
- `src/qq/http.ts` — QQ REST API layer (sandbox support)
- `src/qq/token.ts` — QQ access token (cache + singleflight + background refresh)
- `src/qq/sender.ts` — Message formatter + splitter
- `src/qq/messages.ts` — QQ message send (C2C + group + input notify)
- `src/qq/types.ts` — QQ event type definitions
- `src/commands/` — Command handlers (/new, /stop, /model, etc.)