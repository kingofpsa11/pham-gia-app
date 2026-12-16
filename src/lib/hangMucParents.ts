import type { HangMucThuChi } from '../types';

/** Năm nhóm cha hiện trên danh sách «Tất cả hạng mục», đúng thứ tự người dùng yêu cầu. */
export const HANG_MUC_PARENT_GROUPS = [
  { key: 'ca_nhan', label: 'Chi phí cá nhân' },
  { key: 'cong_ty', label: 'Chi phí công ty' },
  { key: 'oto', label: 'Chi phí ô tô' },
  { key: 'ck', label: 'Chuyển khoản nội bộ' },
  { key: 'vay', label: 'Vay nợ / tài chính' },
] as const;

export type HangMucParentKey = (typeof HANG_MUC_PARENT_GROUPS)[number]['key'];

const GROUP_LABEL: Record<HangMucParentKey, string> = {
  ca_nhan: 'Chi phí cá nhân',
  cong_ty: 'Chi phí công ty',
  oto: 'Chi phí ô tô',
  ck: 'Chuyển khoản nội bộ',
  vay: 'Vay nợ / tài chính',
};

export interface HangMucSelectOption {
  id: number;
  label: string;
  indent: number;
  isParent: boolean;
  disabled?: boolean;
  /** Nhóm cha không có bản ghi thật — hiện tên nhưng không chọn được. */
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

/** Khớp tên/mã nhóm cha kể cả khi lệch khoảng trắng hoặc dấu. */
export function canonicalGroupKey(
  hm: { ma_hang_muc?: string | null; ten_hang_muc?: string | null },
): HangMucParentKey | null {
  const ma = String(hm.ma_hang_muc || '').trim().toUpperCase();
  const ten = normalizeHangMucName(hm.ten_hang_muc || '');
  if (ma === 'CHI.CN' || ten === 'chi phi ca nhan') return 'ca_nhan';
  if (ma === 'CHI.CT' || ma === 'CHI.CTY' || ten === 'chi phi cong ty') return 'cong_ty';
  if (ma === 'CHI.OTO' || ten === 'chi phi o to' || ten === 'chi phi oto') return 'oto';
  if (ma === 'CK' || ten === 'chuyen khoan noi bo') return 'ck';
  if (ma === 'VAINO' || ten === 'vay no' || ten === 'vay no tai chinh') return 'vay';
  return null;
}

/** Nhóm cha khác (Thu công ty, Thu cá nhân, điều chỉnh…) được xếp vào một trong năm nhóm. */
export function bucketForRoot(hm: HangMucThuChi): HangMucParentKey {
  const direct = canonicalGroupKey(hm);
  if (direct) return direct;
  const ma = String(hm.ma_hang_muc || '').trim().toUpperCase();
  const ten = normalizeHangMucName(hm.ten_hang_muc || '');
  const pv = String(hm.pham_vi || '').trim();
  const loai = hm.loai_giao_dich;
  if (loai === 'chuyen_khoan_noi_bo' || ma === 'CK' || ma.startsWith('CK.')) return 'ck';
  if (pv === 'oto' || ma.startsWith('CHI.OTO') || ten.includes('o to') || ten.split(' ').includes('oto')) return 'oto';
  if (pv === 'vay_no' || ma.startsWith('VAINO') || ma.startsWith('VAY') || ten.includes('vay')) return 'vay';
  if (pv === 'ca_nhan' || ma.startsWith('CHI.CN') || ma.startsWith('THU.CN') || ten.includes('ca nhan')) return 'ca_nhan';
  if (
    pv === 'cong_ty'
    || ma.startsWith('CHI.CT')
    || ma.startsWith('THU.CT')
    || ma === 'THU'
    || ten.includes('cong ty')
  ) return 'cong_ty';
  if (loai === 'dieu_chinh_so_du') {
    if (pv === 'ca_nhan') return 'ca_nhan';
    if (pv === 'oto') return 'oto';
    if (pv === 'vay_no') return 'vay';
  }
  return 'cong_ty';
}

export function parentGroupOrder(label: string): number {
  const idx = HANG_MUC_PARENT_GROUPS.findIndex((g) => g.label === label);
  return idx === -1 ? HANG_MUC_PARENT_GROUPS.length : idx;
}

/** Tên nhóm cha dùng khi gom «Hay dùng», theo nhánh thật của hạng mục. */
export function displayParentLabel(hm: HangMucThuChi, byId: Map<number, HangMucThuChi>): string {
  let cur: HangMucThuChi | undefined = hm;
  const seen = new Set<number>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const key = canonicalGroupKey(cur);
    if (key) return GROUP_LABEL[key];
    if (!cur.parent_id) break;
    cur = byId.get(cur.parent_id);
  }
  return GROUP_LABEL[bucketForRoot(cur ?? hm)];
}

