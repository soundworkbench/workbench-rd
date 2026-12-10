import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CadBomManifestV1, PlmCadBomImportRowInput } from './types.js';

export interface ParsedCadBomResult {
  sourceFormat: 'json_manifest' | 'solidworks_csv' | 'solidworks_tsv' | 'ug_csv';
  sourceTool: string;
  parentSapCode?: string;
  parentName?: string;
  rows: PlmCadBomImportRowInput[];
  rawItemCount: number;
  warnings: string[];
}

const COLUMN_ALIASES: Record<string, string[]> = {
  sapCode: [
    'sapcode',
    'sap',
    'partnumber',
    'partno',
    'dbpartno',
    'ipn',
    'materialnumber',
    '零件号',
    '料号',
    'sap料号',
    '物料编码',
    '图号',
  ],
  name: [
    'description',
    'partname',
    'dbpartname',
    'name',
    'title',
    '说明',
    '名称',
    '物料名称',
    '零件名称',
  ],
  qty: ['qty', 'quantity', 'count', '数量', '用量'],
  unit: ['unit', 'units', 'baseunit', '单位'],
  material: ['material', '材质', '材料'],
  revision: ['rev', 'revision', '版本'],
  itemNo: ['itemno', 'item', 'callout', '序号', '项目号'],
  level: ['level', 'lvl', '层级'],
  designator: ['designator', 'refdes', 'reference', '位号'],
  note: ['note', 'notes', 'remarks', 'remark', '备注'],
};

function normHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-./()（）[\]:：]+/g, '');
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"' && inQuotes) {
      if (line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = false;
      }
    } else if (ch === '"' && !inQuotes && cur.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function detectDelimiter(lines: string[]): ',' | '\t' | ';' {
  const sample = lines.slice(0, 10);
  const tabCount = sample.reduce((acc, l) => acc + (l.split('\t').length - 1), 0);
  const commaCount = sample.reduce((acc, l) => acc + (l.split(',').length - 1), 0);
  const semiCount = sample.reduce((acc, l) => acc + (l.split(';').length - 1), 0);
  if (tabCount > commaCount && tabCount >= semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  return ',';
}

function buildAliasMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(COLUMN_ALIASES)) {
    for (const a of aliases) {
      map.set(normHeader(a), canonical);
    }
  }
  return map;
}

function aggregateRows(items: PlmCadBomImportRowInput[]): PlmCadBomImportRowInput[] {
  const map = new Map<string, PlmCadBomImportRowInput>();
  for (const item of items) {
    const existing = map.get(item.sapCode);
    if (!existing) {
      map.set(item.sapCode, { ...item });
    } else {
      existing.qty = Math.round((existing.qty + item.qty) * 1e6) / 1e6;
      if (item.designator) {
        const merged = [existing.designator, item.designator].filter(Boolean).join(',');
        existing.designator = merged.slice(0, 120);
      }
      if (!existing.name && item.name) existing.name = item.name;
    }
  }
  return Array.from(map.values());
}

export function parseCadBomJsonText(
  jsonText: string,
  options: { aggregate?: boolean } = {},
): ParsedCadBomResult {
  const parsed = JSON.parse(jsonText) as Partial<CadBomManifestV1>;
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error('JSON BOM 清单格式无效：缺少 items 数组');
  }

  const warnings: string[] = [];
  const rawRows: PlmCadBomImportRowInput[] = [];

  parsed.items.forEach((item, idx) => {
    const sapCode = String(item.sapCode ?? '').trim();
    if (!sapCode) {
      warnings.push(`JSON 清单第 ${idx + 1} 项缺少 sapCode，已跳过`);
      return;
    }
    const qty = Number(item.qty ?? 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      warnings.push(`物料 ${sapCode} 数量无效（${String(item.qty)}），已跳过`);
      return;
    }
    const noteParts = [
      item.material ? `材质:${item.material}` : '',
      item.revision ? `版本:${item.revision}` : '',
      item.note ?? '',
    ].filter(Boolean);
    rawRows.push({
      sapCode,
      name: (item.name ?? sapCode).trim().slice(0, 240),
      qty,
      unit: (item.unit ?? 'EA').trim().slice(0, 24),
      ...(item.designator ? { designator: item.designator.trim().slice(0, 120) } : {}),
      ...(noteParts.length > 0 ? { note: noteParts.join(' | ').slice(0, 300) } : {}),
    });
  });

  const rows = options.aggregate === false ? rawRows : aggregateRows(rawRows);
  return {
    sourceFormat: 'json_manifest',
    sourceTool: parsed.sourceTool || 'SolidWorks',
    parentSapCode: parsed.parentSapCode?.trim() || undefined,
    parentName: parsed.parentName?.trim() || undefined,
    rows,
    rawItemCount: parsed.items.length,
    warnings,
  };
}

