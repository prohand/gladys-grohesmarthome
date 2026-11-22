// -----------------------------------------------------------------------------
// GROHE Sense (type 101): a battery water detector laid on the floor. It
// measures the temperature and the humidity of the room, and raises a flood
// alarm. It wakes up a few times a day only: its values are not live.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { APPLIANCE_TYPES } from '../grohe/appliances.js';
import { binary, sensor } from './features.js';

export const sense = {
  key: 'sense',
  types: [APPLIANCE_TYPES.SENSE],
  features: [
    sensor({
      key: 'leak',
      name: 'Water leak',
      category: C.LEAK_SENSOR,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      read: (appliance) => binary(appliance.leak),
    }),
    sensor({
      key: 'temperature',
      name: 'Temperature',
      category: C.TEMPERATURE_SENSOR,
      type: T.SENSOR.DECIMAL,
      unit: U.CELSIUS,
      min: -20,
      max: 60,
      read: (appliance) => appliance.readings.temperature,
    }),
    sensor({
      key: 'humidity',
      name: 'Humidity',
      category: C.HUMIDITY_SENSOR,
      type: T.SENSOR.DECIMAL,
      unit: U.PERCENT,
      min: 0,
      max: 100,
      read: (appliance) => appliance.readings.humidity,
    }),
    sensor({
      key: 'battery',
      name: 'Battery',
      category: C.BATTERY,
      type: T.BATTERY.INTEGER,
      unit: U.PERCENT,
      min: 0,
      max: 100,
      read: (appliance) => appliance.readings.battery,
    }),
  ],
};
