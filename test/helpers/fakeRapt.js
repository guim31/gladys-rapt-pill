// -----------------------------------------------------------------------------
// An in-memory RAPT cloud: the token endpoint (id.rapt.io) and the API
// (api.rapt.io), with the fixtures of test/fixtures/rapt as content. It
// answers the `request` seam of the client (src/rapt/http.js) and records
// every request. Faithful to what the real cloud answers where it was
// observed: 400 `invalid_grant` for a wrong secret, 401 with an empty body
// and `WWW-Authenticate: Bearer error="invalid_token"` for a bad token.
//
// Knobs: `online` (false: network error), `rateLimitedUntil` (429 with
// Retry-After), `serverError` (an HTTP status for the API calls),
// `telemetryError` (an HTTP status for GetTelemetry only),
// `revokeTokens()` (the next API call gets a 401), `tokenLifetime`.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const USERNAME = 'brewer@example.com';
export const API_SECRET = 'fake-api-secret-0123456789';

export const PALE_ALE = '0b6f1c52-7d3e-4a8b-9c21-5e4f3a2b1c01';
export const CIDRE = '0b6f1c52-7d3e-4a8b-9c21-5e4f3a2b1c02';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/rapt/${name}.json`, import.meta.url), 'utf8'));

const json = (status, data, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  body: JSON.stringify(data),
});

const unauthorized = (error) => ({
  status: 401,
  headers: { 'www-authenticate': error ? `Bearer error="${error}"` : 'Bearer' },
  body: '',
});

/**
 * A fermentation curve: one telemetry record every `stepMinutes` from
 * `startMs` to `endMs`, the gravity (in points) falling from `og` to `fg`.
 */
export function fermentationCurve({
  startMs,
  endMs,
  og = 1050,
  fg = 1012.4,
  tau = 20,
  stepMinutes = 15,
  temperature = 19.5,
}) {
  const records = [];
  for (let at = startMs; at <= endMs; at += stepMinutes * 60_000) {
    const hours = (at - startMs) / 3_600_000;
    records.push({
      id: `curve-${at}`,
      createdOn: new Date(at).toISOString(),
      macAddress: '02:00:5e:10:00:a1',
      rssi: -66,
      temperature,
      gravity: Math.round((fg + (og - fg) * Math.exp(-hours / tau)) * 10) / 10,
      gravityVelocity: 0,
      battery: 88,
    });
  }
  return records;
}

export class FakeRapt {
  constructor({ now = () => Date.now(), username = USERNAME, apiSecret = API_SECRET } = {}) {
    this.now = now;
    this.username = username;
    this.apiSecret = apiSecret;
    this.hydrometers = fixture('hydrometers');
    const end = Date.parse('2026-10-12T09:25:00Z');
    this.telemetry = {
      [PALE_ALE]: [
        ...fermentationCurve({ startMs: end - 96 * 3_600_000, endMs: end }),
        ...fixture('telemetry'),
      ],
      [CIDRE]: [],
    };
    this.tokenLifetime = 3600;
    this.online = true;
    this.rateLimitedUntil = 0;
    this.serverError = null;
    this.telemetryError = null;
    /** @type {Map<string, number>} token → expiry */
    this.tokens = new Map();
    this.issued = 0;
    /** @type {Array<{ method: string, path: string, at: number }>} */
    this.requests = [];
    this.request = this.request.bind(this);
  }

  count(fragment) {
    return this.requests.filter((r) => r.path.includes(fragment)).length;
  }

  revokeTokens() {
    this.tokens.clear();
  }

  pill(id) {
    return this.hydrometers.find((h) => h.id === id);
  }

  /** A new reading of a Pill, as the Pill would send it now. */
  send(id, values, at = this.now()) {
    const pill = this.pill(id);
    Object.assign(pill, values, { lastActivityTime: new Date(at).toISOString() });
    this.telemetry[id] ??= [];
    this.telemetry[id].push({
      id: `sent-${at}`,
      createdOn: new Date(at).toISOString(),
      rssi: pill.rssi,
      temperature: pill.temperature,
      gravity: pill.gravity,
      battery: pill.battery,
    });
  }

  async request(url, { method = 'GET', headers = {}, body } = {}) {
    const target = new URL(url);
    this.requests.push({
      method,
      path: `${target.host}${target.pathname}${target.search}`,
      at: this.now(),
    });
    if (!this.online) {
      throw new TypeError('fetch failed');
    }
    if (this.now() < this.rateLimitedUntil) {
      return {
        status: 429,
        headers: { 'retry-after': String(Math.ceil((this.rateLimitedUntil - this.now()) / 1000)) },
        body: '',
      };
    }
    if (target.host === 'id.rapt.io') {
      return this.token(target, method, headers, body);
    }
    if (target.host !== 'api.rapt.io') {
      throw new TypeError(`unexpected host ${target.host}`);
    }
    if (this.serverError) {
      return { status: this.serverError, headers: {}, body: '' };
    }
    const authorization = headers.authorization ?? '';
    if (!authorization.startsWith('Bearer ')) {
      return unauthorized();
    }
    const expiry = this.tokens.get(authorization.slice(7));
    if (expiry === undefined || expiry <= this.now()) {
      return unauthorized('invalid_token');
    }
    if (method === 'GET' && target.pathname === '/api/Hydrometers/GetHydrometers') {
      return json(200, this.hydrometers);
    }
    if (method === 'GET' && target.pathname === '/api/Hydrometers/GetTelemetry') {
      if (this.telemetryError) {
        return { status: this.telemetryError, headers: {}, body: '' };
      }
      const id = target.searchParams.get('hydrometerId');
      const start = Date.parse(target.searchParams.get('startDate'));
      const end = Date.parse(target.searchParams.get('endDate'));
      const records = (this.telemetry[id] ?? []).filter((r) => {
        const at = Date.parse(r.createdOn);
        return at >= start && at <= end;
      });
      return json(200, records);
    }
    return { status: 404, headers: {}, body: '' };
  }

  token(target, method, headers, body) {
    if (method !== 'POST' || target.pathname !== '/connect/token') {
      return { status: 404, headers: {}, body: '' };
    }
    if (!String(headers['content-type']).startsWith('application/x-www-form-urlencoded')) {
      return json(400, { error: 'invalid_request' });
    }
    const form = new URLSearchParams(body);
    if (form.get('client_id') !== 'rapt-user') {
      return json(400, { error: 'invalid_client' });
    }
    if (form.get('grant_type') !== 'password') {
      return json(400, { error: 'unsupported_grant_type' });
    }
    if (form.get('username') !== this.username || form.get('password') !== this.apiSecret) {
      return json(400, fixture('token-invalid-grant'));
    }
    this.issued += 1;
    const value = `${fixture('token').access_token}-${this.issued}`;
    this.tokens.set(value, this.now() + this.tokenLifetime * 1000);
    return json(200, { ...fixture('token'), access_token: value, expires_in: this.tokenLifetime });
  }
}
