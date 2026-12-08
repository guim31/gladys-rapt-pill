// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `fermentation`.
//
// The use case: a glance at the wall tablet says where the batch is — how
// much sugar is left, the alcohol so far, whether the fermenter is at the
// right temperature, and whether the gravity has stopped moving (bottling
// day). Two views, chosen in the widget settings:
//   - one Pill: four tiles (gravity, estimated ABV, apparent attenuation,
//     temperature), the gravity curve of the week when the device is added to
//     Gladys, and a status list (original gravity, plateau, battery, signal,
//     age of the reading);
//   - every Pill (no Pill chosen): one status row per Pill.
// The curve and the status list can be hidden (setting `hide`).
//
// Budget (8 components, 2 texts, 6 tiles, 1 focal, 1 status): at most a
// caption, a body text (cloud error), 4 tiles, 1 chart and 1 status. The
// values are sent inline, so the widget works before the devices are added
// to Gladys; only the chart needs them.
// -----------------------------------------------------------------------------

import { WIDGET_CHART_INTERVALS, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { UNIT_LABEL, deviceIds, featureKeys } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { CONNECTION_TEXT, ERROR_TEXT, pick } from './texts.js';

export const HIDE_OPTIONS = ['chart', 'details'];

export const TEXT = {
  noPill: CONNECTION_TEXT.noPill,
  unknown: {
    en: 'This Pill is no longer in the RAPT account: choose another one in the widget settings.',
    fr: "Cette Pill n'est plus dans le compte RAPT : choisissez-en une autre dans les réglages du widget.",
    de: 'Diese Pill ist nicht mehr im RAPT-Konto: Wähle eine andere in den Widget-Einstellungen.',
    es: 'Esta Pill ya no está en la cuenta RAPT: elija otra en la configuración del widget.',
  },
  waiting: {
    en: 'Waiting for the first reading of the RAPT cloud…',
    fr: 'En attente du premier relevé du cloud RAPT…',
    de: 'Warte auf die erste Abfrage der RAPT-Cloud…',
    es: 'Esperando la primera lectura de la nube RAPT…',
  },
  gravity: { en: 'Gravity', fr: 'Densité', de: 'Dichte', es: 'Densidad' },
  abv: { en: 'Alcohol', fr: 'Alcool', de: 'Alkohol', es: 'Alcohol' },
  attenuation: { en: 'Attenuation', fr: 'Atténuation', de: 'Vergärungsgrad', es: 'Atenuación' },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  originalGravity: {
    en: 'Original gravity',
    fr: 'Densité initiale',
    de: 'Stammwürze',
    es: 'Densidad inicial',
  },
  plateau: { en: 'Gravity', fr: 'Densité', de: 'Dichte', es: 'Densidad' },
  battery: { en: 'Battery', fr: 'Batterie', de: 'Batterie', es: 'Batería' },
  signal: { en: 'Signal', fr: 'Signal', de: 'Signal', es: 'Señal' },
  lastReading: {
    en: 'Last reading',
    fr: 'Dernier relevé',
    de: 'Letzte Messung',
    es: 'Última lectura',
  },
  moving: {
    en: 'Still moving',
    fr: 'Encore en mouvement',
    de: 'Ändert sich noch',
    es: 'Aún en movimiento',
  },
  noRecent: {
    en: 'No recent reading',
    fr: 'Pas de relevé récent',
    de: 'Keine aktuelle Messung',
    es: 'Sin lectura reciente',
  },
};

// Texts with a number in them (≤ 40 characters once filled).
export const FORMAT_TEXT = {
  en: {
    stable: (hours) => `Stable for ${hours} h`,
    minutesAgo: (minutes) => `${minutes} min ago`,
    hoursAgo: (hours) => `${hours} h ago`,
    cloudError: (reason) => `RAPT cloud: ${reason}.`,
  },
  fr: {
    stable: (hours) => `Stable depuis ${hours} h`,
    minutesAgo: (minutes) => `il y a ${minutes} min`,
    hoursAgo: (hours) => `il y a ${hours} h`,
    cloudError: (reason) => `Cloud RAPT : ${reason}.`,
  },
  de: {
    stable: (hours) => `Stabil seit ${hours} h`,
    minutesAgo: (minutes) => `vor ${minutes} min`,
    hoursAgo: (hours) => `vor ${hours} h`,
    cloudError: (reason) => `RAPT-Cloud: ${reason}.`,
  },
  es: {
    stable: (hours) => `Estable desde hace ${hours} h`,
    minutesAgo: (minutes) => `hace ${minutes} min`,
    hoursAgo: (hours) => `hace ${hours} h`,
    cloudError: (reason) => `Nube RAPT: ${reason}.`,
  },
};

const MAX_ROWS = 10;
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const temperatureUnit = (config) => (config.temperatureUnit === 'fahrenheit' ? '°F' : '°C');

function formatNumber(value, language, digits) {
  return new Intl.NumberFormat(language, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** "1.012" (SG, three decimals), "3.1 °P", "3.2 °Bx". */
export function formatGravity(value, unit, language) {
  return unit === 'sg'
    ? formatNumber(value, language, 3)
    : `${formatNumber(value, language, 1)} ${UNIT_LABEL[unit]}`;
}

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: pick(text, language) }],
  };
}

function ageText(minutes, language) {
  const text = FORMAT_TEXT[language];
  return minutes < 120 ? text.minutesAgo(minutes) : text.hoursAgo(Math.floor(minutes / 60));
}

/** Body text of a cloud error, null when the cloud answers. */
function errorText(hub, language) {
  if (!hub.error) {
    return null;
  }
  return {
    type: 'text',
    variant: 'body',
    text: fit(FORMAT_TEXT[language].cloudError(pick(ERROR_TEXT[hub.error.kind], language)), 300),
  };
}

