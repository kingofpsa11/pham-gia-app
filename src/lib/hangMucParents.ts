import type { HangMucThuChi } from '../types';

/** Thứ tự các mục lớn trong «Tất cả hạng mục». Mục khác vẫn hiện, xếp sau các mục này. */
export const HANG_MUC_PARENT_GROUPS = [
  { key: 'thu_ct', label: 'Thu công ty' },
  { key: 'thu_cn', label: 'Thu cá nhân' },
  { key: 'thu_oto', label: 'Thu ô tô' },
  { key: 'ck', label: 'Chuyển khoản nội bộ' },
  { key: 'vay', label: 'Vay nợ / tài chính' },
  { key: 'ca_nhan', label: 'Chi phí cá nhân' },
  { key: 'cong_ty', label: 'Chi phí công ty' },
  { key: 'oto', label: 'Chi phí ô tô' },
] as const;

export type HangMucParentKey = (typeof HANG_MUC_PARENT_GROUPS)[number]['key'];

export interface HangMucSelectOption {
  id: number;
  label: string;
  indent: number;
  isParent: boolean;
  disabled?: boolean;
  unselectable?: boolean;
  tone?: 'frequent' | 'all';
}

export function normalizeHangMucName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Khớp mục lớn kể cả khi tên lệch khoảng trắng hoặc dấu. Không dùng để ẩn mục. */
export function canonicalGroupKey(
  hm: { ma_hang_muc?: string | null; ten_hang_muc?: string | null },
): HangMucParentKey | null {
  const ma = String(hm.ma_hang_muc || '').trim().toUpperCase();
  const ten = normalizeHangMucName(hm.ten_hang_muc || '');
  if (ma === 'THU.CT' || ten === 'thu cong ty') return 'thu_ct';
  if (ma === 'THU.CN' || ten === 'thu ca nhan') return 'thu_cn';
  if (ma === 'THU.OTO' || ten === 'thu o to' || ten === 'thu oto') return 'thu_oto';
  if (ma === 'CK' || ten === 'chuyen khoan noi bo') return 'ck';
  if (ma === 'VAINO' || ten === 'vay no' || ten === 'vay no tai chinh') return 'vay';
  if (ma === 'CHI.CN' || ten === 'chi phi ca nhan') return 'ca_nhan';
  if (ma === 'CHI.CT' || ma === 'CHI.CTY' || ten === 'chi phi cong ty') return 'cong_ty';
  if (ma === 'CHI.OTO' || ten === 'chi phi o to' || ten === 'chi phi oto') return 'oto';
  return null;
}

/** 0–n cho các mục lớn đã xếp, số lớn hơn cho mọi mục còn lại. */
export function parentSortRank(hm: HangMucThuChi): number {
  const key = canonicalGroupKey(hm);
  if (!key) return HANG_MUC_PARENT_GROUPS.length;
  const idx = HANG_MUC_PARENT_GROUPS.findIndex((g) => g.key === key);
  return idx === -1 ? HANG_MUC_PARENT_GROUPS.length : idx;
}

export function compareRootHangMuc(a: HangMucThuChi, b: HangMucThuChi): number {
  const rank = parentSortRank(a) - parentSortRank(b);
  if (rank !== 0) return rank;
  const thu = (a.thu_tu ?? 0) - (b.thu_tu ?? 0);
  if (thu !== 0) return thu;
  return a.ten_hang_muc.localeCompare(b.ten_hang_muc, 'vi') || a.id - b.id;
}

export function rootHangMuc(hm: HangMucThuChi, byId: Map<number, HangMucThuChi>): HangMucThuChi {
  let cur = hm;
  const seen = new Set<number>();
  while (cur.parent_id && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = byId.get(cur.parent_id);
    if (!parent) break;
    cur = parent;
  }
  return cur;
}

function compareChildren(a: HangMucThuChi, b: HangMucThuChi): number {
  const thu = (a.thu_tu ?? 0) - (b.thu_tu ?? 0);
  if (thu !== 0) return thu;
  return a.id - b.id;
}

/**
 * Giữ nguyên mọi hạng mục và tên gốc.
 * Chỉ sắp các mục lớn: nhóm đã chọn lên trước, mục lớn khác xếp sau.
 */
export function groupHangMucOptions(list: HangMucThuChi[]): HangMucSelectOption[] {
  const ids = new Set(list.map((h) => h.id));
  const visible = list.map((h) => (
    h.parent_id && !ids.has(h.parent_id) ? { ...h, parent_id: null } : h
  ));
  const byId = new Map(visible.map((h) => [h.id, h]));
  const byParent = new Map<number | 'root', HangMucThuChi[]>();
  const addChild = (key: number | 'root', hm: HangMucThuChi) => {
    const bucket = byParent.get(key);
    if (bucket) bucket.push(hm);
    else byParent.set(key, [hm]);
  };
  for (const hm of visible) {
    const key = hm.parent_id && byId.has(hm.parent_id) ? hm.parent_id : 'root';
    addChild(key, hm);
  }
  for (const [key, children] of byParent) {
    children.sort(key === 'root' ? compareRootHangMuc : compareChildren);
  }

  const parentIds = new Set<number>();
  for (const hm of visible) {
    if (hm.parent_id && byId.has(hm.parent_id)) parentIds.add(hm.parent_id);
  }

  const result: HangMucSelectOption[] = [];
  const emitted = new Set<number>();
  function pushNode(hm: HangMucThuChi, indent: number) {
    if (emitted.has(hm.id)) return;
    emitted.add(hm.id);
    result.push({
      id: hm.id,
      label: hm.ten_hang_muc,
      indent,
      isParent: parentIds.has(hm.id),
      tone: 'all',
    });
    for (const child of byParent.get(hm.id) || []) pushNode(child, indent + 1);
  }
  for (const root of byParent.get('root') || []) pushNode(root, 0);
  return result;
}
