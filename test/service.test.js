import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GroheService, clampAmount } from '../src/grohe/service.js';
import { normalizeConfig } from '../src/config.js';
import { createTestService } from './helpers/service.js';

const flood = (id, applianceId = 'sense-1') => ({
  notification_id: id,
  appliance_id: applianceId,
  category: 30,
  type: 0,
  timestamp: '2026-11-20T10:00:00Z',
});

test('a read lists the supported appliances only, with their readings and valve', async () => {
  const { service } = createTestService();

  const result = await service.sync();

  assert.deepEqual(
    result.appliances.map((a) => a.applianceId),
    ['guard-1', 'sense-1', 'blue-1'],
  );
  assert.equal(service.get('guard-1').valveOpen, true);
  assert.equal(service.get('sense-1').readings.humidity, 61);
  assert.equal(result.applianceSetChanged, true);
  assert.equal(service.lastSync.ok, true);
});

test('the notifications already there at start are a baseline, not events', async () => {
  const { fake, service } = createTestService({ notifications: [flood('old')] });

  const first = await service.sync();
  assert.deepEqual(first.newNotifications, []);
  // ... but the leak they describe is shown.
  assert.equal(service.get('sense-1').leak, true);

  fake.state.notifications = [flood('new'), flood('old')];
  const second = await service.sync();
  assert.deepEqual(
    second.newNotifications.map((n) => n.id),
    ['new'],
  );
  assert.equal(second.applianceSetChanged, false);

  const third = await service.sync();
  assert.deepEqual(third.newNotifications, []);
});

test('a read notification no longer counts as a leak in progress', async () => {
  const { fake, service } = createTestService({ notifications: [flood('n1')] });
  await service.sync();
  assert.equal(service.get('sense-1').leak, true);

  fake.state.notifications = [{ ...flood('n1'), is_read: true }];
  await service.sync();
  assert.equal(service.get('sense-1').leak, false);
});

test('a valve moved outside Gladys is a change; one moved by Gladys is not', async () => {
  const { fake, service } = createTestService();
  await service.sync();

  fake.state.valves['guard-1'] = false; // closed by the leak protection
  const closed = await service.sync();
  assert.equal(closed.valveChanges.length, 1);
  assert.equal(closed.valveChanges[0].open, false);

  await service.setValve('guard-1', true);
  assert.deepEqual(fake.state.commands.at(-1).command, { valve_open: true });
  const after = await service.sync();
  assert.deepEqual(after.valveChanges, []);
});

test('a failed read is remembered, and the error goes up', async () => {
  const { fake, service } = createTestService();
  fake.state.failDashboard = 500;

  await assert.rejects(service.sync());
  assert.equal(service.lastSync.ok, false);
  assert.equal(service.lastSync.error.status, 500);
});

test('without credentials, sync is an auth error', async () => {
  const service = new GroheService();
  service.configure(normalizeConfig({}));

  assert.equal(service.configured, false);
  await assert.rejects(service.sync(), (err) => err.kind === 'auth');
});

test('new credentials start from scratch', async () => {
  const { service } = createTestService();
  await service.sync();

  assert.equal(service.configure(normalizeConfig({ username: 'b@b.b', password: 'x' })), true);
  assert.equal(service.list().length, 0);
  assert.equal(service.configure(normalizeConfig({ username: 'b@b.b', password: 'x' })), false);
});

test('a GROHE Blue taps the water asked, in steps of 50 ml', async () => {
  const { fake, service } = createTestService();
  await service.sync();

  const amount = await service.dispense('blue-1', 'carbonated', 320);

  assert.equal(amount, 300);
  assert.deepEqual(fake.state.commands.at(-1).command, { tap_type: 3, tap_amount: 300 });
  await assert.rejects(service.dispense('blue-1', 'juice', 100), /Unknown water type/);
});

test('commands go only to the appliances that can run them', async () => {
  const { service } = createTestService();
  await service.sync();

  await assert.rejects(service.setValve('sense-1', false), /cannot do that/);
  await assert.rejects(service.dispense('guard-1', 'still', 100), /cannot do that/);
  await assert.rejects(service.measureNow('nope'), /Unknown GROHE appliance/);
  await service.measureNow('guard-1');
});

test('clampAmount keeps the tap within its bounds', () => {
  assert.equal(clampAmount(10), 50);
  assert.equal(clampAmount(5000), 2000);
  assert.equal(clampAmount('abc'), 250);
  assert.equal(clampAmount(275), 300);
});
