# opencode2QQ-fangli

QQ Bot for OpenCode AI — 通过 QQ 私聊/群聊与 AI 编程助手交互。

## 快速开始

```bash
# 1. 安装 bun (如果没有)
curl -fsSL https://bun.sh/install | bash

# 2. 克隆并安装
git clone https://github.com/gbwssve/opencode2QQ-fangli.git
cd opencode2QQ-fangli
bun install

# 3. 配置 (首次运行会交互式引导)
bun run src/index.ts

# 或手动创建 ~/.openqq/.env:
# QQ_APP_ID=你的AppID
# QQ_APP_SECRET=你的AppSecret
# QQ_SANDBOX=true
```

## 命令

| 命令 | 短别名 | 说明 |
|------|--------|------|
| `/new` | `nw` | 创建新会话 |
| `/stop` | `st` | 停止当前 AI 运行 |
| `/status` | `ss` | 查看状态 |
| `/sessions` | `sn` | 历史会话切换 |
| `/help` | `hp` | 查看帮助 |
| `/model` | `md` | 列出/切换模型 |
| `/agent` | `ag` | 列出/切换 Agent |
| `/rename <name>` | `rn` | 重命名会话 |

## 技术架构

- QQ 官方 Bot API (WebSocket Gateway + REST API)
- @opencode-ai/sdk v1.3+ (SSE event stream)
- Bun runtime
- 支持 QQ 沙箱环境 (sandbox.api.sgroup.qq.com)
- 默认模型: alibaba-cn/glm-5

## 作为 OpenCode Skill 安装

在 OpenCode 中直接使用:

```bash
# 在 OpenCode 的 skill 搜索中找到并安装
# 或手动安装到 ~/.agents/skills/opencode2QQ-fangli/
```

## License

MIT