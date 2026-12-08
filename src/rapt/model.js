// -----------------------------------------------------------------------------
// What the RAPT API says, and what a brewer reads from it. Pure: no clock, no
// network.
//
// Units of the API (HydrometerModel / HydrometerTelemetryModel of the
// Swagger, which does not state them; the community clients agree):
//   - `gravity` in gravity points, 1050.2 for 1.0502 SG (rapt-brewing-hacs,
//     rapt2mqtt, rapt-predict). A value between 0.5 and 2 is taken as SG, and
//     between 0 and 50 as degrees Plato (an account set to Plato or Brix, as
//     rapt2mqtt allows): both are converted, every value is kept in SG here.
//   - `temperature` in °C (the external-device telemetry of the same API is
//     sent in °C), `battery` in %, `rssi` in dBm.
//   - dates in ISO 8601; a date without a zone is UTC.
//
// Brewing formulas (the usual homebrew approximations, also used by
// Brewfather and the RAPT app):
//   - Plato from SG: 135.997 SG³ − 630.272 SG² + 1111.14 SG − 616.868;
//   - Brix from SG: ((182.4601 SG − 775.6821) SG + 1262.7794) SG − 669.5622;
//   - SG from Plato: 1 + P / (258.6 − (P / 258.2) × 227.1);
//   - ABV: (OG − SG) × 131.25;
//   - apparent attenuation: (OG − SG) / (OG − 1) × 100.
// -----------------------------------------------------------------------------

// A Pill floats in wort, beer, wine or water: anything else is an artefact
// (out of the liquid, lying flat, calibration lost).
export const SG_MIN = 0.95;
export const SG_MAX = 1.25;
const TEMPERATURE_MIN_C = -20;
const TEMPERATURE_MAX_C = 110;

// A rise of the gravity by this much over the lowest value since the
// original gravity means a new wort: the Pill was moved to a new batch.
export const NEW_BATCH_RISE = 0.01;
// The fermentation counts as started once the gravity fell this much.
export const FERMENTING_DROP = 0.005;
// Two gravities within this band count as "the same": a Pill reads ±0.001
// with the CO₂ bubbles and the temperature swings of a fermenter.
export const STABLE_TOLERANCE = 0.002;

// `+ 0` turns a -0 (Plato of pure water) into 0.
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits + 0;

export const platoToSg = (plato) => 1 + plato / (258.6 - (plato / 258.2) * 227.1);
export const sgToPlato = (sg) => 135.997 * sg ** 3 - 630.272 * sg ** 2 + 1111.14 * sg - 616.868;
export const sgToBrix = (sg) => ((182.4601 * sg - 775.6821) * sg + 1262.7794) * sg - 669.5622;
export const celsiusToFahrenheit = (c) => (c * 9) / 5 + 32;

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The gravity of an API value, in SG, or null when it makes no sense. */
export function gravityToSg(raw) {
  const value = finite(raw);
  if (value === null) {
    return null;
  }
  let sg = null;
  if (value >= 500 && value <= 1500) {
    sg = value / 1000;
  } else if (value >= 0.5 && value < 2) {
    sg = value;
  } else if (value > 0 && value <= 50) {
    sg = platoToSg(value);
  }
  return sg !== null && sg >= SG_MIN && sg <= SG_MAX ? round(sg, 4) : null;
}

/** A gravity in SG, expressed in the unit of the configuration. */
export function gravityIn(sg, unit) {
  if (unit === 'plato') {
    return round(sgToPlato(sg), 1);
  }
  if (unit === 'brix') {
    return round(sgToBrix(sg), 1);
  }
  return round(sg, 4);
}

/** A temperature in °C, expressed in the unit of the configuration. */
export const temperatureIn = (celsius, unit) =>
  round(unit === 'fahrenheit' ? celsiusToFahrenheit(celsius) : celsius, 1);

/** An API date as epoch ms (a date without a zone is UTC), or null. */
export function parseDate(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  const text = raw.trim();
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
  const ms = Date.parse(zoned);
  return Number.isNaN(ms) ? null : ms;
}

