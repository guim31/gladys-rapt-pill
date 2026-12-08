// -----------------------------------------------------------------------------
// Client of the RAPT cloud API (https://api.rapt.io, Swagger at
// /swagger/v1/swagger.json; wiki https://gitlab.com/rapt.io/public/-/wikis/RAPT-API):
//
//   POST https://id.rapt.io/connect/token             OAuth "password" grant:
//        client_id=rapt-user, username=<RAPT account e-mail>, password=<API secret>
//   GET  https://api.rapt.io/api/Hydrometers/GetHydrometers   every Pill, latest values
//   GET  …/api/Hydrometers/GetTelemetry?hydrometerId&startDate&endDate   history of one Pill
//
// The token is valid 60 minutes, and the wiki asks to reuse it until it
// expires instead of requesting one per call: it is kept (and saved under
// /data by the hub) and renewed five minutes before it expires, or once when
// the API answers 401 (revoked or expired early).
//
// Quota: the API publishes none, but KegLand "tracks all Api requests" and
// revokes access in case of abuse. The client counts its own requests over a
// sliding hour and stops at REQUEST_BUDGET; a 429 stops every request until
// the time the API gives (Retry-After), fifteen minutes without it.
//
// Errors carry a `kind` (ERROR_KINDS) and never the username, the secret,
// the token or the body of an answer.
// -----------------------------------------------------------------------------

export const TOKEN_URL = 'https://id.rapt.io/connect/token';
export const API_URL = 'https://api.rapt.io/api';
export const OAUTH_CLIENT_ID = 'rapt-user';

export const ERROR_KINDS = Object.freeze({
  AUTH: 'auth', // username or API secret refused
  RATE_LIMIT: 'rate_limit', // 429, or the own budget spent
  UNREACHABLE: 'unreachable', // network error, timeout
  SERVER: 'server', // 5xx
  PROTOCOL: 'protocol', // an answer this client does not understand
});

export const REQUEST_BUDGET = 60;
const HOUR_MS = 60 * 60_000;
const TOKEN_MARGIN_MS = 5 * 60_000;
const MIN_RATE_LIMIT_PAUSE_MS = 60_000;
const MAX_RATE_LIMIT_PAUSE_MS = HOUR_MS;
const DEFAULT_RATE_LIMIT_PAUSE_MS = 15 * 60_000;

export class RaptError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message
   * @param {{ status?: number, retryAt?: number }} [details]
   */
  constructor(kind, message, { status, retryAt } = {}) {
    super(message);
    this.name = 'RaptError';
    this.kind = kind;
    this.status = status;
    this.retryAt = retryAt;
  }
}

/**
 * When requests may resume after a 429: Retry-After in seconds or as a date,
 * bounded between one minute and one hour.
 * @returns {number} epoch milliseconds
 */
export function retryAtOf(headers, now) {
  const raw = headers?.['retry-after'];
  let at = null;
  if (raw !== undefined && String(raw).trim() !== '') {
    const text = String(raw).trim();
    if (/^\d+(\.\d+)?$/.test(text)) {
      at = now + Number(text) * 1000;
    } else {
      const date = Date.parse(text);
      at = Number.isNaN(date) ? null : date;
    }
  }
  at ??= now + DEFAULT_RATE_LIMIT_PAUSE_MS;
  return Math.min(Math.max(at, now + MIN_RATE_LIMIT_PAUSE_MS), now + MAX_RATE_LIMIT_PAUSE_MS);
}

function parseJson(body, what) {
  try {
    return JSON.parse(body);
  } catch {
    throw new RaptError(ERROR_KINDS.PROTOCOL, `${what}: the answer is not JSON`);
  }
}

