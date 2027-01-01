import {
  hashPassword,
  hashSessionToken,
  verifyPassword,
  createSessionToken,
  PASSWORD_HASH_PREFIX,
} from './password.js';
import {
  createTenantId,
  createUserId,
  type AuthRole,
  type AuthSession,
  type AuthUser,
  type PublicUser,
  type Tenant,
} from '../database/models.js';
import type { PlatformStore } from '../database/store.js';

export const DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 12;

export class AuthError extends Error {
  readonly code: 'INVALID_CREDENTIALS' | 'EMAIL_TAKEN' | 'TENANT_NOT_FOUND';
  readonly status: number;

  constructor(code: AuthError['code'], message: string, status: number) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

export interface CreateLocalUserInput {
  email: string;
  password: string;
  role: AuthRole;
  tenantId?: string;
  tenantName?: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toPublicUser(user: AuthUser): PublicUser {
  return {
    userId: user.userId,
    tenantId: user.tenantId,
    email: user.email,
    role: user.role,
    state: user.state,
    createdAt: user.createdAt,
  };
}

export function createLocalUser(
  store: PlatformStore,
  input: CreateLocalUserInput,
): { tenant: Tenant; user: AuthUser } {
  const email = normalizeEmail(input.email);
  if (store.getUserByEmail(email)) {
    throw new AuthError('EMAIL_TAKEN', 'An account with this email already exists', 409);
  }
  let tenant: Tenant;
  if (input.tenantId) {
    const existing = store.getTenant(input.tenantId);
    if (!existing) {
      throw new AuthError('TENANT_NOT_FOUND', `Tenant not found: ${input.tenantId}`, 404);
    }
    tenant = existing;
  } else {
    tenant = store.createTenant({
      tenantId: createTenantId(),
      displayName: input.tenantName?.trim() || email,
      state: 'active',
      createdAt: new Date().toISOString(),
    });
  }
  const user = store.createUser({
    userId: createUserId(),
    tenantId: tenant.tenantId,
    email,
    passwordHash: hashPassword(input.password),
    role: input.role,
    state: 'active',
    createdAt: new Date().toISOString(),
  });
  return { tenant, user };
}

export function ensureBootstrapAdmin(
  store: PlatformStore,
  input: { email: string; password: string; tenantName?: string },
): AuthUser | null {
  const email = normalizeEmail(input.email);
  const existing = store.getUserByEmail(email);
  if (existing) return existing;
  return createLocalUser(store, {
    email,
    password: input.password,
    role: 'admin',
    tenantName: input.tenantName ?? 'BahayCloud Administration',
  }).user;
}

export function authenticateCredentials(
  store: PlatformStore,
  email: string,
  password: string,
): AuthUser | null {
  const user = store.getUserByEmail(normalizeEmail(email));
  if (!user || user.state !== 'active' || !user.passwordHash.startsWith(PASSWORD_HASH_PREFIX)) {
    return null;
  }
  if (!verifyPassword(password, user.passwordHash)) {
    return null;
  }
  return user;
}

export function issueSession(
  store: PlatformStore,
  userId: string,
  ttlSeconds: number = DEFAULT_SESSION_TTL_SECONDS,
  now: Date = new Date(),
): { token: string; session: AuthSession } {
  const token = createSessionToken();
  const session: AuthSession = {
    sessionId: `sess_${crypto.randomUUID()}`,
    userId,
    tokenHash: hashSessionToken(token),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
  };
  store.createSession(session);
  return { token, session };
}

export function resolveSessionUser(
  store: PlatformStore,
  token: string,
  now: Date = new Date(),
): AuthUser | null {
  const session = store.getSessionByTokenHash(hashSessionToken(token));
  if (!session) return null;
  if (session.expiresAt <= now.toISOString()) {
    store.deleteSession(session.sessionId);
    return null;
  }
  const user = store.getUserById(session.userId);
  if (!user || user.state !== 'active') return null;
  const tenant = store.getTenant(user.tenantId);
  if (!tenant || tenant.state !== 'active') return null;
  return user;
}

export function revokeSession(store: PlatformStore, token: string): boolean {
  const session = store.getSessionByTokenHash(hashSessionToken(token));
  if (!session) return false;
  store.deleteSession(session.sessionId);
  return true;
}
