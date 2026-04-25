import { execFile } from "child_process"
import { promisify } from "util"
import { tmpdir } from "os"
import { join } from "path"
import { writeFileSync, unlinkSync, readFileSync } from "fs"

const execFileAsync = promisify(execFile)

export async function silkToWav(silkBuffer: Buffer): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `silk_${Date.now()}`)
  const silkPath = `${tmpBase}.silk`
  const wavPath = `${tmpBase}.wav`

  try {
    // QQ SILK has 0x02 prefix + #!SILK_V3 header — strip the 0x02 byte
    let silkData = silkBuffer
    if (silkBuffer[0] === 0x02) {
      silkData = silkBuffer.subarray(1)
    }

    writeFileSync(silkPath, silkData)

    // Use silk-decoder (via npm package or system binary)
    // Fallback: use ffmpeg with silk demuxer if available
    const { stderr } = await execFileAsync("ffmpeg", [
      "-y", "-i", silkPath, "-ar", "16000", "-ac", "1", "-f", "wav", wavPath,
    ], { timeout: 10000 }).catch(async () => {
      // Try python silk decoder
      return execFileAsync("python3", [
        "-c",
        `import silk_python; silk_python.decode_file("${silkPath}", "${wavPath}")`,
      ], { timeout: 10000 })
    })

    return readFileSync(wavPath)
  } finally {
    try { unlinkSync(silkPath) } catch {}
    try { unlinkSync(wavPath) } catch {}
  }
}

export async function wavToSilk(wavBuffer: Buffer): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `wav_${Date.now()}`)
  const wavPath = `${tmpBase}.wav`
  const silkPath = `${tmpBase}.silk`

  try {
    writeFileSync(wavPath, wavBuffer)

    // Encode WAV → SILK with 0x02 prefix for QQ
    await execFileAsync("python3", [
      "-c",
      `import silk_python; silk_python.encode_file("${wavPath}", "${silkPath}")`,
    ], { timeout: 10000 }).catch(async () => {
      // Fallback: try ffmpeg silk encoder
      return execFileAsync("ffmpeg", [
        "-y", "-i", wavPath, "-ar", "24000", "-ac", "1", "-f", "silk", silkPath,
      ], { timeout: 10000 })
    })

    const silkData = readFileSync(silkPath)
    // Prepend 0x02 byte for QQ SILK format
    return Buffer.concat([Buffer.from([0x02]), silkData])
  } finally {
    try { unlinkSync(wavPath) } catch {}
    try { unlinkSync(silkPath) } catch {}
  }
}

export async function mp3ToWav(mp3Buffer: Buffer): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `mp3_${Date.now()}`)
  const mp3Path = `${tmpBase}.mp3`
  const wavPath = `${tmpBase}.wav`

  try {
    writeFileSync(mp3Path, mp3Buffer)
    await execFileAsync("ffmpeg", [
      "-y", "-i", mp3Path, "-ar", "24000", "-ac", "1", "-f", "wav", wavPath,
    ], { timeout: 10000 })
    return readFileSync(wavPath)
  } finally {
    try { unlinkSync(mp3Path) } catch {}
    try { unlinkSync(wavPath) } catch {}
  }
}