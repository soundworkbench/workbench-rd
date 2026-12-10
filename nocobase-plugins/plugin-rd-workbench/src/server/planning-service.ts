import type {
  PlanningApplicationGroup,
  PlanningBundleData,
  PlanningBundleResponse,
  PlanningFamily,
  PlanningIndustryGroup,
  PlanningLine,
  PlanningLinks,
  PlanningPlatform,
  PlanningProduct,
  PlanningSeries,
  PlanningSourceStatus,
  PlanningTechDomain,
  PlanningTechItem,
  PlanningTechPlatform,
} from '../shared/types';
import { loadBundledJson } from './seed';

export const PLANNING_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const PLANNING_REFRESH_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MCP_TIMEOUT_MS = 10_000;

export const ARCHITECTURE_VIEWS = [
  'electroacoustic',
  'imaging',
  'noise',
  'daq',
  'sensor',
] as const;

export const CATALOG_LINES = ['L1', 'L2', 'L3', 'L4', 'L5'] as const;

const LINE_META: Record<string, { name: string; short: string }> = {
  L1: { name: '电声产品线', short: '电声' },
  L2: { name: '声像产品线', short: '声像' },
  L3: { name: '噪声产品线', short: '噪声' },
  L4: { name: '数采产品线', short: '数采' },
  L5: { name: '传感产品线', short: '传感' },
};

export const TECH_DOMAIN_CONFIG: Record<
  'TD-ACOUSTICS' | 'TD-ALGORITHM' | 'TD-CHIP' | 'TD-OTHER',
  { name: string; ids: string[]; keywords: string[] }
> = {
  'TD-ACOUSTICS': {
    name: '声学',
    ids: ['P-SIM', 'P-EA', 'P-MIC', 'P-ARRAY', 'P-CALIB', 'P-ANECHOIC', 'P-VIB'],
    keywords: ['声学', '电声', '麦克风', '传声器', '声阵', '阵列', '消声', '校准', '声压', '声级', '超声', '振动'],
  },
  'TD-ALGORITHM': {
    name: '算法',
    ids: ['P-BF', 'P-AI', 'P-DSP', 'P-NVH', 'P-LEAK', 'P-PD', 'P-ANOMALY'],
    keywords: ['算法', 'AI', '波束', '成像', '降噪', '异响', '局放', '泄漏', '信号处理', 'DSP', '识别', '诊断', '模型'],
  },
  'TD-CHIP': {
    name: '芯片',
    ids: ['P-ASIC', 'P-FPGA', 'P-ADC', 'P-MEMS', 'P-SOC'],
    keywords: ['芯片', 'FPGA', 'ASIC', 'ADC', 'DAC', 'MEMS', 'SoC', 'MCU', '前置放大', '模拟前端', '电路'],
  },
  'TD-OTHER': {
    name: '其他',
    ids: [],
    keywords: [],
  },
};

export function classifyTechDomain(
  techId: string,
  techName: string,
): 'TD-ACOUSTICS' | 'TD-ALGORITHM' | 'TD-CHIP' | 'TD-OTHER' {
  const upperId = techId.toUpperCase();
  for (const domainId of ['TD-ACOUSTICS', 'TD-ALGORITHM', 'TD-CHIP'] as const) {
    const cfg = TECH_DOMAIN_CONFIG[domainId];
    if (cfg.ids.some((id) => id.toUpperCase() === upperId)) {
      return domainId;
    }
  }
  for (const domainId of ['TD-ACOUSTICS', 'TD-ALGORITHM', 'TD-CHIP'] as const) {
    const cfg = TECH_DOMAIN_CONFIG[domainId];
    if (cfg.keywords.some((kw) => techName.includes(kw))) {
      return domainId;
    }
  }
  return 'TD-OTHER';
}

