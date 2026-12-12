import { openJob, parseDownload, readProgress, startJob } from '../server/jobs.js'
import { apiError, checkOrigin, getSession, HttpError, json, newSession } from '../server/session.js'

export async function GET(request: Request) {
  try {
    const session = getSession(request)
    if (!session?.job) return json({ authorized: Boolean(session), job: null })
    const sandbox = await openJob(session.job)
    const progress = sandbox
      ? await readProgress(sandbox, session.job)
      : { phase: 'expired' }
    return json({
      authorized: true,
      job: { ...progress, format: session.job.format, expires: session.job.expires },
    })
  } catch (error) {
    return apiError(error)
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request)
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      throw new HttpError(415, 'Send your media link as JSON.')
    }
    const raw = await request.text()
    if (raw.length > 4096) throw new HttpError(400, 'The media link or access key is too long.')
    let body: Record<string, unknown>
    try {
      body = JSON.parse(raw)
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    } catch {
      throw new HttpError(400, 'Send a valid media link.')
    }
    const session = getSession(request) ?? newSession(body.key)
    if (session.job && await openJob(session.job)) {
      throw new HttpError(409, 'Clear the current download before starting a new one.')
    }
    const job = await startJob(parseDownload(body))
    return json({
      authorized: true,
      job: { phase: 'starting', format: job.format, expires: job.expires },
    }, 201, { expires: Math.max(session.expires, job.expires), job })
  } catch (error) {
    return apiError(error)
  }
}

export async function DELETE(request: Request) {
  try {
    checkOrigin(request)
    const session = getSession(request)
    if (session?.job) {
      const sandbox = await openJob(session.job)
      if (sandbox) await sandbox.stop()
    }
    return json({
      authorized: Boolean(session),
      job: null,
    }, 200, session && { expires: session.expires })
  } catch (error) {
    return apiError(error)
  }
}
