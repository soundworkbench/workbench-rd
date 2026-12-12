import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkFeatureMapContract,
  checkFrozenLegacyTrack,
  checkPiiSecretsAndTerms,
  checkPluginTarballParity,
  collectMonolithTelemetry,
} from '../scripts/verify-all.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-guardrails-'));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function seedValidRepo(root: string): void {
  // Plugin 1: rd-workbench
  writeFile(
    root,
    'nocobase-plugins/plugin-rd-workbench/package.json',
    JSON.stringify({ name: '@soundworkbench/plugin-rd-workbench', version: '2.2.58' }),
  );
  writeFile(
    root,
    'nocobase-plugins/plugin-rd-workbench/dist-tar/soundworkbench-plugin-rd-workbench-2.2.58.tgz',
    'fake-tgz-bytes',
  );
  writeFile(root, 'nocobase-plugins/plugin-rd-workbench/server.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-rd-workbench/client.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-rd-workbench/dist/server/index.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-rd-workbench/dist/client/index.js', 'module.exports = {};');
  writeFile(
    root,
    'nocobase-plugins/plugin-rd-workbench/src/server/clean.ts',
    'export const ownerRole = "PDT经理";\n',
  );

  for (const name of ['src/server/index.ts', 'src/client/index.tsx', 'scripts/build.mjs', 'scripts/verify-suite.mjs']) {
    writeFile(root, 'nocobase-plugins/plugin-rd-workbench/' + name, 'export {};');
  }
  // Plugin 2: auth-oidc
  writeFile(
    root,
    'nocobase-plugins/plugin-auth-oidc/package.json',
    JSON.stringify({ name: '@soundworkbench/plugin-auth-oidc', version: '2.2.57' }),
  );
  writeFile(root, 'nocobase-plugins/plugin-auth-oidc/server.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-auth-oidc/client.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-auth-oidc/dist/server/index.js', 'module.exports = {};');
  writeFile(root, 'nocobase-plugins/plugin-auth-oidc/dist/client/index.js', 'module.exports = {};');

  // Verification skill + feature map
  writeFile(
    root,
    '.agents/skills/verify-rd-workbench/SKILL.md',
    [
      '---',
      'name: verify-rd-workbench',
      'description: Verify SoundWorkbench R&D Workbench using real-browser-shot.',
      '---',
      '',
      '# verify-rd-workbench',
      '## Launch',
      '## Doctor',
      '## Drive',
      '## Evidence',
      '## Cleanup',
      '## Helpers',
    ].join('\n'),
  );
  writeFile(
    root,
    '.agents/skills/verify-rd-workbench/features/README.md',
    '# Map\n\n- [Projects](./01-rd-projects.md)\n',
  );
  writeFile(
    root,
    '.agents/skills/verify-rd-workbench/features/01-rd-projects.md',
    [
      '# R&D Projects',
      '',
      'Displays IPD project roadmap and list.',
      '',
      '## Sub-features',
      '- `projects-roadmap`: shows roadmap.',
      '',
      '## How to get to it (user POV)',
      '- Open `/rd-workbench/projects`.',
      '',
      '## Driving it with real-browser-shot',
      'Preconditions:',
      '- Doctor passes.',
      '',
      '- **Open page.** Run `real-browser-shot`.',
      '',
      '## Gotchas',
      '- Requires login.',
    ].join('\n'),
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/verify-all.mjs guardrails', () => {
  it('passes all guardrails on a clean synthetic repository', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    expect(checkPluginTarballParity(root).ok).toBe(true);
    expect(checkPiiSecretsAndTerms(root).ok).toBe(true);
    expect(checkFeatureMapContract(root).ok).toBe(true);
  });

  it('fails plugin tarball parity when version does not match dist-tar tarball', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/package.json',
      JSON.stringify({ name: '@soundworkbench/plugin-rd-workbench', version: '2.2.59' }),
    );

    const res = checkPluginTarballParity(root);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e: string) => e.includes('2.2.59.tgz'))).toBe(true);
  });

  it('flags leaked personal names in production src files', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/src/server/seed-leak.ts',
      'export const reviewer = "\u793a\u4f8b\u59d3\u540d";\n',
    );

    const res = checkPiiSecretsAndTerms(root);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e: string) => e.includes('forbidden personal name'))).toBe(true);
  });

  it('flags hardcoded secrets and forbidden IPD terminology', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    writeFile(
      root,
      'docs/adr/0099-bad.md',
      'We added a \u95e8\u7981 check and key AKIA' + 'A'.repeat(16) + ' here.\n', // guardrail-fixture
    );

    const res = checkPiiSecretsAndTerms(root);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e: string) => e.includes('AWS access key'))).toBe(true);
    expect(res.errors.some((e: string) => e.includes('forbidden term'))).toBe(true);
  });

  it('fails feature map contract when a required H2 heading is missing', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    writeFile(
      root,
      '.agents/skills/verify-rd-workbench/features/01-rd-projects.md',
      [
        '# R&D Projects',
        '',
        '## Sub-features',
        '- `a`: desc',
        '',
        '## How to get to it (user POV)',
        '- Open `/rd-workbench`.',
        '',
        '## Driving it with real-browser-shot',
        'Preconditions:',
        '- Ready.',
        // Missing "## Gotchas"
      ].join('\n'),
    );

    const res = checkFeatureMapContract(root);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e: string) => e.includes('H2 headings must be exactly'))).toBe(true);
  });

  it('reports monolith files > threshold using exact wc -l line count semantics', () => {
    const root = makeTempRepo();
    seedValidRepo(root);
    // Exactly 1500 lines with trailing newline must NOT exceed threshold=1500
    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/src/server/exact1500.ts',
      `${Array.from({ length: 1500 }, (_, i) => `export const a${i} = ${i};`).join('\n')}\n`,
    );
    // 1501 lines with trailing newline MUST exceed threshold=1500 and report 1501
    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/src/server/huge.ts',
      `${Array.from({ length: 1501 }, (_, i) => `export const v${i} = ${i};`).join('\n')}\n`,
    );

    const res = collectMonolithTelemetry(root, 1500);
    expect(res.ok).toBe(true);
    expect(res.blocking).toBe(false);
    expect(res.details.monoliths).toHaveLength(1);
    expect(res.details.monoliths[0].file).toContain('huge.ts');
    expect(res.details.monoliths[0].lines).toBe(1501);
  });

  it('flags phone numbers, real emails, and Feishu personal IDs while allowing safe placeholders', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/src/server/safe-placeholders.ts',
      [
        'export const author = "example <demo@example.org>";',
        'export const demoEmail = "demo@example.org";',
        'export const shortPrefix = "ou_";',
      ].join('\n') + '\n',
    );
    expect(checkPiiSecretsAndTerms(root).ok).toBe(true);

    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/src/server/pii-leak.ts',
      [
        'export const phone = "139' + '0'.repeat(8) + '";',
        'export const corpMail = "synthetic' + '@example.invalid";',
        'export const openId = "ou_' + 'a'.repeat(14) + '";',
        'export const unionId = "on_' + 'b'.repeat(14) + '";',
      ].join('\n') + '\n',
    );

    const res = checkPiiSecretsAndTerms(root);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e: string) => e.includes('personal phone number'))).toBe(true);
    expect(res.errors.some((e: string) => e.includes('personal/corporate email'))).toBe(true);
    expect(res.errors.filter((e: string) => e.includes('Feishu personal ID'))).toHaveLength(2);
  });

  it('ignores markdown headings inside fenced code blocks and enforces Preconditions inside Driving section', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    // Valid feature map containing shell comments (# ...) and fake H2 (## ...) inside fenced code blocks
    writeFile(
      root,
      '.agents/skills/verify-rd-workbench/features/01-rd-projects.md',
      [
        '# R&D Projects',
        '',
        'Summary.',
        '',
        '## Sub-features',
        '- `a`: desc',
        '',
        '## How to get to it (user POV)',
        '- Open `/rd-workbench`.',
        '',
        '## Driving it with real-browser-shot',
        'Preconditions:',
        '- Ready.',
        '',
        '```bash',
        '# shell comment must not count as H1',
        '## fake heading must not count as H2',
        'real-browser-shot --health',
        '```',
        '',
        '## Gotchas',
        '- Requires login.',
      ].join('\n'),
    );
    expect(checkFeatureMapContract(root).ok).toBe(true);

    // Misplaced Preconditions: inside Gotchas instead of Driving section must FAIL
    writeFile(
      root,
      '.agents/skills/verify-rd-workbench/features/01-rd-projects.md',
      [
        '# R&D Projects',
        '',
        'Summary.',
        '',
        '## Sub-features',
        '- `a`: desc',
        '',
        '## How to get to it (user POV)',
        '- Open `/rd-workbench`.',
        '',
        '## Driving it with real-browser-shot',
        '- **Open.** Drive it.',
        '',
        '## Gotchas',
        'Preconditions:',
        '- Placed in wrong section.',
      ].join('\n'),
    );
    const misplaced = checkFeatureMapContract(root);
    expect(misplaced.ok).toBe(false);
    expect(misplaced.errors.some((e: string) => e.includes('Preconditions:'))).toBe(true);
  });

  it('executes main() when invoked via symlink (.cursor/skills/verify-rd-workbench/scripts/doctor.mjs) and rejects bad CLI args', () => {
    const symlinkDoctor = path.join(
      makeTempRepo(),
      'doctor.mjs',
    );
    fs.symlinkSync(path.join(REPO_ROOT, '.agents/skills/verify-rd-workbench/scripts/doctor.mjs'), symlinkDoctor);

    // 1. Symlink --help must print usage and exit 0 (never silently exit empty!)
    const helpRes = spawnSync(process.execPath, [symlinkDoctor, '--help'], {
      encoding: 'utf8',
    });
    expect(helpRes.status).toBe(0);
    expect(helpRes.stdout).toContain('Usage: node .agents/skills/verify-rd-workbench/scripts/doctor.mjs');

    // 2. Missing --url value or swallowed flag must fail non-zero
    const missingUrlRes = spawnSync(process.execPath, [symlinkDoctor, '--url'], {
      encoding: 'utf8',
    });
    expect(missingUrlRes.status).not.toBe(0);
    expect(missingUrlRes.stderr).toContain('--url requires');

    const swallowedFlagRes = spawnSync(process.execPath, [symlinkDoctor, '--url', '--json'], {
      encoding: 'utf8',
    });
    expect(swallowedFlagRes.status).not.toBe(0);
    expect(swallowedFlagRes.stderr).toContain('--url requires');

    // 3. Invalid protocol must fail non-zero
    const badProtoRes = spawnSync(process.execPath, [symlinkDoctor, '--url', 'ftp://bad.example'], {
      encoding: 'utf8',
    });
    expect(badProtoRes.status).not.toBe(0);
    expect(badProtoRes.stderr).toContain('Invalid --url protocol');

    // 4. Symlink invocation of scripts/verify-all.mjs --help must also run main()
    const tempDir = makeTempRepo();
    const verifySymlink = path.join(tempDir, 'verify-all-link.mjs');
    fs.symlinkSync(path.join(REPO_ROOT, 'scripts/verify-all.mjs'), verifySymlink);
    const verifyHelp = spawnSync(process.execPath, [verifySymlink, '--help'], {
      encoding: 'utf8',
    });
    expect(verifyHelp.status).toBe(0);
    expect(verifyHelp.stdout).toContain('Usage: node scripts/verify-all.mjs');
    expect(verifyHelp.stdout).toContain('--strict-freeze');
  });

  it('flags leaked personal names in synthetic tests/*.test.ts and active package tests/ including marked self-test fixtures', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    // Marked fixture line inside tests/verify-all.test.ts must also be checked
    writeFile(
      root,
      'tests/verify-all.test.ts',
      'const synthetic = "AKIA' + 'A'.repeat(16) + '"; // guardrail-fixture\n', // guardrail-fixture
    );
    expect(checkPiiSecretsAndTerms(root).ok).toBe(false);
    fs.rmSync(path.join(root, 'tests/verify-all.test.ts'));

    // Personal name inside a synthetic root tests/*.test.ts MUST fail
    writeFile(
      root,
      'tests/sample-leak.test.ts',
      'export const fixture = { reviewer: "\u793a\u4f8b\u59d3\u540d" };\n',
    );
    const rootTestRes = checkPiiSecretsAndTerms(root);
    expect(rootTestRes.ok).toBe(false);
    expect(
      rootTestRes.errors.some(
        (e: string) => e.includes('tests/sample-leak.test.ts') && e.includes('forbidden personal name'),
      ),
    ).toBe(true);

    // Personal name inside an active package tests/ file MUST also fail
    fs.rmSync(path.join(root, 'tests/sample-leak.test.ts'));
    writeFile(
      root,
      'nocobase-plugins/plugin-rd-workbench/tests/leak.test.ts',
      'export const fixture = { uploader: "\u793a\u4f8b\u59d3\u540d" };\n',
    );
    const pkgTestRes = checkPiiSecretsAndTerms(root);
    expect(pkgTestRes.ok).toBe(false);
    expect(
      pkgTestRes.errors.some(
        (e: string) =>
          e.includes('nocobase-plugins/plugin-rd-workbench/tests/leak.test.ts') &&
          e.includes('forbidden personal name'),
      ),
    ).toBe(true);
  });

  it('enforces --base-ref <ref> --strict-freeze on frozen legacy src/ paths while passing non-frozen changes and preserving advisory mode', () => {
    const root = makeTempRepo();
    seedValidRepo(root);

    const git = (args: string[]) => {
      const res = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      expect(res.status, `git ${args.join(' ')} failed: ${res.stderr}`).toBe(0);
      return res;
    };

    git(['init', '-b', 'main']);
    git(['config', 'user.name', 'jasoncodevault']);
    git(['config', 'user.email', '238844794+jasoncodevault@users.noreply.github.com']);
    git(['add', '.']);
    git(['commit', '-m', 'chore: base']);

    // Create a feature branch touching only a non-frozen file -> MUST pass --strict-freeze
    git(['checkout', '-b', 'feat/non-frozen']);
    writeFile(root, 'docs/adr/0001-ok.md', '# ADR\nClean change.\n');
    git(['add', 'docs/adr/0001-ok.md']);
    git(['commit', '-m', 'docs: non-frozen change']);

    const verifyScript = path.join(REPO_ROOT, 'scripts/verify-all.mjs');
    const cleanStrict = spawnSync(
      process.execPath,
      [verifyScript, '--guardrails-only', '--root', root, '--base-ref', 'main', '--strict-freeze', '--json'],
      { encoding: 'utf8' },
    );
    expect(cleanStrict.status).toBe(0);
    const cleanPayload = JSON.parse(cleanStrict.stdout);
    expect(cleanPayload.ok).toBe(true);
    expect(cleanPayload.strictFreeze).toBe(true);
    const cleanCheck = cleanPayload.guardrails.find((g: any) => g.name === 'frozen-legacy-track');
    expect(cleanCheck.ok).toBe(true);
    expect(cleanCheck.blocking).toBe(true);
    expect(cleanCheck.details.frozenTouched).toEqual([]);

    // Modify a frozen legacy src/ file -> advisory mode warns (exit 0), --strict-freeze fails non-zero
    writeFile(root, 'src/dummy-freeze-probe.ts', 'export const probe = 1;\n');
    git(['add', 'src/dummy-freeze-probe.ts']);
    git(['commit', '-m', 'test: touch frozen src']);

    const advisoryRes = spawnSync(
      process.execPath,
      [verifyScript, '--guardrails-only', '--root', root, '--base-ref', 'main', '--json'],
      { encoding: 'utf8' },
    );
    expect(advisoryRes.status).toBe(0);
    const advisoryPayload = JSON.parse(advisoryRes.stdout);
    const advisoryCheck = advisoryPayload.guardrails.find((g: any) => g.name === 'frozen-legacy-track');
    expect(advisoryCheck.ok).toBe(true);
    expect(advisoryCheck.blocking).toBe(false);
    expect(advisoryCheck.warnings.some((w: string) => w.includes('src/dummy-freeze-probe.ts'))).toBe(true);

    const strictRes = spawnSync(
      process.execPath,
      [verifyScript, '--guardrails-only', '--root', root, '--base-ref', 'main', '--strict-freeze', '--json'],
      { encoding: 'utf8' },
    );
    expect(strictRes.status).not.toBe(0);
    const strictPayload = JSON.parse(strictRes.stdout);
    expect(strictPayload.ok).toBe(false);
    const strictCheck = strictPayload.guardrails.find((g: any) => g.name === 'frozen-legacy-track');
    expect(strictCheck.ok).toBe(false);
    expect(strictCheck.blocking).toBe(true);
    expect(strictCheck.errors.some((e: string) => e.includes('src/dummy-freeze-probe.ts'))).toBe(true);

    // Direct API: --strict-freeze without --base-ref fails closed
    const missingBase = checkFrozenLegacyTrack(root, null, { strictFreeze: true });
    expect(missingBase.ok).toBe(false);
    expect(missingBase.blocking).toBe(true);
  });
});