export function parseMcpResponseBody(contentType: string, rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('MCP_EMPTY_RESPONSE');
  }

  const isSse =
    contentType.toLowerCase().includes('text/event-stream') ||
    trimmed.startsWith('event:') ||
    trimmed.startsWith('data:');

  if (!isSse) {
    return JSON.parse(trimmed) as unknown;
  }

  const events = trimmed.split(/\r?\n\r?\n/);
  let lastParsed: unknown = null;
  for (const block of events) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    if (dataLines.length === 0) continue;
    const joined = dataLines.join('\n');
    if (joined === '[DONE]') continue;
    try {
      const parsed = JSON.parse(joined) as Record<string, unknown>;
      lastParsed = parsed;
      if ('result' in parsed || 'error' in parsed) {
        return parsed;
      }
    } catch {
      // Ignore non-JSON SSE control frames
    }
  }

  if (lastParsed !== null) {
    return lastParsed;
  }
  throw new Error('MCP_SSE_PARSE_FAILED');
}

function unwrapMcpToolResult(rpcPayload: unknown): Record<string, unknown> {
  if (!rpcPayload || typeof rpcPayload !== 'object') {
    throw new Error('MCP_INVALID_RPC_PAYLOAD');
  }
  const obj = rpcPayload as Record<string, unknown>;
  if (obj.error) {
    const errMsg =
      typeof (obj.error as { message?: unknown }).message === 'string'
        ? (obj.error as { message: string }).message
        : 'MCP tool error';
    throw new Error(`MCP_RPC_ERROR: ${errMsg}`);
  }
  const result = obj.result as Record<string, unknown> | undefined;
  if (!result || typeof result !== 'object') {
    throw new Error('MCP_MISSING_RESULT');
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(result.content)) {
    for (const item of result.content) {
      if (item && typeof item === 'object') {
        const part = item as Record<string, unknown>;
        if (part.type === 'text' && typeof part.text === 'string') {
          try {
            const parsed = JSON.parse(part.text) as unknown;
            if (parsed && typeof parsed === 'object') {
              return parsed as Record<string, unknown>;
            }
          } catch {
            // continue
          }
        }
      }
    }
  }
  return result;
}

export async function callPlanningMcpTool(
  endpointUrl: string,
  token: string,
  toolName: string,
  args: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);
  try {
    const res = await fetchImpl(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `${toolName}-${Date.now()}`,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args,
        },
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`MCP_HTTP_${res.status}`);
    }
    const contentType = res.headers.get('content-type') ?? 'application/json';
    const rpcPayload = parseMcpResponseBody(contentType, text);
    return unwrapMcpToolResult(rpcPayload);
  } finally {
    clearTimeout(timer);
  }
}

function addLink(map: Record<string, string[]>, key: string, value: string): void {
  if (!key || !value) return;
  const arr = (map[key] = map[key] ?? []);
  if (!arr.includes(value)) arr.push(value);
}

function asArray<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

