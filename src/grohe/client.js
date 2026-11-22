// -----------------------------------------------------------------------------
// GROHE Smarthome cloud client (the "ONDUS" API of the GROHE Sense app).
//
// GROHE publishes no official API. This client speaks the one the mobile app
// uses, as documented by the community integrations (Home Assistant, ioBroker,
// openHAB):
//
//   login    GET  /v3/iot/oidc/login            -> Keycloak login page (HTML)
//            POST <form action> username/password -> 302 to ondus://.../token?code=...
//            GET  https://.../v3/iot/oidc/token?code=...  -> { access_token, refresh_token }
//   refresh  POST /v3/iot/oidc/refresh { refresh_token }
//   data     GET  /v3/iot/dashboard             -> locations > rooms > appliances
//            GET  /v3/iot/locations/{l}/rooms/{r}/appliances/{a}/command
//            POST /v3/iot/locations/{l}/rooms/{r}/appliances/{a}/command
//            GET  /v3/iot/profile/notifications?pageSize=50
//
// The tokens live in memory only: a restart logs in again. The password and
// the tokens are never logged.
//
// `fetch` is injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'grohe' });

export const GROHE_HOST = 'https://idp2-apigw.cloud.grohe.com';
export const API_BASE = `${GROHE_HOST}/v3/iot`;

/** Refresh the access token this long before it expires. */
const EXPIRY_MARGIN_MS = 60 * 1000;

/** Redirects followed during the login, at most. */
const MAX_REDIRECTS = 10;

/** One request never waits longer than this. */
const REQUEST_TIMEOUT_MS = 20 * 1000;

const USER_AGENT = 'gladys-grohesmarthome';

/** An error of the GROHE cloud, with what the caller needs to explain it. */
export class GroheError extends Error {
  /**
   * @param {string} message
   * @param {object} [details]
   * @param {number} [details.status] HTTP status
   * @param {'auth'|'http'|'network'|'protocol'} [details.kind]
   */
  constructor(message, { status, kind = 'http' } = {}) {
    super(message);
    this.name = 'GroheError';
    this.status = status;
    this.kind = kind;
  }
}

/** A tiny cookie jar: Keycloak needs its session cookies between two hops. */
class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  store(response) {
    const lines =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie')].filter(Boolean);
    for (const line of lines) {
      const [pair] = String(line).split(';');
      const index = pair.indexOf('=');
      if (index > 0) {
        this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
      }
    }
  }

  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}

/** `&amp;` and friends, as Keycloak writes them in the form action. */
export function decodeHtml(text) {
  return String(text)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/**
 * The action of the login form of the Keycloak page, or null.
 *
 * @param {string} html
 */
export function findLoginAction(html) {
  const forms = String(html).match(/<form\b[^>]*>/gi) ?? [];
  const login = forms.find((tag) => /kc-form-login/i.test(tag)) ?? forms[0];
  const action = login?.match(/\baction\s*=\s*"([^"]+)"/i)?.[1];
  return action ? decodeHtml(action) : null;
}

export class GroheClient {
  /**
   * @param {object} options
   * @param {string} options.username e-mail address of the GROHE account
   * @param {string} options.password its password
   * @param {typeof fetch} [options.fetch] injectable for the tests
   * @param {() => number} [options.now] clock
   */
  constructor({ username, password, fetch: fetchImpl = globalThis.fetch, now = Date.now }) {
    this.username = username;
    this.password = password;
    this.fetch = fetchImpl;
    this.now = now;
    this.tokens = null;
    /** @type {Promise<void>|null} one login at a time */
    this.pending = null;
  }

  /** Whether a usable access token is in memory. */
  get authenticated() {
    return Boolean(this.tokens?.accessToken) && this.now() < this.tokens.expiresAt;
  }

  // --- Authentication -------------------------------------------------------

  /** Make sure a valid access token is available (login or refresh). */
  async ensureToken() {
    if (this.authenticated) return;
    if (!this.pending) {
      this.pending = (async () => {
        try {
          if (this.tokens?.refreshToken) {
            try {
              await this.refresh();
              return;
            } catch (err) {
              logger.debug(`Token refresh refused (${err.message}), logging in again`);
            }
          }
          await this.login();
        } finally {
          this.pending = null;
        }
      })();
    }
    await this.pending;
  }

