import type { KhachHang } from '../types';

export function emailsFromKhachHang(kh: Pick<KhachHang, 'email' | 'emails'> | null | undefined): string[] {
  const stored = Array.isArray(kh?.emails)
    ? kh.emails.map((email) => String(email || '').trim()).filter(Boolean)
    : [];
  if (stored.length) return stored;
  const primary = String(kh?.email || '').trim();
  return primary ? [primary] : [];
}

export function emailsForForm(kh: Pick<KhachHang, 'email' | 'emails'> | null | undefined): string[] {
  const emails = emailsFromKhachHang(kh);
  return emails.length ? emails : [''];
}

export function cleanedEmails(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const email = String(raw || '').trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(email);
  }
  return result;
}