/** Every Pill: one row each. */
function listView(hub, pills, language) {
  const components = [];
  const error = errorText(hub, language);
  if (error) {
    components.push(error);
  }
  const { config } = hub;
  const items = pills.slice(0, MAX_ROWS).map((pill) => {
    const view = hub.view(pill);
    const label = fit(hub.displayName(pill), 40);
    if (!view.fresh || view.gravity === null) {
      return {
        label,
        icon: 'wifi-off',
        value: pick(pill.reading.at === null ? TEXT.waiting : TEXT.noRecent, language).slice(0, 40),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }
    const parts = [formatGravity(view.gravity, config.gravityUnit, language)];
    if (view.abv !== null) {
      parts.push(`${formatNumber(view.abv, language, 1)} %`);
    }
    if (view.temperature !== null) {
      parts.push(`${formatNumber(view.temperature, language, 1)} ${temperatureUnit(config)}`);
    }
    let value = '';
    for (const part of parts) {
      const next = value ? `${value} · ${part}` : part;
      if (next.length > 40) {
        break;
      }
      value = next;
    }
    return {
      label,
      icon: 'droplet',
      value,
      color:
        view.stableHours !== null && view.stableHours >= 24
          ? WIDGET_COLORS.SUCCESS
          : WIDGET_COLORS.INFO,
    };
  });
  components.push({ type: 'status', items });
  return { ttl_seconds: 300, components };
}

/** One Pill: tiles, its gravity curve, the rest as status rows. */
function pillView(hub, pill, language, hide) {
  const { config } = hub;
  const view = hub.view(pill);
  const caption = pill.session?.name
    ? `${hub.displayName(pill)} · ${pill.session.name}`
    : hub.displayName(pill);
  const components = [{ type: 'text', variant: 'caption', text: fit(caption, 80) }];
  const error = errorText(hub, language);
  if (error) {
    components.push(error);
  }

  if (view.fresh) {
    const tiles = [
      [
        'gravity',
        view.gravity,
        config.gravityUnit === 'sg' ? 3 : 1,
        UNIT_LABEL[config.gravityUnit],
        'droplet',
      ],
      ['abv', view.abv, 1, '%', 'percent'],
      ['attenuation', view.attenuation, 0, '%', 'trending-down'],
      ['temperature', view.temperature, 1, temperatureUnit(config), 'thermometer'],
    ];
    for (const [key, value, digits, unit, icon] of tiles) {
      if (value !== null) {
        components.push({
          type: 'value',
          value: Math.round(value * 10 ** digits) / 10 ** digits,
          unit,
          label: pick(TEXT[key], language),
          icon,
          color: WIDGET_COLORS.NEUTRAL,
        });
      }
    }
  }

  const ids = deviceIds(hub.gladys, pill.id);
  if (!hide.includes('chart') && hub.createdIds().has(ids.device)) {
    components.push({
      type: 'chart',
      device_features: [ids.feature(featureKeys(config.gravityUnit)[0])],
      interval: WIDGET_CHART_INTERVALS.LAST_WEEK,
      chart_type: 'line',
      title: pick(TEXT.gravity, language),
    });
  }

  if (!hide.includes('details')) {
    const items = [];
    if (view.fresh && view.originalGravity !== null) {
      items.push({
        label: pick(TEXT.originalGravity, language),
        icon: 'arrow-up',
        value: formatGravity(view.originalGravity, config.gravityUnit, language),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (view.fresh && view.gravity !== null) {
      const stable = view.stableHours !== null && view.stableHours >= 12;
      items.push({
        label: pick(TEXT.plateau, language),
        icon: stable ? 'check-circle' : 'activity',
        value: stable
          ? FORMAT_TEXT[language].stable(Math.floor(view.stableHours))
          : pick(TEXT.moving, language),
        color: stable ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.INFO,
      });
    }
    if (view.fresh && view.battery !== null) {
      items.push({
        label: pick(TEXT.battery, language),
        icon: 'battery',
        value: `${view.battery} %`,
        color: view.battery <= config.batteryLow ? WIDGET_COLORS.DANGER : WIDGET_COLORS.NEUTRAL,
      });
    }
    if (view.fresh && view.rssi !== null) {
      items.push({
        label: pick(TEXT.signal, language),
        icon: 'wifi',
        value: `${view.rssi} dBm`,
        color: view.rssi < -85 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
      });
    }
    items.push({
      label: pick(TEXT.lastReading, language),
      icon: 'clock',
      value:
        view.ageMinutes === null
          ? pick(TEXT.waiting, language).slice(0, 40)
          : ageText(view.ageMinutes, language),
      color: view.fresh ? WIDGET_COLORS.NEUTRAL : WIDGET_COLORS.WARNING,
    });
    components.push({ type: 'status', items });
  }
  return { ttl_seconds: 300, components };
}

async function get(hub, { settings, language = 'en' } = {}) {
  const lang = FORMAT_TEXT[language] ? language : 'en';
  if (!hub.client) {
    return message(CONNECTION_TEXT.noCredentials, lang);
  }
  if (hub.pills.size === 0) {
    if (hub.error) {
      return { ttl_seconds: 300, components: [errorText(hub, lang)] };
    }
    return message(hub.connected ? TEXT.noPill : TEXT.waiting, lang);
  }
  const hide = Array.isArray(settings?.hide) ? settings.hide : [];
  if (settings?.device) {
    const pill = hub.pillOf(settings.device);
    if (!pill) {
      return message(TEXT.unknown, lang);
    }
    return pillView(hub, pill, lang, hide);
  }
  return listView(hub, [...hub.pills.values()], lang);
}

export const WIDGETS = {
  [WIDGET_KEY]: { get },
};
