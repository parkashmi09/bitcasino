import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertSlug,
  copyEnv,
  dbNameOf,
  ecosystem,
  listeningPorts,
  patchEnv,
  pickPortBase,
  pickRedisDb,
  portsFrom,
  redisDbsNamed,
  redisDbsWithKeys,
  sharedFromParent,
  targetDirOf,
  vhostFiles,
  vhosts,
  nginxConflict,
  rebrandText,
} from '../lib.mjs';

test('names come only from a safe slug', () => {
  assert.equal(targetDirOf('lucky-play'), '/var/www/main/lucky-play');
  assert.equal(dbNameOf('lucky-play'), 'wl_lucky_play');
  for (const bad of ['', '../etc', 'Lucky', 'a', 'lucky-', 'lucky play', 'x'.repeat(31), '/', '.']) assert.throws(() => assertSlug(bad), /unsafe/);
});

test('ports: the first block nothing listens on and no whitelabel holds', () => {
  const listening = listeningPorts('LISTEN 0 511 127.0.0.1:6100 0.0.0.0:*\nLISTEN 0 511 [::]:6125 [::]:*\nLISTEN 0 4096 *:22 *:*');
  assert.deepEqual([...listening].sort(), [22, 6100, 6125]);
  // 6100 listens, 6120 block holds 6125, 6140 reserved by another whitelabel → 6160.
  assert.equal(pickPortBase(listening, [portsFrom(6140)]), 6160);
  assert.deepEqual(portsFrom(6160), { gateway: 6160, user: 6161, admin: 6162, casino: 6163, sports: 6164, sportsWorker: 6165, userWorker: 6166, siteAdmin: 6167, ownerPanel: 6168, frontend: 6169 });
});

test('Redis: 8–15 only, skipping any with keys, named in an env file or held', () => {
  const used = new Set([
    ...redisDbsWithKeys('# Keyspace\ndb0:keys=1,expires=0\ndb8:keys=3,expires=0'),
    ...redisDbsNamed(['REDIS_DB=9\n', 'REDIS_URL=redis://:pw@127.0.0.1:6379/10\n', 'X=1']),
    11,
  ]);
  assert.deepEqual([...used].sort((a, b) => a - b), [0, 8, 9, 10, 11]);
  assert.equal(pickRedisDb(used), 12);
  assert.throws(() => pickRedisDb(new Set([8, 9, 10, 11, 12, 13, 14, 15])), /no free Redis/);
});

test('patchEnv keeps comments and order, appends what is missing', () => {
  const out = patchEnv('# top\nA=1\nB=two\n', { B: 'x y', C: '3' });
  assert.equal(out, '# top\nA=1\nB="x y"\n\n# ── set by scripts/whitelabel ──\nC=3\n');
});

/** Two test profiles in site.mjs's shape: hash-like Next app, and a Vite build served as files. */
const NEXT_SITE = {
  frontend: {
    kind: 'next', dir: 'frontend-next', installDir: 'frontend-next', buildDir: 'frontend-next', envFile: 'frontend-next/.env.local',
    env: ({ api, secrets }) => ({ VITE_API_BASE_URL: api, VITE_API_ENC_KEY: secrets.apiEncryptionKey }),
    sharedEnv: ['VITE_SCORECARD_BASE'],
  },
};
const STATIC_SITE = {
  frontend: {
    kind: 'static', installDir: 'frontend', buildDir: 'frontend/apps/web', dist: 'frontend/apps/web/dist', envFile: 'frontend/apps/web/.env.local',
    env: () => ({}),
    sharedEnv: [],
    gatewayRoutes: [['/api/'], ['/casino-socket/', '/socket.io/', 'casino'], ['/socket.io/']],
  },
};

