#!/usr/bin/env node
/**
 * Meshy spend gateway for SLAGWIRE asset authoring.
 *
 * Every paid Meshy request goes through `submit`, which
 *   - serialises submits across parallel workers with a lock directory,
 *   - refuses a request that would push the account balance below FLOOR,
 *   - refuses a request that would exceed the caller's tag allotment (budgets.json),
 *   - appends the task to the ledger BEFORE anyone polls it, so a dead poll never orphans a paid task.
 * `wait` polls a task and downloads every output file as soon as it succeeds (Meshy keeps API
 * outputs for at most 3 days).
 *
 * Usage (run from the repo root, with NODE_USE_ENV_PROXY=1 so fetch uses the agent proxy):
 *   node scripts/meshy/meshy.mjs balance
 *   node scripts/meshy/meshy.mjs spend
 *   node scripts/meshy/meshy.mjs submit --kind image-to-3d --tag weapons --asset arc_scattergun --cost 35 \
 *        --body '{"ai_model":"meshy-7.1","should_texture":true}' --image path/to/concept.png
 *   node scripts/meshy/meshy.mjs wait --kind image-to-3d --id <taskId> --asset arc_scattergun
 *   node scripts/meshy/meshy.mjs get --kind image-to-3d --id <taskId>
 *
 * Auth is injected by the proxy; the Authorization header here is a dummy.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DIR = path.join(ROOT, 'assets-src/meshy');
const LEDGER = path.join(DIR, 'ledger.jsonl');
const BUDGETS = path.join(DIR, 'budgets.json');
const STAGING = path.join(DIR, 'staging');
const LOCK = path.join(DIR, '.submit.lock');
const FLOOR = Number(process.env.MESHY_FLOOR ?? 545);
const API = 'https://api.meshy.ai';
const HEADERS = { Authorization: 'Bearer dummy', 'Content-Type': 'application/json' };

const KINDS = {
  'text-to-image': '/openapi/v1/text-to-image',
  'image-to-image': '/openapi/v1/image-to-image',
  'image-to-3d': '/openapi/v1/image-to-3d',
  'multi-image-to-3d': '/openapi/v1/multi-image-to-3d',
  'text-to-3d': '/openapi/v2/text-to-3d',
  rigging: '/openapi/v1/rigging',
  'rigging-check': '/openapi/v1/rigging/check',
  animation: '/openapi/v1/animations',
  remesh: '/openapi/v1/remesh',
  retexture: '/openapi/v1/retexture',
};

function args() {
  const a = process.argv.slice(2);
  const out = { _: [] };
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) out[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
    else out._.push(a[i]);
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, p, body) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(API + p, { method, headers: HEADERS, body: body ? JSON.stringify(body) : undefined });
      const text = await r.text();
      if (r.status === 429 || r.status >= 500) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      let json;
      try { json = JSON.parse(text); } catch { json = { raw: text }; }
      return { status: r.status, json };
    } catch (e) {
      if (attempt === 4) throw e;
      await sleep(2000 * (attempt + 1));
    }
  }
  throw new Error('unreachable');
}

async function balance() {
  const r = await api('GET', '/openapi/v1/balance');
  if (r.status !== 200) throw new Error('balance failed: ' + JSON.stringify(r.json));
  return r.json;
}

function readLedger() {
  if (!fs.existsSync(LEDGER)) return [];
  return fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function appendLedger(entry) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(LEDGER, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
}

/** Submitted tasks by id, folded with later status events. */
function tasks() {
  const map = new Map();
  for (const e of readLedger()) {
    if (e.event === 'submit') map.set(e.id, { ...e, status: 'SUBMITTED' });
    else if (e.event === 'status' && map.has(e.id)) Object.assign(map.get(e.id), { status: e.status, actual: e.actual ?? map.get(e.id).actual });
  }
  return [...map.values()];
}

function spentByTag() {
  const s = {};
  for (const t of tasks()) s[t.tag] = (s[t.tag] ?? 0) + t.cost;
  return s;
}

async function withLock(fn) {
  const start = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(LOCK);
      break;
    } catch {
      // Stale lock older than 2 minutes is broken.
      try {
        if (Date.now() - fs.statSync(LOCK).mtimeMs > 120000) fs.rmSync(LOCK, { recursive: true, force: true });
      } catch { /* ignore */ }
      if (Date.now() - start > 180000) throw new Error('could not acquire submit lock');
      await sleep(300 + Math.random() * 400);
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(LOCK, { recursive: true, force: true });
  }
}

function dataUri(file) {
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.glb' ? 'model/gltf-binary' : 'image/jpeg';
  return `data:${mime};base64,` + fs.readFileSync(file).toString('base64');
}

function summarise(body) {
  const copy = {};
  for (const [k, v] of Object.entries(body)) {
    if (typeof v === 'string' && v.startsWith('data:')) copy[k] = `<data-uri ${v.length} chars>`;
    else if (Array.isArray(v)) copy[k] = v.map((x) => (typeof x === 'string' && x.startsWith('data:') ? `<data-uri ${x.length} chars>` : x));
    else copy[k] = v;
  }
  return copy;
}

