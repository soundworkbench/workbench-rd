#!/usr/bin/env node
/**
 * Unified repository guardrails & multi-package verification runner for soundworkbench/workbench-rd.
 *
 * Pure Node 22 ESM, zero external runtime dependencies.
 *
 * Usage:
 *   node scripts/verify-all.mjs [--guardrails-only] [--json] [--base-ref <ref>] [--strict-freeze] [--root <dir>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-server',
  'dist-tar',
  '.git',
  '__pycache__',
  '.venv',
  '.vercel',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.md',
  '.json',
  '.yml',
  '.yaml',
  '.sql',
  '.ps1',
  '.tcl',
  '.pas',
  '.sh',
  '.css',
  '.html',
]);

// Constructed dynamically so this file itself never contains literal forbidden terms.
const FORBIDDEN_TERM = '\u95e8\u7981';

const PERSONAL_SEED_NAMES = [
  '\u8d75\u6768\u5973',
  '\u738b\u5de5',
  '\u8d75\u5de5',
  '\u674e\u5de5',
];

const CN_PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const FEISHU_PERSONAL_ID_RE = /\b(?:ou|on)_[A-Za-z0-9]{10,}\b/;

function isAllowedPlaceholderEmail(email) {
  const lower = email.toLowerCase();
  if (lower.includes('noreply') || lower.includes('jasoncodevault')) return true;
  if (
    lower.endsWith('@example.com') ||
    lower.endsWith('@example.org') ||
    lower.endsWith('@test.local') ||
    lower.endsWith('@localhost')
  ) {
    return true;
  }
  if (/^(?:admin|demo|test|user|bot|ci|ops|noreply|placeholder)[.+_-]?@/.test(lower)) {
    return true;
  }
  return false;
}

function stripFencedCodeBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const out = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!inFence) {
      const open = /^(`{3,}|~{3,})/.exec(trimmed);
      if (open) {
        inFence = true;
        fenceChar = open[1][0];
        fenceLen = open[1].length;
        out.push('');
        continue;
      }
      out.push(line);
    } else {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(trimmed)) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
      out.push('');
    }
  }
  return out.join('\n');
}

function countLines(content) {
  if (!content) return 0;
  const lines = content.split(/\r?\n/);
  return content.endsWith('\n') ? lines.length - 1 : lines.length;
}

function isDirectExecution(metaUrl, argvEntry) {
  if (!argvEntry) return false;
  try {
    return fs.realpathSync(fileURLToPath(metaUrl)) === fs.realpathSync(argvEntry);
  } catch {
    return path.resolve(fileURLToPath(metaUrl)) === path.resolve(argvEntry);
  }
}

const SECRET_RULES = [
  {
    id: 'private-key-pem',
    label: 'Private key PEM block',
    regex: /-----BEGIN (?:RSA PRIVATE KEY|EC PRIVATE KEY|OPENSSH PRIVATE KEY|DSA PRIVATE KEY|PRIVATE KEY)-----/,
  },
  {
    id: 'aws-access-key',
    label: 'AWS access key ID',
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    id: 'github-pat',
    label: 'GitHub personal/app token',
    regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  },
  {
    id: 'slack-token',
    label: 'Slack token',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    id: 'openai-key',
    label: 'API secret key (sk-*)',
    regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/,
  },
  {
    id: 'hardcoded-bearer',
    label: 'Hardcoded Bearer credential',
    regex: /\bBearer\s+(?!<|\$\{|test[-_]|mock[-_]|fake[-_]|dummy[-_]|example)[A-Za-z0-9._-]{36,}\b/,
  },
];

export const REQUIRED_FEATURE_MAP_H2S = [
  'Sub-features',
  'How to get to it (user POV)',
  'Driving it with real-browser-shot',
  'Gotchas',
];

export const REQUIRED_SKILL_H2S = [
  'Launch',
  'Doctor',
  'Drive',
  'Evidence',
  'Cleanup',
  'Helpers',
];

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function walkFiles(rootDir, targetRelPath, predicate = () => true) {
  const fullStart = path.join(rootDir, targetRelPath);
  if (!fs.existsSync(fullStart)) return [];
  const stat = fs.statSync(fullStart);
  if (stat.isFile()) {
    const rel = toPosix(path.relative(rootDir, fullStart));
    return predicate(rel) ? [rel] : [];
  }

  const results = [];
  const stack = [fullStart];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        stack.push(path.join(current, entry.name));
      } else if (entry.isFile()) {
        const full = path.join(current, entry.name);
        const rel = toPosix(path.relative(rootDir, full));
        if (predicate(rel)) results.push(rel);
      }
    }
  }
  results.sort();
  return results;
}

function isTextFile(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

/**
 * Guardrail 1: Plugin tarball, version, and built artifact parity.
 */
