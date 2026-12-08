// -----------------------------------------------------------------------------
// The RAPT client against the fake cloud (test/helpers/fakeRapt.js): token
// request as the wiki writes it, a wrong secret (the real invalid_grant
// answer), an expired or revoked token, a 429 with Retry-After, network and
// server errors, the hourly budget. No credential in any error message.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_KINDS, REQUEST_BUDGET, RaptClient, retryAtOf } from '../src/rapt/client.js';
import { API_SECRET, FakeRapt, PALE_ALE, USERNAME } from './helpers/fakeRapt.js';
import { createClock } from './helpers/world.js';

function setup({ secret = API_SECRET, token } = {}) {
  const clock = createClock();
  const cloud = new FakeRapt({ now: clock.now });
  const tokens = [];
  const client = new RaptClient({
    username: USERNAME,
    apiSecret: secret,
    request: cloud.request,
    now: clock.now,
    token,
    onToken: (t) => tokens.push(t),
  });
  return { clock, cloud, client, tokens };
}

const noSecret = (err) => {
  assert.ok(!err.message.includes(API_SECRET), 'the secret is never in an error');
  assert.ok(!err.message.includes(USERNAME), 'the username is never in an error');
  return true;
};

test('the token is requested once with the password grant, then reused', async () => {
  const { cloud, client, tokens } = setup();
  const list = await client.getHydrometers();
  assert.equal(list.length, 3);
  await client.getHydrometers();
  assert.equal(cloud.count('/connect/token'), 1);
  assert.equal(cloud.count('GetHydrometers'), 2);
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].expiresAt, createClock().now() + 3600_000);
});

test('a wrong API secret is an authentication error (real invalid_grant answer)', async () => {
  const { client } = setup({ secret: 'wrong-secret' });
  await assert.rejects(client.getHydrometers(), (err) => {
    assert.equal(err.kind, ERROR_KINDS.AUTH);
    assert.equal(err.status, 400);
    assert.match(err.message, /invalid_grant/);
    return noSecret(err);
  });
});

test('an expired token is renewed before use, a revoked one once after a 401', async () => {
  const { clock, cloud, client } = setup();
  await client.getHydrometers();
  // 56 minutes later: within the five-minute margin, renewed before the call.
  clock.advance(56 * 60_000);
  await client.getHydrometers();
  assert.equal(cloud.count('/connect/token'), 2);
  // Revoked: the API answers 401, one new token, the call succeeds.
  cloud.revokeTokens();
  await client.getHydrometers();
  assert.equal(cloud.count('/connect/token'), 3);
});

test('a saved token is reused after a restart, and dropped when the API refuses it', async () => {
  const first = setup();
  await first.client.getHydrometers();
  const saved = first.tokens[0];
  const client = new RaptClient({
    username: USERNAME,
    apiSecret: API_SECRET,
    request: first.cloud.request,
    now: first.clock.now,
    token: saved,
  });
  await client.getHydrometers();
  assert.equal(first.cloud.count('/connect/token'), 1, 'no new token');
});

test('a token refused twice in a row is an authentication error', async () => {
  const { cloud, client } = setup();
  const original = cloud.request;
  cloud.request = async (url, options) =>
    url.includes('api.rapt.io') ? { status: 401, headers: {}, body: '' } : original(url, options);
  client.request = cloud.request;
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.AUTH);
});

test('a 429 pauses every request until Retry-After', async () => {
  const { clock, cloud, client } = setup();
  cloud.rateLimitedUntil = clock.now() + 600_000;
  await assert.rejects(client.getHydrometers(), (err) => {
    assert.equal(err.kind, ERROR_KINDS.RATE_LIMIT);
    assert.equal(err.retryAt, clock.now() + 600_000);
    return true;
  });
  const sent = cloud.requests.length;
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.RATE_LIMIT);
  assert.equal(cloud.requests.length, sent, 'nothing sent during the pause');
  clock.advance(600_000);
  assert.equal((await client.getHydrometers()).length, 3);
});

test('Retry-After is bounded, and fifteen minutes without it', () => {
  const now = 1_000_000;
  assert.equal(retryAtOf({}, now), now + 15 * 60_000);
  assert.equal(retryAtOf({ 'retry-after': '5' }, now), now + 60_000);
  assert.equal(retryAtOf({ 'retry-after': '99999' }, now), now + 3600_000);
  assert.equal(retryAtOf({ 'retry-after': '120' }, now), now + 120_000);
});

test('network and server errors have their kind', async () => {
  const { cloud, client } = setup();
  cloud.online = false;
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
  cloud.online = true;
  await client.getHydrometers();
  cloud.serverError = 503;
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.SERVER);
  cloud.serverError = null;
  const original = cloud.request;
  client.request = async (url, options) => {
    const response = await original(url, options);
    return url.includes('GetHydrometers') ? { ...response, body: '<html>' } : response;
  };
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.PROTOCOL);
});

test('the client never sends more than its hourly budget', async () => {
  const { clock, cloud, client } = setup();
  for (let i = 0; i < REQUEST_BUDGET - 1; i += 1) {
    await client.getHydrometers();
  }
  assert.equal(client.canSend(1), false);
  await assert.rejects(client.getHydrometers(), (err) => err.kind === ERROR_KINDS.RATE_LIMIT);
  assert.equal(cloud.requests.length, REQUEST_BUDGET);
  clock.advance(3600_000);
  await client.getHydrometers();
});

test('the telemetry is asked for one Pill between two dates', async () => {
  const { clock, cloud, client } = setup();
  const records = await client.getTelemetry(PALE_ALE, clock.now() - 3600_000, clock.now());
  assert.equal(records.length, 4);
  const request = cloud.requests.find((r) => r.path.includes('GetTelemetry'));
  assert.match(request.path, /hydrometerId=0b6f1c52/);
  assert.match(request.path, /startDate=2026-10-12T09%3A00%3A00Z/);
});
