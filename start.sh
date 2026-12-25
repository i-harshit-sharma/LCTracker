#!/bin/bash
#
# Usage: ./start.sh [--no-restart]
#
# --no-restart: do everything except restart the API. Used by
# POST /api/admin/deploy, which restarts itself after reporting the result:
# this script is then a child of the API, and PM2 kills an app's children too.

# Exit on any error
set -e

echo "🚀 Starting Automated Deployment..."

# 1. Pull latest changes from git
echo "📥 Pulling latest changes..."
git pull origin main

# 2. Install dependencies
echo "📦 Installing dependencies..."
pnpm install

# 3. Update database schema
echo "🗄️ Syncing database schema..."
pnpm --filter @workspace/db run push

# 4. Build all packages (frontend + backend)
echo "🛠️ Building project..."
pnpm run build

# 5. Reload Caddy configuration
echo "🌐 Reloading Caddy..."
caddy reload --config Caddyfile

echo "📄 Last commit: $(git log -1 --pretty=format:"%h - %s (%an)")"

if [ "$1" = "--no-restart" ]; then
    echo "✅ Build ready. API server restart left to the caller."
    exit 0
fi

# 6. Restart API server (last, see --no-restart above)
echo "🔄 Restarting API server..."
# We use PM2 to manage the process and ensure it restarts cleanly
if pm2 list | grep -q "leetcode-api"; then
    pm2 restart leetcode-api
else
    NODE_ENV=production pm2 start "pnpm --filter @workspace/api-server run start" --name leetcode-api
fi

echo "✅ Deployment successful! App is now up to date."
