import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '../..');
const DIST_DIR = path.join(PLUGIN_ROOT, 'dist');
const DIST_SERVER_DIR = path.join(DIST_DIR, 'server');
const DIST_SERVER_DATA_DIR = path.join(DIST_SERVER_DIR, 'data');
const DIST_CLIENT_DIR = path.join(DIST_DIR, 'client');
const DIST_CLIENT_ASSETS_DIR = path.join(DIST_CLIENT_DIR, 'assets');

const PLUGIN_NAME = '@soundworkbench/plugin-rd-workbench';
const SCOPE_CLASS = '.cry-rd-root';

// ==================== CSS Scoper (strict .cry-rd-root isolation) ====================

function scopeSingleSelector(sel) {
  const trimmed = sel.trim();
  if (!trimmed) return trimmed;
  if (trimmed === ':root' || trimmed === 'html' || trimmed === 'body' || trimmed === '#root') {
    return SCOPE_CLASS;
  }
  if (trimmed === '*') {
    return `${SCOPE_CLASS}, ${SCOPE_CLASS} *`;
  }
  if (trimmed === '*::before' || trimmed === '*::after') {
    return `${SCOPE_CLASS} ${trimmed}`;
  }
  if (trimmed.startsWith(SCOPE_CLASS)) {
    return trimmed;
  }
  if (/^(html|body|:root|#root)\b/.test(trimmed)) {
    return trimmed.replace(/^(html|body|:root|#root)\b/, SCOPE_CLASS);
  }
  return `${SCOPE_CLASS} ${trimmed}`;
}

function scopeCssBlock(css) {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Preserve comments
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }

    // Preserve whitespace
    if (/\s/.test(css[i])) {
      out += css[i++];
      continue;
    }

    // At-rules (@media, @supports, @keyframes, @layer, etc.)
    if (css[i] === '@') {
      const start = i;
      while (i < len && css[i] !== '{' && css[i] !== ';') i++;
      if (i < len && css[i] === ';') {
        const stmt = css.slice(start, i + 1);
        if (!stmt.trimStart().startsWith('@import')) {
          out += stmt;
        }
        i++;
        continue;
      }
      const header = css.slice(start, i);
      const bodyStart = i + 1;
      let depth = 1;
      i = bodyStart;
      while (i < len && depth > 0) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}') depth--;
        i++;
      }
      const body = css.slice(bodyStart, i - 1);
      const headerLower = header.trim().toLowerCase();
      if (headerLower.startsWith('@keyframes') || headerLower.startsWith('@-webkit-keyframes') || headerLower.startsWith('@font-face')) {
        out += `${header}{${body}}`;
      } else {
        out += `${header}{${scopeCssBlock(body)}}`;
      }
      continue;
    }

    // Normal rule: selector { declarations }
    const selStart = i;
    while (i < len && css[i] !== '{') i++;
    if (i >= len) break;
    const rawSelector = css.slice(selStart, i);
    const declStart = i + 1;
    let depth = 1;
    i = declStart;
    while (i < len && depth > 0) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
      i++;
    }
    const decls = css.slice(declStart, i - 1);

    // Split top-level comma-separated selectors (respecting parentheses like :not(...))
    const parts = [];
    let buf = '';
    let paren = 0;
    for (let j = 0; j < rawSelector.length; j++) {
      const ch = rawSelector[j];
      if (ch === '(') paren++;
      else if (ch === ')') paren = Math.max(0, paren - 1);
      if (ch === ',' && paren === 0) {
        parts.push(buf);
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) parts.push(buf);

    const scopedSel = parts.map(scopeSingleSelector).join(', ');
    out += `${scopedSel}{${decls}}`;
  }

  return out;
}

