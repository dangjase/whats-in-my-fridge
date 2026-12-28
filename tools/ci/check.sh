#!/usr/bin/env bash
# Run in a disposable checkout. No application or deployment credentials.
set -euo pipefail
export CI=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
[[ "$(bun --version)" == 1.5.0 && "$(node --version)" == v26.7.0 ]] ||
  { echo 'Use Bun 1.5.0 and Node 26.7.0' >&2; exit 1; }
if grep -q '127.0.0.1:8195' src/domain/labels.ts; then
  export EXPO_PUBLIC_LABEL_PILOT=H
else
  grep -q '127.0.0.1:8193' src/domain/labels.ts
  export EXPO_PUBLIC_LABEL_PILOT=G
fi
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
bun install --frozen-lockfile
bun expo install --check
node_modules/.bin/tsc --noEmit
for zone in America/Los_Angeles Asia/Tokyo; do
  TZ="$zone" node_modules/.bin/tsx --test tests/*.test.ts
done
python3 -B -m unittest discover -s tools/ci -p 'test_*.py'
EXPO_OFFLINE=1 node_modules/.bin/expo export --platform all --output-dir "$out/export" --max-workers 2
for platform in web android ios; do
  test -n "$(find "$out/export/_expo/static/js/$platform" -type f -size +0c -print -quit)"
done
test -s "$out/export/index.html"
git diff --exit-code --stat -- bun.lock package.json
