// -----------------------------------------------------------------------------
// GROHE Sense Guard (type 103): the motorised valve on the main water pipe.
// It measures the flow, the pressure and the temperature of the water, counts
// the consumption, and closes itself on a leak. Gladys can open and close it.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { APPLIANCE_TYPES } from '../grohe/appliances.js';
import { binary, binaryCommand, sensor } from './features.js';

/** Key of the valve feature. Never renamed: it is part of the external id. */
export const VALVE_FEATURE = 'valve';

export const senseGuard = {
  key: 'sense-guard',
  types: [APPLIANCE_TYPES.SENSE_GUARD],
  features: [
    // 1 = open (water flows), 0 = closed. A switch, so it shows as a toggle.
    binaryCommand({
      key: VALVE_FEATURE,
      name: 'Water valve',
      category: C.SWITCH,
      type: T.SWITCH.BINARY,
      read: (appliance) => binary(appliance.valveOpen),
    }),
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
      key: 'flow',
      name: 'Water flow',
      category: C.WATER_VALVE,
      type: T.WATER_VALVE.FLOW,
      unit: U.CUBIC_METER_PER_HOUR,
      min: 0,
      max: 20,
      read: (appliance) => appliance.readings.flow,
    }),
    sensor({
      key: 'pressure',
      name: 'Water pressure',
      category: C.PRESSURE_SENSOR,
      type: T.SENSOR.DECIMAL,
      unit: U.BAR,
      min: 0,
      max: 16,
      read: (appliance) => appliance.readings.pressure,
    }),
    // A probe in the pipe, not the air of the room: kept out of the room
    // temperature average.
    sensor({
      key: 'water-temperature',
      name: 'Water temperature',
      category: C.TEMPERATURE_SENSOR,
      type: T.TEMPERATURE_SENSOR.PROBE,
      unit: U.CELSIUS,
      min: 0,
      max: 100,
      read: (appliance) => appliance.readings.waterTemperature,
    }),
    sensor({
      key: 'daily-consumption',
      name: 'Water used today',
      category: C.VOLUME_SENSOR,
      type: T.VOLUME_SENSOR.DECIMAL,
      unit: U.LITER,
      min: 0,
      max: 100000,
      read: (appliance) => appliance.readings.dailyConsumption,
    }),
  ],
};