export function checkPluginTarballParity(rootDir) {
  const errors = [];
  const details = {};

  // 1. @soundworkbench/plugin-rd-workbench
  const rdPkgPath = path.join(rootDir, 'nocobase-plugins/plugin-rd-workbench/package.json');
  if (!fs.existsSync(rdPkgPath)) {
    errors.push('Missing nocobase-plugins/plugin-rd-workbench/package.json');
  } else {
    try {
      const pkg = JSON.parse(fs.readFileSync(rdPkgPath, 'utf8'));
      const version = String(pkg.version || '').trim();
      details.rdWorkbenchVersion = version;
      if (!SEMVER_RE.test(version)) {
        errors.push(`plugin-rd-workbench has invalid semver version: "${version}"`);
      } else {
        const expectedTgzRel = `nocobase-plugins/plugin-rd-workbench/dist-tar/soundworkbench-plugin-rd-workbench-${version}.tgz`;
        const expectedTgzAbs = path.join(rootDir, expectedTgzRel);
        if (!fs.existsSync(expectedTgzAbs)) {
          errors.push(`Missing matching release tarball for plugin-rd-workbench@${version}: expected ${expectedTgzRel}`);
        } else {
          const size = fs.statSync(expectedTgzAbs).size;
          details.rdWorkbenchTarballBytes = size;
          if (size <= 0) {
            errors.push(`Release tarball is empty (0 bytes): ${expectedTgzRel}`);
          }
        }
      }

      for (const reqFile of [
        'nocobase-plugins/plugin-rd-workbench/server.js',
        'nocobase-plugins/plugin-rd-workbench/client.js',
        'nocobase-plugins/plugin-rd-workbench/dist/server/index.js',
        'nocobase-plugins/plugin-rd-workbench/dist/client/index.js',
      ]) {
        if (!fs.existsSync(path.join(rootDir, reqFile))) {
          errors.push(`Missing required plugin-rd-workbench runtime artifact: ${reqFile}`);
        }
      }
    } catch (err) {
      errors.push(`Failed to parse plugin-rd-workbench/package.json: ${err.message}`);
    }
  }

  // 2. @soundworkbench/plugin-auth-oidc
  const oidcPkgPath = path.join(rootDir, 'nocobase-plugins/plugin-auth-oidc/package.json');
  if (!fs.existsSync(oidcPkgPath)) {
    errors.push('Missing nocobase-plugins/plugin-auth-oidc/package.json');
  } else {
    try {
      const pkg = JSON.parse(fs.readFileSync(oidcPkgPath, 'utf8'));
      const version = String(pkg.version || '').trim();
      details.authOidcVersion = version;
      if (pkg.name !== '@soundworkbench/plugin-auth-oidc') {
        errors.push(`Unexpected plugin-auth-oidc package name: "${pkg.name}"`);
      }
      if (!SEMVER_RE.test(version)) {
        errors.push(`plugin-auth-oidc has invalid semver version: "${version}"`);
      }
      for (const reqFile of [
        'nocobase-plugins/plugin-auth-oidc/server.js',
        'nocobase-plugins/plugin-auth-oidc/client.js',
        'nocobase-plugins/plugin-auth-oidc/dist/server/index.js',
        'nocobase-plugins/plugin-auth-oidc/dist/client/index.js',
      ]) {
        if (!fs.existsSync(path.join(rootDir, reqFile))) {
          errors.push(`Missing required plugin-auth-oidc runtime artifact: ${reqFile}`);
        }
      }
    } catch (err) {
      errors.push(`Failed to parse plugin-auth-oidc/package.json: ${err.message}`);
    }
  }

  return {
    name: 'plugin-tarball-parity',
    ok: errors.length === 0,
    blocking: true,
    errors,
    warnings: [],
    details,
  };
}

