import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDown, ArrowLeftRight, ArrowRight, AudioLines, Bell,
  CircleAlert, Clipboard, Download, File as FileIcon, Film, Folder, Inbox, Link2,
  Plus, Settings2, Upload, X,
} from 'lucide-react'
import '@fontsource-variable/inter/wght.css'
import './styles.css'

type View = 'download' | 'convert' | 'settings'
type Kind = Exclude<View, 'settings'>
type Media = 'Video' | 'Audio'
type JobStatus = 'Queued' | 'Downloading' | 'Converting' | 'Done' | 'Error' | 'Cancelled'

interface Job {
  id: string
  kind: Kind
  title: string
  format: string
  status: JobStatus
  progress: number
  detail: string
}

interface Settings {
  appearance_mode: 'Dark' | 'Light' | 'System'
  download_dir: string
  convert_dir: string
  default_quality: string
  max_downloads: number
  max_conversions: number
}

interface AppStatus {
  settings: Settings
  downloadFormats: Record<Media, string[]>
  conversionFormats: Record<Media, string[]>
  qualities: string[]
  missingTools: string[]
  version: string
}

const navigation = [
  { id: 'download', name: 'Download', icon: Download },
  { id: 'convert', name: 'Convert', icon: ArrowLeftRight },
  { id: 'settings', name: 'Settings', icon: Settings2 },
] as const

const finished = new Set<JobStatus>(['Done', 'Error', 'Cancelled'])

async function api<T>(path: string, body?: Record<string, unknown> | File): Promise<T> {
  const request: RequestInit = { cache: 'no-store' }
  if (body) {
    request.method = 'POST'
    request.headers = {
      'Content-Type': body instanceof File ? 'application/octet-stream' : 'application/json',
      'X-YTDLPX-Request': '1',
    }
    // A Blob with an empty type keeps the explicit upload content type above.
    request.body = body instanceof File ? body.slice() : JSON.stringify(body)
  }
  const response = await fetch(`/api/${path}`, request)
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(result.error || `The local service returned HTTP ${response.status}.`)
  }
  return response.json()
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function PageTitle({ title, description }: { title: string; description: string }) {
  return <header className="page-title"><h1>{title}</h1><p>{description}</p></header>
}

function Panel({ icon, title, description, children }: {
  icon: ReactNode; title: string; description?: string; children: ReactNode
}) {
  return <section className="panel">
    <header className="panel-heading">
      <span className="panel-icon">{icon}</span>
      <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
    </header>
    {children}
  </section>
}

function MediaToggle({ media, onChange }: { media: Media; onChange: (value: Media) => void }) {
  return <div className="segmented" role="group" aria-label="Media type">
    <button type="button" aria-pressed={media === 'Video'} onClick={() => onChange('Video')}><Film />Video</button>
    <button type="button" aria-pressed={media === 'Audio'} onClick={() => onChange('Audio')}><AudioLines />Audio</button>
  </div>
}

function Select({ label, value, options, onChange }: {
  label: string; value: string; options: readonly string[]; onChange: (value: string) => void
}) {
  const id = useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      {options.map(option => <option key={option}>{option}</option>)}
    </select>
  </div>
}

function Directory({ label = 'Save to', value, onChange }: {
  label?: string; value: string; onChange: (value: string) => void
}) {
  const id = useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <span className="input-icon"><Folder /><input id={id} value={value} onChange={event => onChange(event.target.value)} required /></span>
  </div>
}

function ErrorNotice({ message }: { message: string }) {
  return message ? <p className="notice error" role="alert"><CircleAlert />{message}</p> : null
}

