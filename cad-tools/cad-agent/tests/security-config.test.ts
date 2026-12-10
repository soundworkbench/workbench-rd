import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadAgentConfig, WORKSPACE_CONFIG_FILENAME, WORKSPACE_META_DIR } from '../src/config.js';

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '__pycache__' || entry === '.git') {
      continue;
    }
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (st.isFile()) {
      results.push(full);
    }
  }
  return results;
}

describe('Security & Zero-Hardcoded-Credentials Guard', () => {
  it('never loads apiToken from workspace config.json and respects CLI > env > user-local priority', () => {
    const tmpWs = mkdtempSync(path.join(os.tmpdir(), 'soundworkbench-sec-ws-'));
    const tmpUser = mkdtempSync(path.join(os.tmpdir(), 'soundworkbench-sec-user-'));
    try {
      const metaDir = path.join(tmpWs, WORKSPACE_META_DIR);
      const { mkdirSync } = require('node:fs') as typeof import('node:fs');
      mkdirSync(metaDir, { recursive: true });
      // Even if a malicious/accidental token key is placed inside workspace config.json, it MUST be ignored
      writeFileSync(
        path.join(metaDir, WORKSPACE_CONFIG_FILENAME),
        JSON.stringify({
          schema: 'soundworkbench.cad_workspace_config.v1',
          baseUrl: 'https://ws.example.local',
          apiToken: 'SHOULD_NEVER_BE_READ_FROM_WORKSPACE',
          defaultTool: 'UG',
        }),
      );

      const userCfgPath = path.join(tmpUser, 'cad-agent.json');
      writeFileSync(
        userCfgPath,
        JSON.stringify({
          apiToken: 'user-local-secret-placeholder',
        }),
      );

      const cfgFromUser = loadAgentConfig(
        { workspaceDir: tmpWs },
        { PLM_CAD_AGENT_CONFIG: userCfgPath },
      );
      expect(cfgFromUser.apiToken).toBe('user-local-secret-placeholder');
      expect(cfgFromUser.baseUrl).toBe('https://ws.example.local');
      expect(cfgFromUser.defaultTool).toBe('UG');

      const cfgFromEnv = loadAgentConfig(
        { workspaceDir: tmpWs },
        {
          PLM_CAD_AGENT_CONFIG: userCfgPath,
          PLM_API_TOKEN: 'env-token-placeholder',
          PLM_BASE_URL: 'https://env.example.local/',
        },
      );
      expect(cfgFromEnv.apiToken).toBe('env-token-placeholder');
      expect(cfgFromEnv.baseUrl).toBe('https://env.example.local');
    } finally {
      rmSync(tmpWs, { recursive: true, force: true });
      rmSync(tmpUser, { recursive: true, force: true });
    }
  });

  it('contains zero hardcoded real credentials, JWTs, private keys, or DB passwords across cad-tools/', () => {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    const cadToolsRoot = path.resolve(thisDir, '..', '..');
    const files = walkFiles(cadToolsRoot);
    expect(files.length).toBeGreaterThan(10);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'JWT token', regex: /eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
      { name: 'Private Key block', regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
      { name: 'Hardcoded SQL PASSWORD literal', regex: /WITH\s+PASSWORD\s+'[^']+'/i },
      { name: 'Hardcoded ODBC Password', regex: /;\s*PWD=[^;$\s<]+/i },
      { name: 'Hardcoded Bearer secret', regex: /Authorization["']?\s*[:=]\s*["']Bearer\s+[A-Za-z0-9._-]{20,}/ },
    ];

    const violations: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const pat of forbiddenPatterns) {
        if (pat.regex.test(text)) {
          violations.push(`${path.relative(cadToolsRoot, f)}: matched ${pat.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