async function submit(o) {
  const kind = o.kind;
  if (!KINDS[kind]) throw new Error('unknown kind ' + kind);
  for (const k of ['tag', 'asset', 'cost']) if (!o[k]) throw new Error('missing --' + k);
  const cost = Number(o.cost);
  let body = {};
  if (o.json) body = JSON.parse(fs.readFileSync(o.json, 'utf8'));
  if (o.body) body = { ...body, ...JSON.parse(o.body) };
  if (o.image) body.image_url = dataUri(o.image);
  if (o.images) body.image_urls = String(o.images).split(',').map(dataUri);
  if (o.model) body.model_url = dataUri(o.model);

  return withLock(async () => {
    const budgets = fs.existsSync(BUDGETS) ? JSON.parse(fs.readFileSync(BUDGETS, 'utf8')) : {};
    const cap = budgets[o.tag];
    if (cap === undefined) throw new Error(`tag "${o.tag}" has no allotment in ${BUDGETS}`);
    const spent = spentByTag()[o.tag] ?? 0;
    if (spent + cost > cap) throw new Error(`REFUSED: tag ${o.tag} would spend ${spent + cost} > allotment ${cap}`);
    const bal = await balance();
    if (bal.balance - cost < FLOOR) throw new Error(`REFUSED: balance ${bal.balance} - ${cost} < floor ${FLOOR}`);
    const r = await api('POST', KINDS[kind], body);
    if (r.status !== 200 && r.status !== 202) {
      appendLedger({ event: 'rejected', kind, tag: o.tag, asset: o.asset, cost: 0, http: r.status, error: r.json, body: summarise(body) });
      throw new Error(`Meshy ${r.status}: ${JSON.stringify(r.json)}`);
    }
    const id = r.json.result;
    appendLedger({ event: 'submit', id, kind, tag: o.tag, asset: o.asset, cost, balance_before: bal.balance, note: o.note ?? null, body: summarise(body) });
    console.log(id);
    return id;
  });
}

async function getTask(kind, id) {
  const r = await api('GET', `${KINDS[kind]}/${id}`);
  if (r.status !== 200) throw new Error(`get ${kind}/${id} → ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

/** Collect downloadable URLs from a task object. */
function urls(task) {
  const found = [];
  const walk = (v, key) => {
    if (typeof v === 'string' && /^https?:\/\//.test(v) && !/meshy\.ai\/?$/.test(v)) found.push([key, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${key}_${i}`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
  };
  walk(task, '');
  // Skip formats we never use to save bandwidth.
  return found.filter(([k]) => !/\b(fbx|obj|mtl|usdz|stl|3mf|blend)\b/i.test(k));
}

async function download(url, file) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      return;
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(2000);
    }
  }
}

function extFor(key, url) {
  const u = url.split('?')[0];
  const m = u.match(/\.(glb|png|jpe?g|webp|gltf)$/i);
  if (m) return m[1].toLowerCase();
  if (/glb/i.test(key)) return 'glb';
  return 'bin';
}

async function wait(o) {
  const { kind, id } = o;
  const timeout = Number(o.timeout ?? 1500) * 1000;
  const asset = o.asset ?? tasks().find((t) => t.id === id)?.asset ?? 'unknown';
  const out = path.join(STAGING, asset, `${kind}-${id}`);
  fs.mkdirSync(out, { recursive: true });
  const start = Date.now();
  let last = '';
  for (;;) {
    const t = await getTask(kind, id);
    const line = `${t.status} ${t.progress ?? ''}`;
    if (line !== last) { console.error(`[${id}] ${line}`); last = line; }
    if (t.status === 'SUCCEEDED') {
      fs.writeFileSync(path.join(out, 'task.json'), JSON.stringify(t, null, 2));
      const files = [];
      for (const [key, url] of urls(t)) {
        const name = key.replace(/[^a-z0-9_.-]+/gi, '_').replace(/^_+/, '') + '.' + extFor(key, url);
        await download(url, path.join(out, name));
        files.push(name);
      }
      appendLedger({ event: 'status', id, status: 'SUCCEEDED', files: files.map((f) => path.relative(ROOT, path.join(out, f))) });
      console.log(JSON.stringify({ id, status: 'SUCCEEDED', dir: path.relative(ROOT, out), files }, null, 1));
      return;
    }
    if (t.status === 'FAILED' || t.status === 'CANCELED' || t.status === 'EXPIRED') {
      fs.writeFileSync(path.join(out, 'task.json'), JSON.stringify(t, null, 2));
      appendLedger({ event: 'status', id, status: t.status, error: t.task_error ?? null });
      console.log(JSON.stringify({ id, status: t.status, error: t.task_error ?? null }));
      process.exitCode = 2;
      return;
    }
    if (Date.now() - start > timeout) {
      console.log(JSON.stringify({ id, status: 'TIMEOUT', last }));
      process.exitCode = 3;
      return;
    }
    await sleep(8000);
  }
}

async function main() {
  const o = args();
  const cmd = o._[0];
  if (cmd === 'balance') console.log(JSON.stringify(await balance()));
  else if (cmd === 'spend') {
    const bal = await balance();
    const budgets = fs.existsSync(BUDGETS) ? JSON.parse(fs.readFileSync(BUDGETS, 'utf8')) : {};
    const spent = spentByTag();
    const byStatus = {};
    for (const t of tasks()) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    console.log(JSON.stringify({ balance: bal.balance, monthly: bal.monthly_credits, permanent: bal.permanent_credits, floor: FLOOR, spentByTag: spent, budgets, tasks: byStatus }, null, 1));
  } else if (cmd === 'submit') await submit(o);
  else if (cmd === 'wait') await wait(o);
  else if (cmd === 'get') console.log(JSON.stringify(await getTask(o.kind, o.id), null, 1));
  else {
    console.error('commands: balance | spend | submit | wait | get');
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(String(e.message ?? e));
  process.exitCode = 1;
});
