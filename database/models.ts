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