export function parseCadBomDelimitedText(
  text: string,
  options: { aggregate?: boolean; toolHint?: string } = {},
): ParsedCadBomResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    throw new Error('CAD BOM 文件为空');
  }

  const delimiter = detectDelimiter(lines);
  const aliasMap = buildAliasMap();

  let headerIdx = -1;
  let colMap: Record<string, number> = {};
  let rawHeaders: string[] = [];

  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const cols = parseDelimitedLine(lines[i]!, delimiter);
    const candidate: Record<string, number> = {};
    cols.forEach((cell, idx) => {
      const canonical = aliasMap.get(normHeader(cell));
      if (canonical && candidate[canonical] === undefined) {
        candidate[canonical] = idx;
      }
    });
    if (candidate.sapCode !== undefined && Object.keys(candidate).length >= 2) {
      headerIdx = i;
      colMap = candidate;
      rawHeaders = cols;
      break;
    }
  }

  if (headerIdx < 0) {
    throw new Error(
      '未能识别 SolidWorks/UG BOM 表头，请确保包含 零件号/PART NUMBER/DB_PART_NO/SAP_Code 与 数量/QTY 列',
    );
  }

  const joinedHeaders = rawHeaders.join(' ').toLowerCase();
  const looksLikeUg =
    (options.toolHint ?? '').toLowerCase() === 'ug' ||
    joinedHeaders.includes('db_part') ||
    joinedHeaders.includes('callout');

  const sourceFormat = looksLikeUg
    ? 'ug_csv'
    : delimiter === '\t'
      ? 'solidworks_tsv'
      : 'solidworks_csv';
  const sourceTool = looksLikeUg ? 'UG' : options.toolHint || 'SolidWorks';

  const warnings: string[] = [];
  const rawRows: PlmCadBomImportRowInput[] = [];

  const getCell = (cols: string[], key: string): string => {
    const idx = colMap[key];
    if (idx === undefined || idx >= cols.length) return '';
    return cols[idx]?.trim() ?? '';
  };

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseDelimitedLine(lines[i]!, delimiter);
    const sapCode = getCell(cols, 'sapCode');
    if (!sapCode) {
      warnings.push(`第 ${i + 1} 行缺少 SAP 料号/零件号，已跳过`);
      continue;
    }

    const qtyRaw = getCell(cols, 'qty');
    const qtyNum = qtyRaw ? Number.parseFloat(qtyRaw) : 1;
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      warnings.push(`第 ${i + 1} 行物料 ${sapCode} 数量非法（${qtyRaw}），已跳过`);
      continue;
    }

    const name = getCell(cols, 'name') || sapCode;
    const unit = getCell(cols, 'unit') || 'EA';
    const designator = getCell(cols, 'designator') || getCell(cols, 'itemNo') || undefined;
    const material = getCell(cols, 'material');
    const rev = getCell(cols, 'revision');
    const note = getCell(cols, 'note');
    const combinedNote = [
      material ? `材质:${material}` : '',
      rev ? `版本:${rev}` : '',
      note,
    ]
      .filter(Boolean)
      .join(' | ');

    rawRows.push({
      sapCode,
      name: name.slice(0, 240),
      qty: qtyNum,
      unit: unit.slice(0, 24),
      ...(designator ? { designator: designator.slice(0, 120) } : {}),
      ...(combinedNote ? { note: combinedNote.slice(0, 300) } : {}),
    });
  }

  const rows = options.aggregate === false ? rawRows : aggregateRows(rawRows);
  return {
    sourceFormat,
    sourceTool,
    rows,
    rawItemCount: rawRows.length,
    warnings,
  };
}

export function parseCadBomFile(
  filePath: string,
  options: { aggregate?: boolean; toolHint?: string } = {},
): ParsedCadBomResult {
  const ext = path.extname(filePath).toLowerCase();
  const content = readFileSync(filePath, 'utf8');
  if (ext === '.json') {
    return parseCadBomJsonText(content, options);
  }
  return parseCadBomDelimitedText(content, options);
}
