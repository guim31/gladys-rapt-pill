// -----------------------------------------------------------------------------
// The `fermentation` widget: valid for the core (validateWidgetContent), its
// bound features exist on the device, its blocks can be hidden, and it shows
// the name the user gave in Gladys.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { CONFIG, PALE_ALE, createAll, createWorld, deviceId } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, settings, language = 'en') {
  const ack = await w.fake.widgetGet('fermentation', { settings, language });
  assert.equal(ack.success, true, ack.error);
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  return ack.data.content;
}

test('one Pill: four tiles, the gravity curve and the details, in every language', async (t) => {
  const w = await world(t);
  await createAll(w);
  for (const language of ['en', 'fr', 'de', 'es']) {
    const c = await content(w, { device: deviceId(w.gladys, PALE_ALE) }, language);
    assert.deepEqual(
      c.components.map((x) => x.type),
      ['text', 'value', 'value', 'value', 'value', 'chart', 'status'],
    );
    // The curve is bound to a feature of the published device.
    const features = w.fake.discoveredDevices[0].features.map((f) => f.external_id);
    assert.ok(features.includes(c.components[5].device_features[0]));
  }
  const c = await content(w, { device: deviceId(w.gladys, PALE_ALE) }, 'fr');
  assert.deepEqual(
    c.components[6].items.map((i) => i.value),
    ['1,049', 'Stable depuis 38 h', '87 %', '-67 dBm', 'il y a 5 min'],
  );
});

test('the curve and the details can be hidden', async (t) => {
  const w = await world(t);
  await createAll(w);
  const c = await content(w, { device: deviceId(w.gladys, PALE_ALE), hide: ['chart', 'details'] });
  assert.deepEqual(
    c.components.map((x) => x.type),
    ['text', 'value', 'value', 'value', 'value'],
  );
});

test('every Pill: one row each, with the name given in Gladys', async (t) => {
  const w = await world(t, { config: { ...CONFIG, gravity_unit: 'plato' } });
  await createAll(w);
  const device = w.gladys.devices.find((d) => d.external_id === deviceId(w.gladys, PALE_ALE));
  await w.fake.deviceUpdated({ ...device, name: 'Fermenteur 1' });
  const c = await content(w, {});
  assert.deepEqual(c.components[0].items, [
    { label: 'Fermenteur 1', icon: 'droplet', value: '3.2 °P · 4.8 % · 19.6 °C', color: 'success' },
    { label: 'Cidre', icon: 'droplet', value: '8.0 °P · 3.2 % · 16.1 °C', color: 'info' },
  ]);
});

test('without credentials, an unknown Pill, a cloud error: a message', async (t) => {
  const none = await world(t, { config: {} });
  assert.match((await content(none, {})).components[0].text, /API secret/);
  const w = await world(t);
  assert.match(
    (await content(w, { device: 'ext:test-integration:rapt-pill:nope' })).components[0].text,
    /no longer in the RAPT account/,
  );
  w.cloud.online = false;
  await w.hub.refresh();
  const c = await content(w, {});
  assert.match(c.components[0].text, /RAPT cloud: the RAPT cloud does not answer/);
});