  /** Full login through the Keycloak form, as the mobile app does it. */
  async login() {
    if (!this.username || !this.password) {
      throw new GroheError('Missing GROHE e-mail or password', { kind: 'auth' });
    }
    const jar = new CookieJar();

    // 1) The login page, through the redirects of the OpenID flow.
    let url = `${API_BASE}/oidc/login`;
    let page = null;
    for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
      const response = await this.raw(url, { headers: { Cookie: jar.header() } });
      jar.store(response);
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, url).toString();
        continue;
      }
      if (!response.ok) {
        throw new GroheError(`GROHE login page answered HTTP ${response.status}`, {
          status: response.status,
          kind: response.status >= 500 ? 'http' : 'protocol',
        });
      }
      page = { url, html: await response.text() };
      break;
    }
    const action = page && findLoginAction(page.html);
    if (!action) {
      throw new GroheError('GROHE login form not found', { kind: 'protocol' });
    }

    // 2) The credentials. Success is a redirect to the app scheme ondus://.
    const form = new URLSearchParams({ username: this.username, password: this.password });
    const posted = await this.raw(new URL(action, page.url).toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: jar.header(),
      },
      body: form.toString(),
    });
    jar.store(posted);
    const target = posted.headers.get('location');
    if (!target || !/^ondus:\/\//i.test(target)) {
      // Keycloak renders the form again, with an error, on wrong credentials.
      throw new GroheError('GROHE refused the e-mail or password', {
        status: posted.status,
        kind: 'auth',
      });
    }

    // 3) The tokens, behind the same URL in https.
    const tokenUrl = target.replace(/^ondus:\/\//i, 'https://');
    const response = await this.raw(tokenUrl, { headers: { Cookie: jar.header() } });
    if (!response.ok) {
      throw new GroheError(`GROHE token endpoint answered HTTP ${response.status}`, {
        status: response.status,
        kind: 'auth',
      });
    }
    this.setTokens(await response.json());
    logger.info('Logged in to the GROHE cloud');
  }

  /** Exchange the refresh token for a new access token. */
  async refresh() {
    const response = await this.raw(`${API_BASE}/oidc/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: this.tokens.refreshToken }),
    });
    if (!response.ok) {
      this.tokens = null;
      throw new GroheError(`refresh answered HTTP ${response.status}`, {
        status: response.status,
        kind: 'auth',
      });
    }
    this.setTokens(await response.json());
    logger.debug('GROHE access token refreshed');
  }

  setTokens(body) {
    const accessToken = body?.access_token;
    if (!accessToken) {
      throw new GroheError('GROHE gave no access token', { kind: 'auth' });
    }
    const lifetime = Math.max(60, Number(body.expires_in) || 3600) * 1000;
    this.tokens = {
      accessToken,
      refreshToken: body.refresh_token ?? this.tokens?.refreshToken ?? null,
      expiresAt: this.now() + lifetime - EXPIRY_MARGIN_MS,
    };
  }

  /** Forget the tokens (new credentials). */
  logout() {
    this.tokens = null;
  }

  // --- API ------------------------------------------------------------------

  /**
   * An authenticated call of the API. A 401 is answered once by a new login.
   *
   * @param {string} path relative to /v3/iot, starting with /
   * @param {object} [options]
   * @param {string} [options.method]
   * @param {object} [options.body] JSON body
   */
  async request(path, { method = 'GET', body } = {}, retried = false) {
    await this.ensureToken();
    const response = await this.raw(`${API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.tokens.accessToken}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 401 && !retried) {
      this.tokens = { ...this.tokens, accessToken: null, expiresAt: 0 };
      return this.request(path, { method, body }, true);
    }
    if (!response.ok) {
      throw new GroheError(
        `GROHE ${method} ${path.split('?')[0]} answered HTTP ${response.status}`,
        {
          status: response.status,
          kind: response.status === 401 || response.status === 403 ? 'auth' : 'http',
        },
      );
    }
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new GroheError(`GROHE ${method} ${path} answered something else than JSON`, {
        kind: 'protocol',
      });
    }
  }

  /** Every location, room and appliance of the account, with their latest data. */
  getDashboard() {
    return this.request('/dashboard');
  }

  /** The GROHE notifications of the account, newest first. */
  async getNotifications(pageSize = 50) {
    const body = await this.request(`/profile/notifications?pageSize=${pageSize}`);
    return Array.isArray(body) ? body : (body?.notifications ?? []);
  }

  /** The last command state of an appliance (valve open, ...). */
  getCommand({ locationId, roomId, applianceId }) {
    return this.request(`${appliancePath({ locationId, roomId, applianceId })}/command`);
  }

  /**
   * Send a command to an appliance.
   *
   * @param {object} appliance `{ locationId, roomId, applianceId, type }`
   * @param {object} command e.g. `{ valve_open: false }`
   */
  sendCommand({ locationId, roomId, applianceId, type }, command) {
    return this.request(`${appliancePath({ locationId, roomId, applianceId })}/command`, {
      method: 'POST',
      body: { appliance_id: applianceId, type, command },
    });
  }

  /** fetch with a timeout and no automatic redirect; network errors typed. */
  async raw(url, options = {}) {
    const signal =
      typeof AbortSignal?.timeout === 'function'
        ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        : undefined;
    try {
      return await this.fetch(url, {
        redirect: 'manual',
        signal,
        ...options,
        headers: { 'User-Agent': USER_AGENT, ...(options.headers ?? {}) },
      });
    } catch (err) {
      throw new GroheError(`GROHE cloud unreachable: ${err.message}`, { kind: 'network' });
    }
  }
}

function appliancePath({ locationId, roomId, applianceId }) {
  const part = (value) => encodeURIComponent(String(value));
  return `/locations/${part(locationId)}/rooms/${part(roomId)}/appliances/${part(applianceId)}`;
}