function generateScopedCssModule() {
  const generatedPath = path.join(PLUGIN_ROOT, 'src/client/styles/scopedCss.generated.ts');
  const indexCssPath = path.join(REPO_ROOT, 'src/client/styles/index.css');
  const plmCssPath = path.join(REPO_ROOT, 'src/client/plm/plm.css');

  if (!existsSync(indexCssPath) || !existsSync(plmCssPath)) {
    if (existsSync(generatedPath)) {
      console.log('[build] Using bundled src/client/styles/scopedCss.generated.ts (standalone open-core mode)');
      return;
    }
    throw new Error('Missing both CSS source files and bundled scopedCss.generated.ts');
  }

  const indexCss = readFileSync(indexCssPath, 'utf8');
  const plmCss = readFileSync(plmCssPath, 'utf8');
  const tokensCss = '';

  const pluginExtraCss = `
.cry-rd-root {
  margin: 0;
  padding: 0;
  background: var(--cs-bg, #f9f9f9);
  color: var(--cs-text, #334155);
  font-family: 'PingFang SC', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  font-size: 13.5px;
  line-height: 1.5;
  font-optical-sizing: auto;
  -webkit-font-smoothing: antialiased;
  min-height: 100%;
  width: 100%;
  box-sizing: border-box;
}
.cry-rd-root.cry-rd-embedded .cs-app {
  min-height: 680px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--cs-border-subtle);
}
.cry-rd-root.cry-rd-block .cry-rd-block-shell {
  grid-template-columns: minmax(0, 1fr);
  min-height: 460px;
}
.cry-rd-root .ops-sidebar {
  display: flex;
  flex-direction: column;
}
.cry-rd-root .ops-nav {
  flex: 1 1 auto;
}
.cry-rd-root .ops-sidebar-foot {
  margin-top: auto;
  padding: 10px 8px 12px;
  border-top: 1px solid var(--cs-divider);
}
.cry-rd-root .ops-nb-admin-link {
  text-decoration: none;
  color: var(--cs-muted);
  font-size: 12.5px;
}
.cry-rd-root .ops-nb-admin-link:hover {
  color: var(--cs-brand);
  background: var(--cs-hover);
}
.cry-rd-root .cs-app[data-collapsed='true'] .ops-nb-admin-link span {
  display: none;
}
`;

  const combinedRaw = [tokensCss, indexCss, plmCss, pluginExtraCss].join('\n');
  const scopedCss = scopeCssBlock(combinedRaw);
  writeFileSync(
    generatedPath,
    `// Auto-generated by scripts/build.mjs — DO NOT EDIT BY HAND\nexport const SCOPED_WORKBENCH_CSS = ${JSON.stringify(scopedCss)};\n`,
    'utf8',
  );
  console.log(`[build] Generated scoped CSS (${(scopedCss.length / 1024).toFixed(1)} KB)`);
}

// ==================== Server CJS Build ====================

async function buildServer() {
  mkdirSync(DIST_SERVER_DATA_DIR, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/server/index.ts')],
    outfile: path.join(DIST_SERVER_DIR, 'index.js'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: false,
    minify: false,
    external: [
      '@nocobase/*',
      'pg',
      'pg-native',
      'node:*',
    ],
  });

  // Copy bundled seed data JSONs from src/server/data/ into dist/server/data/
  for (const dataFile of ['dev-meegle-snapshot.json', 'dev-planning.json', 'dev-plm.json']) {
    copyFileSync(
      path.join(PLUGIN_ROOT, 'src/server/data', dataFile),
      path.join(DIST_SERVER_DATA_DIR, dataFile),
    );
  }
  // Copy real multi-part ISO-10303-21 STEP samples into dist/server/data/
  const sampleStepFiles = [
    'sample-demo-x1.step',
    'sample-demo-daq.step',
    'sample-demo-a1.step',
  ];
  for (const stepFile of sampleStepFiles) {
    copyFileSync(
      path.join(PLUGIN_ROOT, 'src/server/data', stepFile),
      path.join(DIST_SERVER_DATA_DIR, stepFile),
    );
  }
  console.log(
    `[build] Built dist/server/index.js (CJS) + copied dist/server/data/*.json & ${sampleStepFiles.join(', ')}`,
  );
}

// ==================== Client UMD + Named AMD Build ====================

