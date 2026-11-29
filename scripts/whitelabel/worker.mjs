#!/usr/bin/env node
/**
 * The whitelabel setup script: runs the parent site's queued `whitelabel_jobs` (Whitelabel panel →
 * New / Delete), one at a time, on THIS machine — create (steps.mjs createWhitelabel), delete
 * (removeWhitelabel) or update (updateWhitelabel). Progress and the log go to the job row, which
 * the panel shows.
 *
 * Automatic updates: copies are built from this site's committed code (`git archive`). While idle,
 * the worker queues an `update` job for every live copy whose `code_commit` is not this checkout's
 * HEAD — so a commit here reaches every copy within a few minutes. Once per copy and commit: a
 * failed update is not retried until the next commit. WHITELABEL_AUTO_UPDATE=false in
 * backend/.env turns it off.
 *
 *   node scripts/whitelabel/worker.mjs          keep running
 *   node scripts/whitelabel/worker.mjs --once   run the next queued job, if any, then exit
 *   pm2 start scripts/whitelabel/worker.mjs --name <site>-whitelabel-worker && pm2 save
 *
 * Runs as root (it writes web-server sites, runs certbot, pm2, sudo -u postgres). The web server
 * is whichever this machine runs: nginx when /etc/nginx/sites-available exists, else Apache.
 * Copies go under WHITELABEL_ROOT (env, default /var/www/main); site.mjs says what is this site's own. It reads the
 * parent's backend/.env for its own database and secret box, and NEVER passes that environment
 * to what it runs: every command gets PATH / HOME / LANG only (plus REDISCLI_AUTH for redis-cli), so a copy's migrations and builds
 * read the copy's own files and can never reach the parent's database.
 */
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WHITELABEL_ROOT, newSecrets, parseEnv } from './lib.mjs';
import { SITE } from './site.mjs';
import { createWhitelabel, removeWhitelabel, updateWhitelabel } from './steps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const requireBackend = createRequire(path.join(ROOT, 'backend', 'package.json'));
const pg = requireBackend('pg');
const { createSecretBox } = requireBackend('@ibitplay/auth');

const POLL_MS = 5_000;
/** How often an idle worker compares the copies' code with HEAD. */
const AUTO_UPDATE_MS = 60_000;
const autoUpdate = () => String(parentEnv.WHITELABEL_AUTO_UPDATE ?? 'true').toLowerCase() !== 'false';
const COMMAND_TIMEOUT_MS = 30 * 60_000;
const LOG_LIMIT = 200_000;
// `pm2 jlist` alone is ~1.5 MB on this machine (every app with its env) and grows with each copy.
const MAX_OUTPUT = 64 * 1024 * 1024;
const once = process.argv.includes('--once');

const readEnv = (file) => (fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {});
const parentEnv = readEnv(path.join(ROOT, 'backend', '.env'));
if (String(parentEnv.WHITELABEL_MODE).toLowerCase() === 'true') {
  console.error('This is a whitelabel copy: it does not create whitelabels of its own.');
  process.exit(1);
}

/** The web server this machine runs; a copy's three sites are written for it. */
function webServer() {
  if (fs.existsSync('/etc/nginx/sites-available')) return 'nginx';
  if (fs.existsSync('/etc/apache2/sites-available')) return 'apache';
  throw new Error('neither nginx (/etc/nginx/sites-available) nor Apache (/etc/apache2/sites-available) is installed on this machine');
}

/** The parent player app's env (its .env, then .env.local on top): the shared vendor hosts come from it. */
const parentFrontendEnv = () => {
  const dir = path.join(ROOT, path.dirname(SITE.frontend.envFile));
  return { ...readEnv(path.join(dir, '.env')), ...readEnv(path.join(ROOT, SITE.frontend.envFile)) };
};

const childEnv = () => ({ PATH: process.env.PATH, HOME: process.env.HOME || '/root', LANG: 'C.UTF-8' });

