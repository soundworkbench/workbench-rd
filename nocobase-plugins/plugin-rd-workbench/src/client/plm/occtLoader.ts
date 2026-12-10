/**
 * Zero-CDN lazy loader for self-hosted `occt-import-js` WebAssembly CAD kernel.
 *
 * - Default asset base URL: `/static/plugins/@soundworkbench/plugin-rd-workbench/dist/client/assets/`
 * - Configurable override for local tests / dev via `assetBaseUrl` param or
 *   `window.__SWB_PLM_3D_ASSET_BASE__`.
 * - Evaluates `occt-import-js.js` inside an isolated Function scope with `define = undefined`
 *   so Emscripten's UMD footer NEVER collides with NocoBase's RequireJS / AMD loader.
 * - Loaded strictly on-demand ONLY when the user opens a STEP / IGES / BREP 3D file.
 */

export interface OcctMeshData {
  name?: string;
  color?: [number, number, number];
  attributes: {
    position: { array: number[] | Float32Array };
    normal?: { array: number[] | Float32Array };
  };
  index?: { array: number[] | Uint32Array };
}

export interface OcctTreeNode {
  name?: string;
  meshes?: number[];
  children?: OcctTreeNode[];
}

export interface OcctImportResult {
  success: boolean;
  root?: OcctTreeNode;
  meshes: OcctMeshData[];
}

export interface OcctModule {
  ReadStepFile(buffer: Uint8Array, params?: Record<string, unknown> | null): OcctImportResult;
  ReadIgesFile(buffer: Uint8Array, params?: Record<string, unknown> | null): OcctImportResult;
  ReadBrepFile(buffer: Uint8Array, params?: Record<string, unknown> | null): OcctImportResult;
}

const DEFAULT_OCCT_ASSET_BASE =
  '/static/plugins/@soundworkbench/plugin-rd-workbench/dist/client/assets/';

const moduleCache = new Map<string, Promise<OcctModule>>();

export function resolveOcctAssetBase(overrideBase?: string): string {
  const fromWindow =
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).__SWB_PLM_3D_ASSET_BASE__ ===
      'string'
      ? String((window as unknown as Record<string, unknown>).__SWB_PLM_3D_ASSET_BASE__)
      : '';
  const raw = (overrideBase || fromWindow || DEFAULT_OCCT_ASSET_BASE).trim();
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function loadOcctEngine(overrideBase?: string): Promise<OcctModule> {
  const baseUrl = resolveOcctAssetBase(overrideBase);
  const cached = moduleCache.get(baseUrl);
  if (cached) return cached;

  const promise = (async () => {
    const jsUrl = `${baseUrl}occt-import-js.js`;
    const res = await fetch(jsUrl, { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`3D 几何内核脚本加载失败 (${res.status})：${jsUrl}`);
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const scriptText = await res.text();
    const headTrimmed = scriptText.trimStart().slice(0, 32).toLowerCase();
    if (
      contentType.includes('text/html') ||
      headTrimmed.startsWith('<!doctype') ||
      headTrimmed.startsWith('<html')
    ) {
      throw new Error(
        `3D 几何内核静态资源路径不可达（返回了 HTML 回退页而非 JS 脚本）：${jsUrl}`,
      );
    }

    // Evaluate inside isolated closure so Emscripten UMD does not call global AMD define()
    const mod: { exports: unknown } = { exports: {} };
    const factoryLoader = new Function(
      'module',
      'exports',
      'define',
      `${scriptText}\nreturn module.exports || (typeof occtimportjs !== "undefined" ? occtimportjs : null);`,
    );
    const occtFactory = factoryLoader(mod, mod.exports, undefined) as
      | ((opts?: { locateFile?: (file: string) => string }) => Promise<OcctModule>)
      | null;

    if (typeof occtFactory !== 'function') {
      throw new Error('3D 几何内核初始化失败：未导出 occtimportjs 工厂函数');
    }

    const occtInstance = await occtFactory({
      locateFile: (file: string) => `${baseUrl}${file}`,
    });
    return occtInstance;
  })();

  promise.catch(() => {
    moduleCache.delete(baseUrl);
  });

  moduleCache.set(baseUrl, promise);
  return promise;
}
