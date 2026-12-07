// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BATTERY_THRESHOLDS,
  DEFAULT_CONFIG,
  GRAVITY_UNITS,
  LANGUAGES,
  REFRESH_MINUTES,
  TEMPERATURE_UNITS,
} from '../src/config.js';
import { DIRECTIONS, STABLE_HOURS } from '../src/alerts.js';
import { OUTPUT_KEYS, SCENE_ACTION_KEY } from '../src/scenes.js';
import { HIDE_OPTIONS } from '../src/widgets.js';
import { WIDGET_KEY } from '../src/hub.js';
import { WIDGETS } from '../src/widgets.js';
import { createWorld } from './helpers/world.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

// Every list of form fields the manifest can declare (same field grammar).
const allFields = [
  ...(manifest.config_schema ?? []),
  ...[
    ...(manifest.actions ?? []),
    ...(manifest.scene_triggers ?? []),
    ...(manifest.scene_actions ?? []),
  ].flatMap((item) => item.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((widget) => widget.settings ?? []),
];

const CAPABILITY_MIN_GLADYS_VERSION = [5, 1, 0];
const CATEGORIES_MIN_GLADYS_VERSION = [4, 86, 0];

const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

function isAtLeast(version, required) {
  for (let i = 0; i < required.length; i += 1) {
    if (version[i] !== required[i]) {
      return version[i] > required[i];
    }
  }
  return true;
}

test('identity: name, image, cover, cloud transport, leisure category', () => {
  assert.equal(manifest.name, 'RAPT Pill');
  assert.equal(manifest.type, 'device');
  assert.match(manifest.docker_image, /^ghcr\.io\/guim31\/gladys-rapt-pill:/);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-rapt-pill/main/cover.png',
  );
  assert.deepEqual(manifest.transports, ['cloud']);
  assert.deepEqual(manifest.categories, ['leisure']);
  assert.equal(manifest.network_discovery, undefined);
});

test('every manifest action has a handler', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  for (const action of manifest.actions) {
    const ack = await world.fake.action(action.key, {});
    assert.equal(ack.success, true, `${action.key}: ${ack.error}`);
  }
  assert.deepEqual(keysOf(manifest.actions), ['test_connection']);
});

test('declaring catalog categories requires Gladys >= 4.86.0', () => {
  assert.ok(manifest.categories.length >= 1 && manifest.categories.length <= 3);
  assert.ok(isAtLeast(minGladysVersion(), CATEGORIES_MIN_GLADYS_VERSION));
});

test('triggers, scene action and widget require Gladys >= 5.1.0', () => {
  assert.ok(isAtLeast(minGladysVersion(), CAPABILITY_MIN_GLADYS_VERSION));
  // No widget button opens a form (Gladys#3168): 5.1.0 is enough.
  assert.equal(manifest.gladys_version, '>=5.1.0');
});

test('the scene triggers are the ones the hub fires, with their filters and variables', () => {
  assert.deepEqual(keysOf(manifest.scene_triggers), [
    'gravity_stable',
    'temperature_out_of_range',
    'battery_low',
  ]);
  const trigger = (key) => manifest.scene_triggers.find((item) => item.key === key);
  const options = (field) => field.options.map((o) => o.value);
  assert.deepEqual(
    options(trigger('gravity_stable').fields.find((f) => f.key === 'hours')),
    STABLE_HOURS.map(String),
  );
  assert.deepEqual(
    options(trigger('temperature_out_of_range').fields.find((f) => f.key === 'direction')),
    DIRECTIONS,
  );
  assert.deepEqual(keysOf(trigger('gravity_stable').variables), [
    'hours',
    'gravity',
    'abv',
    'attenuation',
  ]);
  assert.deepEqual(keysOf(trigger('temperature_out_of_range').variables), [
    'direction',
    'temperature',
    'limit',
  ]);
  assert.deepEqual(keysOf(trigger('battery_low').variables), ['battery']);
});

