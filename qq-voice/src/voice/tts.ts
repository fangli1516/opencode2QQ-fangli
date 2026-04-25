import { tmpdir } from "os"
import { join } from "path"
import { writeFileSync, unlinkSync, readFileSync } from "fs"
import { execFile } from "child_process"
import { promisify } from "util"
import type { VoiceConfig } from "./config.js"

const execFileAsync = promisify(execFile)

export async function synthesize(text: string, config: VoiceConfig): Promise<Buffer> {
  if (text.length === 0) throw new Error("Empty text for TTS")

  if (config.alibabaAccessKeyId && config.alibabaAccessKeySecret) {
    return alibabaTTS(text, config)
  }
  return openaiTTSFallback(text)
}

async function alibabaTTS(text: string, config: VoiceConfig): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `tts_${Date.now()}`)
  const wavPath = `${tmpBase}.wav`

  try {
    const token = await getAlibabaToken(config.alibabaAccessKeyId, config.alibabaAccessKeySecret)

    const { stdout } = await execFileAsync("python3", [
      "-c", `
import json, urllib.request, base64

token = "${token}"
text = ${JSON.stringify(text)}
voice = "${config.ttsVoice}"

data = json.dumps({
    "appkey": "${config.alibabaAccessKeyId}",
    "text": text,
    "voice": voice,
    "format": "wav",
    "sample_rate": 24000,
    "volume": 50,
    "speech_rate": 0,
    "pitch_rate": 0,
}).encode()

req = urllib.request.Request(
    "https://nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/tts",
    data=data,
    headers={"Content-Type": "application/json", "X-NLS-Token": token},
    method="POST"
)

try:
    with urllib.request.urlopen(req, timeout=15) as resp:
        content_type = resp.headers.get("Content-Type", "")
        if "audio" in content_type or "octet" in content_type:
            with open("${wavPath}", "wb") as f:
                f.write(resp.read())
            print("OK")
        else:
            result = json.loads(resp.read().decode())
            print("ERROR:" + result.get("message", "unknown"))
except Exception as e:
    print("ERROR:" + str(e))
`,
    ], { timeout: 20000 })

    if (!stdout.trim().startsWith("OK")) {
      throw new Error(`Alibaba TTS failed: ${stdout.trim()}`)
    }

    return readFileSync(wavPath)
  } finally {
    try { unlinkSync(wavPath) } catch {}
  }
}

async function getAlibabaToken(accessKeyId: string, accessKeySecret: string): Promise<string> {
  const { stdout } = await execFileAsync("python3", [
    "-c", `
import json, urllib.request, hashlib, hmac, base64, time, urllib.parse

ak = "${accessKeyId}"
sk = "${accessKeySecret}"

params = {
    "AccessKeyId": ak,
    "Action": "CreateToken",
    "Format": "JSON",
    "RegionId": "cn-shanghai",
    "SignatureMethod": "HMAC-SHA1",
    "SignatureNonce": str(time.time_ns()),
    "SignatureVersion": "1.0",
    "Timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "Version": "2019-02-28",
}

sorted_params = sorted(params.items())
query_string = urllib.parse.urlencode(sorted_params, quote_via=urllib.parse.quote)
string_to_sign = "GET&%2F&" + urllib.parse.quote(query_string, safe="")
signature = base64.b64encode(hmac.new((sk + "&").encode(), string_to_sign.encode(), hashlib.sha1).digest()).decode()

params["Signature"] = signature
url = "https://nls-meta.cn-shanghai.aliyuncs.com/?" + urllib.parse.urlencode(params)

with urllib.request.urlopen(url, timeout=10) as resp:
    data = json.loads(resp.read().decode())
    print(data.get("Token", {}).get("Id", ""))
`,
  ], { timeout: 10000 })

  return stdout.trim()
}

async function openaiTTSFallback(text: string): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `tts_${Date.now()}`)
  const mp3Path = `${tmpBase}.mp3`

  try {
    await execFileAsync("python3", [
      "-c", `
import json, urllib.request, os

api_key = os.environ.get("OPENAI_API_KEY", "")
if not api_key:
    raise Exception("No OPENAI_API_KEY")

data = json.dumps({"model": "tts-1", "input": ${JSON.stringify(text)}, "voice": "alloy"}).encode()

req = urllib.request.Request(
    "https://api.openai.com/v1/audio/speech",
    data=data,
    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    method="POST",
)

with urllib.request.urlopen(req, timeout=30) as resp:
    with open("${mp3Path}", "wb") as f:
        f.write(resp.read())
`,
    ], { timeout: 30000 })

    return readFileSync(mp3Path)
  } finally {
    try { unlinkSync(mp3Path) } catch {}
  }
}