import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowDownToLine, AudioLines, CircleAlert, File, Film, Link2, LockKeyhole, X } from 'lucide-react'
import '@fontsource-variable/inter/wght.css'
import './styles.css'

type Format = 'mp4' | 'mp3'
type Phase = 'starting' | 'fetching' | 'processing' | 'ready' | 'failed' | 'expired'

interface Job {
  format: Format
  phase: Phase
  expires: number
  percent?: number
  filename?: string
  bytes?: number
  message?: string
}

interface Workspace {
  authorized: boolean
  job: Job | null
}

const phaseLabels: Record<Phase, string> = {
  starting: 'Starting download',
  fetching: 'Fetching media',
  processing: 'Preparing the file',
  ready: 'Ready to download',
  failed: 'Download failed',
  expired: 'Download expired',
}

function isRunning(job: Job | null) {
  return !!job && ['starting', 'fetching', 'processing'].includes(job.phase)
}

async function request(method = 'GET', body?: object, signal?: AbortSignal): Promise<Workspace> {
  const response = await fetch('/api/jobs', {
    method, signal, cache: 'no-store',
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || typeof data?.authorized !== 'boolean') {
    throw new Error(data?.error || 'The download service did not respond. Try again.')
  }
  return data
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The download service did not respond. Try again.'
}

function JobCard({ job, busy, clear }: { job: Job; busy: boolean; clear: () => void }) {
  const running = isRunning(job)
  return <section className="job card" aria-label="Download status" aria-live="polite">
    <span className="job-icon"><File /></span>
    <div className="job-main">
      <h2>{phaseLabels[job.phase]}</h2>
      {job.filename && <p>{job.filename}{job.bytes && ` · ${(job.bytes / 1024 / 1024).toFixed(1)} MiB`}</p>}
      {job.message && <p className="problem">{job.message}</p>}
      {job.phase === 'expired' && <p>Start a new download to get the file again.</p>}
      {running && <progress max={100} value={job.phase === 'fetching' ? job.percent : undefined} aria-label="Download progress" />}
    </div>
    <div className="job-actions">
      {job.phase === 'ready' && <a className="button primary" href="/api/result" download><ArrowDownToLine />Download</a>}
      <button className="button secondary" onClick={clear} disabled={busy}>
        {running ? <><X />Cancel</> : 'New download'}
      </button>
    </div>
  </section>
}

function App() {
  const [workspace, setWorkspace] = useState<Workspace>({ authorized: false, job: null })
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [format, setFormat] = useState<Format>('mp4')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const { authorized, job } = workspace
  const running = isRunning(job)
  const expiry = job?.expires

  useEffect(() => {
    const controller = new AbortController()
    request('GET', undefined, controller.signal).then(setWorkspace, error => {
      if (!controller.signal.aborted) setError(message(error))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!running || busy) return
    const controller = new AbortController()
    let timer: number
    async function poll() {
      try {
        const state = await request('GET', undefined, controller.signal)
        if (controller.signal.aborted) return
        setWorkspace(state)
        setError('')
      } catch (error) {
        if (!controller.signal.aborted) setError(message(error))
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 3000)
    }
    timer = window.setTimeout(poll, 1500)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [running, busy])

  useEffect(() => {
    if (!expiry) return
    const timer = window.setTimeout(() => setWorkspace(state => ({
      ...state, job: state.job ? { ...state.job, phase: 'expired' } : null,
    })), Math.max(0, expiry - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiry])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      setWorkspace(await request('POST', { url: url.trim(), key, format }))
      setKey('')
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setError('')
    setBusy(true)
    try {
      setWorkspace(await request('DELETE'))
      setUrl('')
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  return <div className="shell">
    <header className="brand-bar"><div className="brand"><span><ArrowDown /></span>YT-DLPx</div></header>
    <main>
      <header className="intro"><h1>Download media</h1><p>Paste a media link and choose video or audio.</p></header>
      <form className="card composer" onSubmit={submit} aria-busy={busy}>
        <label htmlFor="media-link">Media link</label>
        <div className="input-icon"><Link2 /><input id="media-link" type="url" placeholder="https://www.youtube.com/watch?v=…" value={url} required maxLength={2048} readOnly={busy || !!job} onChange={event => setUrl(event.target.value)} /></div>
        <fieldset disabled={busy || !!job}>
          <legend>Format</legend>
          <div className="formats">
            <label className="format"><input type="radio" name="format" checked={format === 'mp4'} onChange={() => setFormat('mp4')} /><Film /><span><strong>MP4 video</strong><small>Up to 1080p</small></span></label>
            <label className="format"><input type="radio" name="format" checked={format === 'mp3'} onChange={() => setFormat('mp3')} /><AudioLines /><span><strong>MP3 audio</strong><small>192 kbps</small></span></label>
          </div>
        </fieldset>
        {!loading && !authorized && <div className="access">
          <label htmlFor="access-key">Deployment access key</label>
          <div className="input-icon"><LockKeyhole /><input id="access-key" type="password" autoComplete="current-password" value={key} required maxLength={1024} readOnly={busy} onChange={event => setKey(event.target.value)} /></div>
        </div>}
        <div className="form-footer">
          <span>One file per job, up to 200 MiB.</span>
          <button className="button primary" disabled={loading || busy || !!job || !url.trim() || (!authorized && !key)}><ArrowDownToLine />{busy && !job ? 'Starting…' : 'Prepare download'}</button>
        </div>
      </form>
      {error && <p className="notice" role="alert"><CircleAlert />{error}</p>}
      {job && <JobCard job={job} busy={busy} clear={clear} />}
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
