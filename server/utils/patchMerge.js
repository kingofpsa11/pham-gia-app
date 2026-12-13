export function mergeOmittedFields(body, existing, fields) {
  const merged = { ...(body || {}) };
  for (const field of fields) {
    if (merged[field] === undefined) {
      merged[field] = existing?.[field];
    }
  }
  return merged;
}

export function preserveExistingTimeForSameDate(dateInput, existingDateTime) {
  const input = String(dateInput || '').trim();
  const existing = String(existingDateTime || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(input) && existing.startsWith(`${input} `)) {
    return existing;
  }
  return null;
}
