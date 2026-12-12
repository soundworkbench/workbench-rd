import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
function run(program, ...args) {
  execFileSync(program, args, { cwd, stdio: 'inherit' });
}

run('npm', 'run', 'check:guardrails');
run('npm', 'run', 'test:guardrails');
for (const dir of ['nocobase-plugins/plugin-rd-workbench', 'nocobase-plugins/plugin-auth-oidc',
  'nocobase-scripts', 'cad-tools/cad-agent']) {
  run('npm', '--prefix', dir, 'run', 'typecheck');
  if (dir !== 'nocobase-scripts') run('npm', '--prefix', dir, 'run', 'build');
  run('npm', '--prefix', dir, 'test', '--', '--maxWorkers=2');
}
run('python3', '-m', 'unittest', 'discover', '-s', 'cad-tools/ecad-bridge/tests', '-v');
