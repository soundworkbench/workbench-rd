#!/usr/bin/env node
import { loadAgentConfig } from './config.js';
import { PlmApiError, PlmClient } from './plm-client.js';
import { startLocalUiServer } from './ui-server.js';
import { CadWorkspaceManager } from './workspace.js';

interface ParsedCli {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgv(argv: string[]): ParsedCli {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx > 0) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return {
    command: positionals[0] ?? 'help',
    positionals: positionals.slice(1),
    flags,
  };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === 'string' ? val : undefined;
}

function boolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  return flags[key] === true || flags[key] === 'true' || flags[key] === '1';
}

function printHelp(): void {
  console.log(`SoundWorkbench CAD Desktop Sync Agent (SolidWorks / UG NX)

用法:
  swb-cad-agent <command> [options]

核心命令:
  init [--workspace <dir>] [--base-url <url>] [--tool SolidWorks|UG]
      初始化本地受控工作区（写入 .swb-cad/config.json 与 state.json，不落盘任何密钥）

  status [--json]
      查看受控图档列表、PLM 锁状态、OS 只读保护状态 (0444/0644) 及 SHA-256 本地变更检测

  pull [--sap <sapCode>] [--file <fileName>] [--force] [--json]
      从 PLM 受控电子仓拉取最新图档并自动施加 OS 级只读保护 (0444)

  checkout <sapCode> <fileName> [--note <text>] [--json]
      申请远端 PLM FOR UPDATE 行锁，锁定成功后自动解锁本地文件为可写 (0644)

  checkin <sapCode> <fileName> [--version <rev>] [--step <file>] [--pdf <file>] [--bom <csv|json>] [--note <text>] [--json]
      计算 SHA-256 幂等上传新版本图档、可选 STEP/PDF 中性文件与 BOM 对账，释放锁并恢复 0444 只读

  extract-bom <file> [--tool SolidWorks|UG] [--json]
      解析 SolidWorks/UG BOM CSV/TSV/JSON（Windows 支持 .sldasm/.prt 无界面提取）

  sync-props [--q <keyword>] [--limit <n>] [--out <file>] [--json]
      从 PLM 拉取 SolidWorks/UG 自定义属性标准字典 JSON

  ui [--port <port>]
      启动轻量级本机浏览器工作台（严格绑定 127.0.0.1）

全局参数:
  --workspace <dir>   本地工作区目录（默认当前目录或 PLM_WORKSPACE_DIR）
  --base-url <url>    PLM 地址（默认 https://workbench.example.com 或 PLM_BASE_URL）
  --token <token>     Bearer Token（推荐通过环境变量 PLM_API_TOKEN 或 ~/.soundworkbench/cad-agent.json 配置）
  --json              输出结构化 JSON`);
}

