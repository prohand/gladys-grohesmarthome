import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPLIANCE_TYPES,
  flattenDashboard,
  latestMeasurement,
  readingsOf,
} from '../src/grohe/appliances.js';
import { sampleDashboard } from './helpers/fakeGrohe.js';

test('the dashboard tree is flattened, room and location kept', () => {
  const appliances = flattenDashboard(sampleDashboard());

  assert.deepEqual(
    appliances.map((a) => a.applianceId),
    ['guard-1', 'sense-1', 'blue-1', 'red-1'],
  );
  const guard = appliances[0];
  assert.equal(guard.type, APPLIANCE_TYPES.SENSE_GUARD);
  assert.equal(guard.roomName, 'Cellar');
  assert.equal(guard.locationId, 11);
  assert.equal(guard.roomId, 21);
});

test('an unnamed appliance takes its product name', () => {
  const blue = flattenDashboard(sampleDashboard()).find((a) => a.applianceId === 'blue-1');
  assert.equal(blue.name, 'GROHE Blue Home');
});

test('a dashboard of an unexpected shape gives nothing, not a crash', () => {
  assert.deepEqual(flattenDashboard(null), []);
  assert.deepEqual(flattenDashboard({ locations: 'x' }), []);
  assert.deepEqual(flattenDashboard({ locations: [{ rooms: [{ appliances: [{}] }] }] }), []);
});

test('the Sense Guard readings are converted to the units of Gladys', () => {
  const guard = flattenDashboard(sampleDashboard())[0];
  const readings = readingsOf(guard);

  assert.equal(readings.flow, 0.9); // 0.25 l/s = 0.9 m3/h
  assert.equal(readings.pressure, 3.4);
  assert.equal(readings.waterTemperature, 14.5);
  assert.equal(readings.dailyConsumption, 182.5);
  assert.equal(readings.online, true);
  assert.equal(readings.temperature, null);
});

test('the Sense readings carry the battery of the status list', () => {
  const sense = flattenDashboard(sampleDashboard())[1];
  const readings = readingsOf(sense);

  assert.equal(readings.temperature, 19.2);
  assert.equal(readings.humidity, 61);
  assert.equal(readings.battery, 87);
});

test('the Blue readings and an offline appliance', () => {
  const blue = flattenDashboard(sampleDashboard())[2];
  const readings = readingsOf(blue);

  assert.equal(readings.remainingFilter, 64);
  assert.equal(readings.remainingCo2, 22);
  assert.equal(readings.online, false);
});

test('a measurement sent as a list gives its last element', () => {
  assert.deepEqual(latestMeasurement({ data_latest: { measurement: [{ a: 1 }, { a: 2 }] } }), {
    a: 2,
  });
  assert.deepEqual(latestMeasurement({}), {});
});