/** An ISO date without milliseconds, as the Swagger examples write them. */
const isoSeconds = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export class RaptClient {
  /**
   * @param {object} options
   * @param {string} options.username RAPT account e-mail
   * @param {string} options.apiSecret API secret created in the RAPT app
   * @param {Function} options.request HTTP seam (src/rapt/http.js)
   * @param {() => number} [options.now]
   * @param {object} [options.token] saved by a previous run
   * @param {(token: object|null) => void} [options.onToken] called when the token changes
   */
  constructor({ username, apiSecret, request, now = () => Date.now(), token, onToken }) {
    this.username = username;
    this.apiSecret = apiSecret;
    this.request = request;
    this.now = now;
    this.token = validToken(token) ? token : null;
    this.onToken = onToken ?? (() => {});
    /** Start times of the requests of the last hour. */
    this.sent = [];
    /** Epoch ms before which no request is sent (after a 429). */
    this.pausedUntil = 0;
  }

  requestsLastHour() {
    const since = this.now() - HOUR_MS;
    this.sent = this.sent.filter((at) => at > since);
    return this.sent.length;
  }

  /** Whether `count` more requests fit in the budget now. */
  canSend(count = 1) {
    return this.now() >= this.pausedUntil && this.requestsLastHour() + count <= REQUEST_BUDGET;
  }

  checkBudget() {
    if (this.now() < this.pausedUntil) {
      throw new RaptError(ERROR_KINDS.RATE_LIMIT, 'RAPT rate limit: waiting', {
        retryAt: this.pausedUntil,
      });
    }
    if (this.requestsLastHour() >= REQUEST_BUDGET) {
      throw new RaptError(
        ERROR_KINDS.RATE_LIMIT,
        `Request budget spent (${REQUEST_BUDGET} per hour)`,
        { retryAt: this.sent[0] + HOUR_MS },
      );
    }
  }

  /** One counted request. Network failures become UNREACHABLE errors. */
  async send(url, options, what) {
    this.checkBudget();
    this.sent.push(this.now());
    let response;
    try {
      response = await this.request(url, options);
    } catch (err) {
      if (err?.code === 'BODY_TOO_LARGE') {
        throw new RaptError(ERROR_KINDS.PROTOCOL, `${what}: answer too large`);
      }
      const reason = err?.name === 'TimeoutError' ? 'timed out' : 'network error';
      throw new RaptError(ERROR_KINDS.UNREACHABLE, `${what}: ${reason}`);
    }
    if (response.status === 429) {
      this.pausedUntil = retryAtOf(response.headers ?? {}, this.now());
      throw new RaptError(ERROR_KINDS.RATE_LIMIT, `${what}: rate limited (HTTP 429)`, {
        status: 429,
        retryAt: this.pausedUntil,
      });
    }
    if (response.status >= 500) {
      throw new RaptError(ERROR_KINDS.SERVER, `${what}: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    return response;
  }

  async fetchToken() {
    const body = new URLSearchParams({
      client_id: OAUTH_CLIENT_ID,
      grant_type: 'password',
      username: this.username,
      password: this.apiSecret,
    }).toString();
    const response = await this.send(
      TOKEN_URL,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      },
      'Token',
    );
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      // The real answer to a wrong secret: 400 {"error":"invalid_grant",
      // "error_description":"Invalid credentials"}.
      let code = '';
      try {
        code = String(JSON.parse(response.body)?.error ?? '');
      } catch {
        // not JSON: the status says enough
      }
      const known = ['invalid_grant', 'invalid_client', 'unauthorized_client', ''];
      throw new RaptError(
        known.includes(code) || response.status !== 400 ? ERROR_KINDS.AUTH : ERROR_KINDS.PROTOCOL,
        `Username or API secret refused (HTTP ${response.status}${code ? `, ${code}` : ''})`,
        { status: response.status },
      );
    }
    if (response.status !== 200) {
      throw new RaptError(ERROR_KINDS.PROTOCOL, `Token: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    const data = parseJson(response.body, 'Token');
    if (typeof data?.access_token !== 'string' || !data.access_token) {
      throw new RaptError(ERROR_KINDS.PROTOCOL, 'Token: no access_token in the answer');
    }
    const lifetime = Number(data.expires_in);
    this.token = {
      value: data.access_token,
      // Without a lifetime, the 60 minutes of the wiki.
      expiresAt: this.now() + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : 3600) * 1000,
    };
    this.onToken(this.token);
  }

  async ensureToken() {
    if (!this.token || this.token.expiresAt - TOKEN_MARGIN_MS <= this.now()) {
      await this.fetchToken();
    }
  }

  /** GET on the API, the token renewed once when refused. */
  async get(path, what) {
    for (let attempt = 0; ; attempt += 1) {
      const reused = Boolean(this.token) && this.token.expiresAt - TOKEN_MARGIN_MS > this.now();
      await this.ensureToken();
      const response = await this.send(
        `${API_URL}${path}`,
        { headers: { authorization: `Bearer ${this.token.value}` } },
        what,
      );
      if (response.status === 401 && attempt === 0 && reused) {
        // Expired early or revoked (`WWW-Authenticate: Bearer error="invalid_token"`).
        this.token = null;
        this.onToken(null);
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        throw new RaptError(ERROR_KINDS.AUTH, `${what}: access refused (HTTP ${response.status})`, {
          status: response.status,
        });
      }
      if (response.status !== 200) {
        throw new RaptError(ERROR_KINDS.PROTOCOL, `${what}: HTTP ${response.status}`, {
          status: response.status,
        });
      }
      return parseJson(response.body, what);
    }
  }

  /** Every hydrometer of the account, as the API gives them. */
  async getHydrometers() {
    const data = await this.get('/Hydrometers/GetHydrometers', 'Hydrometers');
    if (!Array.isArray(data)) {
      throw new RaptError(ERROR_KINDS.PROTOCOL, 'Hydrometers: no list in the answer');
    }
    return data;
  }

  /** The telemetry of one hydrometer between two dates (epoch ms). */
  async getTelemetry(hydrometerId, startMs, endMs) {
    const query = new URLSearchParams({
      hydrometerId,
      startDate: isoSeconds(startMs),
      endDate: isoSeconds(endMs),
    });
    const data = await this.get(`/Hydrometers/GetTelemetry?${query}`, 'Telemetry');
    if (!Array.isArray(data)) {
      throw new RaptError(ERROR_KINDS.PROTOCOL, 'Telemetry: no list in the answer');
    }
    return data;
  }
}

function validToken(token) {
  return (
    token &&
    typeof token === 'object' &&
    typeof token.value === 'string' &&
    token.value !== '' &&
    Number.isFinite(token.expiresAt)
  );
}
