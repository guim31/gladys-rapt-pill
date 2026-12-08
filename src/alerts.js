// -----------------------------------------------------------------------------
// Scene triggers (manifest `scene_triggers`): what a brewer wants to hear
// about without watching a curve. Pure: the hub gives the current view of a
// Pill and its alert memory, gets the events back and saves the memory under
// /data, so a restart never repeats an alert.
//
//   - `gravity_stable`: the gravity has held still (within ±0.001 SG) for 12,
//     24, 48 or 72 hours after a real drop: the usual sign of the end of the
//     fermentation, the moment to cold-crash or bottle. One event per
//     duration reached, the duration in the event (the scene filters it).
//     The core cannot do it: its conditions compare one state to a value,
//     they do not look at how long a curve has been flat.
//   - `temperature_out_of_range`: the temperature left the range of the
//     configuration — one event when it leaves, none while it stays out; it
//     must come back 0.5° inside the range to be armed again.
//   - `battery_low`: the battery fell to the threshold of the configuration;
//     armed again 10 points above it (a new battery, a recharge).
// -----------------------------------------------------------------------------

import { FERMENTING_DROP } from './rapt/model.js';

export const STABLE_HOURS = [12, 24, 48, 72];
export const DIRECTIONS = ['too_low', 'too_high'];
const TEMPERATURE_HYSTERESIS = 0.5;
const BATTERY_REARM = 10;
const HOUR_MS = 60 * 60_000;

export const newAlerts = () => ({
  stableFired: [],
  temperature: null,
  batteryLow: false,
  primed: false,
});

/** A saved alert memory, or a new one. */
export function loadAlerts(saved) {
  const alerts = newAlerts();
  if (saved && typeof saved === 'object') {
    if (Array.isArray(saved.stableFired)) {
      alerts.stableFired = saved.stableFired.filter((h) => STABLE_HOURS.includes(h));
    }
    if (saved.temperature === 'ok' || DIRECTIONS.includes(saved.temperature)) {
      alerts.temperature = saved.temperature;
    }
    alerts.batteryLow = saved.batteryLow === true;
    alerts.primed = saved.primed === true;
  }
  return alerts;
}

/** How many hours the gravity has held still, or null (not stable, or no fermentation). */
export function stableHours(view) {
  if (view.stableSince === null || view.sg === null || view.og === null || view.at === null) {
    return null;
  }
  if (view.og - view.sg < FERMENTING_DROP) {
    return null; // a Pill resting in water, or a fermentation not started
  }
  return Math.max(0, (view.at - view.stableSince) / HOUR_MS);
}

/**
 * The events of one reading.
 * @param {object} alerts alert memory of the Pill (updated in place)
 * @param {object} view { fresh, at, sg, og, stableSince, temperature, battery } (temperature in the configured unit)
 * @param {object} config normalized configuration
 * @returns {{ changed: boolean, events: Array<{ key: string, data: object }> }}
 */
export function evaluateAlerts(alerts, view, config) {
  const events = [];
  const before = JSON.stringify(alerts);
  if (!view.fresh) {
    return { changed: false, events };
  }

  const hours = stableHours(view);
  // A reading without gravity (Pill out of the liquid) breaks nothing; a
  // broken plateau forgets the durations it no longer reaches.
  if (view.sg !== null) {
    alerts.stableFired = alerts.stableFired.filter((h) => hours !== null && h <= hours);
  }
  if (hours !== null) {
    for (const threshold of STABLE_HOURS) {
      if (hours >= threshold && !alerts.stableFired.includes(threshold)) {
        alerts.stableFired.push(threshold);
        // The first look at a Pill (just added, old batch) only notes the
        // plateau already reached: no "stable 72 h" for a batch bottled long ago.
        if (alerts.primed) {
          events.push({ key: 'gravity_stable', data: { hours: String(threshold) } });
        }
      }
    }
  }
  if (view.sg !== null) {
    alerts.primed = true;
  }

  if (view.temperature !== null) {
    const { temperatureLow: low, temperatureHigh: high } = config;
    let state = alerts.temperature;
    if (view.temperature < low) {
      state = 'too_low';
    } else if (view.temperature > high) {
      state = 'too_high';
    } else if (
      state === null ||
      (view.temperature >= low + TEMPERATURE_HYSTERESIS &&
        view.temperature <= high - TEMPERATURE_HYSTERESIS)
    ) {
      state = 'ok';
    }
    if (DIRECTIONS.includes(state) && state !== alerts.temperature) {
      events.push({
        key: 'temperature_out_of_range',
        data: {
          direction: state,
          temperature: view.temperature,
          limit: state === 'too_low' ? low : high,
        },
      });
    }
    alerts.temperature = state;
  }

  if (view.battery !== null) {
    if (view.battery <= config.batteryLow && !alerts.batteryLow) {
      alerts.batteryLow = true;
      events.push({ key: 'battery_low', data: { battery: view.battery } });
    } else if (view.battery >= config.batteryLow + BATTERY_REARM) {
      alerts.batteryLow = false;
    }
  }

  return { changed: JSON.stringify(alerts) !== before, events };
}

/** Forgets an event Gladys did not take, so the next reading sends it again. */
export function undoAlert(alerts, key, data, previousTemperature) {
  if (key === 'gravity_stable') {
    alerts.stableFired = alerts.stableFired.filter((h) => String(h) !== data.hours);
  } else if (key === 'battery_low') {
    alerts.batteryLow = false;
  } else if (key === 'temperature_out_of_range') {
    alerts.temperature = previousTemperature;
  }
}