export function buildPlanningBundleFromMcp(
  archResults: Array<{ view: string; payload: Record<string, unknown> }>,
  catalogResults: Array<{ line: string; payload: Record<string, unknown> }>,
  baseFallback?: PlanningBundleData,
): { bundle: PlanningBundleData; revisions: Record<string, number> } {
  const revisions: Record<string, number> = {};
  const indGroups = new Map<string, PlanningIndustryGroup>();
  const appGroups = new Map<string, PlanningApplicationGroup>();
  const linesMap = new Map<string, PlanningLine>();
  const platformsMap = new Map<string, PlanningPlatform>();
  const techPlatformsMap = new Map<string, PlanningTechPlatform>();
  const techItemsMap = new Map<string, PlanningTechItem>();
  const seriesMap = new Map<string, PlanningSeries>();
  const productsMap = new Map<string, PlanningProduct>();
  const cbbsMap = new Map<string, { id: string; name: string; note?: string }>();
  const links: PlanningLinks = {
    famInd: {},
    famApp: {},
    famPlat: {},
    platTp: {},
    tpTech: {},
  };

  for (const code of CATALOG_LINES) {
    const meta = LINE_META[code]!;
    linesMap.set(code, {
      code,
      name: meta.name,
      short: meta.short,
      desc: '',
      families: [],
    });
  }

  for (const { line, payload } of catalogResults) {
    if (typeof payload.revision === 'number') {
      revisions[line] = payload.revision;
    }
    const lineObj = linesMap.get(line) ?? {
      code: line,
      name: asStr(payload.lineName ?? payload.name, line),
      short: LINE_META[line]?.short ?? line,
      desc: '',
      families: [],
    };
    const desc = asStr(payload.description ?? payload.desc);
    if (desc) lineObj.desc = desc;
    const lineName = asStr(payload.lineName ?? payload.name);
    if (lineName) lineObj.name = lineName;

    const famSeen = new Map<string, PlanningFamily>(lineObj.families.map((f) => [f.code, f]));
    for (const rawFam of asArray(payload.families)) {
      const code = asStr(rawFam.code ?? rawFam.id);
      const name = asStr(rawFam.name, code);
      if (!code) continue;
      if (!famSeen.has(code)) {
        const fam: PlanningFamily = {
          code,
          name,
          st: asStr(rawFam.status ?? rawFam.st, '现售'),
          note: asStr(rawFam.note ?? rawFam.description),
        };
        famSeen.set(code, fam);
        lineObj.families.push(fam);
      }
    }
    linesMap.set(line, lineObj);

    for (const rawSer of asArray(payload.series)) {
      const id = asStr(rawSer.id ?? rawSer.code);
      if (!id || seriesMap.has(id)) continue;
      seriesMap.set(id, {
        id,
        name: asStr(rawSer.name, id),
        fc: asStr(rawSer.familyCode ?? rawSer.fc ?? rawSer.family_id),
        ln: asStr(rawSer.lineCode ?? rawSer.ln, line),
        res: Boolean(rawSer.inResearch ?? rawSer.res ?? rawSer.status === '在研'),
      });
    }

    for (const rawProd of asArray(payload.products)) {
      const id = asStr(rawProd.id ?? rawProd.code);
      if (!id || productsMap.has(id)) continue;
      productsMap.set(id, {
        id,
        c: asStr(rawProd.code ?? rawProd.c ?? rawProd.model),
        n: asStr(rawProd.name ?? rawProd.n, id),
        fc: asStr(rawProd.familyCode ?? rawProd.fc ?? rawProd.family_id),
        sr: asStr(rawProd.seriesId ?? rawProd.sr ?? rawProd.series_id),
        st: asStr(rawProd.status ?? rawProd.st, '现售'),
        ns: asStr(rawProd.noteStatus ?? rawProd.ns),
        s: asStr(rawProd.source ?? rawProd.s, '规划中心'),
        u: asStr(rawProd.url ?? rawProd.u),
        tags: Array.isArray(rawProd.tags) ? rawProd.tags.map(String) : undefined,
        maturity: asStr(rawProd.maturity) || undefined,
      });
    }
  }

  for (const { view, payload } of archResults) {
    if (typeof payload.revision === 'number') {
      revisions[`arch:${view}`] = payload.revision;
    }

    const flatNodes = asArray(payload.nodes);
    const allPlatforms = [
      ...asArray(payload.platforms),
      ...asArray(payload.platform),
      ...flatNodes.filter((n) => ['platform', 'product_platform', 'v_platform'].includes(asStr(n.type ?? n.kind))),
    ];
    const allTechPlatforms = [
      ...asArray(payload.techPlatforms),
      ...asArray(payload.tech_platform),
      ...asArray(payload.tech_platforms),
      ...flatNodes.filter((n) => ['tech_platform', 'tp'].includes(asStr(n.type ?? n.kind))),
    ];
    const allCoreTechs = [
      ...asArray(payload.coreTechs),
      ...asArray(payload.core_tech),
      ...asArray(payload.core_techs),
      ...asArray(payload.technologies),
      ...flatNodes.filter((n) => ['core_tech', 'tech', 'technology'].includes(asStr(n.type ?? n.kind))),
    ];
    const allCbbs = [
      ...asArray(payload.cbbs),
      ...asArray(payload.cbb),
      ...flatNodes.filter((n) => asStr(n.type ?? n.kind) === 'cbb'),
    ];
    const allInds = [
      ...asArray(payload.industries),
      ...flatNodes.filter((n) => asStr(n.type ?? n.kind) === 'industry'),
    ];
    const allApps = [
      ...asArray(payload.applications),
      ...flatNodes.filter((n) => asStr(n.type ?? n.kind) === 'application'),
    ];

    for (const rawInd of allInds) {
      if (Array.isArray(rawInd.nodes)) {
        const gid = asStr(rawInd.id, asStr(rawInd.name));
        if (!gid) continue;
        const grp = indGroups.get(gid) ?? { id: gid, name: asStr(rawInd.name, gid), nodes: [] };
        for (const child of asArray(rawInd.nodes)) {
          const cid = asStr(child.id);
          if (cid && !grp.nodes.some((x) => x.id === cid)) {
            grp.nodes.push({ id: cid, name: asStr(child.name, cid) });
          }
        }
        indGroups.set(gid, grp);
      } else {
        const id = asStr(rawInd.id);
        if (!id) continue;
        const gid = asStr(rawInd.groupId ?? rawInd.category, 'CI-other');
        const gname = asStr(rawInd.groupName ?? rawInd.categoryName, '行业领域');
        const grp = indGroups.get(gid) ?? { id: gid, name: gname, nodes: [] };
        if (!grp.nodes.some((x) => x.id === id)) {
          grp.nodes.push({ id, name: asStr(rawInd.name, id) });
        }
        indGroups.set(gid, grp);
      }
    }

    for (const rawApp of allApps) {
      if (Array.isArray(rawApp.nodes)) {
        const gid = asStr(rawApp.id, asStr(rawApp.name));
        if (!gid) continue;
        const grp = appGroups.get(gid) ?? { id: gid, name: asStr(rawApp.name, gid), nodes: [] };
        for (const child of asArray(rawApp.nodes)) {
          const cid = asStr(child.id);
          if (cid && !grp.nodes.some((x) => x.id === cid)) {
            grp.nodes.push({ id: cid, name: asStr(child.name, cid) });
          }
        }
        appGroups.set(gid, grp);
      } else {
        const id = asStr(rawApp.id);
        if (!id) continue;
        const gid = asStr(rawApp.groupId ?? rawApp.category, 'A-other');
        const gname = asStr(rawApp.groupName ?? rawApp.categoryName, '应用场景');
        const grp = appGroups.get(gid) ?? { id: gid, name: gname, nodes: [] };
        if (!grp.nodes.some((x) => x.id === id)) {
          grp.nodes.push({ id, name: asStr(rawApp.name, id) });
        }
        appGroups.set(gid, grp);
      }
    }

    for (const p of allPlatforms) {
      const id = asStr(p.id ?? p.code);
      if (!id || platformsMap.has(id)) continue;
      platformsMap.set(id, {
        id,
        name: asStr(p.name, id),
        st: asStr(p.status ?? p.st, '现役 V'),
        owner: asStr(p.owner),
        scope: asStr(p.scope),
        note: asStr(p.note ?? p.description),
        assets: Array.isArray(p.assets) ? p.assets.map(String) : [],
      });
    }

    for (const tp of allTechPlatforms) {
      const id = asStr(tp.id ?? tp.code);
      if (!id || techPlatformsMap.has(id)) continue;
      techPlatformsMap.set(id, {
        id,
        name: asStr(tp.name, id),
        scope: asStr(tp.scope ?? tp.description),
      });
    }

    for (const cbb of allCbbs) {
      const id = asStr(cbb.id ?? cbb.code);
      if (!id || cbbsMap.has(id)) continue;
      cbbsMap.set(id, {
        id,
        name: asStr(cbb.name, id),
        note: asStr(cbb.note ?? cbb.description) || undefined,
      });
    }

    for (const t of allCoreTechs) {
      const id = asStr(t.id ?? t.code);
      if (!id) continue;
      const status = asStr(t.status ?? t.st, '待评价');
      const hist = Array.isArray(t.hist) ? t.hist.map(String) : [status];
      if (!techItemsMap.has(id)) {
        techItemsMap.set(id, {
          id,
          name: asStr(t.name, id),
          sourceIds: [id],
          status,
          hist,
          period: asStr(t.period),
          note: asStr(t.note ?? t.description),
          subs: Array.isArray(t.subs) ? t.subs.map(String) : [],
        });
      }
    }

    const rawLinks = payload.links;
    if (rawLinks && !Array.isArray(rawLinks) && typeof rawLinks === 'object') {
      const linkObj = rawLinks as Record<string, unknown>;
      for (const mapKey of ['famInd', 'famApp', 'famPlat', 'platTp', 'tpTech'] as const) {
        const sub = linkObj[mapKey];
        if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
          for (const [k, vals] of Object.entries(sub as Record<string, unknown>)) {
            for (const v of asArray<string>(vals)) {
              addLink(links[mapKey], k, String(v));
            }
          }
        }
      }
    } else if (Array.isArray(rawLinks)) {
      for (const edge of rawLinks as Array<Record<string, unknown>>) {
        const from = asStr(edge.from ?? edge.source);
        const to = asStr(edge.to ?? edge.target);
        const relType = asStr(edge.type ?? edge.relation);
        if (!from || !to) continue;
        if (relType.includes('ind')) addLink(links.famInd, from, to);
        else if (relType.includes('app')) addLink(links.famApp, from, to);
        else if (relType.includes('plat_tp') || (platformsMap.has(from) && techPlatformsMap.has(to))) {
          addLink(links.platTp, from, to);
        } else if (relType.includes('tp_tech') || (techPlatformsMap.has(from) && techItemsMap.has(to))) {
          addLink(links.tpTech, from, to);
        } else if (platformsMap.has(to)) {
          addLink(links.famPlat, from, to);
        }
      }
    }
  }

  const domainBuckets: Record<
    'TD-ACOUSTICS' | 'TD-ALGORITHM' | 'TD-CHIP' | 'TD-OTHER',
    PlanningTechDomain
  > = {
    'TD-ACOUSTICS': { id: 'TD-ACOUSTICS', name: '声学', techs: [] },
    'TD-ALGORITHM': { id: 'TD-ALGORITHM', name: '算法', techs: [] },
    'TD-CHIP': { id: 'TD-CHIP', name: '芯片', techs: [] },
    'TD-OTHER': { id: 'TD-OTHER', name: '其他', techs: [] },
  };
  for (const tech of techItemsMap.values()) {
    const domainId = classifyTechDomain(tech.id, tech.name);
    domainBuckets[domainId].techs.push(tech);
  }

  const techDomains = Object.values(domainBuckets);
  const hasRichLiveArch = platformsMap.size > 0 || techItemsMap.size > 0 || indGroups.size > 0;
  const hasRichLiveCatalog = productsMap.size > 0;

  const bundle: PlanningBundleData = {
    meta: {
      version: 'owner',
      updatedAt: new Date().toISOString(),
      source: 'planning-center-mcp',
    },
    industries:
      indGroups.size > 0 ? Array.from(indGroups.values()) : (baseFallback?.industries ?? []),
    applications:
      appGroups.size > 0 ? Array.from(appGroups.values()) : (baseFallback?.applications ?? []),
    lines: hasRichLiveCatalog
      ? Array.from(linesMap.values())
      : (baseFallback?.lines ?? Array.from(linesMap.values())),
    platforms:
      platformsMap.size > 0 ? Array.from(platformsMap.values()) : (baseFallback?.platforms ?? []),
    techPlatforms:
      techPlatformsMap.size > 0
        ? Array.from(techPlatformsMap.values())
        : (baseFallback?.techPlatforms ?? []),
    techDomains: hasRichLiveArch ? techDomains : (baseFallback?.techDomains ?? techDomains),
    cbbs: Array.from(cbbsMap.values()),
    series: hasRichLiveCatalog ? Array.from(seriesMap.values()) : (baseFallback?.series ?? []),
    products: hasRichLiveCatalog ? Array.from(productsMap.values()) : (baseFallback?.products ?? []),
    links:
      Object.keys(links.famPlat).length > 0 || Object.keys(links.tpTech).length > 0
        ? links
        : (baseFallback?.links ?? links),
  };

  return { bundle, revisions };
}