function serverIp() {
  if (parentEnv.WHITELABEL_SERVER_IP) return parentEnv.WHITELABEL_SERVER_IP;
  const ip = execFileSync('hostname', ['-I'], { encoding: 'utf8' }).split(/\s+/).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
  if (!ip) throw new Error('cannot tell this server’s IPv4 address — set WHITELABEL_SERVER_IP in backend/.env');
  return ip;
}

/** This checkout's HEAD: what a copy built or updated now runs. */
const headCommit = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', env: childEnv() }).trim();

const tail = (text, n = 3_000) => (text.length > n ? `…${text.slice(-n)}` : text);

/** A program with arguments (no shell), its output collected; a failure carries the output's tail. */
function run(cmd, args, { cwd = ROOT, input, env = {}, allowFail = false, timeoutMs = COMMAND_TIMEOUT_MS } = {}, log = () => {}) {
  log(`$ ${cmd} ${args.join(' ')}${cwd !== ROOT ? `   (in ${cwd})` : ''}`);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: { ...childEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let tooBig = false;
    // Never cut output silently: a cut JSON list fails far from its cause.
    const keep = (s, chunk) => {
      if (s.length + chunk.length > MAX_OUTPUT) {
        tooBig = true;
        return s;
      }
      return s + chunk;
    };
    child.stdout.on('data', (c) => (stdout = keep(stdout, c)));
    child.stderr.on('data', (c) => (stderr = keep(stderr, c)));
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (tooBig) return reject(new Error(`${cmd} printed more than ${MAX_OUTPUT / 1024 / 1024} MB`));
      if (code !== 0 && !allowFail) return reject(new Error(`${cmd} failed (exit ${code})\n${tail(`${stderr}\n${stdout}`.trim())}`));
      return resolve({ code, stdout, stderr });
    });
    child.stdin.end(input ?? '');
  });
}

