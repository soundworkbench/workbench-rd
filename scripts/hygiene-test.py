"""Fail if diagnostics include the synthetic match or a test directory is skipped."""
from pathlib import Path
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    target = root / 'nocobase-plugins' / 'probe' / 'tests' / 'example.test.ts'
    target.parent.mkdir(parents=True)
    for i, value in enumerate(('139' + '0' * 8, 'ou_' + 'k' * 14, 'fixture' + '@' + 'example.invalid')):
        target.write_text(value)
        for command in (['python3', 'scripts/public-check.py', str(target)],
                        ['node', 'scripts/verify-all.mjs', '--guardrails-only', '--root', tmp]):
            run = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            label = (b'phone', b'personal', b'mail')[i]
            if not run.returncode or value.encode() in run.stdout or label not in run.stdout.lower():
                raise SystemExit('Hygiene regression ' + str(i))
print('Test fixture screening and log redaction passed')