test('the scene action has a handler and declares its outputs', async (t) => {
  assert.deepEqual(keysOf(manifest.scene_actions), [SCENE_ACTION_KEY]);
  assert.deepEqual(keysOf(manifest.scene_actions[0].outputs), OUTPUT_KEYS);
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = world.fake.discoveredDevices[0].external_id;
  const ack = await world.fake.sceneAction(SCENE_ACTION_KEY, { device });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(Object.keys(ack.data.outputs), OUTPUT_KEYS);
});

test('every widgets key has a handler', async (t) => {
  assert.deepEqual(keysOf(manifest.widgets), [WIDGET_KEY]);
  assert.deepEqual(Object.keys(WIDGETS), [WIDGET_KEY]);
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {} });
  assert.equal(ack.success, true, ack.error);
});

test('config_schema defaults and options stay consistent with the code', () => {
  for (const field of manifest.config_schema) {
    if (field.default !== undefined) {
      assert.equal(
        DEFAULT_CONFIG[field.key],
        field.default,
        `DEFAULT_CONFIG.${field.key} must match the manifest default`,
      );
    }
  }
  const options = (key) =>
    manifest.config_schema.find((f) => f.key === key).options.map((o) => o.value);
  assert.deepEqual(options('language'), LANGUAGES);
  assert.deepEqual(options('refresh_minutes'), REFRESH_MINUTES);
  assert.deepEqual(options('gravity_unit'), GRAVITY_UNITS);
  assert.deepEqual(options('temperature_unit'), TEMPERATURE_UNITS);
  assert.deepEqual(options('battery_low'), BATTERY_THRESHOLDS);
  assert.deepEqual(
    manifest.widgets[0].settings.find((f) => f.key === 'hide').options.map((o) => o.value),
    HIDE_OPTIONS,
  );
  assert.deepEqual(
    Object.keys(DEFAULT_CONFIG).sort(),
    manifest.config_schema
      .filter((f) => f.type !== 'section')
      .map((f) => f.key)
      .sort(),
  );
  const secret = manifest.config_schema.find((f) => f.key === 'api_secret');
  assert.equal(secret.type, 'secret', 'the API secret is a secret field');
});

test('section fields are purely presentational', () => {
  const sections = manifest.config_schema.filter((f) => f.type === 'section');
  assert.ok(sections.length > 0);
  for (const section of sections) {
    assert.equal(section.required, undefined);
    assert.equal(section.default, undefined);
    assert.equal(section.placeholder, undefined);
    assert.ok(!(section.key in DEFAULT_CONFIG));
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//, 'section links must be https');
    }
  }
});

test('dynamic selects declare a source and no static options', () => {
  const dynamicSelects = allFields.filter((f) => f.source !== undefined);
  assert.ok(dynamicSelects.length > 0);
  for (const field of dynamicSelects) {
    assert.equal(field.source, 'devices');
    assert.equal(field.options, undefined);
  }
});

test('number fields have integer bounds and defaults (the form has no step)', () => {
  for (const field of allFields.filter((f) => f.type === 'number')) {
    for (const key of ['min', 'max', 'default']) {
      if (field[key] !== undefined) {
        assert.ok(Number.isInteger(field[key]), `field "${field.key}".${key} must be an integer`);
      }
    }
  }
});

test('actions declare no secret field, no required field (no default is applied)', () => {
  // Gladys#3154/#3155: a secret in an action form cannot be filled, and an
  // action applies no default while enforcing `required`.
  for (const action of manifest.actions ?? []) {
    for (const field of action.fields ?? []) {
      assert.notEqual(field.type, 'secret');
      assert.notEqual(field.required, true);
    }
  }
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version, 'manifest version must match package.json');
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(
      text.length >= 10 && text.length <= 100,
      `description.${lang} has ${text.length} characters (10 to 100 allowed)`,
    );
  }
});
