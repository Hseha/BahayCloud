export type AuthRole = 'student' | 'admin';
export type AccountState = 'active' | 'disabled';
export type TenantState = 'active' | 'disabled';

export interface Tenant {
  tenantId: string;
  displayName: string;
  state: TenantState;
  createdAt: string;
}

export interface AuthUser {
  userId: string;
  tenantId: string;
  email: string;
  passwordHash: string;
  role: AuthRole;
  state: AccountState;
  createdAt: string;
}

export type PublicUser = Omit<AuthUser, 'passwordHash'>;

export interface AuthSession {
  sessionId: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export function createTenantId(): string {
  return `tenant_${crypto.randomUUID()}`;
}

export function createUserId(): string {
  return `user_${crypto.randomUUID()}`;
}

export type TenantDatabaseState = 'provisioning' | 'active' | 'stopped' | 'failed';

export interface TenantDatabase {
  databaseId: string;
  workspaceId: string;
  networkId: 'bahay-db';
  databaseName: string;
  usernameSecretRef: string;
  passwordSecretRef: string;
  state: TenantDatabaseState;
  createdAt: string;
}

export interface SecretReference {
  secretId: string;
  workspaceId: string;
  purpose: string;
  storageRef: string;
  rotationTime: string | null;
  lifecycleState: 'active' | 'rotated' | 'revoked';
}

export function createDatabaseId(): string {
  return `db_${crypto.randomUUID()}`;
}
