// -----------------------------------------------------------------------------
// The scene triggers: each fires once per transition, never again while the
// situation lasts, and is armed again when it ends.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts, loadAlerts, newAlerts, undoAlert } from '../src/alerts.js';
import { normalizeConfig } from '../src/config.js';

const H = 3600_000;
const config = normalizeConfig({ temperature_low: 15, temperature_high: 22, battery_low: '20' });
const view = (overrides) => ({
  fresh: true,
  at: 100 * H,
  sg: 1.012,
  og: 1.05,
  stableSince: null,
  temperature: 19,
  battery: 80,
  ...overrides,
});
const keys = (result) => result.events.map((e) => `${e.key}:${JSON.stringify(e.data)}`);

test('gravity stable: one event per duration reached, again after a broken plateau', () => {
  const alerts = newAlerts();
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 90 * H }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 86 * H }), config)), [
    'gravity_stable:{"hours":"12"}',
  ]);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 87 * H }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 40 * H }), config)), [
    'gravity_stable:{"hours":"24"}',
    'gravity_stable:{"hours":"48"}',
  ]);
  // The gravity moved again (dry hopping): the plateau starts over.
  evaluateAlerts(alerts, view({ stableSince: null }), config);
  assert.deepEqual(alerts.stableFired, []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 80 * H }), config)), [
    'gravity_stable:{"hours":"12"}',
  ]);
});

test('gravity stable: not for a Pill resting in water, nor on a stale reading', () => {
  const alerts = newAlerts();
  const water = view({ sg: 1.0, og: 1.002, stableSince: 0 });
  assert.deepEqual(keys(evaluateAlerts(alerts, water, config)), []);
  const stale = view({ fresh: false, stableSince: 0 });
  assert.deepEqual(keys(evaluateAlerts(alerts, stale, config)), []);
});

test('temperature out of range: once when it leaves, armed again 0.5° inside', () => {
  const alerts = newAlerts();
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 19 }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 22.4 }), config)), [
    'temperature_out_of_range:{"direction":"too_high","temperature":22.4,"limit":22}',
  ]);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 23 }), config)), []);
  // Back to 21.8: inside, but not 0.5° inside: still "too high".
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 21.8 }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 22.3 }), config)), []);
  evaluateAlerts(alerts, view({ temperature: 21 }), config);
  assert.equal(alerts.temperature, 'ok');
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ temperature: 14.5 }), config)), [
    'temperature_out_of_range:{"direction":"too_low","temperature":14.5,"limit":15}',
  ]);
  // A first reading already out of range fires.
  assert.equal(evaluateAlerts(newAlerts(), view({ temperature: 30 }), config).events.length, 1);
});

test('battery low: once at the threshold, armed again 10 points above', () => {
  const alerts = newAlerts();
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ battery: 21 }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ battery: 20 }), config)), [
    'battery_low:{"battery":20}',
  ]);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ battery: 12 }), config)), []);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ battery: 25 }), config)), []);
  assert.equal(alerts.batteryLow, true);
  evaluateAlerts(alerts, view({ battery: 100 }), config);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ battery: 19 }), config)), [
    'battery_low:{"battery":19}',
  ]);
});

test('a saved alert memory is read back, a damaged one ignored', () => {
  assert.deepEqual(
    loadAlerts({ stableFired: [12, 99], temperature: 'too_low', batteryLow: true }),
    {
      stableFired: [12],
      temperature: 'too_low',
      batteryLow: true,
      primed: false,
    },
  );
  assert.deepEqual(loadAlerts('garbage'), newAlerts());
});

test('gravity stable: a plateau already reached when first seen is noted, not sent', () => {
  const alerts = newAlerts();
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 0 }), config)), []);
  assert.deepEqual(alerts.stableFired, [12, 24, 48, 72]);
});

test('gravity stable: a reading without gravity keeps the durations already sent', () => {
  const alerts = newAlerts();
  evaluateAlerts(alerts, view({ stableSince: 90 * H }), config);
  evaluateAlerts(alerts, view({ stableSince: 86 * H }), config);
  evaluateAlerts(alerts, view({ sg: null, stableSince: null }), config);
  assert.deepEqual(alerts.stableFired, [12]);
  assert.deepEqual(keys(evaluateAlerts(alerts, view({ stableSince: 86 * H }), config)), []);
});

test('an event Gladys refused is forgotten, to be sent again', () => {
  const alerts = newAlerts();
  alerts.primed = true;
  const result = evaluateAlerts(
    alerts,
    view({ stableSince: 80 * H, temperature: 30, battery: 10 }),
    config,
  );
  for (const { key, data } of result.events) {
    undoAlert(alerts, key, data, null);
  }
  assert.deepEqual(alerts.stableFired, []);
  assert.equal(alerts.temperature, null);
  assert.equal(alerts.batteryLow, false);
  assert.equal(
    evaluateAlerts(alerts, view({ stableSince: 80 * H, temperature: 30, battery: 10 }), config)
      .events.length,
    3,
  );
});
