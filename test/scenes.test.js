import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  SCENE_ACTIONS,
  SCENE_TRIGGERS,
  VALVE_STATES,
  publishSceneEvents,
  sceneActionHandlers,
  sceneEventsOf,
} from '../src/scenes.js';
import { createTestService } from './helpers/service.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const triggerKeys = (key) => {
  const trigger = manifest.scene_triggers.find((t) => t.key === key);
  return new Set([...(trigger.fields ?? []), ...(trigger.variables ?? [])].map((f) => f.key));
};

async function withNewNotifications(notifications) {
  const context = createTestService();
  await context.service.sync();
  context.fake.state.notifications = notifications;
  const changes = await context.service.sync();
  return { ...context, changes };
}

test('a flood fires notification_received and leak_detected, data within the manifest', async () => {
  const { service, changes } = await withNewNotifications([
    { notification_id: 'n1', appliance_id: 'sense-1', category: 30, type: 0 },
  ]);
  const gladys = createFakeGladys();

  const events = sceneEventsOf(gladys, changes, service.list());

  assert.deepEqual(
    events.map((e) => e.key),
    [SCENE_TRIGGERS.NOTIFICATION_RECEIVED, SCENE_TRIGGERS.LEAK_DETECTED],
  );
  for (const { key, data } of events) {
    const declared = triggerKeys(key);
    for (const dataKey of Object.keys(data)) {
      assert.ok(declared.has(dataKey), `${key}: "${dataKey}" is not declared`);
    }
    assert.equal(data.device, 'ext:test-integration:appliance:sense-1');
    assert.equal(data.device_name, 'Washing machine');
    assert.equal(data.message_fr, 'Inondation détectée');
  }
  assert.equal(events[0].data.level, 'alarm');
});

test('a warning fires notification_received only', async () => {
  const { service, changes } = await withNewNotifications([
    { notification_id: 'n2', appliance_id: 'sense-1', category: 20, type: 11 },
  ]);
  const events = sceneEventsOf(createFakeGladys(), changes, service.list());
  assert.deepEqual(
    events.map((e) => [e.key, e.data.level]),
    [[SCENE_TRIGGERS.NOTIFICATION_RECEIVED, 'warning']],
  );
});

test('a valve closed by the leak protection fires valve_changed', async () => {
  const { fake, service } = createTestService();
  await service.sync();
  fake.state.valves['guard-1'] = false;
  const changes = await service.sync();

  const events = sceneEventsOf(createFakeGladys(), changes, service.list());

  assert.equal(events.length, 1);
  assert.equal(events[0].key, SCENE_TRIGGERS.VALVE_CHANGED);
  assert.equal(events[0].data.state, VALVE_STATES.CLOSED);
  const declared = triggerKeys(SCENE_TRIGGERS.VALVE_CHANGED);
  for (const key of Object.keys(events[0].data)) assert.ok(declared.has(key), key);
});

test('the events reach the fake Gladys; a refused one does not stop the others', async () => {
  const gladys = createFakeGladys();
  const events = [
    { key: SCENE_TRIGGERS.LEAK_DETECTED, data: { device: '', device_name: 'a' } },
    { key: SCENE_TRIGGERS.VALVE_CHANGED, data: { device: '', device_name: 'b', state: 'open' } },
  ];
  assert.equal(await publishSceneEvents(gladys, events), 2);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.key),
    [SCENE_TRIGGERS.LEAK_DETECTED, SCENE_TRIGGERS.VALVE_CHANGED],
  );

  const failing = { publishSceneEvent: async () => Promise.reject(new Error('404')) };
  assert.equal(await publishSceneEvents(failing, events), 0);
});

test('the scene actions return only their declared outputs', async () => {
  const { fake, service } = createTestService();
  await service.sync();
  const gladys = createFakeGladys();
  const handlers = sceneActionHandlers(gladys, service);
  const outputs = (key) =>
    new Set(manifest.scene_actions.find((a) => a.key === key).outputs.map((o) => o.key));
  const guard = 'ext:test-integration:appliance:guard-1';
  const blue = 'ext:test-integration:appliance:blue-1';

  const results = {
    [SCENE_ACTIONS.SET_VALVE]: await handlers.set_valve({ device: guard, state: 'closed' }),
    [SCENE_ACTIONS.MEASURE_NOW]: await handlers.measure_now({ device: guard }),
    [SCENE_ACTIONS.DISPENSE_WATER]: await handlers.dispense_water({
      device: blue,
      water_type: 'medium',
      amount: 500,
    }),
  };

  for (const [key, result] of Object.entries(results)) {
    for (const output of Object.keys(result)) {
      assert.ok(outputs(key).has(output), `${key}: undeclared output ${output}`);
    }
  }
  assert.deepEqual(results.set_valve, { valve_open: false });
  assert.equal(fake.state.valves['guard-1'], false);
  assert.deepEqual(results.dispense_water, { amount_ml: 500 });
  assert.deepEqual(fake.state.commands.at(-1).command, { tap_type: 2, tap_amount: 500 });
});

test('a scene action on the wrong appliance fails that action only', async () => {
  const { service } = createTestService();
  await service.sync();
  const handlers = sceneActionHandlers(createFakeGladys(), service);

  await assert.rejects(
    handlers.set_valve({ device: 'ext:test-integration:appliance:sense-1', state: 'open' }),
    /cannot do that/,
  );
  await assert.rejects(handlers.measure_now({ device: 'nope' }), /Unknown GROHE device/);
});
