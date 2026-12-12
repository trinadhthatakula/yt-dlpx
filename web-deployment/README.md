# YT-DLPx on Vercel

This standalone project lets a browser user submit a media link and download an MP4 or MP3 without installing YT-DLPx. Vercel hosts the React UI and starts a non-persistent Sandbox per job. Python runs yt-dlp and FFmpeg in the sandbox, and the download endpoint streams the result back to the browser.

Each job returns one file, with a 200 MiB limit and a twelve-minute lifetime from submission. Canceling or clearing a job stops the sandbox. Vercel discards the sandbox filesystem when it stops or expires. The tool snapshot contains Python, yt-dlp, and FFmpeg. The application keeps its job reference in a signed browser cookie.

The hosted app accepts YouTube links by default. To enable another site, set `YTDLPX_SOURCE_HOSTS` to the additional comma-separated hostnames and `YTDLPX_MEDIA_HOSTS` to any CDN or redirect hostname patterns it needs. Those settings extend the sandbox's outbound allowlist. The hosted app accepts links for one media result per job.

## Set up Vercel

1. Import this repository as a Vercel project. Select **Vite**, set the **Root Directory** to `web-deployment`, and use Node.js 24.
2. From the repository root, run `npm --prefix web-deployment ci` and `vercel env pull web-deployment/.env.local --project PROJECT_NAME`. The Sandbox SDK uses the project's Vercel OIDC credentials.
3. Run `npm --prefix web-deployment run prepare:sandbox` to install Python, FFmpeg, and yt-dlp in a clean sandbox and create a reusable tool snapshot. Copy the printed `YTDLPX_SNAPSHOT_ID` into the Vercel project's environment variables.
4. Generate two separate values with `openssl rand -hex 32`. Set `YTDLPX_ACCESS_KEY` to the value shared with users of the deployment and `YTDLPX_SIGNING_KEY` to the server-only value used to sign session cookies.
5. Deploy with Git integration or run `vercel deploy --project PROJECT_NAME` from the repository root. Open the deployment, submit a supported link, and verify that the result downloads before the job expires.

Run `npm run build` from this directory to type-check the functions and build the static UI. From the repository root, use `vercel dev --project PROJECT_NAME` for local development with API routing and a configured Sandbox.

## Python distribution

The repository-root `uv build` still builds the local Python package and its bundled frontend. Its wheel and source distribution exclude this directory. The PyPI workflow runs when a version tag is pushed.