export async function runCli(argv: string[]): Promise<number> {
  const { command, positionals, flags } = parseArgv(argv);
  if (command === 'help' || command === '--help' || command === '-h' || boolFlag(flags, 'help')) {
    printHelp();
    return 0;
  }

  const jsonOutput = boolFlag(flags, 'json');
  const portFlag = strFlag(flags, 'port');
  const config = loadAgentConfig({
    workspaceDir: strFlag(flags, 'workspace'),
    baseUrl: strFlag(flags, 'base-url'),
    apiToken: strFlag(flags, 'token'),
    defaultTool: strFlag(flags, 'tool'),
    uiPort: portFlag ? Number.parseInt(portFlag, 10) : undefined,
  });

  const client = new PlmClient(config.baseUrl, config.apiToken);
  const manager = new CadWorkspaceManager(config.workspaceDir, client, config.defaultTool);

  const emit = (payload: unknown, humanText: string): void => {
    if (jsonOutput) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(humanText);
    }
  };

  try {
    switch (command) {
      case 'init': {
        const res = manager.init();
        emit(
          res,
          `[OK] 已初始化 SoundWorkbench CAD 受控工作区：${res.workspaceDir}\n` +
            `     PLM 地址：${config.baseUrl}（密钥请通过环境变量 PLM_API_TOKEN 配置）`,
        );
        return 0;
      }

      case 'status': {
        const st = manager.status();
        const lines = [
          `SoundWorkbench CAD 工作区状态 (${st.workspaceDir})`,
          `总计: ${st.totalFiles} | 已检出: ${st.checkedOutCount} | 只读保护(0444): ${st.readOnlyCount} | 本地变更: ${st.dirtyCount}`,
        ];
        for (const f of st.files) {
          const lockTag = f.lockState === 'checked_out' ? '[已检出]' : '[受控]';
          const permTag = f.readOnlyOnDisk ? '0444只读' : '0644可写';
          const dirtyTag = f.dirty ? ' *已修改*' : '';
          lines.push(
            `  ${lockTag} ${f.sapCode}/${f.fileName} (${f.version}) ${permTag} sha256=${(f.currentSha256 ?? f.baseSha256).slice(0, 12)}${dirtyTag}`,
          );
        }
        emit(st, lines.join('\n'));
        return 0;
      }

      case 'pull': {
        const res = await manager.pull({
          sapCode: strFlag(flags, 'sap') ?? strFlag(flags, 'sap-code') ?? positionals[0],
          fileName: strFlag(flags, 'file'),
          fileCategory: strFlag(flags, 'category'),
          force: boolFlag(flags, 'force'),
        });
        const lines = [`[OK] PLM 图档拉取完成，共处理 ${res.total} 份文件：`];
        for (const item of res.items) {
          lines.push(
            `  - [${item.action}] ${item.relativePath} (${item.version}) readOnly=${item.readOnly} sha256=${item.sha256.slice(0, 12)}`,
          );
        }
        emit(res, lines.join('\n'));
        return 0;
      }

      case 'checkout': {
        const sapCode = positionals[0];
        const fileName = positionals[1];
        if (!sapCode || !fileName) {
          throw new Error('用法: swb-cad-agent checkout <sapCode> <fileName> [--note <text>]');
        }
        const res = await manager.checkout(sapCode, fileName, strFlag(flags, 'note'));
        emit(
          res,
          `[OK] 检出成功：${sapCode}/${fileName}（版本 ${res.lockResult.file.rev}）\n` +
            `     本地文件已解锁为可写 (readOnly=${res.readOnly})：${res.localPath}`,
        );
        return 0;
      }

      case 'checkin': {
        const sapCode = positionals[0];
        const fileName = positionals[1];
        if (!sapCode || !fileName) {
          throw new Error(
            '用法: swb-cad-agent checkin <sapCode> <fileName> [--version <rev>] [--step <file>] [--pdf <file>] [--bom <csv|json>]',
          );
        }
        const res = await manager.checkin(sapCode, fileName, {
          version: strFlag(flags, 'version'),
          stepPath: strFlag(flags, 'step'),
          pdfPath: strFlag(flags, 'pdf'),
          bomPath: strFlag(flags, 'bom'),
          cadTool: strFlag(flags, 'tool'),
          note: strFlag(flags, 'note'),
        });
        const lines = [
          `[OK] 检入升版成功：${res.sapCode}/${res.fileName} -> ${res.version}`,
          `     原生图档上传: ${res.nativeUpload.status} (fileId=${res.nativeUpload.fileId}, sha256=${res.sha256.slice(0, 12)})`,
          `     本地只读保护已恢复 (0444): ${res.readOnlyRestored}`,
        ];
        for (const n of res.neutralUploads) {
          lines.push(`     中性交付件 [${n.fileCategory}]: ${n.fileName} (${n.status}, fileId=${n.fileId})`);
        }
        if (res.bomReconciliation) {
          const b = res.bomReconciliation;
          lines.push(
            `     BOM 对账汇总: 总计 ${b.totalRows} | 命中 SAP ${b.matchedCount} | 未建档 ${b.unmatchedCount} | 新增 ${b.addedCount} | 用量变更 ${b.qtyChangedCount}`,
          );
        }
        emit(res, lines.join('\n'));
        return 0;
      }

      case 'extract-bom': {
        const target = positionals[0];
        if (!target) {
          throw new Error('用法: swb-cad-agent extract-bom <file> [--tool SolidWorks|UG]');
        }
        const res = manager.extractBom(target, { toolHint: strFlag(flags, 'tool') });
        const lines = [
          `[OK] BOM 提取完成 (${res.sourceFormat} / ${res.sourceTool})：共 ${res.rows.length} 项唯一子件`,
        ];
        for (const r of res.rows) {
          lines.push(`  - ${r.sapCode} | ${r.name ?? ''} | qty=${r.qty} ${r.unit ?? 'EA'}`);
        }
        emit(res, lines.join('\n'));
        return 0;
      }

      case 'sync-props': {
        const limitRaw = strFlag(flags, 'limit');
        const res = await manager.syncProps({
          q: strFlag(flags, 'q'),
          limit: limitRaw ? Number.parseInt(limitRaw, 10) : undefined,
          outFile: strFlag(flags, 'out'),
        });
        emit(
          res,
          `[OK] 属性字典已同步：${res.rowCount} 条 SAP 物料属性写入 ${res.filePath}`,
        );
        return 0;
      }

      case 'ui': {
        const handle = await startLocalUiServer(manager, config.uiPort);
        console.log(`[SoundWorkbench CAD Agent] 本地工作台已启动（仅 127.0.0.1 可访问）：${handle.url}`);
        console.log(`工作区目录：${manager.workspaceDir}`);
        console.log(`按 Ctrl+C 停止服务。`);
        await new Promise<void>((resolve) => {
          const shutdown = () => {
            void handle.close().finally(() => resolve());
          };
          process.once('SIGINT', shutdown);
          process.once('SIGTERM', shutdown);
        });
        return 0;
      }

      default:
        console.error(`未知命令: ${command}\n使用 --help 查看帮助。`);
        return 1;
    }
  } catch (err) {
    if (err instanceof PlmApiError) {
      const payload = { ok: false, status: err.status, code: err.code, message: err.message, details: err.details };
      if (jsonOutput) {
        console.error(JSON.stringify(payload, null, 2));
      } else {
        console.error(`[ERR ${err.status}/${err.code}] ${err.message}`);
      }
      return err.status === 409 ? 4 : 2;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (jsonOutput) {
      console.error(JSON.stringify({ ok: false, code: 'CLI_ERROR', message: msg }, null, 2));
    } else {
      console.error(`[ERR] ${msg}`);
    }
    return 1;
  }
}

const isDirectExec =
  process.argv[1] &&
  (process.argv[1].endsWith('/cli.js') ||
    process.argv[1].endsWith('\\cli.js') ||
    process.argv[1].endsWith('/cli.ts') ||
    process.argv[1].endsWith('\\cli.ts'));

if (isDirectExec) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