function temperatureOf(raw) {
  const value = finite(raw);
  return value !== null && value >= TEMPERATURE_MIN_C && value <= TEMPERATURE_MAX_C
    ? round(value, 2)
    : null;
}

function batteryOf(raw) {
  const value = finite(raw);
  return value === null ? null : Math.round(Math.min(100, Math.max(0, value)));
}

function rssiOf(raw) {
  const value = finite(raw);
  // 0 is what a Pill never sent a value for.
  return value === null || value >= 0 || value < -130 ? null : Math.round(value);
}

/**
 * One hydrometer of GetHydrometers, or null when it is not one the
 * integration shows (deleted, no id).
 */
export function parseHydrometer(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') {
    return null;
  }
  if (raw.deleted === true) {
    return null;
  }
  if (raw.deviceType !== undefined && raw.deviceType !== null && raw.deviceType !== 'Hydrometer') {
    return null;
  }
  const session =
    raw.activeProfileSession && typeof raw.activeProfileSession === 'object'
      ? raw.activeProfileSession
      : null;
  // A Pill that never sent anything has zeros everywhere, not readings.
  const blank =
    finite(raw.gravity) === 0 && finite(raw.temperature) === 0 && finite(raw.battery) === 0;
  const sessionLive = session && session.deleted !== true && !parseDate(session.endDate);
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    serial: typeof raw.serialNumber === 'string' ? raw.serialNumber : '',
    firmware: typeof raw.firmwareVersion === 'string' ? raw.firmwareVersion : '',
    disabled: raw.disabled === true,
    reading: {
      at: parseDate(raw.lastActivityTime),
      sg: blank ? null : gravityToSg(raw.gravity),
      temperature: blank ? null : temperatureOf(raw.temperature),
      battery: blank ? null : batteryOf(raw.battery),
      rssi: rssiOf(raw.rssi),
    },
    session: sessionLive
      ? {
          id: typeof session.id === 'string' ? session.id : null,
          name: typeof session.name === 'string' ? session.name.trim() : '',
          startedAt: parseDate(session.startDate),
          og: gravityToSg(session.originalGravity),
        }
      : null,
  };
}

/** One telemetry record of GetTelemetry: `{ at, sg }`, or null. */
export function parseTelemetry(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const at = parseDate(raw.createdOn);
  const sg = gravityToSg(raw.gravity);
  return at === null || sg === null ? null : { at, sg };
}

// --- Fermentation ---------------------------------------------------------------

/**
 * The original gravity a Pill saw on its own: the highest gravity of the
 * batch, a new batch starting when the gravity rises well above its lowest
 * point. `track` is `{ og, low }` (SG), updated in place and returned.
 */
export function trackOriginalGravity(track, sg) {
  const state = track ?? { og: null, low: null };
  if (state.og === null || sg > state.og || sg >= state.low + NEW_BATCH_RISE) {
    state.og = sg;
    state.low = sg;
  } else if (sg < state.low) {
    state.low = sg;
  }
  return state;
}

/** ABV (%) and apparent attenuation (%) from OG and SG, null when meaningless. */
export function fermentation(og, sg) {
  if (og === null || sg === null || og <= 1) {
    return { abv: null, attenuation: null };
  }
  const drop = Math.max(0, og - sg);
  return {
    abv: round(drop * 131.25, 2),
    attenuation: og - 1 >= 0.005 ? round(Math.min(150, (drop / (og - 1)) * 100), 1) : null,
  };
}

/**
 * Since when the gravity holds still: the date of the oldest point of the
 * history from which every later gravity lies within STABLE_TOLERANCE.
 * `history` is `[[at, sg], …]` sorted by date. Null with fewer than two points.
 */
export function stableSince(history) {
  if (!Array.isArray(history) || history.length < 2) {
    return null;
  }
  let low = Infinity;
  let high = -Infinity;
  let since = null;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const sg = history[i][1];
    low = Math.min(low, sg);
    high = Math.max(high, sg);
    if (high - low > STABLE_TOLERANCE + 1e-9) {
      break;
    }
    since = history[i][0];
  }
  return since === history.at(-1)[0] ? null : since;
}
