#!/usr/bin/env node
// ChessDiary Google Play releases via the Play Developer API (see README.md).
//
//   node play.js status
//   node play.js upload  [--aab <path>] [--notes "<text>"] [--track internal]
//   node play.js promote [--from internal] [--fraction 0.2]
//   node play.js rollout --fraction 0.5 | --full | --halt | --resume
//
// The service-account key is read from PLAY_SERVICE_ACCOUNT, or
// ~/.secrets/play-publisher.json. It must never be committed.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { GoogleAuth } = require('google-auth-library');

const PACKAGE = 'com.chessdiary.app';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD_API = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
const REPO = path.resolve(__dirname, '..', '..');
const DEFAULT_AAB = path.join(REPO, 'build', 'app', 'outputs', 'bundle', 'release', 'app-release.aab');
const KEY_FILE = process.env.PLAY_SERVICE_ACCOUNT
  || path.join(os.homedir(), '.secrets', 'play-publisher.json');

// Throw rather than process.exit(): exiting with fetch sockets still open
// crashes Node on Windows (libuv UV_HANDLE_CLOSING assertion).
function die(msg) {
  throw new Error(msg);
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else { opts[key] = next; i++; }
    } else opts._.push(a);
  }
  return opts;
}

function pubspecVersion() {
  const m = fs.readFileSync(path.join(REPO, 'pubspec.yaml'), 'utf8').match(/^version:\s*([^+\s]+)\+(\d+)/m);
  return m ? { name: m[1], code: m[2] } : null;
}

