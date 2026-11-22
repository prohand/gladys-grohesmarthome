// -----------------------------------------------------------------------------
// GROHE appliances: what the dashboard of the cloud says, in a flat shape.
//
// The dashboard is a tree (locations > rooms > appliances). Every appliance
// carries its `type` (a number), the latest measurement (`data_latest`) and a
// `status` list (battery, connection, Wi-Fi). The field names below are those
// the GROHE app receives; every reader is tolerant, because GROHE changes them
// without notice: a missing value is `null`, never a crash.
// -----------------------------------------------------------------------------

/** The appliance types of the GROHE cloud. */
export const APPLIANCE_TYPES = {
  SENSE: 101,
  SENSE_GUARD: 103,
  BLUE_HOME: 104,
  BLUE_PROFESSIONAL: 105,
};

/** The appliance types this integration knows how to show. */
export const SUPPORTED_TYPES = Object.values(APPLIANCE_TYPES);

/** The product name of each type, for a device the user left unnamed. */
export const TYPE_NAMES = {
  [APPLIANCE_TYPES.SENSE]: 'GROHE Sense',
  [APPLIANCE_TYPES.SENSE_GUARD]: 'GROHE Sense Guard',
  [APPLIANCE_TYPES.BLUE_HOME]: 'GROHE Blue Home',
  [APPLIANCE_TYPES.BLUE_PROFESSIONAL]: 'GROHE Blue Professional',
};

/** Whether an appliance is a GROHE Blue (home or professional). */
export function isBlue(appliance) {
  return (
    appliance?.type === APPLIANCE_TYPES.BLUE_HOME ||
    appliance?.type === APPLIANCE_TYPES.BLUE_PROFESSIONAL
  );
}

/**
 * Every appliance of the dashboard, flat.
 *
 * @param {object} dashboard body of GET /dashboard
 * @returns {Array<object>} `{ applianceId, type, name, locationId, roomId, roomName, raw }`
 */
export function flattenDashboard(dashboard) {
  const appliances = [];
  for (const location of asArray(dashboard?.locations)) {
    for (const room of asArray(location?.rooms)) {
      for (const raw of asArray(room?.appliances)) {
        const applianceId = raw?.appliance_id ?? raw?.id;
        if (applianceId === undefined || applianceId === null || applianceId === '') continue;
        const type = Number(raw.type);
        appliances.push({
          applianceId: String(applianceId),
          type,
          name: String(raw.name ?? '').trim() || TYPE_NAMES[type] || `GROHE ${applianceId}`,
          locationId: location.id,
          locationName: String(location.name ?? ''),
          roomId: room.id,
          roomName: String(room.name ?? ''),
          raw,
        });
      }
    }
  }
  return appliances;
}

/**
 * The latest measurement of an appliance: the object of `data_latest`, or the
 * last element when the cloud sends a list.
 */
export function latestMeasurement(raw) {
  const measurement = raw?.data_latest?.measurement ?? raw?.measurement;
  if (Array.isArray(measurement)) return measurement[measurement.length - 1] ?? {};
  return measurement && typeof measurement === 'object' ? measurement : {};
}

/** A value of the `status` list (`battery`, `connection`, `wifi_quality`). */
export function statusValue(raw, key) {
  const entry = asArray(raw?.status).find((item) => item?.type === key);
  return toNumber(entry?.value);
}

/**
 * What an appliance measures, in the units Gladys shows.
 *
 * @param {object} appliance a flat appliance (see `flattenDashboard`)
 * @returns {object} every reading, `null` when the cloud did not give it
 */
export function readingsOf(appliance) {
  const raw = appliance?.raw ?? {};
  const measurement = latestMeasurement(raw);
  const latest = raw.data_latest ?? {};
  const connection = statusValue(raw, 'connection');
  const flowrate = toNumber(measurement.flowrate);
  return {
    temperature: toNumber(measurement.temperature),
    humidity: toNumber(measurement.humidity),
    battery: statusValue(raw, 'battery') ?? toNumber(measurement.battery),
    // Litres per second in the cloud, cubic metres per hour in Gladys.
    flow: flowrate === null ? null : round(flowrate * 3.6, 3),
    pressure: toNumber(measurement.pressure),
    waterTemperature: toNumber(measurement.temperature_guard),
    dailyConsumption: toNumber(latest.daily_consumption ?? measurement.daily_consumption),
    remainingFilter: toNumber(measurement.remaining_filter ?? latest.remaining_filter),
    remainingCo2: toNumber(measurement.remaining_co2 ?? latest.remaining_co2),
    online: connection === null ? null : connection > 0,
    wifiQuality: statusValue(raw, 'wifi_quality'),
    measuredAt: measurement.timestamp ?? null,
  };
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
