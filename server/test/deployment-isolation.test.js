import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Hong Kong runtime ownership stays isolated from the legacy coupon stack', () => {
  const compose = read('docker-compose.yml');
  assert.match(compose, /^name: lumen-exchange$/m);
  assert.match(compose, /^\s{4}container_name: lumen-exchange$/m);
  assert.match(compose, /^\s{4}image: lumen-exchange:latest$/m);
  assert.match(compose, /127\.0\.0\.1:4317:4317/);
  assert.match(compose, /^\s{4}name: lumen-exchange_lumen_data$/m);
  assert.match(compose, /^\s{4}name: lumen-exchange_default$/m);
  assert.doesNotMatch(compose, /huiqiang|:3000|:8080|deploy_default|deploy_front_errors/);

  const vercel = JSON.parse(read('vercel.json'));
  const apiRewrite = vercel.rewrites.find((route) => route.source === '/api/(.*)');
  assert.deepEqual(apiRewrite, {
    source: '/api/(.*)',
    destination: 'https://103-233-251-113.sslip.io/api/$1',
  });
  assert.ok(vercel.rewrites.some((route) => route.source === '/download' && route.destination === '/download.html'));
  assert.ok(vercel.rewrites.some((route) => route.source === '/install' && route.destination === '/download.html'));

  const nginx = read('deploy/nginx-lumen-origin.conf');
  const nginxDirectives = nginx.split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  assert.match(nginxDirectives, /^\s{4}listen 8080;$/m);
  assert.match(nginxDirectives, /^\s{4}listen \[::\]:8080;$/m);
  assert.match(nginxDirectives, /^\s{4}location \/api\/ \{/m);
  assert.match(nginxDirectives, /proxy_pass http:\/\/127\.0\.0\.1:4317;/);
  assert.match(nginxDirectives, /proxy_set_header X-Forwarded-Proto https;/);
  assert.match(nginxDirectives, /proxy_buffering off;/);
  assert.match(nginxDirectives, /^\s{8}return 404;$/m);
  assert.doesNotMatch(nginxDirectives, /default_server/);
  assert.doesNotMatch(nginxDirectives, /huiqiang|127\.0\.0\.1:3000|proxy_pass[^;]*:3000/);
  assert.doesNotMatch(nginxDirectives, /^\s*listen (?:\[::\]:)?80\b/m);
  assert.match(nginxDirectives, /^\s{4}listen 443 ssl;$/m);
  assert.match(nginxDirectives, /^\s{4}listen \[::\]:443 ssl;$/m);
  assert.match(nginxDirectives, /^\s{4}server_name 103-233-251-113\.sslip\.io;$/m);
  assert.match(nginxDirectives, /ssl_certificate \/etc\/letsencrypt\/live\/lumen-origin-sslip\/fullchain\.pem;/);
  assert.doesNotMatch(nginxDirectives, /huiqiangmall\.com|huiqiangquan21\.com/);
});
