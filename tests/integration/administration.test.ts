import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../administration/app.js';
import { createLocalUser, issueSession } from '../../administration/auth.js';
import { ContractValidator } from '../../contracts/validator.js';
import { PlatformStore } from '../../database/store.js';
import type { Deployment } from '../../deployment/models.js';
import { cleanFixtureFiles } from '../fixtures/prohibited-patterns.js';

interface PreflightApiData {
  submissionId: string;
  workspaceId: string;
  outcome: string;
  findings: Array<{ category: string; trackedPath: string; redacted: boolean }>;
}

function createTestSession(
  store: PlatformStore,
  role: 'student' | 'admin' = 'student',
  email = 'student@example.com',
): { token: string; headers: { authorization: string } } {
  const { user } = createLocalUser(store, {
    email,
    password: 'test-password-123',
    role,
    tenantName: `${role} tenant`,
  });
  const { token } = issueSession(store, user.userId);
  return { token, headers: { authorization: `Bearer ${token}` } };
}

describe('pre-flight API', () => {
  let store: PlatformStore;
  let app: FastifyInstance;
  let headers: { authorization: string };
  const contracts = new ContractValidator();

  beforeEach(() => {
    store = new PlatformStore(':memory:');
    app = buildServer({ store, contracts, serveUi: false });
    headers = createTestSession(store).headers;
  });

  afterEach(async () => {
    await app.close();
    store.close();
  });

  it('returns health and passes clean submissions through the gate', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true, data: { status: 'ok' } });

    const preflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: { repositoryRef: 'student/demo-app', files: cleanFixtureFiles },
    });
    expect(preflight.statusCode).toBe(200);
    expect(contracts.validate('api', preflight.json()).valid).toBe(true);
    const body = preflight.json() as { ok: true; data: PreflightApiData };
    expect(body.ok).toBe(true);
    expect(body.data.outcome).toBe('passed');
    expect(body.data.findings).toEqual([]);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/submissions/${body.data.submissionId}`,
      headers,
    });
    expect(fetched.statusCode).toBe(200);
    expect((fetched.json() as { data: { outcome: string } }).data.outcome).toBe('passed');

    const created = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers,
      payload: { submissionId: body.data.submissionId },
    });
    expect(created.statusCode).toBe(201);
    expect(contracts.validate('api', created.json()).valid).toBe(true);
    const deployment = (created.json() as { ok: true; data: Deployment }).data;
    expect(deployment.state).toBe('queued');
    expect(deployment.workspaceId).toBe(body.data.workspaceId);
    expect(deployment.idleTimeoutSeconds).toBe(900);

    const list = await app.inject({ method: 'GET', url: '/api/deployments', headers });
    expect((list.json() as { data: Deployment[] }).data).toHaveLength(1);

    const one = await app.inject({
      method: 'GET',
      url: `/api/deployments/${deployment.deploymentId}`,
      headers,
    });
    expect(one.statusCode).toBe(200);
    expect((one.json() as { data: Deployment }).data.deploymentId).toBe(deployment.deploymentId);
  });

  it('rejects prohibited submissions and blocks deployment creation', async () => {
    const secret = 'supersecretvalue123';
    const preflight = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: {
        repositoryRef: 'student/demo-app',
        files: [{ path: '.env', content: `DB_PASSWORD="${secret}"\n` }],
      },
    });
    expect(preflight.statusCode).toBe(200);
    const body = preflight.json() as { ok: true; data: PreflightApiData };
    expect(body.data.outcome).toBe('rejected');
    expect(body.data.findings.map((finding) => finding.category)).toContain('tracked-env-file');
    expect(body.data.findings.every((finding) => finding.redacted)).toBe(true);
    expect(preflight.body).not.toContain(secret);

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers,
      payload: { submissionId: body.data.submissionId },
    });
    expect(blocked.statusCode).toBe(409);
    const blockedBody = blocked.json() as {
      ok: false;
      error: { code: string; message: string; details: string[] };
    };
    expect(blockedBody.ok).toBe(false);
    expect(blockedBody.error.code).toBe('PREFLIGHT_REJECTED');
    expect(blockedBody.error.message).toMatch(/blocked/i);
    expect(blockedBody.error.details.length).toBeGreaterThan(0);
    expect(blocked.body).not.toContain(secret);

    const list = await app.inject({ method: 'GET', url: '/api/deployments', headers });
    expect((list.json() as { data: Deployment[] }).data).toEqual([]);
  });

  it('returns structured errors for invalid input and missing records', async () => {
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/preflight',
      headers,
      payload: { repositoryRef: '', files: [] },
    });
    expect(invalid.statusCode).toBe(400);
    expect((invalid.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');

    const missingSubmission = await app.inject({
      method: 'POST',
      url: '/api/deployments',
      headers,
      payload: { submissionId: 'sub_missing' },
    });
    expect(missingSubmission.statusCode).toBe(404);

    const missingDeployment = await app.inject({
      method: 'GET',
      url: '/api/deployments/dep_missing',
      headers,
    });
    expect(missingDeployment.statusCode).toBe(404);

    const missingAudit = await app.inject({
      method: 'GET',
      url: '/api/submissions/sub_missing',
      headers,
    });
    expect(missingAudit.statusCode).toBe(404);
  });
});