let client;
async function api(method, url, { body, raw, contentType } = {}) {
  if (!client) {
    if (!fs.existsSync(KEY_FILE)) die(`service-account key not found at ${KEY_FILE} (set PLAY_SERVICE_ACCOUNT)`);
    const auth = new GoogleAuth({ keyFile: KEY_FILE, scopes: ['https://www.googleapis.com/auth/androidpublisher'] });
    client = await auth.getClient();
  }
  const headers = await client.getRequestHeaders();
  const init = { method, headers: { ...headers } };
  if (raw) {
    init.body = raw;
    init.headers['Content-Type'] = contentType || 'application/octet-stream';
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { msg = JSON.parse(text).error.message; } catch (_) { /* keep raw text */ }
    const err = new Error(`${method} ${url.replace(API, '').replace(UPLOAD_API, '')} -> ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : {};
}

// Runs fn inside a Play "edit". Commits when commit=true, otherwise discards it.
async function withEdit(fn, { commit = false, notSentForReview = false } = {}) {
  const edit = await api('POST', `${API}/edits`, { body: {} });
  const base = `${API}/edits/${edit.id}`;
  try {
    const result = await fn(base, edit.id);
    if (commit) {
      const qs = notSentForReview ? '?changesNotSentForReview=true' : '';
      try {
        await api('POST', `${base}:commit${qs}`);
      } catch (e) {
        if (/changesNotSentForReview/i.test(e.message)) {
          e.message += '\nPlay wants these changes sent for review manually: re-run with --not-sent-for-review, '
            + 'then click "Send for review" on the Publishing overview page.';
        }
        throw e;
      }
    } else {
      await api('DELETE', base).catch(() => {});
    }
    return result;
  } catch (e) {
    await api('DELETE', base).catch(() => {});
    throw e;
  }
}

function describeRelease(r) {
  const pct = r.userFraction ? ` ${Math.round(r.userFraction * 100)}%` : '';
  return `${r.name || '(no name)'}  codes=${(r.versionCodes || []).join(',') || '-'}  ${r.status}${pct}`;
}

async function status() {
  await withEdit(async (base) => {
    const { tracks = [] } = await api('GET', `${base}/tracks`);
    console.log(`Package ${PACKAGE}`);
    for (const t of tracks) {
      const rels = (t.releases || []).filter((r) => (r.versionCodes || []).length || r.status === 'draft');
      if (!rels.length) continue;
      console.log(`\n[${t.track}]`);
      for (const r of rels) console.log(`  ${describeRelease(r)}`);
    }
    const v = pubspecVersion();
    if (v) console.log(`\nLocal pubspec: ${v.name} (${v.code})`);
  });
}

async function defaultLanguage(base) {
  const details = await api('GET', `${base}/details`);
  return details.defaultLanguage || 'en-US';
}

async function upload(opts) {
  const aab = path.resolve(opts.aab || DEFAULT_AAB);
  if (!fs.existsSync(aab)) die(`AAB not found: ${aab} (run: flutter build appbundle --release)`);
  const track = opts.track || 'internal';
  if (track === 'production') die('upload never goes straight to production; upload to a testing track, then use promote');
  const v = pubspecVersion();
  const stat = fs.statSync(aab);
  console.log(`Uploading ${aab} (${(stat.size / 1048576).toFixed(1)} MB) -> ${track}`);
  if (v) console.log(`pubspec says ${v.name} (${v.code})`);

  await withEdit(async (base, editId) => {
    const lang = await defaultLanguage(base);
    const bundle = await api('POST', `${UPLOAD_API}/edits/${editId}/bundles?uploadType=media`, {
      raw: fs.readFileSync(aab),
    });
    const code = String(bundle.versionCode);
    if (v && v.code !== code) console.warn(`Warning: AAB versionCode ${code} differs from pubspec ${v.code}`);
    const release = {
      name: v && v.code === code ? `${v.name} (${code})` : code,
      versionCodes: [code],
      status: 'completed',
    };
    if (opts.notes) release.releaseNotes = [{ language: lang, text: String(opts.notes).slice(0, 500) }];
    await api('PUT', `${base}/tracks/${track}`, { body: { track, releases: [release] } });
    console.log(`Uploaded versionCode ${code}; ${track} release "${release.name}" set to completed.`);
  }, { commit: true, notSentForReview: !!opts['not-sent-for-review'] });
  console.log('Committed. Testers get it once Play finishes processing (usually minutes).');
}

async function promote(opts) {
  const from = opts.from || 'internal';
  const fraction = opts.fraction === undefined ? 0.2 : Number(opts.fraction);
  if (!(fraction > 0 && fraction <= 1)) die('--fraction must be between 0 and 1 (e.g. 0.2 for 20%)');

  await withEdit(async (base) => {
    const src = await api('GET', `${base}/tracks/${from}`);
    const rel = (src.releases || []).find((r) => r.status === 'completed' && (r.versionCodes || []).length);
    if (!rel) die(`no completed release on ${from} to promote`);
    const prod = await api('GET', `${base}/tracks/production`).catch(() => ({ releases: [] }));
    const live = (prod.releases || []).flatMap((r) => r.versionCodes || []).map(Number);
    const codes = rel.versionCodes.map(Number);
    if (live.length && Math.max(...codes) <= Math.max(...live)) {
      die(`${from} release ${describeRelease(rel)} is not newer than production (${Math.max(...live)})`);
    }
    const release = { name: rel.name, versionCodes: rel.versionCodes, releaseNotes: rel.releaseNotes };
    if (fraction < 1) { release.status = 'inProgress'; release.userFraction = fraction; } else release.status = 'completed';
    await api('PUT', `${base}/tracks/production`, { body: { track: 'production', releases: [release] } });
    console.log(`Promoting ${describeRelease(rel)} from ${from} to production at ${Math.round(fraction * 100)}%.`);
  }, { commit: true, notSentForReview: !!opts['not-sent-for-review'] });
  console.log('Committed. Google reviews production releases before they go out.');
}

async function rollout(opts) {
  await withEdit(async (base) => {
    const prod = await api('GET', `${base}/tracks/production`);
    const releases = prod.releases || [];
    const rel = releases.find((r) => r.status === 'inProgress' || r.status === 'halted');
    if (!rel) die('no staged (inProgress/halted) production release to change');
    const before = describeRelease(rel);
    if (opts.full) { rel.status = 'completed'; delete rel.userFraction; }
    else if (opts.halt) rel.status = 'halted';
    else if (opts.resume) rel.status = 'inProgress';
    else if (opts.fraction !== undefined) {
      const f = Number(opts.fraction);
      if (!(f > 0 && f < 1)) die('--fraction must be between 0 and 1; use --full for 100%');
      rel.status = 'inProgress';
      rel.userFraction = f;
    } else die('give one of --fraction <0-1>, --full, --halt, --resume');
    await api('PUT', `${base}/tracks/production`, { body: { track: 'production', releases } });
    console.log(`Production: ${before}  ->  ${describeRelease(rel)}`);
  }, { commit: true, notSentForReview: !!opts['not-sent-for-review'] });
  console.log('Committed.');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cmd = opts._[0];
  const commands = { status, upload, promote, rollout };
  if (!commands[cmd]) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 10).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    if (cmd) process.exitCode = 1;
    return;
  }
  await commands[cmd](opts);
}

main().catch((e) => {
  console.error(`Error: ${e.message}`);
  if (e.status === 401 || e.status === 403) {
    console.error('The service account may not have access yet: Play Console > Users and permissions '
      + '(new invites can take up to a day to take effect).');
  }
  process.exitCode = 1;
});
