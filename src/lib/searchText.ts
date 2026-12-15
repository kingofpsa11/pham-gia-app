/** Bỏ dấu tiếng Việt để tìm không phân biệt dấu. */
export function foldSearchText(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

/**
 * Tìm theo ký tự: `*` hoặc `%` (kể cả ％ fullwidth) = thay thế một chuỗi ký tự bất kỳ.
 * Ví dụ: `ống*thép` khớp "ống nước thép". Không phân biệt dấu.
 */
export function textMatchesQuery(haystack: string, query: string): boolean {
  const q = foldSearchText(query).trim();
  if (!q) return true;
  const text = foldSearchText(haystack);
  if (!/[*％%]/.test(q)) return text.includes(q);

  const parts = q.split(/[*％%]+/).filter((p) => p.length > 0);
  if (parts.length === 0) return true;

  const escaped = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  try {
    return new RegExp(escaped.join('.*')).test(text);
  } catch {
    return text.includes(q.replace(/[*％%]/g, ''));
  }
}

/**
 * Đổi chuỗi tìm UI (`*` / `%`) thành pattern SQL LIKE dạng `%a%b%`.
 * Trả về null nếu rỗng / chỉ wildcard.
 */
export function toSqlLikePattern(search: string): string | null {
  const q = String(search || '').trim();
  if (!q) return null;
  const normalized = q.replace(/[*％]/g, '%');
  const collapsed = normalized.replace(/%+/g, '%').replace(/^%|%$/g, '');
  if (!collapsed) return null;
  return `%${collapsed}%`.replace(/%+/g, '%');
}