async function buildClient() {
  mkdirSync(DIST_CLIENT_DIR, { recursive: true });
  mkdirSync(DIST_CLIENT_ASSETS_DIR, { recursive: true });

  // Self-host occt-import-js JS + WASM (zero external CDN requests, lazy-loaded on 3D file open)
  const occtDistDir = path.join(PLUGIN_ROOT, 'node_modules/occt-import-js/dist');
  for (const assetFile of ['occt-import-js.js', 'occt-import-js.wasm']) {
    copyFileSync(
      path.join(occtDistDir, assetFile),
      path.join(DIST_CLIENT_ASSETS_DIR, assetFile),
    );
  }
  console.log('[build] Copied self-hosted occt-import-js.js + .wasm into dist/client/assets/');

  const externalList = [
    'react',
    'react-dom',
    'antd',
    '@nocobase/client',
    'dayjs',
    'ahooks',
    'react-i18next',
  ];

  const result = await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/client/index.tsx')],
    bundle: true,
    write: false,
    platform: 'browser',
    target: 'es2020',
    format: 'cjs',
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    external: externalList,
    minify: true,
  });

  const cjsCode = result.outputFiles[0].text;

  // Verify no accidental react/jsx-runtime or unmapped external require()
  const reqMatches = Array.from(cjsCode.matchAll(/require\((["'])([^"']+)\1\)/g)).map((m) => m[2]);
  const uniqueReqs = Array.from(new Set(reqMatches));
  const canonicalAmdDeps = ['react', 'react-dom', 'antd', '@nocobase/client'];
  for (const reqId of uniqueReqs) {
    if (!canonicalAmdDeps.includes(reqId)) {
      if (externalList.includes(reqId)) {
        canonicalAmdDeps.push(reqId);
      } else {
        throw new Error(`[build] Unexpected unbundled require("${reqId}") in client bundle!`);
      }
    }
  }

  const argNames = canonicalAmdDeps.map(
    (dep, idx) => `__ext_${idx}_${dep.replace(/[^a-zA-Z0-9]/g, '_')}`,
  );
  const cjsReqArgs = canonicalAmdDeps.map((dep) => `require(${JSON.stringify(dep)})`).join(', ');
  const globalMap = {
    react: 'root.React',
    'react-dom': 'root.ReactDOM',
    antd: 'root.antd',
    '@nocobase/client': 'root.NocoBaseClient',
    dayjs: 'root.dayjs',
    ahooks: 'root.ahooks',
    'react-i18next': 'root.ReactI18next',
  };
  const globalArgs = canonicalAmdDeps.map((dep) => globalMap[dep] || `root[${JSON.stringify(dep)}]`).join(', ');
  const externalsInit = canonicalAmdDeps
    .map((dep, idx) => `${JSON.stringify(dep)}:${argNames[idx]}`)
    .join(',');

  const umdWrapped = `(function(root,factory){if(typeof define==="function"&&define.amd){define(${JSON.stringify(PLUGIN_NAME)},${JSON.stringify(canonicalAmdDeps)},factory);}else if(typeof module==="object"&&module.exports){module.exports=factory(${cjsReqArgs});}else{root[${JSON.stringify(PLUGIN_NAME)}]=factory(${globalArgs});}})(typeof self!=="undefined"?self:this,function(${argNames.join(',')}){var __nbExt={${externalsInit}};function require(id){if(Object.prototype.hasOwnProperty.call(__nbExt,id))return __nbExt[id];throw new Error("External dependency not provided: "+id);}var exports={};var module={exports:exports};${cjsCode}\nreturn module.exports;});\n`;

  writeFileSync(path.join(DIST_CLIENT_DIR, 'index.js'), umdWrapped, 'utf8');
  console.log(
    `[build] Built dist/client/index.js (UMD + named AMD "${PLUGIN_NAME}", externals: [${canonicalAmdDeps.join(', ')}], ${(umdWrapped.length / 1024).toFixed(1)} KB)`,
  );
}

// ==================== externalVersion.js ====================

function writeExternalVersion() {
  mkdirSync(DIST_DIR, { recursive: true });
  writeFileSync(
    path.join(DIST_DIR, 'externalVersion.js'),
    `module.exports = {\n  react: '18.2.0',\n  'react-dom': '18.2.0',\n  antd: '5.24.2',\n  '@nocobase/client': '2.2.57',\n};\n`,
    'utf8',
  );
  console.log('[build] Wrote dist/externalVersion.js');
}

async function main() {
  generateScopedCssModule();
  await buildServer();
  await buildClient();
  writeExternalVersion();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