function DownloadView({ status, refresh }: { status: AppStatus; refresh: () => Promise<void> }) {
  const [links, setLinks] = useState('')
  const [media, setMedia] = useState<Media>('Video')
  const [format, setFormat] = useState('')
  const [quality, setQuality] = useState<string | null>(null)
  const [directory, setDirectory] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const formats = status.downloadFormats[media]
  const chosenFormat = format || formats[0]
  const chosenQuality = quality ?? status.settings.default_quality
  const chosenDirectory = directory ?? status.settings.download_dir
  const count = links.split(/\r?\n/).filter(link => link.trim()).length

  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) setLinks(current => current.trim() ? `${current.trim()}\n${text}` : text)
      setError('')
    } catch {
      setError('Clipboard access is unavailable. Paste directly into the links field.')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('downloads', {
        urls: links.split(/\r?\n/).map(link => link.trim()).filter(Boolean),
        format: chosenFormat,
        quality: chosenQuality,
        directory: chosenDirectory,
      })
      setLinks('')
      await refresh()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageTitle title="Download media" description="Save video or audio from a link or playlist." />
    <form className="composer" onSubmit={submit}>
      <div className="compose-grid">
        <Panel icon={<Link2 />} title="Media links" description="Add a video, a playlist, or multiple links.">
          <div className="field">
            <div className="field-top"><label htmlFor="links">URLs</label><button type="button" className="button quiet small" disabled={busy} onClick={paste}><Clipboard />Paste</button></div>
            <textarea id="links" value={links} onChange={event => setLinks(event.target.value)} placeholder="https://www.youtube.com/watch?v=…" spellCheck={false} readOnly={busy} required />
            <div className="field-caption"><span>One URL per line</span><span>{count} {count === 1 ? 'link' : 'links'}</span></div>
          </div>
        </Panel>
        <Panel icon={<Settings2 />} title="Output options">
          <MediaToggle media={media} onChange={value => { setMedia(value); setFormat('') }} />
          <div className="options-row">
            <Select label="Format" value={chosenFormat} options={formats} onChange={setFormat} />
            {media === 'Video' && <Select label="Quality" value={chosenQuality} options={status.qualities} onChange={setQuality} />}
          </div>
          <Directory value={chosenDirectory} onChange={setDirectory} />
        </Panel>
      </div>
      <div className="form-footer"><ErrorNotice message={error} />
        <button className="button primary" disabled={busy || !count}><Plus />{busy ? 'Adding to queue…' : 'Add to queue'}</button>
      </div>
    </form>
  </>
}

