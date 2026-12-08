// -----------------------------------------------------------------------------
// The RAPT hub: one record per Pill of the account, read from the cloud on
// the container's own timer, published to Gladys when it changes.
//
// One reading cycle = one request (GetHydrometers gives the latest values of
// every Pill), plus a token every 55 minutes. The gravity history the
// triggers need (four days) is built from these readings, and filled once
// per Pill from GetTelemetry when the integration first sees it (or lost its
// /data). At the default 15 minutes that is about 5 requests an hour.
//
// The core cannot be trusted to poll (GladysAssistant/Gladys#3198: a device
// created without should_poll is never polled, even on 5.2.1), so the timer
// is the source of the readings. The core's onPoll is a fallback that reads
// only when the timer has not done it for 90 % of a period. A device the
// user adds gets its states from the last reading, without any request.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { evaluateAlerts, loadAlerts, stableHours, undoAlert } from './alerts.js';
import { ERROR_KINDS, RaptClient, RaptError } from './rapt/client.js';
import { httpRequest } from './rapt/http.js';
import {
  fermentation,
  gravityIn,
  parseHydrometer,
  parseTelemetry,
  stableSince,
  temperatureIn,
  trackOriginalGravity,
} from './rapt/model.js';
import { hasCredentials } from './config.js';
import { AGE_KEY, buildDevice, deviceIds, featureKeys, pillName } from './devices.js';
import { createIssueLog } from './issues.js';
import { CONNECTION_TEXT, ERROR_TEXT, REPORT_TEXT, allLanguages, pick } from './texts.js';

const logger = createLogger({ name: 'rapt-hub' });

export const WIDGET_KEY = 'fermentation';

export const HUB_TIMINGS = {
  // The gravity history kept per Pill: the longest plateau a trigger waits
  // for (72 h), plus a day.
  historyMs: 4 * 24 * 60 * 60_000,
  // An unchanged value is published again this often: the Gladys front shows
  // "no recent value" past 48 hours (well within the 12 hours of the rule).
  heartbeatMs: 6 * 60 * 60_000,
  // A reading older than this is not published again (its values would look
  // fresh), and the device is marked unreachable. A Pill sends every 15
  // minutes by default, every few hours at most.
  staleMs: 6 * 60 * 60_000,
  // After a first network failure, try again this soon (a blip, not an outage).
  retryMs: 2 * 60_000,
  // After refused credentials, try again this rarely (the user must act).
  authRetryMs: 30 * 60_000,
};

// History points kept per Pill (a Pill sending every minute for four days
// would send 5760: one in four is enough for a plateau).
const MAX_HISTORY = 1500;
// Telemetry seeds per reading cycle (one request each).
const SEEDS_PER_CYCLE = 3;

const fingerprint = (config) =>
  createHash('sha256').update(`${config.username}\n${config.apiSecret}`).digest('hex').slice(0, 16);

