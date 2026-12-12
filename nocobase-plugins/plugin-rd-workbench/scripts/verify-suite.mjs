import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Keep deletion of an integration or regression suite visible in code review.
const required = [
  'client-access-control.test.tsx',
  'client-amd.test.ts',
  'client-behavior.test.tsx',
  'client-bom-rollup.test.tsx',
  'client-bom-substitute.test.tsx',
  'client-capacity-baseline.test.tsx',
  'client-cbb-trl-score.test.tsx',
  'client-collab-ops.test.tsx',
  'client-commercial-loop.test.tsx',
  'client-defect-feishu.test.tsx',
  'client-dfmea-lab.test.tsx',
  'client-doc-rma-pilot.test.tsx',
  'client-draft-ebom.test.tsx',
  'client-drawing-diff.test.tsx',
  'client-drawing-pkg.test.tsx',
  'client-ecn-impact.test.tsx',
  'client-firmware-bom.test.tsx',
  'client-gtm.test.tsx',
  'client-insight-actions.test.tsx',
  'client-intel-intake.test.tsx',
  'client-ipd-engine.test.tsx',
  'client-ipd-ops.test.tsx',
  'client-parametric-lib.test.tsx',
  'client-part-master.test.tsx',
  'client-part-selector.test.tsx',
  'client-power-ux.test.tsx',
  'client-wave2-ops.test.tsx',
  'client-workbox.test.tsx',
  'flow-compact.test.ts',
  'server-access-control.test.ts',
  'server-baseline-diff.test.ts',
  'server-bom-rollup.test.ts',
  'server-bom-substitute.test.ts',
  'server-capacity-baseline.test.ts',
  'server-cbb-trl-score.test.ts',
  'server-collab-ops.test.ts',
  'server-commercial-loop.test.ts',
  'server-defect-feishu.test.ts',
  'server-dfmea.test.ts',
  'server-doc-rma-pilot.test.ts',
  'server-draft-ebom.test.ts',
  'server-drawing-diff.test.ts',
  'server-drawing-pkg.test.ts',
  'server-ecn-impact.test.ts',
  'server-ecn-mass-replace.test.ts',
  'server-firmware-bom.test.ts',
  'server-gtm-launch.test.ts',
  'server-gtm-sales-orders.test.ts',
  'server-insight-actions-security.test.ts',
  'server-insight-actions-upstream.test.ts',
  'server-insight-actions.test.ts',
  'server-intel-intake.test.ts',
  'server-ipd-engine-feishu.test.ts',
  'server-ipd-engine-tr-gate.test.ts',
  'server-ipd-engine.test.ts',
  'server-ipd-ops.test.ts',
  'server-lab-metrics.test.ts',
  'server-live-data-contracts.test.ts',
  'server-p2p3.test.ts',
  'server-parametric-lib-service.test.ts',
  'server-parametric-lib.test.ts',
  'server-part-master.test.ts',
  'server-part-selector-actions.test.ts',
  'server-part-selector-providers.test.ts',
  'server-part-selector-temperature.test.ts',
  'server-part-selector-workflow.test.ts',
  'server-plm-bom-overview.test.ts',
  'server-plugin.test.ts',
  'server-power-ux.test.ts',
  'server-sap-plm.test.ts',
  'server-shell-search.test.ts',
  'server-state-machines.test.ts',
  'server-vault-pagination-auth.test.ts',
  'server-wave2-ops.test.ts',
  'server-workbox.test.ts',
  'si-units.test.ts',
];
for (const file of required) {
  if (!existsSync(new URL('../tests/' + file, import.meta.url))) {
    throw new Error('Missing regression suite ' + file);
  }
}

// Test a freshly packed, non-published distribution. Check both loaders
// against the build so a stale archive cannot stand in for current code.
const out = mkdtempSync(join(tmpdir(), 'workbench-pack-'));
try {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const [packed] = JSON.parse(execFileSync('npm', [
    'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', out,
  ], { encoding: 'utf8' }));
  if (packed.name !== pkg.name || packed.version !== pkg.version) throw new Error('Package identity mismatch');
  const archive = join(out, packed.filename);
  if (packed.files.some(({path}) => /(?:[.]wasm$|[.]node$|occt-import-js[.]js$)/i.test(path))) {
    throw new Error('Native assets or loader must not be distributed');
  }
  execFileSync('python3', ['../../scripts/public-check.py', archive, 'module-build']);
  for (const file of ['LICENSE', 'dist/THIRD_PARTY_NOTICES.md', 'server.js', 'client.js', 'dist/server/index.js', 'dist/client/index.js']) {
    const bytes = execFileSync('tar', ['-xOf', archive, 'package/' + file], { maxBuffer: 32 * 1024 * 1024 });
    if (bytes.length === 0 || !bytes.equals(readFileSync(file))) throw new Error('Package mismatch ' + file);
    if (/project[.]feishu[.]cn\/[a-z0-9]+\//i.test(bytes.toString())) throw new Error('Tenant-specific link');
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
