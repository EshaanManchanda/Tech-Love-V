#!/usr/bin/env bash
# Runs the API and the worker in one container (Render free plan: one service, no background workers).
# If either process exits, stop the other and exit non-zero so the platform restarts the container.
set -u
cd "$(dirname "$0")/.."

node apps/worker/dist/index.js &
worker=$!
node apps/api/dist/index.js &
api=$!

trap 'kill -TERM "$api" "$worker" 2>/dev/null; wait; exit 0' TERM INT

wait -n
code=$?
echo "start-server: a process exited (code $code); stopping the other" >&2
kill -TERM "$api" "$worker" 2>/dev/null
wait
exit $(( code == 0 ? 1 : code ))
