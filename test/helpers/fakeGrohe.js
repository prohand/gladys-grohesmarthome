// -----------------------------------------------------------------------------
// A fake GROHE cloud, behind a `fetch` function: the Keycloak login, the token
// refresh and the API, in memory. No test touches the network.
// -----------------------------------------------------------------------------

import { API_BASE, GROHE_HOST } from '../../src/grohe/client.js';

export const USERNAME = 'jane@example.com';
export const PASSWORD = 's3cret pass';

const LOGIN_PAGE = `${GROHE_HOST}/v1/sso/auth/realms/idm-apigw/protocol/openid-connect/auth?client_id=iot`;
const LOGIN_ACTION = `${GROHE_HOST}/v1/sso/auth/realms/idm-apigw/login-actions/authenticate?session_code=abc&amp;execution=e1&amp;tab_id=t1`;

/** A dashboard with one appliance of each kind. */
export function sampleDashboard() {
  return {
    locations: [
      {
        id: 11,
        name: 'Home',
        rooms: [
          {
            id: 21,
            name: 'Cellar',
            appliances: [
              {
                appliance_id: 'guard-1',
                name: 'Main valve',
                type: 103,
                data_latest: {
                  measurement: {
                    timestamp: '2026-11-20T10:00:00Z',
                    flowrate: 0.25,
                    pressure: 3.4,
                    temperature_guard: 14.5,
                  },
                  daily_consumption: 182.5,
                },
                status: [
                  { type: 'connection', value: 1 },
                  { type: 'wifi_quality', value: 70 },
                ],
              },
              {
                appliance_id: 'sense-1',
                name: 'Washing machine',
                type: 101,
                data_latest: {
                  measurement: {
                    timestamp: '2026-11-20T09:00:00Z',
                    temperature: 19.2,
                    humidity: 61,
                  },
                },
                status: [
                  { type: 'battery', value: 87 },
                  { type: 'connection', value: 1 },
                ],
              },
            ],
          },
          {
            id: 22,
            name: 'Kitchen',
            appliances: [
              {
                appliance_id: 'blue-1',
                name: '',
                type: 104,
                data_latest: { measurement: { remaining_filter: 64, remaining_co2: 22 } },
                status: [{ type: 'connection', value: 0 }],
              },
              { appliance_id: 'red-1', name: 'Boiling water', type: 999 },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * The fake cloud. Every request is recorded in `calls`; `state` can be edited
 * by the test between two reads.
 */
export function createFakeGrohe({
  dashboard = sampleDashboard(),
  notifications = [],
  valves = { 'guard-1': true },
  username = USERNAME,
  password = PASSWORD,
  expiresIn = 3600,
} = {}) {
  const state = {
    dashboard,
    notifications,
    valves,
    accessToken: null,
    refreshToken: null,
    logins: 0,
    refreshes: 0,
    commands: [],
    failDashboard: null,
    unreachable: false,
    rejectNextToken: false,
  };
  const calls = [];
  let tokenSerial = 0;

  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  const issueTokens = () => {
    tokenSerial += 1;
    state.accessToken = `access-${tokenSerial}`;
    state.refreshToken = `refresh-${tokenSerial}`;
    return json({
      access_token: state.accessToken,
      refresh_token: state.refreshToken,
      expires_in: expiresIn,
    });
  };

  async function fetch(url, options = {}) {
    const method = options.method ?? 'GET';
    const headers = options.headers ?? {};
    calls.push({ url, method, headers, body: options.body });
    if (state.unreachable) throw new TypeError('fetch failed');

    // --- login -----------------------------------------------------------
    if (url === `${API_BASE}/oidc/login`) {
      return new Response(null, {
        status: 302,
        headers: [
          ['location', LOGIN_PAGE],
          ['set-cookie', 'KC_RESTART=restart; Path=/'],
        ],
      });
    }
    if (url === LOGIN_PAGE) {
      return new Response(
        `<html><body><form id="kc-form-login" class="form" action="${LOGIN_ACTION}" method="post"></form></body></html>`,
        {
          status: 200,
          headers: [['set-cookie', 'AUTH_SESSION_ID=session-1; Path=/; HttpOnly']],
        },
      );
    }
    if (url.startsWith(`${GROHE_HOST}/v1/sso/auth/realms/idm-apigw/login-actions/authenticate`)) {
      const form = new URLSearchParams(options.body);
      const cookies = String(headers.Cookie ?? '');
      const ok =
        method === 'POST' &&
        url.includes('&execution=e1') &&
        cookies.includes('AUTH_SESSION_ID=session-1') &&
        form.get('username') === username &&
        form.get('password') === password;
      if (!ok) {
        return new Response('<html><form id="kc-form-login" action="x"></form>Invalid</html>', {
          status: 200,
        });
      }
      return new Response(null, {
        status: 302,
        headers: { location: 'ondus://idp2-apigw.cloud.grohe.com/v3/iot/oidc/token?code=c0de' },
      });
    }
    if (url === `${API_BASE}/oidc/token?code=c0de`) {
      state.logins += 1;
      return issueTokens();
    }
    if (url === `${API_BASE}/oidc/refresh`) {
      const body = JSON.parse(options.body);
      if (body.refresh_token !== state.refreshToken || state.rejectNextToken) {
        state.rejectNextToken = false;
        return json({ error: 'invalid_grant' }, 400);
      }
      state.refreshes += 1;
      return issueTokens();
    }

    // --- API -------------------------------------------------------------
    if (!url.startsWith(API_BASE)) return json({ error: 'not found' }, 404);
    if (headers.Authorization !== `Bearer ${state.accessToken}` || !state.accessToken) {
      return json({ error: 'unauthorized' }, 401);
    }
    const path = url.slice(API_BASE.length);
    if (path === '/dashboard') {
      if (state.failDashboard) return json({ error: 'boom' }, state.failDashboard);
      return json(state.dashboard);
    }
    if (path.startsWith('/profile/notifications')) return json(state.notifications);
    const command = path.match(/^\/locations\/[^/]+\/rooms\/[^/]+\/appliances\/([^/]+)\/command$/);
    if (command) {
      const id = decodeURIComponent(command[1]);
      if (method === 'POST') {
        const body = JSON.parse(options.body);
        state.commands.push({ id, ...body });
        if (typeof body.command?.valve_open === 'boolean')
          state.valves[id] = body.command.valve_open;
        return json({ ok: true });
      }
      if (!(id in state.valves)) return json({ error: 'no command' }, 404);
      return json({ appliance_id: id, type: 103, command: { valve_open: state.valves[id] } });
    }
    return json({ error: 'not found' }, 404);
  }

  return { fetch, state, calls };
}
