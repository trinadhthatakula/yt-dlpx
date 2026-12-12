import { Sandbox } from '@vercel/sandbox'

const sandbox = await Sandbox.create({
  image: 'vercel/sandbox/node:24',
  persistent: false,
  timeout: 12 * 60_000,
})

async function run(cmd, args, sudo = false) {
  const result = await sandbox.runCommand({ cmd, args, sudo, stdout: process.stdout, stderr: process.stderr })
  if (result.exitCode !== 0) throw new Error(`${cmd} exited with code ${result.exitCode}.`)
}

try {
  await run('apt-get', ['update'], true)
  await run('apt-get', ['install', '-y', '--no-install-recommends', 'ffmpeg', 'python3-venv'], true)
  await run('apt-get', ['clean'], true)
  await run('python3', ['-m', 'venv', '.tools'])
  await run('.tools/bin/pip', ['install', '--no-cache-dir', 'yt-dlp[default]==2026.12.6'])
  await run('.tools/bin/python', ['-m', 'yt_dlp', '--version'])
  await run('ffmpeg', ['-version'])
  const snapshot = await sandbox.snapshot()
  console.log(`\nSet YTDLPX_SNAPSHOT_ID=${snapshot.snapshotId} on the Vercel project.`)
} finally {
  await sandbox.stop().catch(() => {})
}
