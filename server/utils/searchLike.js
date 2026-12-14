/**
 * Đổi chuỗi tìm UI (`*` / `%` / ％) thành pattern SQL LIKE dạng `%a%b%`.
 * `*` = thay thế một chuỗi ký tự bất kỳ (vd: ống*thép → %ống%thép%).
 * Trả về null nếu rỗng / chỉ wildcard → không thêm điều kiện search.
 */
export function toSqlLikePattern(search) {
  const q = String(search || '').trim();
  if (!q) return null;
  const normalized = q.replace(/[*％]/g, '%');
  const collapsed = normalized.replace(/%+/g, '%').replace(/^%|%$/g, '');
  if (!collapsed) return null;
  return `%${collapsed}%`.replace(/%+/g, '%');
}
