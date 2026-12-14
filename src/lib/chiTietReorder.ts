/** Đổi thứ tự các dòng active (không deleted) theo tempId kéo thả. */
export function reorderChiTietByTempId<T extends { tempId: string; deleted?: boolean }>(
  rows: T[],
  fromTempId: string,
  toTempId: string,
): T[] {
  if (!fromTempId || !toTempId || fromTempId === toTempId) return rows;
  const active = rows.filter((r) => !r.deleted);
  const from = active.findIndex((r) => r.tempId === fromTempId);
  const to = active.findIndex((r) => r.tempId === toTempId);
  if (from < 0 || to < 0 || from === to) return rows;

  const reordered = [...active];
  const [item] = reordered.splice(from, 1);
  reordered.splice(to, 0, item);

  let i = 0;
  return rows.map((r) => (r.deleted ? r : reordered[i++]));
}
