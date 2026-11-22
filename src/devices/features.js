// -----------------------------------------------------------------------------
// Feature helpers shared by the device files.
//
// Every feature carries `name`, `min`, `max`, `read_only` and `has_feedback`:
// Gladys stores them NOT NULL, and a missing one fails the creation of the
// device when the user clicks "Add" (HTTP 422). These helpers make sure none
// is forgotten.
// -----------------------------------------------------------------------------

/**
 * A read-only measurement.
 *
 * @param {object} spec `{ key, name, category, type, unit?, min, max, read }`
 */
export function sensor({ key, name, category, type, unit, min, max, read }) {
  return {
    key,
    read,
    feature: {
      name,
      category,
      type,
      ...(unit ? { unit } : {}),
      min,
      max,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    },
  };
}

/**
 * A command the user can give, whose state the cloud confirms at the next read.
 *
 * @param {object} spec `{ key, name, category, type, read }`
 */
export function binaryCommand({ key, name, category, type, read }) {
  return {
    key,
    read,
    feature: {
      name,
      category,
      type,
      min: 0,
      max: 1,
      read_only: false,
      has_feedback: true,
      keep_history: true,
    },
  };
}

/** A boolean as Gladys stores it, or null when unknown. */
export function binary(value) {
  return typeof value === 'boolean' ? (value ? 1 : 0) : null;
}
