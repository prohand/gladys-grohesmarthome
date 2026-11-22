// -----------------------------------------------------------------------------
// GROHE Blue Home (104) and Blue Professional (105): the tap that filters,
// chills and carbonates water. Gladys shows what is left in the filter and in
// the CO2 bottle; tapping water is a scene action (see src/scenes.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { APPLIANCE_TYPES } from '../grohe/appliances.js';
import { sensor } from './features.js';

export const blue = {
  key: 'blue',
  types: [APPLIANCE_TYPES.BLUE_HOME, APPLIANCE_TYPES.BLUE_PROFESSIONAL],
  features: [
    sensor({
      key: 'filter',
      name: 'Filter remaining',
      category: C.MAINTENANCE,
      type: T.MAINTENANCE.LIFE_REMAINING,
      unit: U.PERCENT,
      min: 0,
      max: 100,
      read: (appliance) => appliance.readings.remainingFilter,
    }),
    sensor({
      key: 'co2',
      name: 'CO2 remaining',
      category: C.MAINTENANCE,
      type: T.MAINTENANCE.LIFE_REMAINING,
      unit: U.PERCENT,
      min: 0,
      max: 100,
      read: (appliance) => appliance.readings.remainingCo2,
    }),
  ],
};
