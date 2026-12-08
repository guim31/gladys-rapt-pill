// -----------------------------------------------------------------------------
// The "Test the connection" button and the scene action: a success is green
// (resolved), every failure red (thrown, the message in four languages).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIDRE, CONFIG, createAll, createClock, createWorld, deviceId } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('test the connection: the Pills and the requests of the hour', async (t) => {
  const w = await world(t);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /^Connecté : 2 Pill\(s\) \(Pale ale, Cidre\)\./);
});

test('test the connection: a wrong secret is an error', async (t) => {
  const w = await world(t, { config: { ...CONFIG, api_secret: 'wrong' } });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Échec de la connexion : e-mail ou secret d'API refusé/);
  assert.equal(Object.keys(ack.error).length, 4);
});

test('test the connection: without credentials, an error', async (t) => {
  const w = await world(t, { config: {} });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /API secret/);
});

test('read the fermentation: the outputs of a Pill, in the units of the configuration', async (t) => {
  const w = await world(t, {
    config: { ...CONFIG, gravity_unit: 'plato', temperature_unit: 'fahrenheit' },
  });
  await createAll(w);
  const ack = await w.fake.sceneAction('read_fermentation', { device: deviceId(w.gladys, CIDRE) });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    gravity: 8,
    original_gravity: 13.8,
    abv: 3.19,
    attenuation: 43.4,
    temperature: 61,
    battery: 19,
    stable_hours: 0,
  });
});

test('read the fermentation: an unknown Pill and a stale reading are errors', async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  let ack = await w.fake.sceneAction('read_fermentation', {
    device: 'ext:test-integration:rapt-pill:nope',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pas \(plus\) dans le compte RAPT/);
  clock.advance(7 * 3600_000);
  ack = await w.fake.sceneAction('read_fermentation', { device: deviceId(w.gladys, CIDRE) });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun relevé récent/);
});
