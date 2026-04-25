import { execFile } from "child_process"
import { promisify } from "util"
import { tmpdir } from "os"
import { join } from "path"
import { writeFileSync, unlinkSync, readFileSync } from "fs"

const execFileAsync = promisify(execFile)

export async function convertAudio(inputBuffer: Buffer, fromFormat: string, toFormat: string, sampleRate = 24000): Promise<Buffer> {
  const tmpBase = join(tmpdir(), `ffmpeg_${Date.now()}`)
  const inputPath = `${tmpBase}.${fromFormat}`
  const outputPath = `${tmpBase}.${toFormat}`

  try {
    writeFileSync(inputPath, inputBuffer)
    await execFileAsync("ffmpeg", [
      "-y", "-i", inputPath, "-ar", String(sampleRate), "-ac", "1",
      "-f", toFormat, outputPath,
    ], { timeout: 10000 })
    return readFileSync(outputPath)
  } finally {
    try { unlinkSync(inputPath) } catch {}
    try { unlinkSync(outputPath) } catch {}
  }
}

export async function getAudioDuration(buffer: Buffer, format: string): Promise<number> {
  const tmpBase = join(tmpdir(), `dur_${Date.now()}`)
  const filePath = `${tmpBase}.${format}`

  try {
    writeFileSync(filePath, buffer)
    const { stdout } = await execFileAsync("ffprobe", [
      "-i", filePath, "-show_entries", "format=duration",
      "-v", "quiet", "-of", "csv=p=0",
    ], { timeout: 5000 })
    return parseFloat(stdout.trim()) || 0
  } finally {
    try { unlinkSync(filePath) } catch {}
  }
}