// End to end: the wiring of src/integration.js, between the SDK's fake Gladys
// and the fake GROHE cloud.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { GroheClient } from '../src/grohe/client.js';
import { GroheService } from '../src/grohe/service.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { ACTIONS, createIntegration } from '../src/integration.js';
import { OVERVIEW_WIDGET } from '../src/widgets.js';
import { PASSWORD, USERNAME, createFakeGrohe } from './helpers/fakeGrohe.js';

/** Timers held, never run on their own: the test fires them. */
function manualTimers() {
  const timers = [];
  return {
    timers,
    setTimer: (callback, delay) => {
      const timer = { callback, delay, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timer.cleared = true;
    },
    pending: () => timers.filter((t) => !t.cleared && !t.fired),
  };
}

async function start({
  config = { username: USERNAME, password: PASSWORD },
  created = true,
  fakeOptions,
} = {}) {
  const fake = createFakeGrohe(fakeOptions);
  const service = new GroheService({
    createClient: (credentials) => new GroheClient({ ...credentials, fetch: fake.fetch }),
  });
  // The devices "added" by the user: the payload the integration offers.
  let devices = [];
  if (created) {
    const probe = new GroheService({
      createClient: (credentials) =>
        new GroheClient({ ...credentials, fetch: createFakeGrohe(fakeOptions).fetch }),
    });
    probe.configure({ username: USERNAME, password: PASSWORD });
    await probe.sync();
    devices = buildDiscoveredDevices(createFakeGladys(), probe.list());
  }
  const gladys = createFakeGladys({ config, devices });
  const timers = manualTimers();
  const integration = createIntegration(gladys, { service, ...timers });
  await gladys.connect();
  return { fake, service, gladys, timers, integration };
}

test('on connection: devices offered, states published, status connected', async () => {
  const { gladys, timers } = await start();

  assert.equal(gladys.fake.discoveredDevices.length, 3);
  assert.equal(gladys.fake.lastState('ext:test-integration:appliance:sense-1:humidity'), 61);
  assert.equal(gladys.fake.lastState('ext:test-integration:appliance:guard-1:valve'), 1);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.ok(gladys.fake.widgetRefreshes.includes(OVERVIEW_WIDGET));
  // The offline Blue shows as unreachable.
  const blue = gladys.fake.transports.find((t) => t.device_external_id.endsWith(':blue-1'));
  assert.equal(blue.transport, 'unreachable');
  // The next read is planned at the configured interval.
  assert.equal(timers.pending().length, 1);
  assert.equal(timers.pending()[0].delay, 300 * 1000);
});

test('states are only sent for the devices the user added', async () => {
  const { gladys } = await start({ created: false });

  assert.equal(gladys.fake.discoveredDevices.length, 3);
  assert.equal(gladys.fake.states.length, 0);
});

test('a new leak between two reads fires the scene triggers', async () => {
  const { fake, gladys, timers } = await start();

  fake.state.notifications = [
    { notification_id: 'n1', appliance_id: 'sense-1', category: 30, type: 0 },
  ];
  const [timer] = timers.pending();
  timer.fired = true;
  await timer.callback();

  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.key),
    ['notification_received', 'leak_detected'],
  );
  assert.equal(gladys.fake.lastState('ext:test-integration:appliance:sense-1:leak'), 1);
  // Rescheduled.
  assert.equal(timers.pending().length, 1);
});

test('wrong credentials: status disconnected, with the reason', async () => {
  const { gladys } = await start({ config: { username: USERNAME, password: 'wrong' } });

  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /refused the login/);
  assert.equal(gladys.fake.discoveredDevices.length, 0);
});

test('"Test the connection" lists the appliances found', async () => {
  const { gladys } = await start();

  const ack = await gladys.fake.action(ACTIONS.TEST_CONNECTION, {});

  assert.match(ack.data.message.en, /3 appliances found: Main valve/);
  assert.match(ack.data.message.fr, /3 appareils trouvés/);
});

test('"Test the connection" without credentials asks for them', async () => {
  const { gladys } = await start({ config: {} });

  const ack = await gladys.fake.action(ACTIONS.TEST_CONNECTION, {});

  assert.match(ack.data.message.en, /Enter the e-mail and password/);
});

test('the valve switch of Gladys reaches the GROHE cloud', async () => {
  const { fake, gladys } = await start();
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id.endsWith(':guard-1'));
  const valve = device.features.find((f) => f.external_id.endsWith(':valve'));

  const ack = await gladys.fake.setValue(device, valve, 0);

  assert.equal(ack.success, true);
  assert.equal(fake.state.valves['guard-1'], false);
});

test('scene actions and the widget are reachable through Gladys', async () => {
  const { gladys } = await start();

  const scene = await gladys.fake.sceneAction('set_valve', {
    device: 'ext:test-integration:appliance:guard-1',
    state: 'closed',
  });
  assert.deepEqual(scene.data.outputs, { valve_open: false });

  const widget = await gladys.fake.widgetGet(OVERVIEW_WIDGET, { settings: { notifications: 3 } });
  assert.ok(widget.success);
  assert.ok(widget.data.content.components.length > 0);
});

test('a new configuration logs in again and reschedules', async () => {
  const { gladys, timers } = await start({ config: {} });
  assert.equal(gladys.fake.connectionStatus.connected, false);

  await gladys.fake.configUpdated({ username: USERNAME, password: PASSWORD, poll_frequency: 600 });

  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(timers.pending().length, 1);
  assert.equal(timers.pending()[0].delay, 600 * 1000);
});

test('a disconnection stops the timer', async () => {
  const { gladys, timers } = await start();
  await gladys.disconnect();
  assert.equal(timers.pending().length, 0);
});
