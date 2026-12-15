import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const digestPattern = /^(?:sha256:)?[0-9a-f]{64}$/;
const failedStatuses = new Set(['build_failed', 'pre_deploy_failed', 'update_failed', 'canceled', 'cancelled', 'deactivated']);

function httpsUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid HTTPS URL.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`${label} must be a valid HTTPS URL.`);
  }
  return url;
}

async function requestJson(fetchImpl, url, options, label) {
  let response;
  try {
    response = await fetchImpl(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // A deploy-hook URL includes a credential and must never appear in logs.
    throw new Error(`${label} request failed.`);
  }
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}.`);
  return response.json().catch(() => {
    throw new Error(`${label} returned invalid JSON.`);
  });
}

export async function deployAndVerify({
  hook, serviceId, apiKey, appUrl, imageRef,
  fetchImpl = fetch, wait = delay, maxAttempts = 90,
}) {
  if (!/^srv-[a-z0-9]+$/.test(serviceId || '') || !apiKey?.trim()) {
    throw new Error('RENDER_SERVICE_ID and RENDER_API_KEY are required.');
  }
  if (!/^ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(imageRef || '')) {
    throw new Error('IMAGE_REF must identify a GHCR image by SHA-256 digest.');
  }

  const hookUrl = httpsUrl(hook, 'RENDER_DEPLOY_HOOK');
  if (hookUrl.origin !== 'https://api.render.com' ||
      hookUrl.pathname !== `/deploy/${serviceId}` || !hookUrl.searchParams.get('key')) {
    throw new Error('The Render deploy hook must belong to the configured Render service.');
  }
  const healthUrl = new URL('/api/health', httpsUrl(appUrl, 'APP_URL'));

  const apiOptions = { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } };
  const apiBase = `https://api.render.com/v1/services/${serviceId}`;
  const service = await requestJson(fetchImpl, apiBase, apiOptions, 'Render service');
  const autoDeployOff = service.autoDeployTrigger ? service.autoDeployTrigger === 'off' : service.autoDeploy === 'no';
  if (service.id !== serviceId || !autoDeployOff) {
    throw new Error('The configured Render service must have automatic deployments disabled.');
  }

  hookUrl.searchParams.set('imgURL', imageRef);
  const triggered = await requestJson(fetchImpl, hookUrl, { method: 'POST' }, 'Render deploy hook');
  const deployId = triggered.deploy?.id;
  if (!/^dep-[a-z0-9]+$/.test(deployId || '')) {
    throw new Error('The Render hook did not return a deployment ID.');
  }

  const expectedDigest = imageRef.split('@')[1];
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const deploy = await requestJson(fetchImpl, `${apiBase}/deploys/${deployId}`, apiOptions, 'Render deployment status');
    if (deploy.id !== deployId) throw new Error('Render returned a different deployment ID.');
    if (failedStatuses.has(deploy.status)) throw new Error(`Render deployment ${deployId} is ${deploy.status}.`);
    if (deploy.status === 'live') {
      const sha = deploy.image?.sha;
      const actualDigest = digestPattern.test(sha || '')
        ? (sha.startsWith('sha256:') ? sha : `sha256:${sha}`)
        : deploy.image?.ref?.split('@')[1];
      if (actualDigest !== expectedDigest) {
        throw new Error(
          `Render deployment ${deployId} did not resolve to the requested image digest (expected ${expectedDigest}, got ${actualDigest || 'none'}).`
        );
      }
      const health = await requestJson(fetchImpl, healthUrl, {}, 'Application health');
      if (health.status !== 'ok' || health.db !== 'connected') {
        throw new Error('Application health check failed after the requested deployment became live.');
      }
      return { deployId, imageRef };
    }
    if (attempt + 1 < maxAttempts) await wait(10_000);
  }
  throw new Error(`Timed out waiting for Render deployment ${deployId} to become live.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const result = await deployAndVerify({
      hook: process.env.RENDER_DEPLOY_HOOK,
      serviceId: process.env.RENDER_SERVICE_ID,
      apiKey: process.env.RENDER_API_KEY,
      appUrl: process.env.APP_URL,
      imageRef: process.env.IMAGE_REF,
    });
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `deploy_id=${result.deployId}\nimage_ref=${result.imageRef}\n`);
    }
    console.log(`Verified ${result.deployId} is live at ${result.imageRef}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