function ConvertView({ status, refresh }: { status: AppStatus; refresh: () => Promise<void> }) {
  const [files, setFiles] = useState<File[]>([])
  const [media, setMedia] = useState<Media>('Video')
  const [format, setFormat] = useState('')
  const [directory, setDirectory] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const formats = status.conversionFormats[media]
  const chosenFormat = format || formats[0]
  const chosenDirectory = directory ?? status.settings.convert_dir
  const fileKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`

  function addFiles(added: FileList | null) {
    if (!added || busy) return
    setFiles(current => [...new Map([...current, ...Array.from(added)].map(file => [fileKey(file), file])).values()])
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const failures = []
    for (const file of files) {
      const params = new URLSearchParams({ name: file.name, format: chosenFormat, directory: chosenDirectory })
      try {
        await api(`conversions?${params}`, file)
        setFiles(current => current.filter(candidate => fileKey(candidate) !== fileKey(file)))
      } catch (error) {
        failures.push(`${file.name}: ${errorMessage(error)}`)
      }
    }
    setError(failures.join(' '))
    setBusy(false)
    await refresh()
  }

  return <>
    <PageTitle title="Convert files" description="Convert video or audio files already on your computer." />
    <form className="composer" onSubmit={submit}>
      <div className="compose-grid">
        <Panel icon={<FileIcon />} title="Media files" description="Select one or more files to convert.">
          <input type="file" ref={input} multiple hidden onChange={event => { addFiles(event.target.files); event.target.value = '' }} />
          <button type="button" disabled={busy} className={`dropzone ${dragging ? 'dragging' : ''}`}
            onClick={() => input.current?.click()}
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files) }}>
            <Upload /><strong>Choose files</strong><span>or drag and drop them here</span>
          </button>
          {!!files.length && <ul className="selected-files">{files.map(file =>
            <li key={fileKey(file)}><FileIcon /><span>{file.name}</span>
              <button type="button" className="button quiet icon-only" disabled={busy} aria-label={`Remove ${file.name}`} onClick={() => setFiles(current => current.filter(candidate => fileKey(candidate) !== fileKey(file)))}><X /></button>
            </li>
          )}</ul>}
        </Panel>
        <Panel icon={<Settings2 />} title="Output options">
          <MediaToggle media={media} onChange={value => { setMedia(value); setFormat('') }} />
          <Select label="Format" value={chosenFormat} options={formats} onChange={setFormat} />
          <Directory value={chosenDirectory} onChange={setDirectory} />
        </Panel>
      </div>
      <div className="form-footer"><ErrorNotice message={error} />
        <button className="button primary" disabled={busy || !files.length}><ArrowLeftRight />{busy ? 'Sending files…' : 'Start conversion'}</button>
      </div>
    </form>
  </>
}

function Queue({ kind, jobs, refresh }: { kind: Kind; jobs: Job[]; refresh: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = jobs.filter(job => !finished.has(job.status) && job.status !== 'Queued').length

  async function act(action: 'clear' | 'stop' | 'cancel', id?: string) {
    setError('')
    setBusy(true)
    try {
      await api('jobs/action', { kind, action, id })
      await refresh()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <section className="queue">
    <header className="queue-header">
      <div className="queue-title"><h2>{kind === 'download' ? 'Download queue' : 'Conversion queue'}</h2><span className="count">{jobs.length}</span></div>
      <div className="queue-actions">
        {jobs.some(job => !finished.has(job.status)) &&
          <><span className="active-count">{active} active</span><button className="button secondary small" disabled={busy} onClick={() => act('stop')}>Stop all</button></>}
        <button className="button secondary small" disabled={busy || !jobs.some(job => finished.has(job.status))} onClick={() => act('clear')}>Clear finished</button>
      </div>
    </header>
    <ErrorNotice message={error} />
    {jobs.length ? <ul className="job-list">{jobs.map(job => {
      const progress = Math.round(job.progress * 100)
      return <li className="job" key={job.id}>
        <span className="job-icon">{kind === 'download' ? <Download /> : <Film />}</span>
        <div className="job-content">
          <strong title={job.title}>{job.title}</strong>
          <span>{job.format}{job.detail && ` · ${job.detail}`}</span>
          {!finished.has(job.status) && <progress aria-label={`Progress for ${job.title}`} max="100" value={progress} />}
        </div>
        <span className={`status ${job.status.toLowerCase()}`}>{job.status}</span>
        {!finished.has(job.status) && <button className="button quiet icon-only" disabled={busy} aria-label={`Cancel ${job.title}`} onClick={() => act('cancel', job.id)}><X /></button>}
      </li>
    })}</ul> : <div className="empty">
      <span className="empty-icon"><Inbox /></span>
      <strong>{kind === 'download' ? 'No downloads yet' : 'No conversions yet'}</strong>
      <p>{kind === 'download' ? 'Add a media link to get started.' : 'Choose a media file to get started.'}</p>
    </div>}
  </section>
}

function SettingsView({ status, onSave }: { status: AppStatus; onSave: (settings: Settings) => void }) {
  const [draft, setDraft] = useState(status.settings)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [permission, setPermission] = useState(() => typeof Notification === 'undefined' ? 'unavailable' : Notification.permission)
  const changes = Object.fromEntries(
    (Object.keys(draft) as (keyof Settings)[])
      .filter(key => draft[key] !== status.settings[key])
      .map(key => [key, draft[key]]),
  )

  function change<K extends keyof Settings>(key: K, value: Settings[K]) {
    setDraft(current => ({ ...current, [key]: value }))
    setSaved(false)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { settings } = await api<{ settings: Settings }>('settings', changes)
      setDraft(settings)
      onSave(settings)
      setSaved(true)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function enableNotifications() {
    try {
      setPermission(await Notification.requestPermission())
    } catch {
      setPermission('unavailable')
    }
  }

  return <>
    <PageTitle title="Settings" description="Manage your download defaults and how YT-DLPx looks." />
    <form className="settings-form" onSubmit={save}>
      <Panel icon={<Folder />} title="Output folders">
        <Directory label="Downloads" value={draft.download_dir} onChange={value => change('download_dir', value)} />
        <Directory label="Conversions" value={draft.convert_dir} onChange={value => change('convert_dir', value)} />
      </Panel>
      <Panel icon={<Settings2 />} title="Application preferences">
        <div className="settings-fields">
          <Select label="Theme" value={draft.appearance_mode} options={['Dark', 'Light', 'System']} onChange={value => change('appearance_mode', value as Settings['appearance_mode'])} />
          <Select label="Default video quality" value={draft.default_quality} options={status.qualities} onChange={value => change('default_quality', value)} />
          <Select label="Concurrent downloads" value={String(draft.max_downloads)} options={['1', '2', '3', '4', '5']} onChange={value => change('max_downloads', Number(value))} />
          <Select label="Concurrent conversions" value={String(draft.max_conversions)} options={['1', '2', '3', '4']} onChange={value => change('max_conversions', Number(value))} />
        </div>
      </Panel>
      <Panel icon={<Bell />} title="Browser notifications">
        <div className="notification-setting">
          <p>{permission === 'denied' ? 'Notifications are blocked in your browser settings.' : permission === 'unavailable' ? 'This browser does not support notifications here.' : permission === 'granted' ? 'Notifications are enabled for completed and failed jobs.' : 'Get notified when a download or conversion finishes or fails.'}</p>
          {permission === 'default' && <button type="button" className="button secondary" onClick={enableNotifications}>Enable notifications</button>}
        </div>
      </Panel>
      <div className="form-footer"><ErrorNotice message={error} />
        {saved && <span className="saved" role="status">Settings saved</span>}
        <button className="button primary" disabled={busy || !Object.keys(changes).length}>{busy ? 'Saving…' : 'Save settings'}<ArrowRight /></button>
      </div>
    </form>
  </>
}

function App() {
  const [view, setView] = useState<View>('download')
  const [status, setStatus] = useState<AppStatus | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [connected, setConnected] = useState<boolean | null>(null)
  const [startupError, setStartupError] = useState('')
  const lastRequest = useRef(0)
  const previousJobs = useRef<Job[] | null>(null)

  async function loadStatus() {
    setStartupError('')
    try {
      setStatus(await api<AppStatus>('status'))
    } catch (error) {
      setStartupError(errorMessage(error))
    }
  }

  async function refresh() {
    const request = ++lastRequest.current
    try {
      const result = await api<{ jobs: Job[] }>('jobs')
      if (request !== lastRequest.current) return
      if (previousJobs.current && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const previous = new Map(previousJobs.current.map(job => [job.id, job.status]))
        for (const job of result.jobs) {
          if ((job.status === 'Done' || job.status === 'Error') && previous.get(job.id) !== job.status) {
            try {
              const label = job.kind === 'download' ? 'Download' : 'Conversion'
              new Notification(`${label} ${job.status === 'Done' ? 'complete' : 'failed'}`, { body: job.title })
            } catch {
              // Some browsers expose the API but only support service-worker notifications.
            }
          }
        }
      }
      previousJobs.current = result.jobs
      setJobs(result.jobs)
      setConnected(true)
    } catch {
      if (request === lastRequest.current) setConnected(false)
    }
  }

  useEffect(() => {
    void loadStatus()
    void refresh()
    const timer = window.setInterval(refresh, 1250)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = (status?.settings.appearance_mode ?? 'Dark').toLowerCase()
  }, [status?.settings.appearance_mode])

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-icon"><ArrowDown /></span>YT-DLPx</div>
      <nav aria-label="Main navigation">
        {navigation.map(({ id, name, icon: Icon }) =>
          <button key={id} type="button" onClick={() => setView(id)} aria-current={view === id ? 'page' : undefined}>
            <Icon />{name}{view === id && <span className="nav-indicator" />}
          </button>
        )}
      </nav>
      <div className="sidebar-footer">
        <span className="connection"><span className={connected ? 'online' : ''} />{connected ? 'Local service' : connected === null ? 'Connecting…' : 'Disconnected'}</span>
        {status && <span className="version">v{status.version}</span>}
      </div>
    </aside>
    <main>
      <div className="workspace">
        {!status && <div className="loading">
          {startupError ? <><ErrorNotice message={startupError} /><button className="button secondary" onClick={loadStatus}>Retry</button></> : <p role="status">Connecting to the local service…</p>}
        </div>}
        {status && <>
          {status.missingTools.length > 0 && <p className="notice warning"><CircleAlert />Install FFmpeg to enable conversion and stream merging. Missing tools: {status.missingTools.join(', ')}.</p>}
          {connected === false && <p className="notice warning" role="status"><CircleAlert />The local service is unavailable. Keep the Python application running.</p>}
          <div hidden={view !== 'download'}>
            <DownloadView status={status} refresh={refresh} />
            <Queue kind="download" jobs={jobs.filter(job => job.kind === 'download')} refresh={refresh} />
          </div>
          <div hidden={view !== 'convert'}>
            <ConvertView status={status} refresh={refresh} />
            <Queue kind="convert" jobs={jobs.filter(job => job.kind === 'convert')} refresh={refresh} />
          </div>
          {view === 'settings' && <SettingsView status={status} onSave={settings => setStatus(current => current && { ...current, settings })} />}
        </>}
      </div>
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