interface PlanningCacheState {
  bundle: PlanningBundleData;
  revisions: Record<string, number>;
  sourceStatus: PlanningSourceStatus;
  cachedAtMs: number;
  lastForcedRefreshMs: number;
}

let memoryPlanningCache: PlanningCacheState | null = null;
let cachedDevPlanningSeed: PlanningBundleData | null = null;
let inflightPlanningFetch: Promise<PlanningBundleResponse> | null = null;

export function resetPlanningCacheForTests(): void {
  memoryPlanningCache = null;
  inflightPlanningFetch = null;
}

function loadDevPlanningSeed(): PlanningBundleData {
  if (!cachedDevPlanningSeed) {
    cachedDevPlanningSeed = loadBundledJson<PlanningBundleData>('dev-planning.json');
  }
  return structuredClone(cachedDevPlanningSeed);
}

export function resolvePlanningMcpEndpoint(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicitUrl = (env.PLANNING_MCP_URL ?? '').trim();
  if (explicitUrl) return explicitUrl;
  const base = (env.PLANNING_MCP_BASE_URL ?? 'https://plan.example.com')
    .trim()
    .replace(/\/+$/, '');
  return `${base}/api/data/mcp`;
}

export async function getPlanningBundle(
  options: {
    forceRefresh?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  } = {},
): Promise<PlanningBundleResponse> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const forceRefresh = Boolean(options.forceRefresh);
  const token = (env.PLANNING_MCP_TOKEN ?? '').trim();
  const endpointUrl = resolvePlanningMcpEndpoint(env);

  if (!token) {
    const seed = loadDevPlanningSeed();
    return {
      ...seed,
      sourceStatus: 'dev-fallback',
      cachedAt: new Date(nowMs).toISOString(),
      revisions: { L1: 1, L2: 1, L3: 1, L4: 1, L5: 1 },
    };
  }

  if (memoryPlanningCache) {
    const cacheFresh = nowMs - memoryPlanningCache.cachedAtMs < PLANNING_CACHE_TTL_MS;
    const inRefreshCooldown =
      forceRefresh && nowMs - memoryPlanningCache.lastForcedRefreshMs < PLANNING_REFRESH_COOLDOWN_MS;
    if ((!forceRefresh && cacheFresh) || inRefreshCooldown) {
      return {
        ...memoryPlanningCache.bundle,
        sourceStatus: 'cached',
        cachedAt: new Date(memoryPlanningCache.cachedAtMs).toISOString(),
        revisions: memoryPlanningCache.revisions,
      };
    }
  }

  if (inflightPlanningFetch) {
    return inflightPlanningFetch;
  }

  const fetchPromise = (async (): Promise<PlanningBundleResponse> => {
    try {
      const [archResults, catalogResults] = await Promise.all([
        Promise.all(
          ARCHITECTURE_VIEWS.map(async (view) => ({
            view,
            payload: await callPlanningMcpTool(
              endpointUrl,
              token,
              'planning_get_architecture',
              { view, version: 'owner' },
              fetchImpl,
            ),
          })),
        ),
        Promise.all(
          CATALOG_LINES.map(async (line) => ({
            line,
            payload: await callPlanningMcpTool(
              endpointUrl,
              token,
              'planning_get_catalog',
              { line, version: 'owner' },
              fetchImpl,
            ),
          })),
        ),
      ]);

      const seedBase = (() => {
        try {
          return loadDevPlanningSeed();
        } catch {
          return undefined;
        }
      })();
      const { bundle, revisions } = buildPlanningBundleFromMcp(
        archResults,
        catalogResults,
        seedBase,
      );

      const nextCache: PlanningCacheState = {
        bundle,
        revisions,
        sourceStatus: 'live',
        cachedAtMs: nowMs,
        lastForcedRefreshMs: forceRefresh ? nowMs : (memoryPlanningCache?.lastForcedRefreshMs ?? 0),
      };
      memoryPlanningCache = nextCache;

      return {
        ...bundle,
        sourceStatus: 'live',
        cachedAt: new Date(nowMs).toISOString(),
        revisions,
      };
    } catch {
      if (memoryPlanningCache) {
        return {
          ...memoryPlanningCache.bundle,
          sourceStatus: 'degraded',
          cachedAt: new Date(memoryPlanningCache.cachedAtMs).toISOString(),
          revisions: memoryPlanningCache.revisions,
        };
      }
      const seed = loadDevPlanningSeed();
      return {
        ...seed,
        sourceStatus: 'dev-fallback',
        cachedAt: new Date(nowMs).toISOString(),
        revisions: { L1: 1, L2: 1, L3: 1, L4: 1, L5: 1 },
      };
    } finally {
      inflightPlanningFetch = null;
    }
  })();

  inflightPlanningFetch = fetchPromise;
  return fetchPromise;
}
