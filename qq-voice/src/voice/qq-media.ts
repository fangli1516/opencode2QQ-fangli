import { tmpdir } from "os"
import { join } from "path"
import { writeFileSync, unlinkSync, readFileSync } from "fs"
import { getAccessToken } from "../../../qq-bot/src/qq/token.js"
import { apiRequest } from "../../../qq-bot/src/qq/http.js"
import type { MessageContext } from "../../../qq-bot/src/qq/types.js"

export async function uploadVoiceAndSend(
  ctx: MessageContext,
  silkBuffer: Buffer,
  appId: string,
  clientSecret: string,
): Promise<void> {
  const accessToken = await getAccessToken(appId, clientSecret)
  const fileInfo = await uploadVoiceMedia(accessToken, ctx, silkBuffer)

  if (ctx.type === "group" && ctx.groupId) {
    await apiRequest(accessToken, "POST", `/v2/groups/${ctx.groupId}/messages`, {
      msg_type: 7,
      content: "",
      media: { file_info: fileInfo },
      msg_id: ctx.msgId,
      msg_seq: Date.now() % 1000000,
    })
  } else {
    await apiRequest(accessToken, "POST", `/v2/users/${ctx.userId}/messages`, {
      msg_type: 7,
      content: "",
      media: { file_info: fileInfo },
      msg_id: ctx.msgId,
      msg_seq: Date.now() % 1000000,
    })
  }
}

async function uploadVoiceMedia(
  accessToken: string,
  ctx: MessageContext,
  silkBuffer: Buffer,
): Promise<string> {
  const fileData = silkBuffer.toString("base64")

  const uploadPath = ctx.type === "group" && ctx.groupId
    ? `/v2/groups/${ctx.groupId}/files`
    : `/v2/users/${ctx.userId}/files`

  const result = await apiRequest<{ file_info: string }>(
    accessToken,
    "POST",
    uploadPath,
    {
      file_type: 3,
      file_data: fileData,
      srv_send_msg: false,
    },
    120000,
  )

  return result.file_info
}