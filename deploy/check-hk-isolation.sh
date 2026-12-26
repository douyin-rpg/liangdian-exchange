#!/usr/bin/env bash
# Read-only guard for the shared Hong Kong host.
# Run on the VPS after any deployment: bash deploy/check-hk-isolation.sh
# It never stops/starts/reloads a service and never writes to nginx or Docker.
set -uo pipefail

PASS=0
FAIL=0
say()  { printf '%s %s\n' "$1" "$2"; }
ok()   { PASS=$((PASS + 1)); say 'PASS' "$1"; }
bad()  { FAIL=$((FAIL + 1)); say 'FAIL' "$1"; }
check() { local label="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$label"; else bad "$label"; fi; }
has() { local haystack="$1" needle="$2"; [[ "$haystack" == *"$needle"* ]]; }
not_has() { local haystack="$1" needle="$2"; [[ "$haystack" != *"$needle"* ]]; }

LUMEN_CONTAINER=lumen-exchange
OLD_CONTAINER=huiqiang-web

# 1. Lumen must own exactly its named Compose project, container, network and port.
if docker inspect "$LUMEN_CONTAINER" >/dev/null 2>&1; then
  ok "Lumen container exists: $LUMEN_CONTAINER"
else
  bad "Lumen container exists: $LUMEN_CONTAINER"
fi
state=$(docker inspect -f '{{.State.Running}}' "$LUMEN_CONTAINER" 2>/dev/null || true)
check "Lumen container is running" test "$state" = true
project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$LUMEN_CONTAINER" 2>/dev/null || true)
check "Lumen Compose project is lumen-exchange" test "$project" = lumen-exchange
image=$(docker inspect -f '{{.Config.Image}}' "$LUMEN_CONTAINER" 2>/dev/null || true)
check "Lumen container uses lumen-exchange:latest" test "$image" = lumen-exchange:latest
published=$(docker port "$LUMEN_CONTAINER" 4317/tcp 2>/dev/null | head -n 1 || true)
check "Lumen publishes 127.0.0.1:4317 only" test "$published" = 127.0.0.1:4317
networks=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$LUMEN_CONTAINER" 2>/dev/null || true)
check "Lumen is on its own lumen-exchange_default network" has "$networks" lumen-exchange_default
check "Lumen is not on the legacy deploy_default network" not_has "$networks" deploy_default
mounts=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Name}} {{end}}{{end}}' "$LUMEN_CONTAINER" 2>/dev/null || true)
check "Lumen data mount is lumen-exchange_lumen_data" has "$mounts" lumen-exchange_lumen_data

# 2. The legacy project is observed only. Never restart/rename/remove it here.
if docker inspect "$OLD_CONTAINER" >/dev/null 2>&1; then
  old_published=$(docker port "$OLD_CONTAINER" 3000/tcp 2>/dev/null | head -n 1 || true)
  check "Legacy container keeps 127.0.0.1:3000" test "$old_published" = 127.0.0.1:3000
  old_net=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$OLD_CONTAINER" 2>/dev/null || true)
  check "Legacy container remains on deploy_default" has "$old_net" deploy_default
  check "Legacy container was not renamed to a Lumen name" not_has "$old_net" lumen-exchange_default
else
  say 'INFO' 'Legacy container is not running; left untouched.'
fi

# 3. Nginx: separate enabled vhost, dedicated port 8080, only /api proxied to 4317.
tls_host=103-233-251-113.sslip.io
check "Lumen vhost is enabled" test -L /etc/nginx/sites-enabled/lumen-origin.conf
if [ -r /etc/nginx/sites-available/lumen-origin.conf ]; then
  ng=$(cat /etc/nginx/sites-available/lumen-origin.conf)
  check "Lumen vhost listens on dedicated port 8080" has "$ng" 'listen 8080;'
  check "Lumen vhost is not default_server" not_has "$ng" default_server
  check "Lumen vhost proxies only its Docker port 4317" has "$ng" 'proxy_pass http://127.0.0.1:4317;'
  check "Lumen vhost never mentions legacy port 3000" not_has "$ng" 3000
  check "Lumen vhost scopes proxy to /api/" has "$ng" 'location /api/ {'
  check "Lumen vhost rejects non-API paths with 404" has "$ng" 'return 404;'
  check "Lumen vhost keeps SSE unbuffered" has "$ng" 'proxy_buffering off;'
  check "Lumen vhost preserves HTTPS scheme for Vercel" has "$ng" 'proxy_set_header X-Forwarded-Proto https;'
  check "Lumen TLS vhost uses its own SNI hostname" has "$ng" 'server_name 103-233-251-113.sslip.io;'
  check "Lumen TLS vhost uses its own certificate" has "$ng" 'ssl_certificate /etc/letsencrypt/live/lumen-origin-sslip/fullchain.pem;'
  check "Lumen TLS vhost never names a legacy domain" not_has "$ng" huiqiangmall.com
  check "Lumen TLS vhost never names the other legacy domain" not_has "$ng" huiqiangquan21.com
else
  bad "Lumen nginx config is readable at /etc/nginx/sites-available/lumen-origin.conf"
fi
check "Enabled legacy huiqiang vhost still exists" test -e /etc/nginx/sites-enabled/huiqiang.conf
if [ -r /etc/nginx/sites-available/huiqiang.conf ]; then
  legacy_ng=$(cat /etc/nginx/sites-available/huiqiang.conf)
  check "Legacy vhost still proxies to its own port 3000" has "$legacy_ng" 'proxy_pass http://127.0.0.1:3000;'
  check "Legacy vhost was not pointed at Lumen's 4317 port" not_has "$legacy_ng" 4317
fi
check "Full nginx configuration test passes" nginx -t

# 4. Live endpoints on the VPS (read-only HTTP checks).
health=$(curl -fsS --max-time 8 http://127.0.0.1:8080/api/health 2>/dev/null || true)
check "Lumen origin :8080 /api/health responds ok" has "$health" '"status":"ok"'
non_api_code=$(curl -sS -o /dev/null --max-time 8 -w '%{http_code}' http://127.0.0.1:8080/ 2>/dev/null || true)
check "Lumen origin :8080 rejects / (404)" test "$non_api_code" = 404
tls_health=$(curl -fsS --max-time 12 "https://$tls_host/api/health" 2>/dev/null || true)
check "Lumen TLS origin /api/health responds ok" has "$tls_health" '"status":"ok"'
tls_non_api_code=$(curl -sS -o /dev/null --max-time 12 -w '%{http_code}' "https://$tls_host/" 2>/dev/null || true)
check "Lumen TLS origin rejects / (404)" test "$tls_non_api_code" = 404
if docker inspect "$OLD_CONTAINER" >/dev/null 2>&1; then
  old_code=$(curl -sS -o /dev/null --max-time 8 -w '%{http_code}' http://127.0.0.1:3000/ 2>/dev/null || true)
  check "Legacy :3000 still answers (not 000/5xx)" bash -c '[[ "$1" =~ ^[1234][0-9][0-9]$ ]]' _ "$old_code"
fi

say 'SUMMARY' "passed=$PASS failed=$FAIL"
if [ "$FAIL" -ne 0 ]; then
  say 'RESULT' 'ISOLATION CHECK FAILED — do not deploy; inspect the failed lines above.'
  exit 1
fi
say 'RESULT' 'OK — Lumen and the legacy project remain isolated.'
