// -----------------------------------------------------------------------------
// Device registry: one blueprint per family of GROHE appliances.
//
// A blueprint lists the appliance `types` it covers and its `features`, each
// with a `read(appliance)` giving the value to publish (`null` = unknown, not
// published). The devices are built from what the GROHE account holds: there
// is nothing to declare by hand.
//
// External ids are `ext:<selector>:appliance:<GROHE appliance id>` (+ `:<feature
// key>`): the appliance id never changes, even when the device is renamed or
// moved to another room in the GROHE app. Never change this scheme: Gladys keys
// the devices, their history, scenes and dashboards on it.
// -----------------------------------------------------------------------------

import { sense } from './sense.js';
import { senseGuard, VALVE_FEATURE } from './senseGuard.js';
import { blue } from './blue.js';

export const DEVICE_BLUEPRINTS = [sense, senseGuard, blue];

/** Namespace of the external ids. Never renamed. */
const ID_TYPE = 'appliance';

/** The external ids of one appliance. */
export function idsOf(gladys, applianceId) {
  return gladys.externalIds(ID_TYPE, applianceId);
}

/** The blueprint of an appliance, or undefined for a type not handled. */
export function blueprintOf(appliance) {
  return DEVICE_BLUEPRINTS.find((blueprint) => blueprint.types.includes(appliance?.type));
}

/** The discovery payload of one appliance. */
export function buildDevice(gladys, appliance) {
  const ids = idsOf(gladys, appliance.applianceId);
  const blueprint = blueprintOf(appliance);
  return {
    name: appliance.name,
    external_id: ids.device,
    features: blueprint.features.map(({ key, feature }) => ({
      ...feature,
      external_id: ids.feature(key),
    })),
  };
}

/** The discovery payload of every appliance the service knows. */
export function buildDiscoveredDevices(gladys, appliances) {
  return appliances.filter(blueprintOf).map((appliance) => buildDevice(gladys, appliance));
}

/** The states to publish for one appliance (unknown values left out). */
export function statesOf(gladys, appliance) {
  const blueprint = blueprintOf(appliance);
  if (!blueprint) return [];
  const ids = idsOf(gladys, appliance.applianceId);
  const states = [];
  for (const { key, read } of blueprint.features) {
    const value = read(appliance);
    if (typeof value === 'number' && Number.isFinite(value)) {
      states.push({ device_feature_external_id: ids.feature(key), state: value });
    }
  }
  return states;
}

/** The appliance behind a Gladys device external id, or null. */
export function findAppliance(gladys, appliances, externalId) {
  return (
    appliances.find((appliance) => idsOf(gladys, appliance.applianceId).device === externalId) ??
    null
  );
}

/**
 * Run a command the user gave on a device feature.
 *
 * @param {object} gladys the SDK instance
 * @param {import('../grohe/service.js').GroheService} service
 * @param {object} device the Gladys device
 * @param {object} feature the Gladys feature
 * @param {number} value
 */
export async function setValue(gladys, service, device, feature, value) {
  const appliance = findAppliance(gladys, service.list(), device.external_id);
  if (!appliance) {
    throw new Error(`Unknown GROHE device ${device.external_id}`);
  }
  const ids = idsOf(gladys, appliance.applianceId);
  if (feature.external_id === ids.feature(VALVE_FEATURE)) {
    const open = Number(value) === 1;
    await service.setValve(appliance.applianceId, open);
    await gladys.publishState(feature.external_id, open ? 1 : 0);
    return;
  }
  throw new Error(`The feature ${feature.external_id} cannot be controlled`);
}