const SELF_TEST_FILE = 'tests/verify-all.test.ts';
const SELF_TEST_FIXTURE_MARKER = 'guardrail-fixture';
// Read-only Plan A legacy test (frozen fallback track per ADR-0001).
const FROZEN_LEGACY_TEST_FILES = new Set(['tests/p1-hardening.test.ts']);

/**
 * Guardrail 2: Zero forbidden PII / real-name / secret-pattern / forbidden-term scan.
 */
export function checkPiiSecretsAndTerms(rootDir) {
  const errors = [];
  const scannedFiles = new Set();

  const scanRoots = [
    'nocobase-plugins/plugin-rd-workbench/src',
    'nocobase-plugins/plugin-rd-workbench/tests',
    'nocobase-plugins/plugin-auth-oidc/src',
    'nocobase-plugins/plugin-auth-oidc/tests',
    'nocobase-scripts/src',
    'nocobase-scripts/tests',
    'cad-tools',
    'tests',
    'docs',
    '.agents/skills',
    'AGENTS.md',
    'README.md',
  ];

  // Also pick up any future nocobase-plugins/*/{src,tests} directories dynamically
  const pluginsDir = path.join(rootDir, 'nocobase-plugins');
  if (fs.existsSync(pluginsDir)) {
    for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        scanRoots.push(`nocobase-plugins/${entry.name}/src`);
        scanRoots.push(`nocobase-plugins/${entry.name}/tests`);
      }
    }
  }

  for (const relRoot of new Set(scanRoots)) {
    for (const relFile of walkFiles(rootDir, relRoot, isTextFile)) {
      scannedFiles.add(relFile);
    }
  }

  const nameRegex = new RegExp(PERSONAL_SEED_NAMES.join('|'));

  for (const relFile of Array.from(scannedFiles).sort()) {
    const absFile = path.join(rootDir, relFile);
    const content = fs.readFileSync(absFile, 'utf8');
    const lines = content.split(/\r?\n/);

    const isTestFile = /(?:^|\/)tests?\//.test(relFile);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNo = i + 1;

      // Exclude explicitly marked synthetic test-fixture lines inside the guardrail self-test file.
      if (relFile === SELF_TEST_FILE && line.includes(SELF_TEST_FIXTURE_MARKER)) {
        continue;
      }

      // 1a. Personal seed names across all active src/, docs/, and tests/ (excluding frozen Plan A legacy tests)
      if (!FROZEN_LEGACY_TEST_FILES.has(relFile)) {
        const nameMatch = nameRegex.exec(line);
        if (nameMatch) {
          errors.push(`${relFile}:${lineNo} forbidden personal name "${nameMatch[0]}" (use role title instead)`);
        }
      }

      // 1b. Phone numbers, real emails, and Feishu personal IDs (skip test fixtures)
      if (!isTestFile) {
        const phoneMatch = CN_PHONE_RE.exec(line);
        if (phoneMatch) {
          errors.push(`${relFile}:${lineNo} personal phone number detected (zero-PII violation)`);
        }

        const emailMatches = line.match(EMAIL_RE) ?? [];
        for (const email of emailMatches) {
          if (!isAllowedPlaceholderEmail(email)) {
            errors.push(`${relFile}:${lineNo} personal/corporate email detected (${email}; zero-PII violation)`);
          }
        }

        const feishuIdMatch = FEISHU_PERSONAL_ID_RE.exec(line);
        if (feishuIdMatch) {
          errors.push(`${relFile}:${lineNo} Feishu personal ID detected (${feishuIdMatch[0]}; zero-PII violation)`);
        }
      }

      // 2. Hardcoded secret patterns
      for (const rule of SECRET_RULES) {
        if (rule.regex.test(line)) {
          errors.push(`${relFile}:${lineNo} potential secret detected (${rule.label})`);
        }
      }

      // 3. Forbidden IPD terminology in UI/code/governed docs
      if (line.includes(FORBIDDEN_TERM)) {
        errors.push(`${relFile}:${lineNo} forbidden term detected (use \u8bc4\u5ba1/\u6838\u9a8c/\u62a4\u680f instead)`);
      }
    }
  }

  return {
    name: 'pii-secrets-terminology',
    ok: errors.length === 0,
    blocking: true,
    errors,
    warnings: [],
    details: { scannedFileCount: scannedFiles.size },
  };
}

