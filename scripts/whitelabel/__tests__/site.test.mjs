import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITE } from '../site.mjs';
import { copyEnv, ecosystem, portsFrom, rebrandText, vhosts } from '../lib.mjs';

/** This site's own profile (site.mjs) against this checkout: the folders it names are real, and every generator takes it. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const f = SITE.frontend;

test('the profile names this checkout’s real player app', () => {
  assert.ok(['next', 'static'].includes(f.kind));
  for (const dir of [f.installDir, f.buildDir, f.kind === 'next' ? f.dir : null].filter(Boolean)) {
    assert.ok(fs.existsSync(path.join(ROOT, dir, 'package.json')), `${dir}/package.json`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, path.dirname(f.envFile))), `folder of ${f.envFile}`);
  if (f.kind === 'static') assert.ok(fs.existsSync(path.join(ROOT, path.dirname(f.dist), 'index.html')), `index.html beside ${f.dist}`);
  for (const dir of SITE.rebrand?.dirs ?? []) assert.ok(fs.existsSync(path.join(ROOT, dir)), dir);
});

test('env, web-server sites and pm2 file build from the profile', () => {
  const wl = { slug: 'lucky', name: 'Lucky', template: 'emerald_dark', site_domain: 'lucky.com', admin_domain: 'admin.lucky.com', api_domain: 'api.lucky.com', company_email: 'c@lucky.com' };
  const ports = portsFrom(6100);
  const env = copyEnv({ wl, slug: 'lucky', ports, redisDb: 8, parentEnv: {}, linkKey: 'k', secrets: { dbPassword: 'x', apiEncryptionKey: 'y', seedAdminPassword: 'z' }, site: SITE });
  assert.ok(Object.keys(env.frontend).every((k) => k.startsWith('VITE_')), 'Vite / next.config read VITE_* keys');
  assert.ok(!JSON.stringify(env.frontend).includes('127.0.0.1'), 'the copy’s public API, never a local port');
  for (const server of ['nginx', 'apache']) {
    const sites = vhosts(wl, ports, { site: SITE, server });
    assert.deepEqual(Object.keys(sites).sort(), ['admin.lucky.com', 'api.lucky.com', 'lucky.com']);
  }
  const eco = ecosystem({ slug: 'lucky', ports, site: SITE });
  assert.equal(/next\('frontend'/.test(eco), f.kind === 'next');
});

test('the brand rules swap words only, never an identifier', () => {
  if (!SITE.rebrand) return;
  const wl = { name: 'Lucky', site_domain: 'lucky.com' };
  // A phrase with a space (a company name) can never be an identifier.
  for (const [re] of SITE.rebrand.rules.filter(([r]) => !r.source.includes(' '))) {
    const word = re.source.replace(/\\b/g, '').replace(/\\\./g, '.').replace(/\[([A-Za-z])[A-Za-z]\]/g, '$1').replace(/\\?\.\?$/, '');
    assert.equal(rebrandText(`${word}Logo ${word}_root`, wl, SITE.rebrand.rules), `${word}Logo ${word}_root`, word);
  }
});
