# Blobbox: personal blob storage

Upload, preview, organize and share images, videos and documents. FastAPI and PostgreSQL run the backend, MinIO stores the files, and the frontend is React + Tailwind. It deploys to a free Oracle Cloud server with GitHub Actions.

## How it works

```
browser ──► Caddy (HTTPS, one domain)
              ├── /            React app (static files)
              ├── /api/*       FastAPI ──► PostgreSQL (users, files, folders, share links)
              │                   └──────► Redis ──► worker (thumbnails: Pillow, ffmpeg)
              └── /blobstore/* MinIO (the bucket)
```

- **Uploads skip the API.** The API hands out presigned URLs and the browser PUTs the file straight to MinIO. Files over 50 MB go up in 16 MB parts, 4 at a time. The API then checks the stored size and marks the file ready.
- **Downloads and previews** use presigned GET URLs that expire after 1 hour.
- **Everything is on one origin.** Presigned URLs are signed for the public domain, and Caddy (or Vite, in development) forwards `/blobstore/*` to MinIO with the Host header unchanged. That means there's no CORS setup, and MinIO never needs its own domain.
- **Auth:** the access token is a 15-minute JWT held in memory; the refresh token lasts 30 days in an httpOnly cookie. Passwords are hashed with argon2.
- **MinIO image:** MinIO withdrew its free community images from Docker Hub, so this uses `cgr.dev/chainguard/minio` (built from source, free `:latest`, amd64 and arm64). It runs as a non-root user (uid 65532). A volume written by the old root image needs `docker run --rm -v <volume>:/data alpine chown -R 65532:65532 /data` once.
- **Limits:** a 5 GB quota per user and 2 GB per file (both configurable). Trash is emptied after 30 days, and unfinished uploads are dropped after 24 hours.

Features: sign-up and sign-in, drag-and-drop multi-file uploads with progress and cancel, folders, rename and move, trash and restore, search, filtering by type, sorting, grid and list views, previews of images, video, audio, PDF and text, a storage meter, and share links that expire, with an optional password and a download count.

## Run it locally

You need Docker, [uv](https://docs.astral.sh/uv/), Node 22+ and ffmpeg (for video thumbnails).

```bash
docker compose up -d                       # postgres :55440, redis :63400, minio :9400 (console :9401)

cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8400
# in a second terminal (SimpleWorker avoids fork problems on macOS):
uv run rq worker thumbnails --url redis://localhost:63400/0 --worker-class rq.worker.SimpleWorker

cd frontend
npm install
npm run dev                                # http://localhost:5400
```

Tests run against the real Postgres and MinIO from `docker compose`, using a separate database and bucket:

```bash
cd backend && uv run pytest -q && uv run ruff check .
cd frontend && npm run lint && npm run build
```

After changing `app/models.py`: `uv run alembic revision --autogenerate -m "what changed"`.

## Deploy for free

Cost: ₹0. The server is Oracle Cloud Always Free, the domain comes from DuckDNS, HTTPS comes from Let's Encrypt via Caddy, CI/CD runs on GitHub Actions with GHCR for images, and backups go to the Backblaze B2 free tier.

### 1. Server (Oracle Cloud Always Free)
1. Sign up at cloud.oracle.com. A card is needed for verification but isn't charged on Always Free.
2. Create an instance with the **Ampere A1** shape (ARM; up to 4 OCPU and 24 GB RAM are free) and the Ubuntu 24.04 image, and add your SSH public key. If your region reports "out of capacity", try again later or pick another availability domain.
3. Networking → your VCN → Security List: add ingress rules for **TCP 80**, **TCP 443** and **UDP 443** from `0.0.0.0/0`.
4. Copy `infra/server-setup.sh` to the server and run it: `bash server-setup.sh`. It installs Docker and opens the firewall. Log out and back in afterwards.

Oracle may reclaim Always Free instances that sit idle for 7 days; a personal app in regular use is fine.

### 2. Free domain (DuckDNS)
1. Sign in at duckdns.org with GitHub and create a subdomain, e.g. `kanav-blob`, pointing at the server's public IP.
2. Copy the token into `.env` (`DUCKDNS_TOKEN`). Optionally, add the cron line in `infra/duckdns.sh` to keep the IP current.

A real domain later? The GitHub Student Developer Pack includes a free `.me` or `.tech` domain for a year. Point it at the server and change `DOMAIN` in `.env`.

### 3. Configure the server
```bash
ssh ubuntu@SERVER
cd ~/blobstorage
nano .env        # fill it in from infra/.env.prod.example; make secrets with: openssl rand -hex 32
```

### 4. GitHub Actions
In the repo, open Settings → Secrets and variables → Actions:
- Secrets: `DEPLOY_HOST` (server IP), `DEPLOY_USER` (`ubuntu`), `DEPLOY_SSH_KEY` (a private key whose public half is in the server's `~/.ssh/authorized_keys`)
- Variable: `DOMAIN` (e.g. `kanav-blob.duckdns.org`), used for the health check after each deploy

Every push to `main` runs the tests, builds ARM and x86 images to `ghcr.io/<owner>/blobstorage-{api,web}`, copies the compose file to the server, then pulls and restarts the stack.

Container images on GHCR start out private. Either make both packages public (Package settings → Change visibility) or log the server in once: `echo <PAT with read:packages> | docker login ghcr.io -u <github-user> --password-stdin`.

### 5. Backups
Create a Backblaze B2 bucket and an application key, fill in the `B2_*` values in `.env`, then add this crontab line:
```
30 3 * * * ~/blobstorage/backup.sh >> ~/blobstorage/backup.log 2>&1
```
This keeps 7 days of database dumps on the server and mirrors the dumps and the bucket to B2.

### Useful commands on the server
```bash
cd ~/blobstorage
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api worker
ssh -L 9001:localhost:9001 ubuntu@SERVER    # then open http://localhost:9001 for the MinIO console
```

## Project layout

```
backend/     FastAPI app (app/), Alembic migrations, tests, Dockerfile
frontend/    React + Vite + Tailwind app, Caddyfile, Dockerfile (Caddy serves the build)
infra/       production compose file, .env template, server setup, backup and DuckDNS scripts
.github/     CI (tests, lint, build) and deploy workflows
docker-compose.yml   local development services
```