test('a copy takes the shared feed and limits from the parent, never its secrets', () => {
  const parentEnv = {
    AVRKHUB_SPORTS_KEY: 'feed', SPORTS_FEED_KEY: 'feed2', JSGAMES_V2_API_KEY: 'v2', JSGAMES_V2_API_SECRET: 'v2s', SPORTS_MAX_STAKE: '5000',
    SPORTS_SERVICE_PORT: '4704', SPORTS_SERVICE_URL: 'http://127.0.0.1:4704', SPORTS_WORKER_PORT: '4705', STAFF_2FA_REQUIRED_LEVEL: '3',
    JWT_ACCESS_SECRET: 'parent-secret', INTERNAL_API_KEY: 'parent-internal', OWNER_SHARED_SECRET: 'o', F2PAY_PRIVATE_KEY: 'pk', GIS_MERCHANT_KEY: 'g',
    JSGAMES_V1_AES_KEY: 'v1', SEAMLESS_SECRET_KEY: 's', OG_API_SECRET: 'og', SMTP_PASSWORD: 'smtp', TELEGRAM_BOT_TOKEN: 't', DB_PASSWORD: 'parent-db',
    UPLOAD_DIR: '/var/www/main/site/backend/storage', KYC_STORAGE_DIR: '/x', TXN_PASSWORD_MODE: 'login',
  };
  const shared = sharedFromParent(parentEnv);
  assert.deepEqual(Object.keys(shared).sort(), ['AVRKHUB_SPORTS_KEY', 'SPORTS_FEED_KEY', 'SPORTS_MAX_STAKE', 'STAFF_2FA_REQUIRED_LEVEL']);

  const wl = { name: 'Lucky', template: 'emerald_dark', site_domain: 'lucky.com', admin_domain: 'admin.lucky.com', api_domain: 'api.lucky.com', company_email: 'c@lucky.com' };
  const ports = portsFrom(6100);
  const secrets = { dbPassword: 'dbpw', apiEncryptionKey: 'ZW5j', seedAdminPassword: 'seed' };
  const env = copyEnv({ wl, slug: 'lucky', ports, redisDb: 8, parentEnv, parentFrontendEnv: { VITE_SCORECARD_BASE: 'https://score.example', VITE_OTHER: 'no' }, linkKey: 'link', secrets, site: NEXT_SITE });
  for (const v of ['parent-secret', 'parent-internal', 'pk', 'g', 'v1', 's', 'og', 'smtp', 't', 'parent-db', '/x']) assert.equal(Object.values(env.backend).includes(v), false, v);
  assert.equal(env.backend.TXN_PASSWORD_MODE, 'separate', 'the company chooses its own code');
  assert.equal(env.backend.WHITELABEL_MODE, 'true');
  assert.equal(env.backend.WHITELABEL_LINK_KEY, 'link');
  assert.equal(env.backend.DB_NAME, 'wl_lucky');
  assert.equal(env.backend.REDIS_DB, '8');
  assert.equal(env.backend.REDIS_URL, 'redis://127.0.0.1:6379/8', 'no Redis settings on the parent: the local default');
  assert.equal(env.backend.CORS_ORIGIN, 'https://lucky.com,https://admin.lucky.com');
  assert.equal(env.backend.PUBLIC_SITE_URL, 'https://lucky.com');
  // JSGames runs on the parent's account through the hub: a copy gets no key and no callback URL of its own.
  assert.equal(env.backend.JSGAMES_CALLBACK_URL, undefined);
  assert.equal(env.backend.JSGAMES_V2_API_SECRET, undefined);
  assert.equal(env.backend.TELEGRAM_BOT_TOKEN, '', 'blanked even if .env.example ships one');
  assert.deepEqual(env.frontend, { VITE_API_BASE_URL: 'https://api.lucky.com', VITE_API_ENC_KEY: env.backend.API_ENCRYPTION_KEY, VITE_SCORECARD_BASE: 'https://score.example' }, "the profile's keys plus only its shared vendor keys");
  assert.equal(env.siteAdmin.API_URL, 'http://127.0.0.1:6100');
  assert.equal(env.siteAdmin.NEXT_PUBLIC_WHITELABEL_MODE, 'true');
  assert.equal(env.ownerPanel.SITE_FRONTEND_URL, 'https://lucky.com');
});

