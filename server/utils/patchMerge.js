export function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

export function mergeOmittedFields(patch, existing, fields) {
  const merged = { ...(patch || {}) };
  for (const field of fields) {
    if (!hasOwn(merged, field)) {
      merged[field] = existing?.[field];
    }
  }
  return merged;
}

export function applyExistingTimeToDateOnly(rawDate, existingDateTime) {
  const raw = String(rawDate || '').trim();
  const existing = String(existingDateTime || '').trim();
  const time = existing.match(/[ T](\d{2}:\d{2}:\d{2})/)?.[1];
  if (!raw || !time) return rawDate;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(raw)) {
    return `${raw} ${time}`;
  }
  return rawDate;
}

