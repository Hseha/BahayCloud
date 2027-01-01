import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../administration/app.js';
import { ContractValidator } from '../../contracts/validator.js';
import { PlatformStore } from '../../database/store.js';
import type { Deployment } from '../../deployment/models.js';
import type { TenantWorkspace } from '../../workspace/models.js';
import type { WorkspaceEnforcementSpec } from '../../workspace/enforcement.js';
import type { WorkspaceNetworkPlan } from '../../network/workspace-network.js';
import { cleanFixtureFiles } from '../fixtures/prohibited-patterns.js';

interface PreflightApiData {
  submissionId: string;
  workspaceId: string;
  outcome: string;
}

interface WorkspaceBundleData {
  workspace: TenantWorkspace;
  enforcement: WorkspaceEnforcementSpec;
  network: WorkspaceNetworkPlan;
}

const ADMIN_EMAIL = 'admin@example.com';
const ADMIN_PASSWORD = 'admin-password-123';

describe('workspace foundation security and limits', () => {
  let store: PlatformStore;
  let app: FastifyInstance;
  let contracts: ContractValidator;

  beforeEach(() => {
    store = new PlatformStore(':memory:');
    contracts = new ContractValidator();
    app = buildServer({
      store,
      contracts,
      serveUi: false,
      bootstrapAdmin: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
  });

  afterEach(async () => {
    await app.close();
    store.close();
  });

  async function login(email: string, password: string): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { ok: true; data: { token: string } };
    expect(body.data.token).toMatch(/^bhs_/);
    return body.data.token;
  }

  function auth(token: string): { authorization: string } {
    return { authorization: `Bearer ${token}` };
  }

  async function createStudent(
    adminToken: string,
    email: string,
    tenantName: string,
  ): Promise<void> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: auth(adminToken),
      payload: {
        email,
        password: 'student-password-123',
        role: 'student',
        tenantName,
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      ok: true;
      data: { user: { role: string; passwordHash?: string } };
    };
    expect(body.data.user.role).toBe('student');
    expect(body.data.user.passwordHash).toBeUndefined();
  }

  it('rejects anonymous API access and supports login, sessions, and logout', async () => {
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);

    const anonymous = await app.inject({ method: 'GET', url: '/api/deployments' });
    expect(anonymous.statusCode).toBe(401);
    expect((anonymous.json() as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');

    const anonymousPreflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      payload: { repositoryRef: 'student/demo-app', files: cleanFixtureFiles },
    });
    expect(anonymousPreflight.statusCode).toBe(401);

    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: ADMIN_EMAIL, password: 'wrong-password' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect((badLogin.json() as { error: { code: string } }).error.code).toBe('INVALID_CREDENTIALS');

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(loginResponse.statusCode).toBe(200);
    const cookie = loginResponse.headers['set-cookie'];
    expect(String(cookie)).toContain('HttpOnly');
    expect(String(cookie)).toContain('SameSite=Lax');
    expect(loginResponse.body).not.toContain('passwordHash');
    const token = (loginResponse.json() as { data: { token: string } }).data.token;

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { data: { user: { role: string } } }).data.user.role).toBe('admin');

    const meViaCookie = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `bahay_session=${encodeURIComponent(token)}` },
    });
    expect(meViaCookie.statusCode).toBe(200);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: auth(token),
    });
    expect(logout.statusCode).toBe(200);

    const meAfterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(token),
    });
    expect(meAfterLogout.statusCode).toBe(401);
  });

  it('enforces roles for administrative actions and tenant ownership for workspace resources', async () => {
    const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await createStudent(adminToken, 'alice@example.com', 'Alice Tenant');
    await createStudent(adminToken, 'bob@example.com', 'Bob Tenant');
    const aliceToken = await login('alice@example.com', 'student-password-123');
    const bobToken = await login('bob@example.com', 'student-password-123');

    const studentAccountCreation = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: auth(aliceToken),
      payload: {
        email: 'mallory@example.com',
        password: 'student-password-123',
        role: 'student',
      },
    });
    expect(studentAccountCreation.statusCode).toBe(403);

    const alicePreflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers: auth(aliceToken),
      payload: { repositoryRef: 'alice/demo-app', files: cleanFixtureFiles },
    });
    expect(alicePreflight.statusCode).toBe(200);
    const aliceSubmission = (alicePreflight.json() as { data: PreflightApiData }).data;

    const aliceWorkspace = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${aliceSubmission.workspaceId}`,
      headers: auth(aliceToken),
    });
    expect(aliceWorkspace.statusCode).toBe(200);
    const workspaceBundle = (aliceWorkspace.json() as { data: WorkspaceBundleData }).data;
    expect(workspaceBundle.workspace.ownerId).not.toBe('student_demo');
    expect(workspaceBundle.enforcement.podmanArgs).toContain('--memory=768m');
    expect(workspaceBundle.network.internal).toBe(true);

    const aliceDeploymentResponse = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers: auth(aliceToken),
      payload: { submissionId: aliceSubmission.submissionId },
    });
    expect(aliceDeploymentResponse.statusCode).toBe(201);
    const aliceDeployment = (aliceDeploymentResponse.json() as { data: Deployment }).data;

    const bobWorkspaceAccess = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${aliceSubmission.workspaceId}`,
      headers: auth(bobToken),
    });
    expect(bobWorkspaceAccess.statusCode).toBe(403);

    const bobPreflightUsingAliceWorkspace = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers: auth(bobToken),
      payload: {
        workspaceId: aliceSubmission.workspaceId,
        repositoryRef: 'bob/demo-app',
        files: cleanFixtureFiles,
      },
    });
    expect(bobPreflightUsingAliceWorkspace.statusCode).toBe(403);

    const bobSubmissionAccess = await app.inject({
      method: 'GET',
      url: `/api/submissions/${aliceSubmission.submissionId}`,
      headers: auth(bobToken),
    });
    expect(bobSubmissionAccess.statusCode).toBe(403);

    const bobDeploymentCreate = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers: auth(bobToken),
      payload: { submissionId: aliceSubmission.submissionId },
    });
    expect(bobDeploymentCreate.statusCode).toBe(403);

    const bobDeploymentAccess = await app.inject({
      method: 'GET',
      url: `/api/deployments/${aliceDeployment.deploymentId}`,
      headers: auth(bobToken),
    });
    expect(bobDeploymentAccess.statusCode).toBe(403);

    const bobDeploymentList = await app.inject({
      method: 'GET',
      url: '/api/deployments',
      headers: auth(bobToken),
    });
    expect((bobDeploymentList.json() as { data: Deployment[] }).data).toEqual([]);

    const bobPreflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers: auth(bobToken),
      payload: { repositoryRef: 'bob/demo-app', files: cleanFixtureFiles },
    });
    expect(bobPreflight.statusCode).toBe(200);
    const bobSubmission = (bobPreflight.json() as { data: PreflightApiData }).data;
    expect(bobSubmission.workspaceId).not.toBe(aliceSubmission.workspaceId);

    const bobWorkspace = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${bobSubmission.workspaceId}`,
      headers: auth(bobToken),
    });
    const bobBundle = (bobWorkspace.json() as { data: WorkspaceBundleData }).data;
    expect(bobBundle.network.networkName).not.toBe(workspaceBundle.network.networkName);

    const studentLimitsChange = await app.inject({
      method: 'PATCH',
      url: `/api/admin/workspaces/${aliceSubmission.workspaceId}/limits`,
      headers: auth(aliceToken),
      payload: workspaceBundle.workspace.limits,
    });
    expect(studentLimitsChange.statusCode).toBe(403);
  });

  it('keeps pre-flight rejection blocking deployment creation for authenticated users', async () => {
    const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await createStudent(adminToken, 'alice@example.com', 'Alice Tenant');
    const aliceToken = await login('alice@example.com', 'student-password-123');

    const preflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers: auth(aliceToken),
      payload: {
        repositoryRef: 'alice/demo-app',
        files: [{ path: '.env', content: 'DB_PASSWORD="supersecretvalue123"\n' }],
      },
    });
    expect(preflight.statusCode).toBe(200);
    const submission = (preflight.json() as { data: PreflightApiData }).data;
    expect(submission.outcome).toBe('rejected');

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers: auth(aliceToken),
      payload: { submissionId: submission.submissionId },
    });
    expect(blocked.statusCode).toBe(409);
    expect((blocked.json() as { error: { code: string } }).error.code).toBe('PREFLIGHT_REJECTED');

    const list = await app.inject({
      method: 'GET',
      url: '/api/deployments',
      headers: auth(aliceToken),
    });
    expect((list.json() as { data: Deployment[] }).data).toEqual([]);
  });

  it('validates admin limit updates and blocks deployments at the storage ceiling', async () => {
    const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await createStudent(adminToken, 'alice@example.com', 'Alice Tenant');
    const aliceToken = await login('alice@example.com', 'student-password-123');

    const preflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers: auth(aliceToken),
      payload: { repositoryRef: 'alice/demo-app', files: cleanFixtureFiles },
    });
    const submission = (preflight.json() as { data: PreflightApiData }).data;

    const invalidLimits = await app.inject({
      method: 'PATCH',
      url: `/api/admin/workspaces/${submission.workspaceId}/limits`,
      headers: auth(adminToken),
      payload: {
        memoryMb: 4096,
        cpuCores: 0.5,
        maxPids: 150,
        logMaxBytes: 10 * 1024 * 1024,
        logRetainedFiles: 2,
        storageLimitBytes: 1024,
      },
    });
    expect(invalidLimits.statusCode).toBe(400);
    expect(
      (invalidLimits.json() as { error: { details: string[] } }).error.details.join(' '),
    ).toMatch(/exceeds host capacity/);

    const validLimits = {
      memoryMb: 512,
      cpuCores: 0.25,
      maxPids: 100,
      logMaxBytes: 1024 * 1024,
      logRetainedFiles: 1,
      storageLimitBytes: 1024,
    };
    const updatedLimits = await app.inject({
      method: 'PATCH',
      url: `/api/admin/workspaces/${submission.workspaceId}/limits`,
      headers: auth(adminToken),
      payload: validLimits,
    });
    expect(updatedLimits.statusCode).toBe(200);
    const updatedBundle = (updatedLimits.json() as { data: WorkspaceBundleData }).data;
    expect(updatedBundle.workspace.limits).toEqual(validLimits);
    expect(updatedBundle.enforcement.podmanArgs).toEqual([
      '--memory=512m',
      '--cpus=0.25',
      '--pids-limit=100',
      '--log-opt=max-size=1m',
      '--log-opt=max-file=1',
    ]);

    store.updateWorkspaceStorageUsage(submission.workspaceId, 1024);
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers: auth(aliceToken),
      payload: { submissionId: submission.submissionId },
    });
    expect(blocked.statusCode).toBe(409);
    expect((blocked.json() as { error: { code: string } }).error.code).toBe(
      'STORAGE_QUOTA_EXCEEDED',
    );

    store.updateWorkspaceStorageUsage(submission.workspaceId, 1023);
    const allowed = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers: auth(aliceToken),
      payload: { submissionId: submission.submissionId },
    });
    expect(allowed.statusCode).toBe(201);
    expect(contracts.validate('api', allowed.json()).valid).toBe(true);
  });
});
