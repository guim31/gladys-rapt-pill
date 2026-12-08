// -----------------------------------------------------------------------------
// The brewing arithmetic and the parsing of the API answers: gravity units,
// dates without a zone, the original gravity learnt from the readings, ABV,
// attenuation, and the plateau of the gravity.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fermentation,
  gravityIn,
  gravityToSg,
  parseDate,
  parseHydrometer,
  parseTelemetry,
  stableSince,
  temperatureIn,
  trackOriginalGravity,
} from '../src/rapt/model.js';
import { fixture } from './helpers/fakeRapt.js';

test('the gravity of the API is read in points, SG or Plato', () => {
  assert.equal(gravityToSg(1012.4), 1.0124);
  assert.equal(gravityToSg(1.05), 1.05);
  assert.equal(gravityToSg(12), 1.0484); // 12 °P
  for (const nonsense of [0, null, undefined, 'abc', -3, 300, 2000, NaN, 1300]) {
    assert.equal(gravityToSg(nonsense), null, String(nonsense));
  }
});

test('a gravity is shown in SG, Plato or Brix', () => {
  assert.equal(gravityIn(1.05, 'sg'), 1.05);
  assert.equal(gravityIn(1.05, 'plato'), 12.4);
  assert.equal(gravityIn(1.05, 'brix'), 12.4);
  assert.equal(gravityIn(1.012, 'plato'), 3.1);
  assert.equal(gravityIn(1, 'plato'), 0);
  assert.equal(temperatureIn(20, 'fahrenheit'), 68);
  assert.equal(temperatureIn(19.56, 'celsius'), 19.6);
});

test('a date without a zone is UTC', () => {
  assert.equal(parseDate('2026-10-12T09:48:30'), Date.UTC(2026, 9, 12, 9, 48, 30));
  assert.equal(parseDate('2026-10-12T09:48:30+00:00'), Date.UTC(2026, 9, 12, 9, 48, 30));
  assert.equal(parseDate('2026-10-12T11:48:30+02:00'), Date.UTC(2026, 9, 12, 9, 48, 30));
  assert.equal(parseDate(''), null);
  assert.equal(parseDate('not a date'), null);
});

test('the hydrometers of the fixture: the deleted one left out, the session read', () => {
  const [ale, cidre, deleted] = fixture('hydrometers').map(parseHydrometer);
  assert.equal(deleted, null);
  assert.equal(ale.name, 'Pale ale');
  assert.equal(ale.session, null);
  assert.deepEqual(ale.reading, {
    at: Date.UTC(2026, 9, 12, 9, 55),
    sg: 1.0124,
    temperature: 19.56,
    battery: 87,
    rssi: -67,
  });
  assert.equal(cidre.session.og, 1.056);
  assert.equal(cidre.session.name, 'Cidre brut 2026');
  assert.equal(cidre.reading.at, Date.UTC(2026, 9, 12, 9, 48, 30));
  assert.equal(parseHydrometer({ id: 'x', deviceType: 'BrewZilla' }), null);
  assert.equal(parseHydrometer(null), null);
  // A Pill that never sent anything: zeros, not readings.
  const blank = parseHydrometer({ ...fixture('hydrometers')[2], deleted: false, disabled: false });
  assert.deepEqual(blank.reading, {
    at: Date.UTC(2026, 0, 2, 8),
    sg: null,
    temperature: null,
    battery: null,
    rssi: null,
  });
  // A finished session gives no original gravity.
  const ended = parseHydrometer({
    ...fixture('hydrometers')[1],
    activeProfileSession: {
      ...fixture('hydrometers')[1].activeProfileSession,
      endDate: '2026-10-11T00:00:00Z',
    },
  });
  assert.equal(ended.session, null);
});

test('a telemetry record gives a date and a gravity', () => {
  assert.deepEqual(parseTelemetry(fixture('telemetry')[0]), {
    at: Date.UTC(2026, 9, 12, 9, 40),
    sg: 1.0126,
  });
  assert.equal(parseTelemetry({ createdOn: 'x', gravity: 1010 }), null);
});

test('the original gravity is the top of the batch, a new wort starts a new batch', () => {
  let track = null;
  for (const sg of [1.048, 1.05, 1.049, 1.03, 1.012, 1.013]) {
    track = trackOriginalGravity(track, sg);
  }
  assert.deepEqual(track, { og: 1.05, low: 1.012 });
  // The Pill moved to a new wort (lower than the previous one).
  track = trackOriginalGravity(track, 1.044);
  assert.deepEqual(track, { og: 1.044, low: 1.044 });
});

test('ABV and attenuation', () => {
  assert.deepEqual(fermentation(1.05, 1.01), { abv: 5.25, attenuation: 80 });
  assert.deepEqual(fermentation(1.05, 1.05), { abv: 0, attenuation: 0 });
  assert.deepEqual(fermentation(null, 1.01), { abv: null, attenuation: null });
  // Water: no attenuation.
  assert.deepEqual(fermentation(1.001, 1.0), { abv: 0.13, attenuation: null });
});

test('the plateau starts at the oldest point within ±0.001 of the later ones', () => {
  const h = (hours) => hours * 3600_000;
  const history = [
    [h(0), 1.05],
    [h(10), 1.03],
    [h(20), 1.0145],
    [h(30), 1.0125],
    [h(40), 1.012],
    [h(50), 1.0124],
    [h(60), 1.0121],
  ];
  assert.equal(stableSince(history), h(30));
  assert.equal(stableSince(history.slice(0, 3)), null);
  assert.equal(stableSince([[0, 1.01]]), null);
});
