import { Readable } from 'node:stream'
import { openJob, readProgress } from '../server/jobs.js'
import { apiError, getSession, HttpError } from '../server/session.js'

export async function GET(request: Request) {
  try {
    const job = getSession(request)?.job
    if (!job) throw new HttpError(404, 'There is no download in this session.')
    const sandbox = await openJob(job)
    if (!sandbox) throw new HttpError(410, 'This download has expired.')
    const result = await readProgress(sandbox, job)
    if (result.phase !== 'ready') throw new HttpError(409, 'The file is still being prepared.')
    const file = await sandbox.readFile({ path: `download/media.${job.format}` }, { signal: request.signal })
    if (!file) throw new HttpError(410, 'This download has expired.')

    const filename = encodeURIComponent(result.filename)
      .replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    return new Response(Readable.toWeb(file as Readable) as ReadableStream<Uint8Array<ArrayBuffer>>, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Type': job.format === 'mp4' ? 'video/mp4' : 'audio/mpeg',
        'Content-Length': String(result.bytes),
        'Content-Disposition': `attachment; filename="media.${job.format}"; filename*=UTF-8''${filename}`,
      },
    })
  } catch (error) {
    return apiError(error)
  }
}
