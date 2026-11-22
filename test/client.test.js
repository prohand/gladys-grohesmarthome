import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GroheClient, decodeHtml, findLoginAction } from '../src/grohe/client.js';
import { PASSWORD, USERNAME, createFakeGrohe } from './helpers/fakeGrohe.js';

const clientFor = (fake, options = {}) =>
  new GroheClient({ username: USERNAME, password: PASSWORD, fetch: fake.fetch, ...options });

test('the login follows the Keycloak form and gets the tokens', async () => {
  const fake = createFakeGrohe();
  const client = clientFor(fake);

  const dashboard = await client.getDashboard();

  assert.equal(fake.state.logins, 1);
  assert.equal(dashboard.locations.length, 1);
  assert.ok(client.authenticated);
  // The form action had its &amp; decoded, and the session cookie went along.
  const post = fake.calls.find(
    (call) => call.method === 'POST' && call.url.includes('authenticate'),
  );
  assert.match(post.url, /session_code=abc&execution=e1&tab_id=t1$/);
  assert.match(post.headers.Cookie, /AUTH_SESSION_ID=session-1/);
  assert.match(post.headers.Cookie, /KC_RESTART=restart/);
});

test('a wrong password is an auth error, and nothing is logged in', async () => {
  const fake = createFakeGrohe();
  const client = new GroheClient({ username: USERNAME, password: 'nope', fetch: fake.fetch });

  await assert.rejects(client.getDashboard(), (err) => err.kind === 'auth');
  assert.equal(client.authenticated, false);
});

test('missing credentials fail before any request', async () => {
  const fake = createFakeGrohe();
  const client = new GroheClient({ username: '', password: '', fetch: fake.fetch });

  await assert.rejects(client.getDashboard(), (err) => err.kind === 'auth');
  assert.equal(fake.calls.length, 0);
});

test('an expired token is refreshed, not logged in again', async () => {
  let now = 0;
  const fake = createFakeGrohe({ expiresIn: 3600 });
  const client = clientFor(fake, { now: () => now });

  await client.getDashboard();
  now += 3600 * 1000;
  await client.getDashboard();

  assert.equal(fake.state.logins, 1);
  assert.equal(fake.state.refreshes, 1);
});

test('a refused refresh falls back to a full login', async () => {
  let now = 0;
  const fake = createFakeGrohe();
  const client = clientFor(fake, { now: () => now });

  await client.getDashboard();
  fake.state.rejectNextToken = true;
  now += 2 * 3600 * 1000;
  await client.getDashboard();

  assert.equal(fake.state.logins, 2);
});

test('a 401 on the API is answered by a new token, once', async () => {
  const fake = createFakeGrohe();
  const client = clientFor(fake);
  await client.getDashboard();

  fake.state.accessToken = 'revoked-by-grohe';
  const dashboard = await client.getDashboard();

  assert.ok(dashboard.locations);
});

test('an unreachable cloud is a network error', async () => {
  const fake = createFakeGrohe();
  fake.state.unreachable = true;

  await assert.rejects(clientFor(fake).getDashboard(), (err) => err.kind === 'network');
});

test('an HTTP error carries its status', async () => {
  const fake = createFakeGrohe();
  fake.state.failDashboard = 503;

  await assert.rejects(clientFor(fake).getDashboard(), (err) => err.status === 503);
});

test('commands are posted with the appliance id and type', async () => {
  const fake = createFakeGrohe();
  const client = clientFor(fake);

  await client.sendCommand(
    { locationId: 11, roomId: 21, applianceId: 'guard-1', type: 103 },
    { valve_open: false },
  );

  assert.deepEqual(fake.state.commands, [
    { id: 'guard-1', appliance_id: 'guard-1', type: 103, command: { valve_open: false } },
  ]);
});

test('the password and the tokens never appear in an error message', async () => {
  const fake = createFakeGrohe();
  fake.state.failDashboard = 500;
  const client = clientFor(fake);

  const err = await client.getDashboard().catch((error) => error);

  assert.ok(!err.message.includes(PASSWORD));
  assert.ok(!err.message.includes('access-'));
});

test('findLoginAction picks the Keycloak form and decodes it', () => {
  const html =
    '<form id="search" action="/search"></form>' +
    '<form id="kc-form-login" onsubmit="x" action="https://a/b?x=1&amp;y=2" method="post">';
  assert.equal(findLoginAction(html), 'https://a/b?x=1&y=2');
  assert.equal(findLoginAction('<html>nothing</html>'), null);
  assert.equal(decodeHtml('a &quot;b&quot; &lt;c&gt;'), 'a "b" <c>');
});
