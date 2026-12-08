// -----------------------------------------------------------------------------
// The hub against the SDK's fake Gladys and the fake RAPT cloud: discovery,
// states of the added Pills, the timer reading without the core's polling,
// persistence across a restart, credentials and unit changes, failures, the
// scene events.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_SECRET,
  CIDRE,
  CONFIG,
  FakeRapt,
  PALE_ALE,
  createAll,
  createClock,
  createWorld,
  deviceId,
  featureId,
} from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('every Pill of the account is discovered, the deleted one left out', async (t) => {
  const w = await world(t);
  const devices = w.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((d) => d.name),
    ['Pale ale', 'Cidre'],
  );
  assert.equal(devices[0].external_id, deviceId(w.gladys, PALE_ALE));
  assert.deepEqual(devices[0].params, [
    { name: 'RAPT_HYDROMETER_ID', value: PALE_ALE },
    { name: 'RAPT_SERIAL', value: 'PILL-0000A1' },
  ]);
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  // One token, one list, one telemetry per Pill.
  assert.equal(w.cloud.count('/connect/token'), 1);
  assert.equal(w.cloud.count('GetHydrometers'), 1);
  assert.equal(w.cloud.count('GetTelemetry'), 2);
});

test('the states of an added Pill are published at once, the others not', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.states.length, 0, 'nothing before the user adds a Pill');
  await createAll(w, [CIDRE]);
  const state = (key) => w.fake.lastState(featureId(w.gladys, CIDRE, key));
  assert.equal(state('gravity_sg'), 1.0317);
  // The original gravity of the running session.
  assert.equal(state('original_gravity_sg'), 1.056);
  assert.equal(state('abv'), 3.19);
  assert.equal(state('attenuation'), 43.4);
  assert.equal(state('temperature'), 16.1);
  assert.equal(state('battery'), 19);
  assert.equal(state('signal'), -81);
  assert.equal(state('reading_age'), 12);
  assert.equal(w.fake.lastState(featureId(w.gladys, PALE_ALE, 'gravity_sg')), undefined);
  assert.deepEqual(w.fake.transports.at(-1), {
    device_external_id: deviceId(w.gladys, CIDRE),
    transport: 'cloud',
  });
  assert.ok(w.fake.widgetRefreshes.length > 0);
});

test('the original gravity of a Pill without session is learnt from its telemetry', async (t) => {
  const w = await world(t);
  await createAll(w, [PALE_ALE]);
  const og = w.fake.lastState(featureId(w.gladys, PALE_ALE, 'original_gravity_sg'));
  assert.ok(og > 1.045 && og < 1.05, `og ${og}`);
  assert.ok(w.fake.lastState(featureId(w.gladys, PALE_ALE, 'abv')) > 4);
});

test('the container reads the cloud on its own timer, without the core polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = createClock();
  const w = await world(t, { clock, timers: true });
  await createAll(w);
  assert.equal(w.cloud.count('GetHydrometers'), 1);
  w.cloud.send(PALE_ALE, { gravity: 1011.9 }, clock.now());
  clock.advance(15 * 60_000);
  t.mock.timers.tick(15 * 60_000);
  await w.hub.cycling;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(w.cloud.count('GetHydrometers'), 2);
  assert.equal(w.fake.lastState(featureId(w.gladys, PALE_ALE, 'gravity_sg')), 1.0119);
});

test("the core's onPoll costs no request within the period", async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  await createAll(w);
  const device = w.fake.discoveredDevices[0];
  clock.advance(60_000);
  await w.fake.poll(device);
  assert.equal(w.cloud.count('GetHydrometers'), 1);
  clock.advance(14 * 60_000);
  await w.fake.poll(device);
  assert.equal(w.cloud.count('GetHydrometers'), 2);
});

test('a restart reuses the token, the history and the alert memory', async (t) => {
  const clock = createClock();
  const first = await createWorld({ clock });
  await createAll(first);
  const events = first.fake.sceneEvents.length;
  assert.ok(events > 0);
  await first.app.stop();

  const cloud = first.cloud;
  const second = await world(t, {
    clock,
    cloud,
    dataDir: first.dataDir,
    devices: first.gladys.devices,
  });
  assert.equal(cloud.count('/connect/token'), 1, 'the saved token is reused');
  assert.equal(cloud.count('GetTelemetry'), 2, 'the history is not asked again');
  await createAll(second);
  assert.equal(second.fake.sceneEvents.length, 0, 'no alert repeated');
});

test('new credentials start from a clean state', async (t) => {
  const w = await world(t);
  await createAll(w);
  const other = new FakeRapt({ now: w.clock.now, username: 'other@example.com' });
  other.hydrometers = other.hydrometers.slice(1, 2);
  w.cloud.request = other.request;
  w.hub.request = other.request;
  await w.fake.configUpdated({ ...CONFIG, username: 'other@example.com' });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Cidre'],
  );
  assert.equal(other.count('/connect/token'), 1);
});