export class RaptHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {Function} [options.request] HTTP seam (src/rapt/http.js)
   * @param {boolean} [options.timers] the reading timer (off in most tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.request = request ?? httpRequest;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.credentials = null;
    /** @type {Map<string, object>} Pill records, by hydrometer id */
    this.pills = new Map();
    this.saved = { pills: {} };
    this.lastCycleAt = null;
    this.cycling = null;
    this.timer = null;
    this.stopped = false;
    /** The current failure of the cloud ({ kind, message, retryAt }), null when it answers. */
    this.error = null;
    this.failures = 0;
    this.connected = false;
    this.publishedDevices = null;
    this.transports = new Map();
    this.connection = null;
    this.issues = createIssueLog(logger);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.saved = {
      credentials: typeof saved.credentials === 'string' ? saved.credentials : null,
      token: saved.token ?? null,
      pills: saved.pills && typeof saved.pills === 'object' ? saved.pills : {},
    };
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again, from the last reading. */
  async resync(config) {
    this.publishedDevices = null;
    this.transports.clear();
    this.connection = null;
    this.gladys.forgetPublishedStates?.();
    const credentialsChanged = hasCredentials(config) && fingerprint(config) !== this.credentials;
    await this.reconfigure(config);
    if (!credentialsChanged) {
      await this.publishAllStates();
      await this.publishTransports();
      await this.publishConnectionStatus();
    }
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    if (!hasCredentials(config)) {
      this.dropClient();
      clearTimeout(this.timer);
      await this.publishDevices();
      await this.publishConnectionStatus();
      return;
    }
    const credentials = fingerprint(config);
    if (credentials !== this.credentials) {
      this.useCredentials(credentials);
      await this.refresh({ force: true });
    } else {
      // Units, language, thresholds: new features in the discovery list (the
      // unit is in the gravity keys), the states again in the new units.
      await this.publishDevices();
      if (
        previous &&
        (previous.gravityUnit !== config.gravityUnit ||
          previous.temperatureUnit !== config.temperatureUnit)
      ) {
        if (previous.temperatureUnit !== config.temperatureUnit) {
          // The range is read again in the new unit, from scratch.
          for (const pill of this.pills.values()) {
            pill.alerts.temperature = null;
          }
        }
        await this.publishAllStates();
        this.gladys.requestWidgetRefresh(WIDGET_KEY);
      }
    }
    this.schedule();
  }

  /** New credentials: new client, the saved token and history reused only if they are theirs. */
  useCredentials(credentials) {
    this.dropClient();
    this.credentials = credentials;
    if (this.saved.credentials !== credentials) {
      this.saved = { credentials, token: null, pills: {} };
      this.store.save(this.saved);
    }
    this.client = new RaptClient({
      username: this.config.username,
      apiSecret: this.config.apiSecret,
      request: this.request,
      now: this.now,
      token: this.saved.token,
      onToken: (token) => {
        this.saved.token = token;
        this.store.save(this.saved);
      },
    });
  }

  dropClient() {
    this.client = null;
    this.credentials = null;
    this.pills.clear();
    this.lastCycleAt = null;
    this.error = null;
    this.failures = 0;
    this.connected = false;
    this.issues.clear();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    await this.cycling?.catch(() => {});
    await this.store.flush();
  }

  // --- Timer -----------------------------------------------------------------

  periodMs() {
    return this.config?.refreshMs ?? 15 * 60_000;
  }

  /** The delay before the next reading: the period, adjusted after a failure. */
  nextDelay() {
    const period = this.periodMs();
    if (!this.error) {
      return period;
    }
    const { kind, retryAt } = this.error;
    if (kind === ERROR_KINDS.RATE_LIMIT && retryAt) {
      return Math.max(period, retryAt - this.now());
    }
    if (kind === ERROR_KINDS.AUTH) {
      return Math.max(period, this.timings.authRetryMs);
    }
    return this.failures === 1 ? Math.min(period, this.timings.retryMs) : period;
  }

  schedule(delay = this.nextDelay()) {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.timer = setTimeout(async () => {
      this.timer = null;
      try {
        // Read by onPoll or "Test the connection" less than half a period ago: skip.
        const since = this.lastCycleAt === null ? Infinity : this.now() - this.lastCycleAt;
        if (since >= this.periodMs() / 2 || this.error) {
          await this.refresh();
        } else {
          logger.debug(`Read ${since} ms ago, timer reading skipped`);
        }
        this.issues.ok('timer');
      } catch (err) {
        this.issues.fail('timer', `Reading cycle failed: ${err.message}`, 'error');
      }
      this.schedule();
    }, delay);
    this.timer.unref?.();
  }

  /** The core's onPoll (fallback): read only if the timer has not done it lately. */
  async pollDevice(device) {
    if (!this.client || !this.pillOf(device.external_id)) {
      return;
    }
    const since = this.lastCycleAt === null ? Infinity : this.now() - this.lastCycleAt;
    if (since < this.periodMs() * 0.9) {
      return;
    }
    if (this.error?.kind === ERROR_KINDS.AUTH && since < this.timings.authRetryMs) {
      return; // a refused secret is tried again by the timer only
    }
    await this.refresh();
  }

  // --- Reading the cloud -------------------------------------------------------

  /** One reading of the account. Concurrent calls share it; `force` reads again after it. */
  async refresh({ force = false } = {}) {
    while (this.cycling) {
      const running = this.cycling;
      await running.catch(() => {});
      if (!force) {
        return;
      }
    }
    this.cycling = this.cycle().finally(() => {
      this.cycling = null;
    });
    return this.cycling;
  }

  async cycle() {
    const client = this.client;
    if (!client) {
      return;
    }
    if (this.gladys.connected === false) {
      logger.debug('Gladys unreachable: reading skipped');
      return;
    }
    this.lastCycleAt = this.now();
    let changed = false;
    // The credentials may change during a request: nothing of the old
    // account is applied to the new one.
    const replaced = () => client !== this.client;
    try {
      const list = await client.getHydrometers();
      if (replaced()) {
        return;
      }
      changed = this.applyHydrometers(list) || changed;
      await this.seedHistories(client, replaced);
      if (replaced()) {
        return;
      }
      changed = this.applyReadings() || changed;
      changed = this.applySuccess() || changed;
    } catch (err) {
      if (!(err instanceof RaptError)) {
        throw err;
      }
      if (replaced()) {
        return;
      }
      changed = this.applyFailure(err);
    }
    await this.publishDevices();
    await this.publishAllStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    await this.publishAlerts();
    if (changed) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The Pill list of the API. Returns whether anything visible changed. */
  applyHydrometers(list) {
    const seen = new Set();
    let changed = false;
    const first = this.pills.size === 0 && !this.connected;
    for (const raw of list) {
      const parsed = parseHydrometer(raw);
      if (!parsed || seen.has(parsed.id)) {
        continue;
      }
      seen.add(parsed.id);
      const pill = this.pills.get(parsed.id);
      if (pill) {
        if (
          pill.name !== parsed.name ||
          JSON.stringify(pill.reading) !== JSON.stringify(parsed.reading)
        ) {
          changed = true;
        }
        Object.assign(pill, parsed);
        continue;
      }
      this.pills.set(parsed.id, this.newPill(parsed));
      changed = true;
      if (!first) {
        logger.info(`New RAPT Pill: ${pillName(parsed)}`);
      }
    }
    for (const [id, pill] of this.pills) {
      if (!seen.has(id)) {
        logger.info(`RAPT Pill no longer in the account: ${pillName(pill)}`);
        this.pills.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  newPill(parsed) {
    const saved = this.saved.pills[parsed.id] ?? {};
    const history = Array.isArray(saved.history)
      ? saved.history.filter(
          (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]),
        )
      : [];
    const track =
      saved.track && Number.isFinite(saved.track.og) && Number.isFinite(saved.track.low)
        ? { og: saved.track.og, low: saved.track.low }
        : null;
    return {
      ...parsed,
      history,
      track,
      // Seeded from the telemetry once the integration has a history of it.
      seeded: history.length > 0 || saved.seeded === true,
      alerts: loadAlerts(saved.alerts),
    };
  }

  /** The telemetry of the last days, once per Pill the integration has no history of. */
  async seedHistories(client, replaced) {
    let seeds = 0;
    for (const pill of this.pills.values()) {
      if (pill.seeded || seeds >= SEEDS_PER_CYCLE || !client.canSend(2)) {
        continue;
      }
      seeds += 1;
      const end = this.now();
      let records;
      try {
        records = await client.getTelemetry(pill.id, end - this.timings.historyMs, end);
      } catch (err) {
        if (!(err instanceof RaptError)) {
          throw err;
        }
        if (err.kind !== ERROR_KINDS.PROTOCOL && err.kind !== ERROR_KINDS.AUTH) {
          // Busy or unreachable: the readings still apply, the history waits.
          logger.debug(`${pillName(pill)}: telemetry later (${err.message})`);
          break;
        }
        // A telemetry refused or not understood: the history starts now.
        this.issues.fail(`telemetry:${pill.id}`, `${pillName(pill)}: telemetry unreadable`);
        records = [];
      }
      if (replaced()) {
        return;
      }
      const points = records
        .map(parseTelemetry)
        .filter(Boolean)
        .sort((a, b) => a.at - b.at);
      for (const { at, sg } of points) {
        this.addPoint(pill, at, sg);
      }
      pill.seeded = true;
      logger.debug(`${pillName(pill)}: ${points.length} telemetry point(s) loaded`);
      this.save(pill);
    }
  }

  /** One gravity reading into the history and the original gravity of a Pill. */
  addPoint(pill, at, sg) {
    const last = pill.history.at(-1);
    if (last && at <= last[0]) {
      return false;
    }
    pill.history.push([at, sg]);
    pill.track = trackOriginalGravity(pill.track, sg);
    const since = at - this.timings.historyMs;
    while (pill.history.length > 0 && pill.history[0][0] < since) {
      pill.history.shift();
    }
    if (pill.history.length > MAX_HISTORY) {
      // Thin the oldest half: one point in two.
      const half = Math.floor(pill.history.length / 2);
      pill.history = [
        ...pill.history.slice(0, half).filter((_, index) => index % 2 === 0),
        ...pill.history.slice(half),
      ];
    }
    return true;
  }

  /** The latest readings into the histories. Returns whether something new came. */
  applyReadings() {
    let changed = false;
    for (const pill of this.pills.values()) {
      const { at, sg } = pill.reading;
      if (at !== null && sg !== null && this.addPoint(pill, at, sg)) {
        changed = true;
        this.save(pill);
      }
    }
    return changed;
  }

  save(pill) {
    this.saved.pills[pill.id] = {
      history: pill.history,
      track: pill.track,
      seeded: pill.seeded,
      alerts: pill.alerts,
    };
    // The Pills no longer in the account are forgotten.
    for (const id of Object.keys(this.saved.pills)) {
      if (!this.pills.has(id)) {
        delete this.saved.pills[id];
      }
    }
    this.store.save(this.saved);
  }

  applySuccess() {
    const wasError = this.error;
    this.error = null;
    this.failures = 0;
    if (!this.connected) {
      this.connected = true;
      const names = [...this.pills.values()].map(pillName).join(', ');
      logger.info(
        wasError
          ? `RAPT cloud reachable again: ${this.pills.size} Pill(s)`
          : `Connected to the RAPT cloud: ${this.pills.size} Pill(s)${names ? ` (${names})` : ''}`,
      );
    }
    this.issues.ok('cloud');
    return wasError !== null;
  }

  applyFailure(err) {
    const changed = this.error?.kind !== err.kind;
    this.error = { kind: err.kind, message: err.message, retryAt: err.retryAt ?? null };
    this.failures += 1;
    this.connected = false;
    const level = err.kind === ERROR_KINDS.AUTH ? 'error' : 'warn';
    this.issues.fail('cloud', `RAPT cloud: ${err.message}`, level, err.kind);
    return changed;
  }

  // --- What a Pill says ------------------------------------------------------------

  /** Whether the last reading of a Pill is recent enough to be published. */
  isFresh(pill) {
    const at = pill.reading?.at;
    return at !== null && at !== undefined && this.now() - at < this.timings.staleMs;
  }

  /**
   * Everything known of a Pill, in the units of the configuration. Gravity
   * values in SG stay under `sg` and `og` (for the triggers).
   */
  view(pill) {
    const config = this.config;
    const { at, sg, temperature, battery, rssi } = pill.reading;
    const og = pill.session?.og ?? pill.track?.og ?? null;
    const { abv, attenuation } = fermentation(og, sg);
    const since = sg === null ? null : stableSince(pill.history);
    const view = {
      fresh: this.isFresh(pill),
      at,
      sg,
      og,
      gravity: sg === null ? null : gravityIn(sg, config.gravityUnit),
      originalGravity: og === null ? null : gravityIn(og, config.gravityUnit),
      abv,
      attenuation,
      temperature: temperature === null ? null : temperatureIn(temperature, config.temperatureUnit),
      battery,
      rssi,
      stableSince: since,
      ageMinutes: at === null ? null : Math.max(0, Math.round((this.now() - at) / 60_000)),
    };
    view.stableHours = stableHours(view);
    return view;
  }

  /** The states of one Pill, from its last reading (no request). */
  statesOf(pill) {
    const ids = deviceIds(this.gladys, pill.id);
    const view = this.view(pill);
    const [gravityKey, ogKey] = featureKeys(this.config.gravityUnit);
    const values = view.fresh
      ? {
          [gravityKey]: view.gravity,
          [ogKey]: view.originalGravity,
          abv: view.abv,
          attenuation: view.attenuation,
          temperature: view.temperature,
          battery: view.battery,
          signal: view.rssi,
        }
      : {};
    values[AGE_KEY] = view.ageMinutes;
    return Object.entries(values)
      .filter(([, value]) => typeof value === 'number')
      .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
  }

  createdIds() {
    return new Set((this.gladys.devices ?? []).map((device) => device.external_id));
  }

  /** The Pill of a Gladys device external id, or null. */
  pillOf(deviceExternalId) {
    for (const pill of this.pills.values()) {
      if (deviceIds(this.gladys, pill.id).device === deviceExternalId) {
        return pill;
      }
    }
    return null;
  }

  /** The name the user gave the device in Gladys, else the RAPT name. */
  displayName(pill) {
    const id = deviceIds(this.gladys, pill.id).device;
    const created = (this.gladys.devices ?? []).find((device) => device.external_id === id);
    return created?.name || pillName(pill);
  }

  createdPills() {
    const created = this.createdIds();
    return [...this.pills.values()].filter((pill) =>
      created.has(deviceIds(this.gladys, pill.id).device),
    );
  }

  // --- Publishing to Gladys ----------------------------------------------------

  /** The devices of the Discovery tab, published when they change. */
  async publishDevices() {
    const devices = [...this.pills.values()].map((pill) =>
      buildDevice(this.gladys, pill, this.config),
    );
    const signature = JSON.stringify(devices);
    if (signature === this.publishedDevices) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.publishedDevices = signature;
      this.issues.ok('discovery', 'Discovered devices accepted again');
    } catch (err) {
      this.issues.fail('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  async publishStates(pills) {
    const states = pills.flatMap((pill) => this.statesOf(pill));
    if (states.length === 0) {
      return;
    }
    try {
      // Only the changes, and every value again after `heartbeatMs`.
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.issues.ok('states', 'States accepted again by Gladys');
    } catch (err) {
      this.issues.fail('states', `States refused by Gladys: ${err.message}`);
    }
  }

  /** The states of the Pills the user added to Gladys (the others would be dropped). */
  async publishAllStates() {
    await this.publishStates(this.createdPills());
  }

  /** The user added (or updated) a device: its states, from the last reading. */
  async onDeviceCreated(device) {
    const pill = this.pillOf(device.external_id);
    if (!pill) {
      return;
    }
    // Forget what was sent before (a feature re-created after "Update"
    // starts empty): send every value again.
    this.gladys.forgetPublishedStates?.(device.external_id);
    await this.publishStates([pill]);
    await this.publishTransports();
    await this.publishAlerts();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** The scene events of the Pills added to Gladys. */
  async publishAlerts() {
    if (!this.connected) {
      return;
    }
    for (const pill of this.createdPills()) {
      const view = this.view(pill);
      const previous = pill.alerts.temperature;
      const { changed, events } = evaluateAlerts(pill.alerts, view, this.config);
      const device = deviceIds(this.gladys, pill.id).device;
      for (const { key, data } of events) {
        const extra =
          key === 'gravity_stable'
            ? { gravity: view.gravity, abv: view.abv, attenuation: view.attenuation }
            : {};
        try {
          await this.gladys.publishSceneEvent(key, { device, ...data, ...extra });
          logger.info(`${this.displayName(pill)}: ${key} ${JSON.stringify(data)}`);
          this.issues.ok('scene-events');
        } catch (err) {
          // Not sent: the memory forgets it, the next reading sends it again.
          undoAlert(pill.alerts, key, data, previous);
          this.issues.fail('scene-events', `Scene event refused by Gladys: ${err.message}`);
        }
      }
      if (changed) {
        this.save(pill);
      }
    }
  }

  transportOf(pill) {
    const down =
      this.error &&
      this.error.kind !== ERROR_KINDS.RATE_LIMIT &&
      this.error.kind !== ERROR_KINDS.PROTOCOL;
    return !down && this.isFresh(pill) ? DEVICE_TRANSPORTS.CLOUD : DEVICE_TRANSPORTS.UNREACHABLE;
  }

  async publishTransports() {
    const entries = [];
    for (const pill of this.createdPills()) {
      const externalId = deviceIds(this.gladys, pill.id).device;
      const transport = this.transportOf(pill);
      if (this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      await this.gladys.publishTransports(entries);
      for (const entry of entries) {
        this.transports.set(entry.external_id, entry.transport);
      }
      this.issues.ok('transports');
    } catch (err) {
      this.issues.fail('transports', `Transports refused by Gladys: ${err.message}`);
    }
  }

  /** The status under the integration name, in the Configuration screen. */
  connectionStatus() {
    if (!this.config || !hasCredentials(this.config)) {
      return { connected: false, message: CONNECTION_TEXT.noCredentials };
    }
    if (this.error) {
      // Rate limited: still connected, the readings only wait.
      return {
        connected: this.error.kind === ERROR_KINDS.RATE_LIMIT,
        message: ERROR_TEXT[this.error.kind],
      };
    }
    if (!this.connected) {
      return { connected: false };
    }
    return this.pills.size === 0
      ? { connected: true, message: CONNECTION_TEXT.noPill }
      : { connected: true };
  }

  async publishConnectionStatus() {
    if (!this.connected && !this.error && hasCredentials(this.config ?? {})) {
      return; // first reading not done yet
    }
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.issues.ok('connection-status');
    } catch (err) {
      this.issues.fail('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  // --- Reports ---------------------------------------------------------------------

  /**
   * "Test the connection": read the account now and report. Throws the
   * failure (Gladys shows it in red), resolves the report of a success.
   */
  async testConnection(fail) {
    if (!this.client) {
      fail(CONNECTION_TEXT.noCredentials);
    }
    logger.info('Connection test requested');
    await this.refresh({ force: true });
    if (this.error) {
      const reason = ERROR_TEXT[this.error.kind];
      fail(allLanguages((language) => REPORT_TEXT[language].failed(pick(reason, language))));
    }
    const used = this.client?.requestsLastHour() ?? 0;
    return allLanguages((language) => {
      const text = REPORT_TEXT[language];
      let names = [...this.pills.values()].map(pillName).join(', ');
      if (names.length > 100) {
        names = `${names.slice(0, 99).trimEnd()}…`;
      }
      return `${text.ok(this.pills.size, names)} ${text.quota(used)}`;
    });
  }
}
