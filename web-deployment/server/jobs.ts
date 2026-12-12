import { APIError, Sandbox } from '@vercel/sandbox'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HttpError } from './session.js'
import type { Job } from './session.js'

const lifetime = 12 * 60_000
const allowedSources = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']
const mediaHosts = ['*.googlevideo.com', '*.ytimg.com', 'youtubei.googleapis.com']
const statusFile = 'download/status.json'

export type Progress =
  | { phase: 'starting' | 'fetching' | 'processing'; percent?: number }
  | { phase: 'ready'; filename: string; bytes: number }
  | { phase: 'failed'; message: string }

function configuredDomains(variable: string) {
  const hosts = (process.env[variable] ?? '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean)
  const domain = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/
  if (hosts.some(host => !domain.test(variable === 'YTDLPX_MEDIA_HOSTS' ? host.replace(/^\*\./, '') : host))) {
    throw new HttpError(503, 'The supported media domains have not been configured correctly.')
  }
  return hosts
}

export function parseDownload(body: Record<string, unknown>): {
  url: string; format: Job['format']; domains: string[]
} {
  const sources = [...allowedSources, ...configuredDomains('YTDLPX_SOURCE_HOSTS')]
  let url: URL
  try {
    if (typeof body.url !== 'string' || body.url.length > 2048) throw new Error()
    url = new URL(body.url.trim())
  } catch {
    throw new HttpError(400, 'Enter a valid media link.')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !sources.includes(url.hostname)) {
    throw new HttpError(400, 'Enter an HTTPS media link from a supported site.')
  }
  const format = body.format
  if (format !== 'mp4' && format !== 'mp3') throw new HttpError(400, 'Choose MP4 or MP3.')
  url.hash = ''
  return {
    url: url.href,
    format,
    domains: [...sources, ...mediaHosts, ...configuredDomains('YTDLPX_MEDIA_HOSTS')],
  }
}

export async function startJob(input: ReturnType<typeof parseDownload>): Promise<Job> {
  const snapshotId = process.env.YTDLPX_SNAPSHOT_ID
  if (!snapshotId) throw new HttpError(503, 'The download worker has not been configured.')
  const script = await readFile(join(process.cwd(), 'server', 'download.py'))
  const expires = Date.now() + lifetime
  const sandbox = await Sandbox.create({
    source: { type: 'snapshot', snapshotId },
    persistent: false,
    timeout: lifetime,
    resources: { vcpus: 2 },
    networkPolicy: {
      allow: input.domains,
      subnets: { deny: [
        '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
        '172.16.0.0/12', '192.168.0.0/16', '::/128', '::1/128', 'fc00::/7', 'fe80::/10',
      ] },
    },
  })
  try {
    await sandbox.writeFiles([{ path: 'download.py', content: script }])
    const command = await sandbox.runCommand({
      cmd: '.tools/bin/python',
      args: ['download.py', input.format, input.url],
      detached: true,
    })
    return { sandbox: sandbox.name, command: command.cmdId, expires, format: input.format }
  } catch (error) {
    await sandbox.stop().catch(() => {})
    throw error
  }
}

export async function openJob(job: Job) {
  if (Date.now() >= job.expires) return
  try {
    const sandbox = await Sandbox.get({ name: job.sandbox, resume: false })
    if (sandbox.status === 'running') return sandbox
  } catch (error) {
    if (!(error instanceof APIError) || error.response.status !== 404) throw error
  }
}

export async function readProgress(sandbox: Sandbox, job: Job): Promise<Progress> {
  const snapshot = await sandbox.readFileToBuffer({ path: statusFile })
  const progress: Progress = snapshot ? JSON.parse(snapshot.toString('utf8')) : { phase: 'starting' }
  if (progress.phase === 'ready' || progress.phase === 'failed') return progress

  const command = await sandbox.getCommand(job.command)
  if (command.exitCode !== null) {
    // The worker may have published its final status while we checked the command.
    const final = await sandbox.readFileToBuffer({ path: statusFile })
    if (final) {
      const result: Progress = JSON.parse(final.toString('utf8'))
      if (result.phase === 'ready' || result.phase === 'failed') return result
    }
    return { phase: 'failed', message: 'The download ended before a file was ready.' }
  }
  return progress
}
