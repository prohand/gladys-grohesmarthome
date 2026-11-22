import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_BLUEPRINTS,
  buildDiscoveredDevices,
  findAppliance,
  idsOf,
  setValue,
  statesOf,
} from '../src/devices/index.js';
import { createTestService } from './helpers/service.js';

const REQUIRED_COLUMNS = ['name', 'min', 'max', 'read_only', 'has_feedback'];

async function synced() {
  const context = createTestService();
  await context.service.sync();
  return context;
}

test('every feature carries the columns Gladys stores NOT NULL', () => {
  for (const blueprint of DEVICE_BLUEPRINTS) {
    for (const { key, feature } of blueprint.features) {
      for (const column of REQUIRED_COLUMNS) {
        assert.notEqual(feature[column], undefined, `${blueprint.key}.${key}.${column}`);
        assert.notEqual(feature[column], null, `${blueprint.key}.${key}.${column}`);
      }
      assert.ok(feature.min <= feature.max, `${blueprint.key}.${key}: min <= max`);
    }
  }
});

test('feature keys are unique per blueprint', () => {
  for (const blueprint of DEVICE_BLUEPRINTS) {
    const keys = blueprint.features.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, blueprint.key);
  }
});

test('the fake Gladys accepts the discovered devices (categories, types, units)', async () => {
  const { service } = await synced();
  const gladys = createFakeGladys();

  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, service.list()));

  const devices = gladys.fake.discoveredDevices;
  assert.equal(devices.length, 3);
  assert.deepEqual(
    devices.map((d) => d.name),
    ['Main valve', 'Washing machine', 'GROHE Blue Home'],
  );
  assert.equal(devices[0].external_id, 'ext:test-integration:appliance:guard-1');
});

test('external ids never depend on the name or the room', async () => {
  const { service } = await synced();
  const gladys = createFakeGladys();
  const appliance = service.get('sense-1');

  const before = buildDiscoveredDevices(gladys, [appliance])[0];
  const after = buildDiscoveredDevices(gladys, [{ ...appliance, name: 'Renamed', roomId: 99 }])[0];

  assert.deepEqual(
    after.features.map((f) => f.external_id),
    before.features.map((f) => f.external_id),
  );
  assert.equal(after.external_id, before.external_id);
});

test('the states of a Sense Guard, unknown values left out', async () => {
  const { service } = await synced();
  const gladys = createFakeGladys();
  const ids = idsOf(gladys, 'guard-1');

  const states = Object.fromEntries(
    statesOf(gladys, service.get('guard-1')).map((s) => [s.device_feature_external_id, s.state]),
  );

  assert.equal(states[ids.feature('valve')], 1);
  assert.equal(states[ids.feature('leak')], 0);
  assert.equal(states[ids.feature('flow')], 0.9);
  assert.equal(states[ids.feature('pressure')], 3.4);
  assert.equal(states[ids.feature('water-temperature')], 14.5);
  assert.equal(states[ids.feature('daily-consumption')], 182.5);
});

test('the fake Gladys accepts every state published', async () => {
  const { service } = await synced();
  const gladys = createFakeGladys();
  const states = service.list().flatMap((appliance) => statesOf(gladys, appliance));

  await gladys.publishStates(states);

  assert.equal(gladys.fake.lastState(idsOf(gladys, 'sense-1').feature('battery')), 87);
  assert.equal(gladys.fake.lastState(idsOf(gladys, 'blue-1').feature('co2')), 22);
});

test('the valve switch closes and opens the water', async () => {
  const { fake, service } = await synced();
  const gladys = createFakeGladys();
  const [device] = buildDiscoveredDevices(gladys, [service.get('guard-1')]);
  const valve = device.features.find((f) => f.external_id.endsWith(':valve'));

  await setValue(gladys, service, device, valve, 0);

  assert.equal(fake.state.valves['guard-1'], false);
  assert.equal(gladys.fake.lastState(valve.external_id), 0);
});

test('a read-only feature or an unknown device refuses the command', async () => {
  const { service } = await synced();
  const gladys = createFakeGladys();
  const [device] = buildDiscoveredDevices(gladys, [service.get('guard-1')]);
  const pressure = device.features.find((f) => f.external_id.endsWith(':pressure'));

  await assert.rejects(setValue(gladys, service, device, pressure, 1), /cannot be controlled/);
  await assert.rejects(
    setValue(gladys, service, { external_id: 'ext:x:appliance:none' }, pressure, 1),
    /Unknown GROHE device/,
  );
  assert.equal(findAppliance(gladys, service.list(), 'nope'), null);
});
