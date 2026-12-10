#!/usr/bin/env node
/**
 * Read-only health & cache-busting doctor for SoundWorkbench R&D Workbench on NocoBase 2.2.57.
 *
 * Pure Node 22 ESM, zero external runtime dependencies.
 *
 * Usage:
 *   node .agents/skills/verify-rd-workbench/scripts/doctor.mjs [--url https://workbench.example.com] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE_URL = 'https://workbench.example.com';
const PLUGIN_PKG_NAME = '@soundworkbench/plugin-rd-workbench';
const REAL_BROWSER_SHOT = '/usr/local/bin/real-browser-shot';
const TIMEOUT_MS = 12_000;

export function parseArgs(argv) {
  const opts = {
    baseUrl: DEFAULT_BASE_URL,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url' || arg.startsWith('--url=')) {
      let rawUrl;
      if (arg.startsWith('--url=')) {
        rawUrl = arg.slice('--url='.length);
      } else {
        const next = argv[i + 1];
        if (!next || next.startsWith('-')) {
          throw new Error('Option --url requires an http:// or https:// URL value');
        }
        rawUrl = argv[++i];
      }
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        throw new Error(`Invalid --url value: "${rawUrl}" (must be a valid http:// or https:// URL)`);
      }
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
        throw new Error(`Invalid --url protocol: "${rawUrl}" (only http:// and https:// are supported)`);
      }
      opts.baseUrl = parsed.toString().replace(/\/+$/, '');
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: "${arg}"`);
    }
  }
  return opts;
}

function isDirectExecution(metaUrl, argvEntry) {
  if (!argvEntry) return false;
  try {
    return fs.realpathSync(fileURLToPath(metaUrl)) === fs.realpathSync(argvEntry);
  } catch {
    return path.resolve(fileURLToPath(metaUrl)) === path.resolve(argvEntry);
  }
}

async function timedFetch(url, init = {}) {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      ...init,
      signal: controller.signal,
    });
    return { res, durationMs: Date.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function runDoctor({ baseUrl = DEFAULT_BASE_URL } = {}) {
  const checks = [];
  let bundleUrl = null;
  let bundleHash = null;

  // 1. GET /api/app:getInfo
  {
    const url = `${baseUrl}/api/app:getInfo`;
    try {
      const { res, durationMs } = await timedFetch(url);
      let info = null;
      try {
        info = await res.json();
      } catch {
        info = null;
      }
      const version = info?.data?.version ?? null;
      const dialect = info?.data?.database?.dialect ?? null;
      const ok = res.status === 200 && Boolean(version);
      checks.push({
        id: 'app-get-info',
        ok,
        status: res.status,
        durationMs,
        detail: ok
          ? `HTTP 200 · NocoBase ${version} (${dialect ?? 'unknown'})`
          : `Expected HTTP 200 with data.version, got HTTP ${res.status}`,
      });
    } catch (err) {
      checks.push({
        id: 'app-get-info',
        ok: false,
        status: 0,
        durationMs: 0,
        detail: `Request failed: ${err.message}`,
      });
    }
  }

  // 2. GET /api/pm:listEnabled -> extract @soundworkbench/plugin-rd-workbench bundle URL + ?hash=
  {
    const url = `${baseUrl}/api/pm:listEnabled`;
    try {
      const { res, durationMs } = await timedFetch(url);
      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      const list = Array.isArray(payload?.data) ? payload.data : [];
      const plugin = list.find(
        (item) => item?.packageName === PLUGIN_PKG_NAME || item?.name === PLUGIN_PKG_NAME,
      );
      const rawUrl = typeof plugin?.url === 'string' ? plugin.url : null;
      if (rawUrl) {
        const parsed = new URL(rawUrl, baseUrl);
        bundleUrl = parsed.toString();
        bundleHash = parsed.searchParams.get('hash');
      }
      const ok = res.status === 200 && Boolean(bundleUrl) && Boolean(bundleHash);
      checks.push({
        id: 'pm-list-enabled',
        ok,
        status: res.status,
        durationMs,
        bundleUrl,
        bundleHash,
        detail: ok
          ? `HTTP 200 · ${PLUGIN_PKG_NAME} enabled (hash=${bundleHash})`
          : !plugin
            ? `Plugin ${PLUGIN_PKG_NAME} not found in /api/pm:listEnabled (HTTP ${res.status})`
            : `Plugin URL missing ?hash= query param: ${rawUrl ?? '(empty)'}`,
      });
    } catch (err) {
      checks.push({
        id: 'pm-list-enabled',
        ok: false,
        status: 0,
        durationMs: 0,
        detail: `Request failed: ${err.message}`,
      });
    }
  }

  // 3. HEAD <bundleUrl> -> HTTP 200 & cache-control contains no-cache (never immutable/1y lock)
  {
    if (!bundleUrl) {
      checks.push({
        id: 'plugin-bundle-cache-control',
        ok: false,
        status: 0,
        durationMs: 0,
        detail: 'Skipped because plugin bundle URL could not be extracted from /api/pm:listEnabled',
      });
    } else {
      try {
        const { res, durationMs } = await timedFetch(bundleUrl, { method: 'HEAD' });
        const cacheControl = (res.headers.get('cache-control') || '').toLowerCase();
        const hasNoCache = cacheControl.includes('no-cache');
        const hasImmutableLock =
          cacheControl.includes('max-age=31536000') || cacheControl.includes('immutable');
        const ok = res.status === 200 && hasNoCache && !hasImmutableLock;
        checks.push({
          id: 'plugin-bundle-cache-control',
          ok,
          status: res.status,
          durationMs,
          cacheControl,
          detail: ok
            ? `HTTP 200 · cache-control: ${cacheControl}`
            : `HTTP ${res.status} · invalid cache-control: "${cacheControl || '(missing)'}" (must include no-cache and must not lock max-age=31536000/immutable)`,
        });
      } catch (err) {
        checks.push({
          id: 'plugin-bundle-cache-control',
          ok: false,
          status: 0,
          durationMs: 0,
          detail: `HEAD request failed: ${err.message}`,
        });
      }
    }
  }

  // 4. GET /rd-workbench -> HTTP 200
  {
    const url = `${baseUrl}/rd-workbench`;
    try {
      const { res, durationMs } = await timedFetch(url);
      const ok = res.status === 200;
      checks.push({
        id: 'rd-workbench-route',
        ok,
        status: res.status,
        durationMs,
        detail: ok ? `HTTP 200 · ${url}` : `Expected HTTP 200 on ${url}, got HTTP ${res.status}`,
      });
    } catch (err) {
      checks.push({
        id: 'rd-workbench-route',
        ok: false,
        status: 0,
        durationMs: 0,
        detail: `Request failed: ${err.message}`,
      });
    }
  }

  // 5. Local /usr/local/bin/real-browser-shot --health
  {
    const t0 = Date.now();
    const res = spawnSync(REAL_BROWSER_SHOT, ['--health'], {
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
    });
    const durationMs = Date.now() - t0;
    let parsed = null;
    try {
      parsed = JSON.parse((res.stdout || '').trim());
    } catch {
      parsed = null;
    }
    const ok = res.status === 0 && parsed?.ok === true && parsed?.headed === true;
    checks.push({
      id: 'real-browser-shot-health',
      ok,
      status: res.status ?? -1,
      durationMs,
      browser: parsed?.browser ?? null,
      headed: parsed?.headed ?? false,
      detail: ok
        ? `headed=true · ${parsed.browser} (${parsed.cdpUrl ?? 'cdp'})`
        : `real-browser-shot --health failed (exit=${res.status ?? -1}): ${(res.stderr || res.stdout || '').trim()}`,
    });
  }

  const allOk = checks.every((c) => c.ok);
  return {
    ok: allOk,
    baseUrl,
    checkedAt: new Date().toISOString(),
    checks,
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    console.error(
      'Usage: node .agents/skills/verify-rd-workbench/scripts/doctor.mjs [--url <http(s)://origin>] [--json]',
    );
    process.exit(2);
  }
  if (opts.help) {
    console.log(
      'Usage: node .agents/skills/verify-rd-workbench/scripts/doctor.mjs [--url <http(s)://origin>] [--json]',
    );
    process.exit(0);
  }
  const report = await runDoctor({ baseUrl: opts.baseUrl });

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\nSoundWorkbench R&D Workbench Doctor — ${report.baseUrl}\n`);
    for (const c of report.checks) {
      const badge = c.ok ? 'PASS' : 'FAIL';
      console.log(`  [${badge}] ${c.id.padEnd(28)} (${c.durationMs}ms)  ${c.detail}`);
    }
    console.log(`\nResult: ${report.ok ? 'HEALTHY (exit 0)' : 'UNHEALTHY (exit 1)'}\n`);
  }

  process.exit(report.ok ? 0 : 1);
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
