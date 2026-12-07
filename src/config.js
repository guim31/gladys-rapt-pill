// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Gravity units offered to the user; the API value is converted from SG.
export const GRAVITY_UNITS = ['sg', 'plato', 'brix'];
export const TEMPERATURE_UNITS = ['celsius', 'fahrenheit'];

// Minutes between two readings of the RAPT cloud. A Pill sends every 15
// minutes by default (its interval is set in the RAPT app, 15 minutes at
// least on Wi-Fi): five minutes is the floor, reading faster only reads the
// same values again.
export const REFRESH_MINUTES = ['5', '10', '15', '30', '60'];

// Battery level (%) under which the "battery low" trigger fires.
export const BATTERY_THRESHOLDS = ['10', '20', '30'];

export const DEFAULT_CONFIG = {
  username: '',
  api_secret: '',
  gravity_unit: 'sg',
  temperature_unit: 'celsius',
  refresh_minutes: '15',
  temperature_low: 15,
  temperature_high: 25,
  battery_low: '20',
  language: 'fr',
};

/**
 * A number of the form, or the default: Gladys gives numbers, but a value
 * typed by hand in an older core may arrive as a string ("18,5").
 */
function numberOf(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim().replace(',', '.'));
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };
  // Copied from the RAPT app: surrounding blanks are never part of them.
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');

  const temperatureUnit = pick('temperature_unit', TEMPERATURE_UNITS);
  let low = numberOf(source.temperature_low, DEFAULT_CONFIG.temperature_low);
  let high = numberOf(source.temperature_high, DEFAULT_CONFIG.temperature_high);
  if (low > high) {
    // Typed the wrong way round: the range is still meant.
    [low, high] = [high, low];
  }

  return {
    username: text('username'),
    apiSecret: text('api_secret'),
    gravityUnit: pick('gravity_unit', GRAVITY_UNITS),
    temperatureUnit,
    refreshMs: Number(pick('refresh_minutes', REFRESH_MINUTES)) * 60_000,
    // In the temperature unit of the configuration.
    temperatureLow: low,
    temperatureHigh: high,
    batteryLow: Number(pick('battery_low', BATTERY_THRESHOLDS)),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}

/** Both credentials are typed. */
export const hasCredentials = (config) => Boolean(config.username && config.apiSecret);
