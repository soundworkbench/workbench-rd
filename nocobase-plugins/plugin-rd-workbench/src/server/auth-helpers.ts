import type { ActionContext } from '@nocobase/server';
import { constantTimeTokenEqual } from './pii-guard';

export interface WorkbenchActor {
  userId: string | null;
  name: string;
}

export function getHeaderValue(ctx: ActionContext, headerName: string): string {
  const lower = headerName.toLowerCase();
  const headers = ctx.headers ?? ctx.request?.headers ?? {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      if (Array.isArray(v)) return v[0] ?? '';
      return typeof v === 'string' ? v : '';
    }
  }
  return '';
}

export function getBearerToken(ctx: ActionContext): string {
  const raw = getHeaderValue(ctx, 'authorization').trim();
  if (!raw.toLowerCase().startsWith('bearer ')) return '';
  return raw.slice(7).trim();
}

export function getRequestBody(ctx: ActionContext): Record<string, unknown> {
  const fromValues = ctx.action?.params?.values;
  if (fromValues && typeof fromValues === 'object' && !Array.isArray(fromValues)) {
    return fromValues as Record<string, unknown>;
  }
  const fromBody = ctx.request?.body;
  if (fromBody && typeof fromBody === 'object' && !Array.isArray(fromBody)) {
    return fromBody as Record<string, unknown>;
  }
  return {};
}

export function getQueryString(ctx: ActionContext, key: string): string | undefined {
  const fromAction = ctx.action?.params?.[key];
  if (typeof fromAction === 'string') return fromAction;
  if (typeof fromAction === 'number') return String(fromAction);

  const fromQuery = ctx.request?.query?.[key];
  if (Array.isArray(fromQuery)) return fromQuery[0];
  if (typeof fromQuery === 'string') return fromQuery;
  return undefined;
}

export function extractRoleNames(ctx: ActionContext): string[] {
  const roles = new Set<string>();
  const currentRole = ctx.state?.currentRole;
  if (typeof currentRole === 'string' && currentRole.trim()) {
    roles.add(currentRole.trim());
  }
  const userRoles = ctx.state?.currentUser?.roles;
  if (Array.isArray(userRoles)) {
    for (const r of userRoles) {
      if (typeof r === 'string' && r.trim()) roles.add(r.trim());
      else if (r && typeof r === 'object' && typeof r.name === 'string' && r.name.trim()) {
        roles.add(r.name.trim());
      }
    }
  }
  return Array.from(roles);
}

export function hasAnyRole(ctx: ActionContext, allowed: readonly string[]): boolean {
  const roles = extractRoleNames(ctx);
  return roles.some((role) => allowed.includes(role));
}

async function loadUserRolesFromDb(
  ctx: ActionContext,
  userId: string | number,
): Promise<string[]> {
  const db = ctx.db;
  if (!db || typeof db.getRepository !== 'function') return [];

  const roles = new Set<string>();

  try {
    const rolesUsersRepo = db.getRepository('rolesUsers');
    if (rolesUsersRepo && typeof rolesUsersRepo.find === 'function') {
      const rows = await rolesUsersRepo.find({ filter: { userId } });
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const plain = typeof row?.toJSON === 'function' ? row.toJSON() : row;
          const name =
            (typeof plain?.roleName === 'string' && plain.roleName.trim()) ||
            (typeof plain?.role_name === 'string' && plain.role_name.trim()) ||
            '';
          if (name) roles.add(name);
        }
      }
    }
  } catch {
    // Fall through to users repository lookup
  }

  if (roles.size === 0) {
    try {
      const usersRepo = db.getRepository('users');
      if (usersRepo && typeof usersRepo.findOne === 'function') {
        const userRecord = await usersRepo.findOne({
          filterByTk: userId,
          appends: ['roles'],
        });
        const plain = typeof userRecord?.toJSON === 'function' ? userRecord.toJSON() : userRecord;
        if (Array.isArray(plain?.roles)) {
          for (const r of plain.roles) {
            const name =
              typeof r === 'string'
                ? r.trim()
                : typeof r?.name === 'string'
                  ? r.name.trim()
                  : '';
            if (name) roles.add(name);
          }
        }
      }
    } catch {
      // Fail closed: return empty set
    }
  }

  return Array.from(roles);
}

export async function hydrateNocoBaseAuthIfNeeded(ctx: ActionContext): Promise<void> {
  if (ctx.state?.currentUser?.id) return;
  const bearer = getBearerToken(ctx);
  if (!bearer) return;
  if (typeof ctx.auth?.check !== 'function') return;
  try {
    const checkedUser = await ctx.auth.check();
    if (!checkedUser || typeof checkedUser !== 'object') return;
    const plainUser =
      typeof checkedUser.toJSON === 'function' ? checkedUser.toJSON() : { ...checkedUser };
    if (plainUser.id === undefined || plainUser.id === null) return;

    // NEVER trust client-supplied X-Role or unverified roles; always load canonical roles from DB
    const dbRoles = await loadUserRolesFromDb(ctx, plainUser.id);
    ctx.state.currentUser = {
      ...plainUser,
      roles: dbRoles,
    };

    const headerRole = getHeaderValue(ctx, 'x-role').trim();
    if (headerRole && dbRoles.includes(headerRole)) {
      ctx.state.currentRole = headerRole;
    } else {
      ctx.state.currentRole = undefined;
    }
  } catch {
    // Graceful fail-closed no-op: token may be an external Bearer secret or invalid JWT
  }
}

export async function isAuthorizedForSync(
  ctx: ActionContext,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const expectedToken = (env.RD_SYNC_TOKEN ?? '').trim();
  const bearer = getBearerToken(ctx);
  if (expectedToken && bearer && constantTimeTokenEqual(expectedToken, bearer)) {
    return true;
  }
  await hydrateNocoBaseAuthIfNeeded(ctx);
  return hasAnyRole(ctx, ['rd_meegle_sync', 'root']);
}

export async function isAuthorizedForHubSummary(
  ctx: ActionContext,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const expectedToken = (env.RD_HUB_SUMMARY_TOKEN ?? '').trim();
  const bearer = getBearerToken(ctx);
  if (expectedToken && bearer && constantTimeTokenEqual(expectedToken, bearer)) {
    return true;
  }
  await hydrateNocoBaseAuthIfNeeded(ctx);
  return Boolean(ctx.state?.currentUser?.id);
}

export function getActorFromContext(ctx: ActionContext): WorkbenchActor {
  const user = ctx.state?.currentUser;
  if (!user) {
    return { userId: null, name: '研发工程师' };
  }
  const userId =
    user.id !== undefined && user.id !== null && String(user.id).trim() !== ''
      ? String(user.id).trim()
      : null;
  const name =
    (typeof user.nickname === 'string' && user.nickname.trim()) ||
    (typeof user.username === 'string' && user.username.trim()) ||
    (typeof user.email === 'string' && user.email.trim()) ||
    (userId ? `用户#${userId}` : '研发工程师');
  return { userId, name };
}

export function sendError(
  ctx: ActionContext,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  ctx.withoutDataWrapping = true;
  ctx.status = status;
  ctx.body = {
    error: {
      code,
      message,
      ...(details ?? {}),
    },
    code,
    message,
    ...(details ?? {}),
  };
}
