# Deployment Guide - LeetCode Sync Hub

Follow these steps to build and publish the application for production using Caddy.

## 1. Prerequisites

- [Node.js](https://nodejs.org/) (v20+)
- [pnpm](https://pnpm.io/)
- [Caddy](https://caddyserver.com/) installed on your server
- [PM2](https://pm2.keymetrics.io/) installed globally (`npm install -g pm2`)

## 2. Environment Configuration

Ensure you have a `.env` file in the root directory with the following production values:

- `DATABASE_URL`: Your production Postgres connection string
- `CLERK_PUBLISHABLE_KEY`: Your Clerk publishable key
- `CLERK_SECRET_KEY`: Your Clerk secret key
- `PORT`: 3000
- `CORS_ORIGINS`: Only if the frontend is served from a different origin than the API. Comma-separated, e.g. `https://app.example.com`
- `ADMIN_PASSWORD`: Required for the bulk follow/export tools and `/api/logs/stream` (sent as the `x-admin-password` header). If unset, these endpoints are disabled.

## 3. Initial Build and Setup

For the first-time setup, run:

```bash
# Install dependencies
pnpm install

# Update database schema
pnpm --filter @workspace/db run push

# Build all packages
pnpm run build
```

## 4. Run the Backend

Start the backend server using PM2 to keep it running:

```bash
NODE_ENV=production pm2 start "pnpm --filter @workspace/api-server run start" --name leetcode-api
```

## 5. Start Caddy

With the `Caddyfile` in the root directory, start Caddy:

```bash
# Start Caddy in background
caddy start --config Caddyfile
```

## 6. Automated Updates (Recommended)

I have provided a `start.sh` script that automates the update process. It pulls the latest code, installs dependencies, builds the project, and restarts both the API and Caddy.

```bash
# 1. Make the script executable
chmod +x start.sh

# 2. Run it whenever you want to deploy latest changes
./start.sh
```

Pushes to `main` deploy through GitHub Actions: it bumps the version, calls `POST /api/admin/deploy`, then waits until `/api/healthz` reports the new version. This needs `DEPLOY_SECRET` in the server's `.env`, and `DEPLOY_SECRET` and `DEPLOY_API_URL` as GitHub secrets.

## 7. One-Off: Merge Username Case

Usernames are now stored in lowercase. Databases from before this change can hold the same person twice (`Alice` and `alice`). Until they are merged, some follows and history will look missing, so run this once, right after deploying:

```bash
# 1. Back up, outside the repo (use the DATABASE_URL from your .env)
pg_dump "<DATABASE_URL>" > ~/lctracker-backup.sql

# 2. Dry run: prints what would change, then rolls back
pnpm --filter @workspace/scripts run merge-username-case

# 3. Apply
pnpm --filter @workspace/scripts run merge-username-case --apply
```

The last line reads `Done. Changes saved.` If a run prints no counts, it did not run: check your pnpm version (`pnpm --version`, this project uses pnpm 9).

## 8. Verification

- Visit `http://your-server-ip` or your configured domain.
- Check `artifacts/api-server/logs/server.json` for backend logs.
- Verify that notifications and activity feeds are updated.