test('a wrong secret says so in the configuration screen, as a four-language object', async (t) => {
  const w = await world(t, { config: { ...CONFIG, api_secret: 'wrong' } });
  const status = w.fake.connectionStatus;
  assert.equal(status.connected, false);
  assert.deepEqual(Object.keys(status.message).sort(), ['de', 'en', 'es', 'fr']);
  assert.match(status.message.fr, /secret d'API refusé/);
  assert.equal(w.fake.discoveredDevices.length, 0);
});

test('without credentials, nothing is requested and the status says what to do', async (t) => {
  const w = await world(t, { config: {} });
  assert.equal(w.cloud.requests.length, 0);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /API secret/);
});

test('a Pill that stops sending turns unreachable and its values are no longer republished', async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  await createAll(w);
  clock.advance(7 * 3600_000);
  await w.hub.refresh();
  assert.deepEqual(
    w.fake.transports.slice(-2).map((e) => e.transport),
    ['unreachable', 'unreachable'],
  );
  assert.equal(w.fake.lastState(featureId(w.gladys, PALE_ALE, 'reading_age')), 425);
});

test('a cloud failure, then its end', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.cloud.online = false;
  await w.hub.refresh();
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /does not answer/);
  w.cloud.online = true;
  await w.hub.refresh();
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
});

test('a 429 keeps the integration connected and waits for Retry-After', async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  w.cloud.rateLimitedUntil = clock.now() + 30 * 60_000;
  await w.hub.refresh();
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.match(w.fake.connectionStatus.message.en, /too many requests/);
  assert.equal(w.hub.nextDelay(), 30 * 60_000);
});

test('another gravity unit publishes new features, named with the unit', async (t) => {
  const w = await world(t);
  await createAll(w);
  await w.fake.configUpdated({
    ...CONFIG,
    gravity_unit: 'plato',
    temperature_unit: 'fahrenheit',
    language: 'fr',
  });
  const features = w.fake.discoveredDevices[0].features;
  assert.deepEqual(
    features.slice(0, 2).map((f) => [f.external_id.split(':').at(-1), f.name]),
    [
      ['gravity_plato', 'Densité (°P)'],
      ['original_gravity_plato', 'Densité initiale (°P)'],
    ],
  );
  const temperature = features.find((f) => f.external_id.endsWith(':temperature'));
  assert.equal(temperature.unit, 'fahrenheit');
  assert.equal(temperature.min, 14);
});

test('scene events: the end of the fermentation, a low battery, once each', async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  await createAll(w);
  const events = w.fake.sceneEvents.map((e) => [
    e.key,
    e.data.device,
    e.data.hours ?? e.data.battery,
  ]);
  // The plateau already reached when the Pill is added (12, 24 h) is only noted.
  assert.deepEqual(events, [['battery_low', deviceId(w.gladys, CIDRE), 19]]);
  // Hours later, the plateau goes on: 48 h.
  for (let i = 0; i < 48; i += 1) {
    clock.advance(15 * 60_000);
    w.cloud.send(PALE_ALE, { gravity: 1012.3 }, clock.now());
    await w.hub.refresh();
  }
  assert.deepEqual(
    w.fake.sceneEvents.slice(1).map((e) => [e.key, e.data.hours]),
    [['gravity_stable', '48']],
  );
  assert.equal(w.fake.sceneEvents[1].data.abv, w.hub.view(w.hub.pills.get(PALE_ALE)).abv);
});

test('a temperature out of range fires its trigger with the direction', async (t) => {
  const clock = createClock();
  const w = await world(t, {
    clock,
    config: { ...CONFIG, temperature_low: 17, temperature_high: 22 },
  });
  await createAll(w, [CIDRE]);
  const event = w.fake.sceneEvents.find((e) => e.key === 'temperature_out_of_range');
  assert.deepEqual(event.data, {
    device: deviceId(w.gladys, CIDRE),
    direction: 'too_low',
    temperature: 16.1,
    limit: 17,
  });
});

test('a reconnection of Gladys sends everything again, without a request', async (t) => {
  const w = await world(t);
  await createAll(w);
  const requests = w.cloud.requests.length;
  const states = w.fake.states.length;
  await w.gladys.disconnect();
  await w.gladys.connect();
  assert.equal(w.cloud.requests.length, requests);
  assert.ok(w.fake.states.length > states);
});

test('the secret never reaches the saved file', async (t) => {
  const { readFile } = await import('node:fs/promises');
  const w = await world(t);
  await w.hub.store.flush();
  const saved = await readFile(`${w.dataDir}/rapt-state.json`, 'utf8');
  assert.ok(!saved.includes(API_SECRET));
  assert.ok(!saved.includes('brewer@example.com'));
});

test('a telemetry refused or busy does not hold back the readings', async (t) => {
  for (const status of [403, 503]) {
    const clock = createClock();
    const cloud = new FakeRapt({ now: clock.now });
    cloud.telemetryError = status;
    const w = await world(t, { clock, cloud });
    await createAll(w, [PALE_ALE]);
    assert.equal(w.fake.connectionStatus.connected, true, String(status));
    assert.equal(w.hub.error, null, String(status));
    assert.ok(w.fake.lastState(featureId(w.gladys, PALE_ALE, 'gravity_sg')) > 1, String(status));
    // Refused: the history starts now; busy: it is asked again later.
    assert.equal(w.hub.pills.get(PALE_ALE).seeded, status === 403, String(status));
  }
});