/** a | b | … (> file): each program on its own, the output piped, every exit code checked. */
function pipe(commands, { toFile, mode = 0o600 } = {}, log = () => {}) {
  log(`$ ${commands.map(([c, a]) => `${c} ${a.join(' ')}`).join(' | ')}${toFile ? ` > ${toFile}` : ''}`);
  const children = commands.map(([cmd, args, opts = {}]) => spawn(cmd, args, { cwd: opts.cwd ?? ROOT, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] }));
  for (let i = 0; i < children.length - 1; i += 1) children[i].stdout.pipe(children[i + 1].stdin);
  children[0].stdin.end();
  const out = toFile ? fs.createWriteStream(toFile, { mode }) : null;
  if (out) children.at(-1).stdout.pipe(out);
  else children.at(-1).stdout.resume();
  return Promise.all(
    children.map(
      (child, i) =>
        new Promise((resolve, reject) => {
          let stderr = '';
          child.stderr.on('data', (c) => (stderr += c));
          child.on('error', reject);
          child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${commands[i][0]} failed (exit ${code})\n${tail(stderr)}`))));
        })
    ).concat(out ? [new Promise((resolve, reject) => out.on('finish', resolve).on('error', reject))] : [])
  );
}

const files = {
  exists: async (p) => fs.promises.access(p).then(() => true, () => false),
  read: (p) => fs.promises.readFile(p, 'utf8'),
  write: async (p, text, mode) => {
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    await fs.promises.writeFile(p, text, mode ? { mode } : undefined);
    if (mode) await fs.promises.chmod(p, mode);
  },
  mkdir: (p) => fs.promises.mkdir(p, { recursive: true }),
  rm: (p) => fs.promises.rm(p, { recursive: true, force: true }),
  /** Every file under `dir` (or `dir` itself when it is a file), node_modules and dot-folders left out. */
  list: async (dir) => {
    if ((await fs.promises.stat(dir)).isFile()) return [dir];
    const out = [];
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await files.list(p)));
      else if (entry.isFile()) out.push(p);
    }
    return out;
  },
};

/** Every site's env file one level down (where this machine's sites keep REDIS_DB / REDIS_URL). */
async function envFiles() {
  const out = [];
  for (const entry of await fs.promises.readdir(WHITELABEL_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const rel of ['.env', 'backend/.env', 'server/.env', 'backend copy/.env']) {
      const p = path.join(WHITELABEL_ROOT, entry.name, rel);
      if (fs.existsSync(p)) out.push(p);
    }
  }
  return out;
}

async function httpOk(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(5_000) })).ok;
  } catch {
    return false;
  }
}

async function main() {
  const db = new pg.Client({
    host: parentEnv.DB_HOST || '127.0.0.1',
    port: Number(parentEnv.DB_PORT || 5432),
    database: parentEnv.DB_NAME,
    user: parentEnv.DB_USER,
    password: parentEnv.DB_PASSWORD,
  });
  await db.connect();
  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  const box = createSecretBox({ config: parentEnv, logger: null });

  // A job left `running` by a worker that died mid-way: failed, so the panel can run it again.
  const stale = await query(
    `UPDATE whitelabel_jobs SET status = 'failed', step = 'the setup script restarted mid-way', finished_at = NOW()
      WHERE status = 'running' RETURNING whitelabel_id, kind`
  );
  // An interrupted update leaves a copy that still serves: it stays live.
  for (const { whitelabel_id: id } of stale.filter((j) => j.kind !== 'update')) await query(`UPDATE whitelabels SET status = 'failed', updated_at = NOW() WHERE id = $1`, [id]);

  /** One `update` job per live copy that is behind HEAD (and has none queued, running or tried for it). */
  let lastCheck = 0;
  const queueUpdates = async () => {
    if (!autoUpdate() || Date.now() - lastCheck < AUTO_UPDATE_MS) return;
    lastCheck = Date.now();
    let head;
    try {
      head = headCommit();
    } catch (error) {
      console.error(`auto-update: cannot read HEAD: ${error.message}`);
      return;
    }
    const queued = await query(
      // `$1::varchar` everywhere: used in three places, Postgres cannot deduce one type for it otherwise.
      `INSERT INTO whitelabel_jobs (whitelabel_id, kind, commit)
       SELECT w.id, 'update', $1::varchar FROM whitelabels w
        WHERE w.status = 'live' AND w.code_commit IS DISTINCT FROM $1::varchar
          AND NOT EXISTS (SELECT 1 FROM whitelabel_jobs j WHERE j.whitelabel_id = w.id
                           AND (j.status IN ('queued', 'running') OR (j.kind = 'update' AND j.commit = $1::varchar)))
       RETURNING id, whitelabel_id`,
      [head]
    );
    for (const q of queued) console.log(`auto-update: job ${q.id} for whitelabel ${q.whitelabel_id} → ${head.slice(0, 8)}`);
  };

  for (;;) {
    if (!once) await queueUpdates().catch((error) => console.error(`auto-update: ${error.message}`));
    const [job] = await query(
      `UPDATE whitelabel_jobs SET status = 'running', started_at = NOW(), step = 'Starting'
        WHERE id = (SELECT id FROM whitelabel_jobs WHERE status = 'queued' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING *`
    );
    if (job) await runJob(job, { query, box });
    else if (once) break;
    if (once && job) break;
    if (!job) await new Promise((r) => setTimeout(r, POLL_MS));
  }
  await db.end();
}

async function runJob(job, { query, box }) {
  const append = (line) =>
    query(`UPDATE whitelabel_jobs SET log = RIGHT(log || $2, ${LOG_LIMIT}) WHERE id = $1`, [job.id, `[${new Date().toISOString().slice(11, 19)}] ${line}\n`]).catch(() => {});
  const log = (line) => {
    console.log(`[job ${job.id}] ${line}`);
    return append(line);
  };
  const [wl] = await query(`SELECT * FROM whitelabels WHERE id = $1`, [job.whitelabel_id]);

  try {
    if (!wl) throw new Error(`whitelabel ${job.whitelabel_id} not found`);
    const ctx = makeCtx(job, wl, { query, box, log });
    if (job.kind === 'create') {
      await query(`UPDATE whitelabels SET status = 'creating', updated_at = NOW() WHERE id = $1`, [wl.id]);
      ctx.hub = await hubCredentials(wl, { query, box });
      // The commit `git archive HEAD` takes in a moment: what the copy runs.
      const commit = headCommit();
      await createWhitelabel(ctx, wl);
      await query(`UPDATE whitelabels SET code_commit = $2, updated_at = NOW() WHERE id = $1`, [wl.id, commit]);
    } else if (job.kind === 'update') {
      const commit = job.commit || headCommit();
      await updateWhitelabel(ctx, wl, commit);
      await query(`UPDATE whitelabels SET code_commit = $2, updated_at = NOW() WHERE id = $1`, [wl.id, commit]);
    } else {
      await removeWhitelabel(ctx, wl, { archive: true });
      await query(`UPDATE whitelabels SET status = 'deleted', admin_port = NULL, company_password_hash = NULL, updated_at = NOW() WHERE id = $1`, [wl.id]);
    }
    await query(`UPDATE whitelabel_jobs SET status = 'done', step = 'Done', finished_at = NOW() WHERE id = $1`, [job.id]);
    await log('Done');
  } catch (error) {
    await log(`FAILED: ${error.message}`);
    await query(`UPDATE whitelabel_jobs SET status = 'failed', finished_at = NOW() WHERE id = $1`, [job.id]);
    // A failed update leaves a copy that still serves: it stays live (the job shows the failure).
    if (wl && job.kind !== 'update') await query(`UPDATE whitelabels SET status = 'failed', updated_at = NOW() WHERE id = $1`, [wl.id]);
  }
}

/**
 * The copy's hub link (user-service modules/wl-hub, common/hubAuth): its API key and secret —
 * kept from an earlier attempt, else made now and stored sealed on the row — and this site's
 * user-service and casino-service on this machine. They go into the copy's PARENT_HUB_* env.
 */
async function hubCredentials(wl, { query, box }) {
  let key = wl.hub_key;
  let secret = wl.hub_secret ? box.open(wl.hub_secret) : null;
  if (!key || !secret) {
    key = `wlk_${crypto.randomBytes(12).toString('hex')}`;
    secret = crypto.randomBytes(32).toString('hex');
    await query(`UPDATE whitelabels SET hub_key = $2, hub_secret = $3, updated_at = NOW() WHERE id = $1`, [wl.id, key, box.seal(secret)]);
  }
  const port = new URL(parentEnv.USER_SERVICE_URL || `http://127.0.0.1:${parentEnv.USER_SERVICE_PORT || 4001}`).port;
  const casinoPort = new URL(parentEnv.CASINO_SERVICE_URL || `http://127.0.0.1:${parentEnv.CASINO_SERVICE_PORT || 4003}`).port;
  return { url: `http://127.0.0.1:${port}`, casinoUrl: `http://127.0.0.1:${casinoPort}`, key, secret };
}

function makeCtx(job, wl, { query, box, log }) {
  return {
    run: (cmd, args, opts) => run(cmd, args, opts, log),
    pipe: (commands, opts) => pipe(commands, opts, log),
    fs: files,
    resolve4: (domain) => dns.promises.resolve4(domain),
    serverIp: serverIp(),
    httpOk,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    envFiles,
    parent: { query },
    copyDb: async (conn) => {
      const client = new pg.Client(conn);
      await client.connect();
      return { query: async (sql, params) => (await client.query(sql, params)).rows, end: () => client.end() };
    },
    parentRoot: ROOT,
    parentEnv,
    parentFrontendEnv: parentFrontendEnv(),
    site: SITE,
    web: webServer(),
    geoBlock: fs.existsSync('/etc/nginx/snippets/geo-block.conf'),
    linkKey: box.open(wl.link_key),
    secrets: newSecrets(),
    log,
    step: (name) => {
      log(`── ${name}`);
      query(`UPDATE whitelabel_jobs SET step = $2 WHERE id = $1`, [job.id, name]).catch(() => {});
    },
  };
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
