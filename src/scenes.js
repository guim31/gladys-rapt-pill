// -----------------------------------------------------------------------------
// Scene action (manifest `scene_actions`): `read_fermentation`.
//
// The use case: a morning message "Pale ale: 1.012, 5.1 %, stable for 30 h"
// built from the outputs, or a scene that turns the fermentation chamber
// off once `stable_hours` passes 72. The values come from the last reading
// of the hub (no request to the RAPT cloud), in the units of the
// configuration. A Pill out of the account, or without a recent reading,
// fails the action (red in Gladys): a scene never gets stale numbers.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { ACTION_TEXT, ActionFailure } from './texts.js';

const logger = createLogger({ name: 'rapt-scenes' });

export const SCENE_ACTION_KEY = 'read_fermentation';
export const OUTPUT_KEYS = [
  'gravity',
  'original_gravity',
  'abv',
  'attenuation',
  'temperature',
  'battery',
  'stable_hours',
];

/**
 * @param {object} hub the RAPT hub
 * @param {{ device?: string }} fields the resolved fields of the action
 */
export function readFermentation(hub, fields = {}) {
  if (!hub.client) {
    throw new ActionFailure(ACTION_TEXT.noCredentials);
  }
  const pill = fields.device ? hub.pillOf(fields.device) : null;
  if (!pill) {
    throw new ActionFailure(ACTION_TEXT.unknownPill);
  }
  const view = hub.view(pill);
  if (!view.fresh || view.gravity === null) {
    throw new ActionFailure(ACTION_TEXT.noReading);
  }
  logger.info(`Scene action: fermentation of ${hub.displayName(pill)} read`);
  return {
    gravity: view.gravity,
    original_gravity: view.originalGravity,
    abv: view.abv,
    attenuation: view.attenuation,
    temperature: view.temperature,
    battery: view.battery,
    // Whole hours, 0 while the gravity still moves.
    stable_hours: view.stableHours === null ? 0 : Math.floor(view.stableHours),
  };
}
