// -----------------------------------------------------------------------------
// One Gladys device per RAPT Pill of the account.
//
// Identity: the hydrometer id of the RAPT cloud (a UUID), never the name:
// renaming the Pill in the RAPT app keeps the Gladys device and its history.
//
// Features (category/type couples of the core table, test/gladys-rules.test.js):
//   - gravity and original gravity: unknown/unknown, without unit — Gladys has
//     neither a category nor a unit for a density. The unit (SG, °P, °Bx) is in
//     the name *and in the key*: changing the unit in the configuration
//     creates new features (Gladys proposes "Update"), so a history never
//     mixes 1.012 SG and 3.1 °P under one name;
//   - estimated ABV and apparent attenuation: unknown/unknown in %;
//   - temperature: temperature-sensor/decimal, in the unit of the
//     configuration (°C or °F);
//   - battery: battery/integer in %; signal: signal/integer, dBm in the name
//     (Gladys has no dBm unit);
//   - last reading: duration/decimal in minutes, how old the last value sent
//     by the Pill is. A scene "above 120 min" warns of a Pill that stopped
//     sending (flat battery, out of Wi-Fi range, lying on the bottom).
//
// The front names a row after the device when no other feature shares its
// *type*: every type here is shared (unknown ×4, decimal ×2, integer ×2).
//
// The devices are published with should_poll: true and a one-minute
// poll_frequency, so a Gladys that polls calls onPoll as a fallback; the
// readings are driven by the container's own timer (src/hub.js), and onPoll
// never costs an API request within the period.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'rapt-pill';
export const ID_PARAM = 'RAPT_HYDROMETER_ID';
export const SERIAL_PARAM = 'RAPT_SERIAL';

export const AGE_KEY = 'reading_age';

const sensor = (category, type, unit, min, max, extra = {}) => ({
  category,
  type,
  ...(unit ? { unit } : {}),
  min,
  max,
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...extra,
});

// Display bounds of a gravity per unit (the core never applies them on write).
const GRAVITY_BOUNDS = { sg: [0.95, 1.2], plato: [-5, 45], brix: [-5, 45] };
export const UNIT_LABEL = { sg: 'SG', plato: '°P', brix: '°Bx' };

/** The feature keys of a Pill for a gravity unit, in display order. */
export const featureKeys = (gravityUnit) => [
  `gravity_${gravityUnit}`,
  `original_gravity_${gravityUnit}`,
  'abv',
  'attenuation',
  'temperature',
  'battery',
  'signal',
  AGE_KEY,
];

/** The definition of a feature key, for the temperature unit of the configuration. */
export function featureOf(key, temperatureUnit) {
  const gravity = key.match(/^(?:original_)?gravity_(sg|plato|brix)$/);
  if (gravity) {
    const [min, max] = GRAVITY_BOUNDS[gravity[1]];
    return sensor(CATEGORIES.UNKNOWN, TYPES.UNKNOWN.UNKNOWN, null, min, max);
  }
  switch (key) {
    case 'abv':
      return sensor(CATEGORIES.UNKNOWN, TYPES.UNKNOWN.UNKNOWN, UNITS.PERCENT, 0, 20);
    case 'attenuation':
      return sensor(CATEGORIES.UNKNOWN, TYPES.UNKNOWN.UNKNOWN, UNITS.PERCENT, 0, 100);
    case 'temperature':
      return temperatureUnit === 'fahrenheit'
        ? sensor(CATEGORIES.TEMPERATURE_SENSOR, TYPES.SENSOR.DECIMAL, UNITS.FAHRENHEIT, 14, 122)
        : sensor(CATEGORIES.TEMPERATURE_SENSOR, TYPES.SENSOR.DECIMAL, UNITS.CELSIUS, -10, 50);
    case 'battery':
      return sensor(CATEGORIES.BATTERY, TYPES.BATTERY.INTEGER, UNITS.PERCENT, 0, 100);
    case 'signal':
      return sensor(CATEGORIES.SIGNAL, TYPES.SIGNAL.QUALITY, null, -120, 0);
    case AGE_KEY:
      // Changes at every reading: no history, it would only be a saw tooth.
      return sensor(CATEGORIES.DURATION, TYPES.DURATION.DECIMAL, UNITS.MINUTES, 0, 1440, {
        keep_history: false,
      });
    default:
      throw new Error(`Unknown feature key ${key}`);
  }
}

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    gravity: 'Gravity',
    original_gravity: 'Original gravity',
    abv: 'Estimated ABV',
    attenuation: 'Apparent attenuation',
    temperature: 'Temperature',
    battery: 'Battery',
    signal: 'Signal (dBm)',
    reading_age: 'Age of the last reading',
  },
  fr: {
    gravity: 'Densité',
    original_gravity: 'Densité initiale',
    abv: 'Alcool estimé',
    attenuation: 'Atténuation apparente',
    temperature: 'Température',
    battery: 'Batterie',
    signal: 'Signal (dBm)',
    reading_age: 'Âge du dernier relevé',
  },
  de: {
    gravity: 'Dichte',
    original_gravity: 'Stammwürze',
    abv: 'Geschätzter Alkohol',
    attenuation: 'Scheinbarer Vergärungsgrad',
    temperature: 'Temperatur',
    battery: 'Batterie',
    signal: 'Signal (dBm)',
    reading_age: 'Alter der letzten Messung',
  },
  es: {
    gravity: 'Densidad',
    original_gravity: 'Densidad inicial',
    abv: 'Alcohol estimado',
    attenuation: 'Atenuación aparente',
    temperature: 'Temperatura',
    battery: 'Batería',
    signal: 'Señal (dBm)',
    reading_age: 'Antigüedad de la última lectura',
  },
};

/** The name of a feature key: "Densité (SG)". */
export function featureName(key, language) {
  const names = NAMES[language] ?? NAMES.fr;
  const gravity = key.match(/^((?:original_)?gravity)_(sg|plato|brix)$/);
  return gravity ? `${names[gravity[1]]} (${UNIT_LABEL[gravity[2]]})` : names[key];
}

/** External ids of a Pill's device and features. */
export const deviceIds = (gladys, id) => gladys.externalIds(DEVICE_TYPE, id);

/** The name of a Pill: its name in the RAPT app, else "RAPT Pill" and its serial. */
export const pillName = (pill) =>
  pill.name || `RAPT Pill${pill.serial ? ` ${pill.serial}` : ` ${pill.id.slice(0, 8)}`}`;

/**
 * The discovery payload of a Pill.
 * @param {object} gladys SDK client
 * @param {object} pill a Pill record of the hub ({ id, name, serial })
 * @param {object} config normalized configuration
 */
export function buildDevice(gladys, pill, config) {
  const ids = deviceIds(gladys, pill.id);
  return {
    name: pillName(pill),
    external_id: ids.device,
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    params: [
      { name: ID_PARAM, value: pill.id },
      ...(pill.serial ? [{ name: SERIAL_PARAM, value: pill.serial }] : []),
    ],
    features: featureKeys(config.gravityUnit).map((key) => ({
      ...featureOf(key, config.temperatureUnit),
      name: featureName(key, config.language),
      external_id: ids.feature(key),
    })),
  };
}
