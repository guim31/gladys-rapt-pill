// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake RAPT cloud, a temporary
// /data and a manual clock, with the integration wired on top through
// registerHandlers. No timer runs unless `timers: true` (with node:test mock
// timers): the tests read the cloud with `world.hub.refresh()`.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { API_SECRET, CIDRE, FakeRapt, PALE_ALE, USERNAME } from './fakeRapt.js';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const CONFIG = {
  username: USERNAME,
  api_secret: API_SECRET,
  language: 'en',
};

/** A manual clock, shared by the hub and the fake cloud. */
export function createClock(start = Date.UTC(2026, 9, 12, 10, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export async function createWorld({
  clock = createClock(),
  cloud,
  config = CONFIG,
  devices = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-rapt-')),
  timings = {},
  timers = false,
} = {}) {
  const rapt = cloud ?? new FakeRapt({ now: clock.now });
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    request: rapt.request,
    timers,
    timings,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, cloud: rapt, app, hub: app.hub, clock, dataDir };
}

export const deviceId = (gladys, id) => gladys.externalIds('rapt-pill', id).device;
export const featureId = (gladys, id, key) => gladys.externalIds('rapt-pill', id).feature(key);

/** Add discovered devices in Gladys, as the user would (all by default). */
export async function createAll(world, ids) {
  for (const device of world.fake.discoveredDevices) {
    const id = device.params.find((p) => p.name === 'RAPT_HYDROMETER_ID').value;
    if (!ids || ids.includes(id)) {
      await world.fake.deviceCreated(device);
    }
  }
}

export { FakeRapt, USERNAME, API_SECRET, PALE_ALE, CIDRE };
