// @input:  ./config, ./opencode/*, ./qq/*, ./bridge, @opencode-ai/sdk
// @output: (side-effect) 启动 Bot 进程
// @pos:    根层 - 入口: 启动编排 + 优雅关闭
import { loadConfig, ensureConfig } from "./config.js"
import { createClient, healthCheck } from "./opencode/client.js"
import { EventRouter } from "./opencode/events.js"
import { SessionManager } from "./opencode/sessions.js"
import { startGateway } from "./qq/gateway.js"
import { startBackgroundTokenRefresh, stopBackgroundTokenRefresh } from "./qq/token.js"
import { createBridge } from "./bridge.js"

async function main(): Promise<void> {
  await ensureConfig()
  const config = loadConfig()

  let serverClose: (() => void) | null = null

  if (!config.opencode.externalUrl) {
    try {
      const { createOpencode } = await import("@opencode-ai/sdk")
      const { client: embeddedClient, server } = await createOpencode({
        hostname: "127.0.0.1",
        port: 4096,
      })
      config.opencode.baseUrl = `http://127.0.0.1:4096`
      serverClose = server.close
      console.log(`[index] opencode serve 已启动: ${config.opencode.baseUrl}`)

      // 嵌入式启动时直接用 SDK 返回的 client
      const router = new EventRouter(embeddedClient)
      await router.start()

      const sessions = new SessionManager(embeddedClient)
      const bridge = createBridge(config, embeddedClient, router, sessions)

      const gateway = await startGateway({
        appId: config.qq.appId,
        clientSecret: config.qq.clientSecret,
        sandbox: config.qq.sandbox,
        onMessage: bridge.handleMessage,
        onReady: () => {
          console.log("[index] QQ Gateway 已就绪")
        },
      })

      console.log("[index] OpenCode QQ Bot 已启动")

      let shuttingDown = false
      const shutdown = (signal: string): void => {
        if (shuttingDown) return
        shuttingDown = true
        console.log(`[index] 收到 ${signal}，开始退出...`)
        gateway.stop()
        router.stop()
        stopBackgroundTokenRefresh()
        serverClose?.()
        setTimeout(() => process.exit(0), 0)
      }

      process.once("SIGINT", () => shutdown("SIGINT"))
      process.once("SIGTERM", () => shutdown("SIGTERM"))
      return
    } catch (err) {
      console.error("[index] 内嵌 opencode 启动失败，尝试连接外部实例:", err instanceof Error ? err.message : String(err))
    }
  }

  // 外部实例或内嵌失败后的 fallback
  const client = createClient(config.opencode.baseUrl || "http://localhost:4096")
  await healthCheck(client)

  startBackgroundTokenRefresh(config.qq.appId, config.qq.clientSecret)

  const router = new EventRouter(client)
  await router.start()

  const sessions = new SessionManager(client)
  const bridge = createBridge(config, client, router, sessions)

  const gateway = await startGateway({
    appId: config.qq.appId,
    clientSecret: config.qq.clientSecret,
    sandbox: config.qq.sandbox,
    onMessage: bridge.handleMessage,
    onReady: () => {
      console.log("[index] QQ Gateway 已就绪")
    },
  })

  console.log("[index] OpenCode QQ Bot 已启动")

  let shuttingDown = false
  const shutdown = (signal: string): void => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[index] 收到 ${signal}，开始退出...`)
    gateway.stop()
    router.stop()
    stopBackgroundTokenRefresh()
    serverClose?.()
    setTimeout(() => process.exit(0), 0)
  }

  process.once("SIGINT", () => shutdown("SIGINT"))
  process.once("SIGTERM", () => shutdown("SIGTERM"))
}

main().catch((error) => {
  console.error("[index] 启动失败:", error)
  stopBackgroundTokenRefresh()
  process.exit(1)
})