/**
 * Guardrail 3: Repo-local verification skill & living Feature Map structural contract.
 */
export function checkFeatureMapContract(rootDir) {
  const errors = [];
  const skillBase = '.agents/skills/verify-rd-workbench';
  const skillMdRel = `${skillBase}/SKILL.md`;
  const skillMdAbs = path.join(rootDir, skillMdRel);

  // 1. SKILL.md frontmatter + 6 required sections
  if (!fs.existsSync(skillMdAbs)) {
    errors.push(`Missing verification skill: ${skillMdRel}`);
  } else {
    const raw = fs.readFileSync(skillMdAbs, 'utf8');
    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
    if (!fmMatch) {
      errors.push(`${skillMdRel}: missing YAML frontmatter (--- ... ---)`);
    } else {
      const fm = fmMatch[1];
      if (!/^name:\s*verify-rd-workbench\s*$/m.test(fm)) {
        errors.push(`${skillMdRel}: frontmatter must declare "name: verify-rd-workbench"`);
      }
      if (!/^description:\s*\S+/m.test(fm)) {
        errors.push(`${skillMdRel}: frontmatter must declare a non-empty "description"`);
      }
    }

    const rawStripped = stripFencedCodeBlocks(raw);
    const h2s = Array.from(rawStripped.matchAll(/^##\s+(.+?)\s*$/gm), (m) => m[1]);
    for (const reqSection of REQUIRED_SKILL_H2S) {
      if (!h2s.includes(reqSection)) {
        errors.push(`${skillMdRel}: missing required section "## ${reqSection}"`);
      }
    }
  }

  // 2. features/README.md
  const featuresDirRel = `${skillBase}/features`;
  const featuresDirAbs = path.join(rootDir, featuresDirRel);
  const featuresReadmeRel = `${featuresDirRel}/README.md`;
  const featuresReadmeAbs = path.join(rootDir, featuresReadmeRel);

  if (!fs.existsSync(featuresReadmeAbs)) {
    errors.push(`Missing Feature Map index: ${featuresReadmeRel}`);
  }

  // 3. Every features/*.md file
  let featureFiles = [];
  if (!fs.existsSync(featuresDirAbs)) {
    errors.push(`Missing Feature Map directory: ${featuresDirRel}`);
  } else {
    featureFiles = fs
      .readdirSync(featuresDirAbs)
      .filter((f) => f.endsWith('.md') && f !== 'README.md')
      .sort();

    if (featureFiles.length === 0) {
      errors.push(`No feature map files found in ${featuresDirRel}/`);
    }

    const readmeText = fs.existsSync(featuresReadmeAbs)
      ? fs.readFileSync(featuresReadmeAbs, 'utf8')
      : '';

    for (const fileName of featureFiles) {
      const rel = `${featuresDirRel}/${fileName}`;
      const text = fs.readFileSync(path.join(featuresDirAbs, fileName), 'utf8');

      // Check index link
      if (readmeText && !readmeText.includes(`./${fileName}`) && !readmeText.includes(`(${fileName})`)) {
        errors.push(`${featuresReadmeRel}: missing index link to ${fileName}`);
      }

      const strippedText = stripFencedCodeBlocks(text);

      // Check H1 (outside fenced code blocks)
      const h1s = Array.from(strippedText.matchAll(/^#\s+(.+?)\s*$/gm), (m) => m[1]);
      if (h1s.length !== 1) {
        errors.push(`${rel}: expected exactly 1 H1 heading, found ${h1s.length}`);
      }

      // Check exact 4 H2 headings in exact order (outside fenced code blocks)
      const h2Matches = Array.from(strippedText.matchAll(/^##\s+(.+?)\s*$/gm));
      const h2s = h2Matches.map((m) => m[1]);
      const matchesExact =
        h2s.length === REQUIRED_FEATURE_MAP_H2S.length &&
        REQUIRED_FEATURE_MAP_H2S.every((req, idx) => h2s[idx] === req);
      if (!matchesExact) {
        errors.push(
          `${rel}: H2 headings must be exactly [${REQUIRED_FEATURE_MAP_H2S.join(', ')}], got [${h2s.join(', ')}]`,
        );
      }

      // Check Preconditions: strictly inside "## Driving it with real-browser-shot" section
      const driveIdx = h2Matches.findIndex((m) => m[1] === 'Driving it with real-browser-shot');
      if (driveIdx === -1) {
        errors.push(`${rel}: missing "Preconditions:" block under Driving section`);
      } else {
        const sectionStart = (h2Matches[driveIdx].index ?? 0) + h2Matches[driveIdx][0].length;
        const sectionEnd =
          driveIdx + 1 < h2Matches.length
            ? (h2Matches[driveIdx + 1].index ?? strippedText.length)
            : strippedText.length;
        const driveSection = strippedText.slice(sectionStart, sectionEnd);
        if (!/^Preconditions:/m.test(driveSection)) {
          errors.push(`${rel}: missing "Preconditions:" block inside "## Driving it with real-browser-shot"`);
        }
      }
    }
  }

  return {
    name: 'feature-map-contract',
    ok: errors.length === 0,
    blocking: true,
    errors,
    warnings: [],
    details: { featureFileCount: featureFiles.length },
  };
}

/**
 * Guardrail 4 (Informational Telemetry): Monolith files > 1,500 lines & duplicated PLM types.
 */
export function collectMonolithTelemetry(rootDir, lineThreshold = 1500) {
  const monoliths = [];
  const scanRoots = [
    'nocobase-plugins/plugin-rd-workbench/src',
    'nocobase-plugins/plugin-auth-oidc/src',
    'nocobase-scripts/src',
    'cad-tools',
  ];

  const isCodeFile = (rel) =>
    /\.(ts|tsx|js|jsx|mjs|py)$/.test(rel) && !/(?:^|\/)tests?\//.test(rel);

  for (const relRoot of scanRoots) {
    for (const relFile of walkFiles(rootDir, relRoot, isCodeFile)) {
      const content = fs.readFileSync(path.join(rootDir, relFile), 'utf8');
      const lineCount = countLines(content);
      if (lineCount > lineThreshold) {
        monoliths.push({ file: relFile, lines: lineCount });
      }
    }
  }
  monoliths.sort((a, b) => b.lines - a.lines);

  const dupCandidates = [
    'nocobase-plugins/plugin-rd-workbench/src/shared/plm-types.ts',
    'nocobase-plugins/plugin-rd-workbench/src/client/plm/plmClientTypes.ts',
  ];
  const duplicatedTypes = [];
  for (const rel of dupCandidates) {
    const abs = path.join(rootDir, rel);
    if (fs.existsSync(abs)) {
      const lines = countLines(fs.readFileSync(abs, 'utf8'));
      duplicatedTypes.push({ file: rel, lines });
    }
  }

  const warnings = [];
  if (monoliths.length > 0) {
    warnings.push(`${monoliths.length} active source file(s) exceed ${lineThreshold} lines (Step 2 shrinkage baseline)`);
  }
  if (duplicatedTypes.length > 1) {
    warnings.push(
      `Duplicated PLM type definitions detected: ${duplicatedTypes.map((d) => `${d.file} (${d.lines}L)`).join(' vs ')}`,
    );
  }

  return {
    name: 'monolith-telemetry',
    ok: true,
    blocking: false,
    errors: [],
    warnings,
    details: { lineThreshold, monoliths, duplicatedTypes },
  };
}

/**
 * Guardrail 5 (Advisory by default; Blocking with --strict-freeze): Frozen legacy Plan A track check.
 */
export function checkFrozenLegacyTrack(rootDir, baseRef, { strictFreeze = false } = {}) {
  if (!baseRef) {
    if (strictFreeze) {
      return {
        name: 'frozen-legacy-track',
        ok: false,
        blocking: true,
        errors: ['--strict-freeze requires --base-ref <ref>'],
        warnings: [],
        details: { skipped: false, strictFreeze: true, baseRef: null },
      };
    }
    return {
      name: 'frozen-legacy-track',
      ok: true,
      blocking: false,
      errors: [],
      warnings: [],
      details: { skipped: true, reason: 'no --base-ref provided', strictFreeze: false },
    };
  }

  const res = spawnSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    const msg = `Could not diff against --base-ref ${baseRef}: ${(res.stderr || '').trim()}`;
    return {
      name: 'frozen-legacy-track',
      ok: !strictFreeze,
      blocking: strictFreeze,
      errors: strictFreeze ? [msg] : [],
      warnings: strictFreeze ? [] : [msg],
      details: { baseRef, strictFreeze, diffFailed: true },
    };
  }

  const changed = (res.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const frozenTouched = changed.filter(
    (f) => f.startsWith('src/') || f.startsWith('api/') || f.startsWith('server/'),
  );

  if (strictFreeze) {
    const errors =
      frozenTouched.length > 0
        ? [
            `Frozen Plan A standalone files modified since ${baseRef} (--strict-freeze): ${frozenTouched.join(', ')} (only emergency hotfixes are allowed per AGENTS.md)`,
          ]
        : [];
    return {
      name: 'frozen-legacy-track',
      ok: errors.length === 0,
      blocking: true,
      errors,
      warnings: [],
      details: { baseRef, strictFreeze: true, frozenTouched },
    };
  }

  const warnings =
    frozenTouched.length > 0
      ? [
          `Frozen Plan A standalone files modified since ${baseRef}: ${frozenTouched.join(', ')} (only emergency hotfixes are allowed per AGENTS.md)`,
        ]
      : [];

  return {
    name: 'frozen-legacy-track',
    ok: true,
    blocking: false,
    errors: [],
    warnings,
    details: { baseRef, strictFreeze: false, frozenTouched },
  };
}

export function runGuardrails(rootDir, { baseRef = null, strictFreeze = false } = {}) {
  const results = [];
  for (const fn of [
    () => checkPluginTarballParity(rootDir),
    () => checkPiiSecretsAndTerms(rootDir),
    () => checkFeatureMapContract(rootDir),
    () => collectMonolithTelemetry(rootDir),
    () => checkFrozenLegacyTrack(rootDir, baseRef, { strictFreeze }),
  ]) {
    const t0 = Date.now();
    const res = fn();
    results.push({ ...res, durationMs: Date.now() - t0 });
  }
  return results;
}

function runCommandStep(rootDir, spec) {
  const t0 = Date.now();
  const cwd = path.join(rootDir, spec.cwd);
  const res = spawnSync(spec.command, spec.args, {
    cwd,
    encoding: 'utf8',
    shell: spec.shell ?? false,
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const durationMs = Date.now() - t0;
  const ok = res.status === 0;
  const combinedOutput = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
  const tailLines = combinedOutput.split(/\r?\n/).slice(-25);

  return {
    name: spec.name,
    cwd: spec.cwd,
    command: `${spec.command} ${spec.args.join(' ')}`.trim(),
    ok,
    blocking: true,
    exitCode: res.status ?? -1,
    durationMs,
    errors: ok ? [] : [`Exit code ${res.status ?? -1} in ${spec.cwd}: ${tailLines.slice(-6).join(' | ')}`],
    warnings: [],
    outputTail: tailLines,
  };
}

export const SUBPACKAGE_SUITES = [
  {
    name: 'plugin-rd-workbench',
    cwd: 'nocobase-plugins/plugin-rd-workbench',
    command: 'sh',
    args: ['-c', 'npm run typecheck && npm test'],
  },
  {
    name: 'plugin-auth-oidc',
    cwd: 'nocobase-plugins/plugin-auth-oidc',
    command: 'sh',
    args: ['-c', 'npm run typecheck && npm test'],
  },
  {
    name: 'nocobase-scripts',
    cwd: 'nocobase-scripts',
    command: 'sh',
    args: ['-c', 'npm run typecheck && npm test'],
  },
  {
    name: 'cad-agent',
    cwd: 'cad-tools/cad-agent',
    command: 'sh',
    args: ['-c', 'npm run typecheck && npm test'],
  },
  {
    name: 'ecad-bridge',
    cwd: 'cad-tools/ecad-bridge',
    command: 'python3',
    args: ['-m', 'unittest', 'discover', '-s', 'tests', '-v'],
  },
];

function parseCliArgs(argv) {
  const opts = {
    guardrailsOnly: false,
    json: false,
    baseRef: null,
    strictFreeze: false,
    root: DEFAULT_ROOT,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--guardrails-only') opts.guardrailsOnly = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--base-ref') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        opts.baseRef = next;
        i++;
      } else {
        opts.baseRef = null;
      }
    }
    else if (arg === '--strict-freeze') opts.strictFreeze = true;
    else if (arg === '--root') opts.root = path.resolve(argv[++i] ?? DEFAULT_ROOT);
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/verify-all.mjs [--guardrails-only] [--json] [--base-ref <ref>] [--strict-freeze] [--root <dir>]');
      process.exit(0);
    }
  }
  return opts;
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function printHumanReport(guardrails, suites, totalMs) {
  console.log('\n=== SoundWorkbench RD Verification Summary ===\n');
  const rows = [
    ...guardrails.map((g) => ({
      kind: 'guardrail',
      name: g.name,
      status: g.ok ? (g.warnings.length > 0 ? 'WARN' : 'PASS') : 'FAIL',
      duration: formatDuration(g.durationMs),
    })),
    ...suites.map((s) => ({
      kind: 'suite',
      name: s.name,
      status: s.ok ? 'PASS' : 'FAIL',
      duration: formatDuration(s.durationMs),
    })),
  ];

  const nameW = Math.max(24, ...rows.map((r) => r.name.length + 2));
  console.log(`${'CHECK'.padEnd(nameW)}${'KIND'.padEnd(12)}${'STATUS'.padEnd(8)}DURATION`);
  console.log('-'.repeat(nameW + 30));
  for (const r of rows) {
    console.log(`${r.name.padEnd(nameW)}${r.kind.padEnd(12)}${r.status.padEnd(8)}${r.duration}`);
  }
  console.log('-'.repeat(nameW + 30));
  console.log(`Total elapsed: ${formatDuration(totalMs)}\n`);

  // Print monolith baseline table if available
  const mono = guardrails.find((g) => g.name === 'monolith-telemetry');
  if (mono?.details?.monoliths?.length) {
    console.log(`Monolith Baseline (active source files > ${mono.details.lineThreshold} lines, non-blocking):`);
    for (const m of mono.details.monoliths) {
      console.log(`  - ${String(m.lines).padStart(5)} lines  ${m.file}`);
    }
    if (mono.details.duplicatedTypes?.length > 1) {
      console.log('Duplicated PLM Types Baseline (Step 2 PR-2B target):');
      for (const d of mono.details.duplicatedTypes) {
        console.log(`  - ${String(d.lines).padStart(5)} lines  ${d.file}`);
      }
    }
    console.log('');
  }

  for (const item of [...guardrails, ...suites]) {
    if (item.warnings?.length) {
      for (const w of item.warnings) {
        console.log(`[WARN] (${item.name}) ${w}`);
      }
    }
    if (item.errors?.length) {
      for (const e of item.errors) {
        console.error(`[FAIL] (${item.name}) ${e}`);
      }
      if (item.outputTail?.length) {
        console.error(`  --- tail (${item.name}) ---`);
        for (const l of item.outputTail.slice(-12)) {
          console.error(`  ${l}`);
        }
      }
    }
  }
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const tStart = Date.now();

  const guardrails = runGuardrails(opts.root, {
    baseRef: opts.baseRef,
    strictFreeze: opts.strictFreeze,
  });
  const suites = opts.guardrailsOnly
    ? []
    : SUBPACKAGE_SUITES.map((spec) => runCommandStep(opts.root, spec));

  const totalMs = Date.now() - tStart;
  const allOk =
    guardrails.every((g) => !g.blocking || g.ok) &&
    suites.every((s) => !s.blocking || s.ok);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ok: allOk,
          guardrailsOnly: opts.guardrailsOnly,
          baseRef: opts.baseRef,
          strictFreeze: opts.strictFreeze,
          totalDurationMs: totalMs,
          guardrails,
          suites,
        },
        null,
        2,
      ),
    );
  } else {
    printHumanReport(guardrails, suites, totalMs);
  }

  process.exit(allOk ? 0 : 1);
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  main();
}
