import { tmpdir } from "os"
import { join } from "path"
import { writeFileSync, unlinkSync, readFileSync } from "fs"
import { execFile } from "child_process"
import { promisify } from "util"
import type { VoiceConfig } from "./config.js"

const execFileAsync = promisify(execFile)

export interface STTResult {
  text: string
  confidence: number
}

export async function transcribe(audioBuffer: Buffer, config: VoiceConfig): Promise<STTResult> {
  if (config.alibabaAccessKeyId && config.alibabaAccessKeySecret) {
    return alibabaSTT(audioBuffer, config)
  }
  return whisperFallback(audioBuffer)
}

async function alibabaSTT(audioBuffer: Buffer, config: VoiceConfig): Promise<STTResult> {
  const tmpBase = join(tmpdir(), `stt_${Date.now()}`)
  const wavPath = `${tmpBase}.wav`

  try {
    writeFileSync(wavPath, audioBuffer)

    const token = await getAlibabaToken(config.alibabaAccessKeyId, config.alibabaAccessKeySecret)

    const { stdout } = await execFileAsync("python3", [
      "-c", `
import json, sys, urllib.request, base64

token = "${token}"
with open("${wavPath}", "rb") as f:
    audio_b64 = base64.b64encode(f.read()).decode()

data = json.dumps({
    "appkey": "${config.alibabaAccessKeyId}",
    "format": "wav",
    "sample_rate": 16000,
    "enable_punctuation_prediction": True,
    "enable_inverse_text_normalization": True,
    "audio": audio_b64,
}).encode()

req = urllib.request.Request(
    "https://nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/asr",
    data=data,
    headers={"Content-Type": "application/json", "X-NLS-Token": token},
    method="POST"
)
try:
    with urllib.request.urlopen(req, timeout=10) as resp:
        result = json.loads(resp.read().decode())
        print(json.dumps({"text": result.get("result", ""), "confidence": result.get("confidence", 0)}))
except Exception as e:
    print(json.dumps({"text": "", "confidence": 0, "error": str(e)}))
`,
    ], { timeout: 15000 })

    const result = JSON.parse(stdout.trim())
    if (result.error) throw new Error(result.error)
    return { text: result.text, confidence: result.confidence }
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
ts = str(int(time.time()))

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

async function whisperFallback(audioBuffer: Buffer): Promise<STTResult> {
  const tmpBase = join(tmpdir(), `stt_${Date.now()}`)
  const wavPath = `${tmpBase}.wav`

  try {
    writeFileSync(wavPath, audioBuffer)

    const { stdout } = await execFileAsync("python3", [
      "-c", `
import json, sys, urllib.request, base64, os

api_key = os.environ.get("OPENAI_API_KEY", "")
if not api_key:
    print(json.dumps({"text": "", "confidence": 0, "error": "No OPENAI_API_KEY"}))
    sys.exit(0)

with open("${wavPath}", "rb") as f:
    boundary = "----FormBoundary7MA4YWxkTrZu0gW"
    body = (
        f"--{boundary}\\r\\n"
        f'Content-Disposition: form-data; name="file"; filename="audio.wav"\\r\\n'
        f"Content-Type: audio/wav\\r\\n\\r\\n"
    ).encode() + f.read() + (
        f"\\r\\n--{boundary}\\r\\n"
        f'Content-Disposition: form-data; name="model"\\r\\n\\r\\nwhisper-1\\r\\n'
        f'Content-Disposition: form-data; name="language"\\r\\n\\r\\nzh\\r\\n'
        f"--{boundary}--\\r\\n"
    ).encode()

    req = urllib.request.Request(
        "https://api.openai.com/v1/audio/transcriptions",
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read().decode())
            print(json.dumps({"text": result.get("text", ""), "confidence": 0.9}))
    except Exception as e:
        print(json.dumps({"text": "", "confidence": 0, "error": str(e)}))
`,
    ], { timeout: 30000 })

    const result = JSON.parse(stdout.trim())
    if (result.error) throw new Error(result.error)
    return { text: result.text, confidence: result.confidence }
  } finally {
    try { unlinkSync(wavPath) } catch {}
  }
}