function pickPrimary(matches: HangMucThuChi[], label: string): HangMucThuChi {
  const exact = normalizeHangMucName(label);
  return [...matches].sort((a, b) => {
    const aExact = normalizeHangMucName(a.ten_hang_muc) === exact ? 0 : 1;
    const bExact = normalizeHangMucName(b.ten_hang_muc) === exact ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    const aRoot = a.parent_id ? 1 : 0;
    const bRoot = b.parent_id ? 1 : 0;
    if (aRoot !== bRoot) return aRoot - bRoot;
    return (a.thu_tu ?? 0) - (b.thu_tu ?? 0) || a.id - b.id;
  })[0];
}

/**
 * Dựng danh sách chọn: cấp trên cùng chỉ còn năm nhóm cha.
 * Hạng mục con giữ nguyên. Nhóm cha khác được lồng vào đúng nhóm.
 * Không đổi id, nên giao dịch cũ vẫn trỏ đúng hạng mục.
 */
export function groupHangMucOptions(
  list: HangMucThuChi[],
  opts?: { showEmptyGroups?: boolean },
): HangMucSelectOption[] {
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
  for (const children of byParent.values()) {
    children.sort((a, b) => (a.thu_tu ?? 0) - (b.thu_tu ?? 0) || a.id - b.id);
  }

  const primaries = new Map<HangMucParentKey, HangMucThuChi>();
  for (const group of HANG_MUC_PARENT_GROUPS) {
    const matches = visible.filter((hm) => canonicalGroupKey(hm) === group.key);
    if (matches.length) primaries.set(group.key, pickPrimary(matches, group.label));
  }
  const primaryIds = new Set([...primaries.values()].map((h) => h.id));

  function isUnder(hm: HangMucThuChi, ancestorId: number): boolean {
    let cur: HangMucThuChi | undefined = hm;
    const seen = new Set<number>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.id === ancestorId) return true;
      if (!cur.parent_id) return false;
      cur = byId.get(cur.parent_id);
    }
    return false;
  }

  const result: HangMucSelectOption[] = [];
  const emitted = new Set<number>();

  function pushNode(hm: HangMucThuChi, indent: number) {
    if (emitted.has(hm.id) || primaryIds.has(hm.id)) return;
    emitted.add(hm.id);
    const kids = (byParent.get(hm.id) || []).filter((child) => !primaryIds.has(child.id));
    result.push({
      id: hm.id,
      label: hm.ten_hang_muc,
      indent,
      isParent: kids.length > 0,
      tone: 'all',
    });
    for (const child of byParent.get(hm.id) || []) {
      if (primaryIds.has(child.id)) continue;
      pushNode(child, indent + 1);
    }
  }

  HANG_MUC_PARENT_GROUPS.forEach((group, index) => {
    const primary = primaries.get(group.key);
    const extras = (byParent.get('root') || []).filter((hm) => {
      if (primaryIds.has(hm.id)) return false;
      if (emitted.has(hm.id)) return false;
      for (const other of primaries.values()) {
        if (isUnder(hm, other.id)) return false;
      }
      return bucketForRoot(hm) === group.key;
    });
    if (!primary && extras.length === 0 && !opts?.showEmptyGroups) return;

    if (primary) {
      emitted.add(primary.id);
      result.push({
        id: primary.id,
        label: group.label,
        indent: 0,
        isParent: true,
        tone: 'all',
      });
      for (const child of byParent.get(primary.id) || []) {
        if (primaryIds.has(child.id)) continue;
        pushNode(child, 1);
      }
    } else {
      result.push({
        id: -1000 - index,
        label: group.label,
        indent: 0,
        isParent: true,
        unselectable: true,
        tone: 'all',
      });
    }
    for (const extra of extras) pushNode(extra, 1);
  });

  return result;
}
