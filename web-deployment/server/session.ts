import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const cookieName = '__Host-ytdlpx-web'
const sessionSeconds = 8 * 60 * 60

export interface Job {
  sandbox: string
  command: string
  expires: number
  format: 'mp4' | 'mp3'
}

export interface Session {
  expires: number
  job?: Job
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function signingKey() {
  const key = process.env.YTDLPX_SIGNING_KEY
  if (!key || key.length < 32) throw new HttpError(503, 'This deployment needs to be configured.')
  return key
}

function signature(value: string) {
  return createHmac('sha256', signingKey()).update(value).digest('base64url')
}

function equal(left: string, right: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(left), digest(right))
}

export function getSession(request: Request): Session | undefined {
  const token = request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
  if (!token || token.length > 2048) return
  const [value, mac, extra] = token.split('.')
  if (!value || !mac || extra !== undefined || !equal(mac, signature(value))) return
  try {
    const session: Session = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
    return session.expires > Date.now() ? session : undefined
  } catch {
    return undefined
  }
}

export function newSession(key: unknown): Session {
  const expected = process.env.YTDLPX_ACCESS_KEY
  if (!expected || expected.length < 16 || expected === signingKey()) {
    throw new HttpError(503, 'This deployment needs to be configured.')
  }
  if (typeof key !== 'string' || !equal(key, expected)) {
    throw new HttpError(401, 'Enter the access key for this deployment.')
  }
  return { expires: Date.now() + sessionSeconds * 1000 }
}

export function sessionCookie(session: Session) {
  const value = Buffer.from(JSON.stringify(session)).toString('base64url')
  const age = Math.max(0, Math.ceil((session.expires - Date.now()) / 1000))
  return `${cookieName}=${value}.${signature(value)}; Max-Age=${age}; Path=/; Secure; HttpOnly; SameSite=Strict`
}

export function checkOrigin(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    throw new HttpError(403, 'Open the downloader directly to start or cancel a job.')
  }
}

export function json(value: unknown, status = 200, session?: Session) {
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (session) headers.set('Set-Cookie', sessionCookie(session))
  return Response.json(value, { status, headers })
}

export function apiError(error: unknown) {
  if (error instanceof HttpError) return json({ error: error.message }, error.status)
  // Do not log URLs, job cookies or the upstream response body.
  console.error('YT-DLPx backend request failed', error instanceof Error ? error.name : 'UnknownError')
  return json({ error: 'The download service is temporarily unavailable. Try again.' }, 502)
}
