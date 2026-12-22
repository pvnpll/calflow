import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { APP_ORIGIN, MCP_URL, authCallbackUrl } from '../src/lib/app-url.ts';

test('CalFlow publishes the custom domain for MCP and email callbacks', () => {
  assert.equal(APP_ORIGIN, 'https://calflow.pvnpll.in');
  assert.equal(MCP_URL, 'https://calflow.pvnpll.in/api/mcp');
  assert.equal(authCallbackUrl(), 'https://calflow.pvnpll.in/auth/callback');
});

test('static assistant manifests use the same origin as the app', () => {
  const readPublic = path => readFileSync(new URL(`../public/${path}`, import.meta.url));
  const plugin = JSON.parse(readPublic('.well-known/ai-plugin.json'));
  const spec = JSON.parse(readPublic('openapi.json'));

  assert.equal(plugin.api.url, `${APP_ORIGIN}/openapi.json`);
  assert.ok(plugin.description_for_human.includes('by pvnpll'));
  assert.ok(plugin.description_for_human.includes(APP_ORIGIN));
  assert.deepEqual(spec.info.contact, { name: 'pvnpll', url: APP_ORIGIN });
  assert.equal(new URL(plugin.logo_url).origin, APP_ORIGIN);
  assert.equal(new URL(plugin.legal_info_url).origin, APP_ORIGIN);
  assert.deepEqual(spec.servers.map(server => server.url), [`${APP_ORIGIN}/api`]);
});
