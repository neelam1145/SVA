import assert from 'node:assert/strict';
import test from 'node:test';
import { deployAndVerify } from '../scripts/deploy-render.js';

const digest = `sha256:${'a'.repeat(64)}`;
const imageRef = `ghcr.io/example/academy@${digest}`;
const config = {
  hook: 'https://api.render.com/deploy/srv-example?key=fake-local-fixture',
  serviceId: 'srv-example',
  apiKey: 'test-only',
  appUrl: 'https://academy.example',
  imageRef,
  wait: async () => {},
  maxAttempts: 2,
};

test('Render promotion waits for the returned deploy to go live at the exact digest before health checks', async () => {
  const requests = [];
  const responses = [
    { id: config.serviceId, autoDeployTrigger: 'off' },
    { deploy: { id: 'dep-new' } },
    { id: 'dep-new', status: 'update_in_progress' },
    { id: 'dep-new', status: 'live', image: { ref: imageRef, sha: digest } },
    { status: 'ok', db: 'connected' },
  ];
  const result = await deployAndVerify({
    ...config,
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      return Response.json(responses.shift());
    },
  });
  assert.equal(requests[1].url.searchParams.get('imgURL'), imageRef);
  assert.equal(requests[1].options.method, 'POST');
  assert.equal(requests[1].options.headers, undefined);
  assert.ok(requests[2].url.pathname.endsWith('/deploys/dep-new'));
  assert.ok(requests[3].url.pathname.endsWith('/deploys/dep-new'));
  assert.equal(requests[4].url.href, 'https://academy.example/api/health');
  assert.equal(requests[4].options.headers, undefined);
  assert.deepEqual(result, { deployId: 'dep-new', imageRef });
});

test('Render deployment fails closed with missing config, a failed deployment, or a different digest', async () => {
  await assert.rejects(deployAndVerify({
    ...config, hook: '',
    fetchImpl: () => assert.fail('Should not call Render with incomplete configuration'),
  }), /RENDER_DEPLOY_HOOK/);
  await assert.rejects(deployAndVerify({
    ...config,
    fetchImpl: async () => Response.json({ id: config.serviceId, autoDeployTrigger: 'commit' }),
  }), /automatic deployments disabled/);

  for (const deployment of [
    { id: 'dep-new', status: 'update_failed' },
    { id: 'dep-new', status: 'live', image: { ref: imageRef, sha: `sha256:${'b'.repeat(64)}` } },
    { id: 'dep-old', status: 'live', image: { ref: imageRef, sha: digest } },
  ]) {
    const responses = [{ id: config.serviceId, autoDeployTrigger: 'off' }, { deploy: { id: 'dep-new' } }, deployment];
    await assert.rejects(deployAndVerify({
      ...config,
      fetchImpl: async () => {
        assert.ok(responses.length, 'Should not check app health for an unverified deployment');
        return Response.json(responses.shift());
      },
    }), /failed|digest|different deployment ID/);
  }
});
