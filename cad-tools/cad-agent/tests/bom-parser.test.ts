import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parseCadBomDelimitedText,
  parseCadBomFile,
  parseCadBomJsonText,
} from '../src/bom-parser.js';

describe('SolidWorks & UG (NX) BOM Extraction & Normalization', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'soundworkbench-bom-test-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('parses SolidWorks Chinese/English BOM CSV and aggregates duplicate SAP codes', () => {
    const swCsv = [
      '项目号,零件号,说明,数量,单位,材料,版本',
      '1,9006-HSG-001,压铸铝合金前壳体,1,EA,ADC12,B.1',
      '2,9004-SCR-M3,不锈钢防松螺钉 M3x8,4,EA,SUS304,A.1',
      '3,9004-SCR-M3,不锈钢防松螺钉 M3x8,2,EA,SUS304,A.1',
      '4,9003-MIC-ARR,128 阵元超声麦克风模组,1,SET,PCBA+MEMS,A.2',
    ].join('\n');

    const res = parseCadBomDelimitedText(swCsv, { toolHint: 'SolidWorks' });
    expect(res.sourceFormat).toBe('solidworks_csv');
    expect(res.sourceTool).toBe('SolidWorks');
    expect(res.rawItemCount).toBe(4);
    expect(res.rows).toHaveLength(3);

    const screw = res.rows.find((r) => r.sapCode === '9004-SCR-M3');
    expect(screw?.qty).toBe(6); // 4 + 2 aggregated
    expect(screw?.designator).toBe('2,3');
    expect(screw?.note).toContain('材质:SUS304');
  });

  it('parses SolidWorks tab-separated BOM TSV export', () => {
    const swTsv = [
      'ITEM NO.\tPART NUMBER\tDESCRIPTION\tQTY.\tUNIT',
      '1\t9006-HSG-001\tFront Housing\t1\tEA',
      '2\t9004-SCR-M3\tM3x8 Screw\t8\tEA',
    ].join('\n');

    const res = parseCadBomDelimitedText(swTsv);
    expect(res.sourceFormat).toBe('solidworks_tsv');
    expect(res.rows).toHaveLength(2);
    expect(res.rows[1]?.qty).toBe(8);
  });

  it('parses UG (Siemens NX) Parts List CSV with Callout / DB_PART_NO / DB_PART_NAME', () => {
    const ugCsv = [
      'Callout,DB_PART_NO,DB_PART_NAME,Quantity,Units,Material,Revision',
      '10,9006-HSG-001,铝合金后盖,1,EA,AL6061,C.1',
      '20,9003-MIC-ARR,麦克风阵列组件,1,EA,Composite,A.3',
    ].join('\n');

    const filePath = path.join(tmpDir, 'ug_parts_list.csv');
    writeFileSync(filePath, '\uFEFF' + ugCsv, 'utf8');

    const res = parseCadBomFile(filePath);
    expect(res.sourceFormat).toBe('ug_csv');
    expect(res.sourceTool).toBe('UG');
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.sapCode).toBe('9006-HSG-001');
    expect(res.rows[0]?.note).toContain('材质:AL6061');
    expect(res.rows[0]?.note).toContain('版本:C.1');
  });

  it('parses standardized soundworkbench.cad.bom_manifest.v1 JSON from Windows extractors', () => {
    const manifestJson = JSON.stringify({
      schema: 'soundworkbench.cad.bom_manifest.v1',
      sourceTool: 'UG',
      parentSapCode: '101-ASM-2730',
      parentName: 'DemoDevice-X1 整机装配体',
      items: [
        { sapCode: '9006-HSG-001', name: '前壳体', qty: 1, unit: 'EA', material: 'ADC12' },
        { sapCode: '9004-SCR-M3', name: '螺钉', qty: 6, unit: 'EA', revision: 'A.1' },
      ],
    });

    const res = parseCadBomJsonText(manifestJson);
    expect(res.sourceFormat).toBe('json_manifest');
    expect(res.sourceTool).toBe('UG');
    expect(res.parentSapCode).toBe('101-ASM-2730');
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.note).toContain('材质:ADC12');
  });

  it('maps Material column cleanly without colliding with sapCode alias', () => {
    const csv = [
      'PART NUMBER,Description,Quantity,Material',
      '9006-HSG-001,铝合金外壳,2,AL6061-T6',
    ].join('\n');
    const res = parseCadBomDelimitedText(csv);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]?.sapCode).toBe('9006-HSG-001');
    expect(res.rows[0]?.note).toContain('材质:AL6061-T6');
  });
});