test('nginx sites and pm2 file follow the parent pattern on the copy ports', () => {
  const wl = { slug: 'lucky', site_domain: 'lucky.com', admin_domain: 'admin.lucky.com', api_domain: 'api.lucky.com' };
  const confs = vhosts(wl, portsFrom(6100), { site: NEXT_SITE });
  assert.match(confs['lucky.com'], /location \/ \{\n {8}proxy_pass http:\/\/127\.0\.0\.1:6109;/);
  assert.match(confs['lucky.com'], /add_header X-Frame-Options DENY always;\n {4}add_header Content-Security-Policy "frame-ancestors 'none'" always;/, 'player site refuses framing');
  assert.match(confs['admin.lucky.com'], /location \/owner \{\n {8}proxy_pass http:\/\/127\.0\.0\.1:6108;/);
  assert.match(confs['admin.lucky.com'], /location \/ \{\n {8}proxy_pass http:\/\/127\.0\.0\.1:6107;/);
  assert.match(confs['api.lucky.com'], /proxy_pass http:\/\/127\.0\.0\.1:6100;\n {8}proxy_http_version 1\.1;\n {8}proxy_set_header Upgrade/, 'socket.io upgrades');
  assert.match(confs['api.lucky.com'], /ssl_certificate {5}\/etc\/letsencrypt\/live\/api\.lucky\.com\/fullchain\.pem;/);
  assert.doesNotMatch(confs['api.lucky.com'], /geo-block/, 'no geo-block snippet unless the machine has one');
  assert.match(vhosts(wl, portsFrom(6100), { site: NEXT_SITE, geoBlock: true })['api.lucky.com'], /include snippets\/geo-block\.conf;/);
  const plain = vhosts(wl, portsFrom(6100), { ssl: false, site: NEXT_SITE });
  assert.doesNotMatch(plain['lucky.com'], /443|ssl_certificate/, 'before the certificate: port 80 only');
  assert.match(plain['lucky.com'], /location \/\.well-known\/acme-challenge\/ \{ root \/var\/www\/certbot; \}/);
  assert.throws(() => vhosts({ ...wl, site_domain: 'evil.com;\ninclude /etc/passwd' }, portsFrom(6100), { site: NEXT_SITE }), /unsafe domain/);
  assert.deepEqual(vhostFiles('lucky.com'), ['/etc/nginx/sites-available/wl-lucky.com', '/etc/nginx/sites-enabled/wl-lucky.com']);
  assert.equal(nginxConflict('nginx: [warn] conflicting server name "admin.lucky.com" on 0.0.0.0:80, ignored', ['lucky.com', 'admin.lucky.com']), 'another nginx site already serves admin.lucky.com');
  assert.equal(nginxConflict('nginx: [warn] conflicting server name "other.com" on 0.0.0.0:80, ignored', ['lucky.com']), null);

  const eco = ecosystem({ slug: 'lucky', ports: portsFrom(6100), site: NEXT_SITE });
  assert.match(eco, /name: `lucky-\$\{name\}`/);
  assert.match(eco, /next\('admin', 'admin', 6107\)/);
  assert.match(eco, /next\('frontend', "frontend-next", 6109\)/, 'a Next player app runs as a process');
  assert.doesNotMatch(eco, /parker-/);
  assert.doesNotMatch(ecosystem({ slug: 'lucky', ports: portsFrom(6100), site: STATIC_SITE }), /'frontend'/, 'a static build is no process');
});

test('a static player site is served from its files, with same-origin routes to the gateway', () => {
  const wl = { slug: 'lucky', site_domain: 'lucky.com', admin_domain: 'admin.lucky.com', api_domain: 'api.lucky.com' };
  const nginx = vhosts(wl, portsFrom(6100), { site: STATIC_SITE })['lucky.com'];
  assert.match(nginx, /root \/var\/www\/main\/lucky\/frontend\/apps\/web\/dist;\n {4}location \/ \{\n {8}try_files \$uri \$uri\/ \/index\.html;/);
  assert.match(nginx, /location \/api\/ \{\n {8}proxy_pass http:\/\/127\.0\.0\.1:6100;/);
  assert.match(nginx, /location \/casino-socket\/ \{\n {8}proxy_pass http:\/\/127\.0\.0\.1:6103\/socket\.io\/;/);

  const apache = vhosts(wl, portsFrom(6100), { site: STATIC_SITE, server: 'apache' });
  const player = apache['lucky.com'];
  assert.ok(player.startsWith('# Whitelabel copy'), 'the marker removal looks for');
  assert.match(player, /DocumentRoot \/var\/www\/main\/lucky\/frontend\/apps\/web\/dist\n/);
  assert.match(player, /FallbackResource \/index\.html/);
  assert.match(player, /ProxyPass {8}\/casino-socket\/ http:\/\/127\.0\.0\.1:6103\/socket\.io\/ /);
  assert.match(player, /RewriteRule \^\/casino-socket\/\?\(\.\*\) ws:\/\/127\.0\.0\.1:6103\/socket\.io\/\$1 \[P,L\]/);
  assert.match(player, /RewriteRule \^\/api\/\?\(\.\*\) ws:\/\/127\.0\.0\.1:6100\/api\/\$1 \[P,L\]/);
  assert.match(apache['admin.lucky.com'], /RewriteRule \^\/\(\.\*\) ws:\/\/127\.0\.0\.1:6107\/\$1 \[P,L\]/);
  assert.match(apache['admin.lucky.com'], /ProxyPass {8}\/owner http:\/\/127\.0\.0\.1:6108\/owner /);
  assert.match(apache['api.lucky.com'], /ProxyPass {8}\/ http:\/\/127\.0\.0\.1:6100\/ /);
  assert.match(apache['api.lucky.com'], /\$\{APACHE_LOG_DIR\}\/api\.lucky\.com-error\.log/);
  assert.deepEqual(vhostFiles('lucky.com', 'apache'), ['/etc/apache2/sites-available/lucky.com.conf', '/etc/apache2/sites-available/lucky.com-le-ssl.conf']);
});

test('rebrandText swaps the parent words for the copy name and domain only', () => {
  const rules = [[/\bChancebit\.com\b/gi, 'domain'], [/\bChancebit\b/g, 'name']];
  const wl = { name: 'Lucky "Play"', site_domain: 'lucky.com' };
  assert.equal(rebrandText('Chancebit.com © Chancebit — ChancebitLogo', wl, rules), 'lucky.com © Lucky Play — ChancebitLogo');
});
