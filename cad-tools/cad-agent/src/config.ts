import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentConfig, CadToolName, WorkspaceConfigFile } from './types.js';

export const DEFAULT_PLM_BASE_URL = 'https://workbench.example.com';
export const DEFAULT_UI_PORT = 47820;
export const WORKSPACE_META_DIR = '.swb-cad';
export const WORKSPACE_CONFIG_FILENAME = 'config.json';
export const WORKSPACE_STATE_FILENAME = 'state.json';

interface UserLocalConfig {
  baseUrl?: string;
  apiToken?: string;
  token?: string;
  workspaceDir?: string;
  defaultTool?: string;
  uiPort?: number;
}

function normalizeTool(raw: string | undefined): CadToolName {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower === 'ug' || lower === 'nx' || lower === 'ug_nx') return 'UG';
  if (lower === 'cadence' || lower === 'orcad') return 'Cadence';
  if (lower === 'altium') return 'Altium';
  return 'SolidWorks';
}

function readJsonFileSafe<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    const text = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function getUserLocalConfigPath(
  env: Record<string, string | undefined> = process.env,
): string {
  const custom = (env.PLM_CAD_AGENT_CONFIG ?? '').trim();
  if (custom) return path.resolve(custom);
  return path.join(os.homedir(), '.soundworkbench', 'cad-agent.json');
}

export interface LoadConfigOverrides {
  baseUrl?: string;
  apiToken?: string;
  workspaceDir?: string;
  defaultTool?: string;
  uiPort?: number;
}

/**
 * Resolve agent configuration strictly from CLI flags -> env vars -> user-local secret file
 * (~/.soundworkbench/cad-agent.json) -> non-secret workspace config (.swb-cad/config.json).
 * NEVER reads or writes credentials inside workspace directories or Git repositories.
 */
export function loadAgentConfig(
  overrides: LoadConfigOverrides = {},
  env: Record<string, string | undefined> = process.env,
): AgentConfig {
  const userCfg = readJsonFileSafe<UserLocalConfig>(getUserLocalConfigPath(env)) ?? {};

  const workspaceDir = path.resolve(
    (overrides.workspaceDir ?? '').trim() ||
      (env.PLM_WORKSPACE_DIR ?? '').trim() ||
      (userCfg.workspaceDir ?? '').trim() ||
      process.cwd(),
  );

  const wsConfigPath = path.join(workspaceDir, WORKSPACE_META_DIR, WORKSPACE_CONFIG_FILENAME);
  const wsCfg = readJsonFileSafe<WorkspaceConfigFile>(wsConfigPath);

  const baseUrl = (
    (overrides.baseUrl ?? '').trim() ||
    (env.PLM_BASE_URL ?? '').trim() ||
    (userCfg.baseUrl ?? '').trim() ||
    (wsCfg?.baseUrl ?? '').trim() ||
    DEFAULT_PLM_BASE_URL
  ).replace(/\/+$/, '');

  // Security: apiToken is NEVER loaded from workspace config files (which might be shared/synced).
  const apiToken =
    (overrides.apiToken ?? '').trim() ||
    (env.PLM_API_TOKEN ?? '').trim() ||
    (env.NOCOBASE_API_TOKEN ?? '').trim() ||
    (userCfg.apiToken ?? userCfg.token ?? '').trim();

  const defaultTool = normalizeTool(
    overrides.defaultTool || env.PLM_CAD_TOOL || userCfg.defaultTool || wsCfg?.defaultTool,
  );

  const envPort = Number.parseInt((env.PLM_UI_PORT ?? '').trim(), 10);
  const uiPort =
    overrides.uiPort ??
    (Number.isFinite(envPort) && envPort > 0 ? envPort : undefined) ??
    (typeof userCfg.uiPort === 'number' && userCfg.uiPort > 0 ? userCfg.uiPort : undefined) ??
    DEFAULT_UI_PORT;

  return {
    baseUrl,
    apiToken,
    workspaceDir,
    defaultTool,
    uiPort,
  };
}
