import { useState, useEffect, useCallback, useRef, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  dongTienMoiApi, taiKhoanTienApi, hangMucThuChiApi,
  khachHangApi, nhaCungCapApi, hopDongApi, hopDongMuaApi,
} from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import {
  formatVND,
  formatDateTime,
  toInputDateValue,
  getTodayInputValue,
  sanitizeInputDateValue,
  parseExcelNum,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import NumInput from '../../components/ui/NumInput';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import NhaCungCapFilterField from '../../components/shared/NhaCungCapFilterField';
import {
  findCkCounterpartForImport,
  parseMoTaCounterpart,
  resolveCkChieu,
  resolveCkCounterpartName,
} from '../../lib/dongTienCk';
import { isTpBankAccount, validateTpBankRequiredFields } from '../../lib/dongTienBankRules';
import { downloadDongTienExcel } from '../../lib/dongTienExcel';
import { textMatchesQuery } from '../../lib/searchText';
import {
  Plus, Pencil, Trash2, Banknote, Search,
  ArrowUpRight, ArrowDownRight, ArrowLeftRight, ArrowUpDown, ArrowUp, ArrowDown, Settings2,
  ChevronDown, X, RefreshCw, FileSpreadsheet, Save, Download,
} from 'lucide-react';
import type {
  TaiKhoanTien, HangMucThuChi, DongTienMoi,
  KhachHang, NhaCungCap, HopDong, HopDongMua, LoaiGiaoDich, PhamViTaiKhoan,
} from '../../types';

const PAGE_SIZE = 20;

// ─── Label helpers ───────────────────────────────────────────────────────────

const LOAI_GD_LABEL: Record<LoaiGiaoDich, string> = {
  thu: 'Thu',
  chi: 'Chi',
  chuyen_khoan_noi_bo: 'Chuyển khoản nội bộ',
  dieu_chinh_so_du: 'Điều chỉnh số dư',
};

const LOAI_GD_COLOR: Record<LoaiGiaoDich, string> = {
  thu: 'bg-green-100 text-green-700',
  chi: 'bg-red-100 text-red-700',
  chuyen_khoan_noi_bo: 'bg-blue-100 text-blue-700',
  dieu_chinh_so_du: 'bg-amber-100 text-amber-700',
};

// ─── Build grouped hang muc options for <select> ─────────────────────────────
interface HangMucSelectOption {
  id: number;
  label: string;
  indent: number;
  isParent: boolean;
  disabled?: boolean;
  tone?: 'frequent' | 'all';
}

const HANG_MUC_GHIM_KEY = 'dong-tien-hang-muc-ghim';

function loadPinnedHangMuc(): number[] {
  try {
    const raw = localStorage.getItem(HANG_MUC_GHIM_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.map((id) => Number(id)).filter((id) => id > 0);
  } catch {
    return [];
  }
}

interface BuildHangMucOpts {
  loaiGd?: LoaiGiaoDich;
  taiKhoanPhamVi?: PhamViTaiKhoan;
  useCount?: Record<number, number>;
  pinnedIds?: number[];
}

function allowedHangMucPhamVi(tkPhamVi?: PhamViTaiKhoan): Set<string> | null {
  if (!tkPhamVi) return null;
  if (tkPhamVi === 'cong_ty') {
    return new Set(['cong_ty', 'khac', 'vay_no', 'dung_chung']);
  }
  /** TK cá nhân / dùng chung: vẫn hiện Chi phí công ty (chi từ TK cá nhân cho công ty). */
  return new Set(['ca_nhan', 'oto', 'vay_no', 'khac', 'dung_chung', 'cong_ty']);
}

/** Một số hạng mục CK trong DB có pham_vi rỗng — coi là dùng chung. */
function hangMucPhamViForFilter(hm: HangMucThuChi): string {
  const pv = String(hm.pham_vi ?? '').trim();
  return pv || 'dung_chung';
}

/** Khi đã hiện nhóm CK thì bổ sung các con CK còn thiếu nhưng vẫn phù hợp phạm vi TK. */
function ensureCkSubtreeComplete(
  filtered: HangMucThuChi[],
  candidates: HangMucThuChi[],
  fullList: HangMucThuChi[],
  tkPhamVi?: PhamViTaiKhoan,
): HangMucThuChi[] {
  const allowed = allowedHangMucPhamVi(tkPhamVi);
  if (!allowed) return filtered;
  const ckRoot = fullList.find((h) => h.ma_hang_muc === 'CK');
  if (!ckRoot) return filtered;
  const filteredIds = new Set(filtered.map((h) => h.id));
  const ckItems = candidates.filter((h) => h.id === ckRoot.id || h.parent_id === ckRoot.id);
  if (!ckItems.some((h) => filteredIds.has(h.id))) return filtered;
  const extras = ckItems.filter(
    (h) => !filteredIds.has(h.id) && allowed.has(hangMucPhamViForFilter(h)),
  );
  return extras.length ? [...filtered, ...extras] : filtered;
}

function filterHangMucByLoaiGd(list: HangMucThuChi[], loaiGd: LoaiGiaoDich): HangMucThuChi[] {
  return list.filter((hm) => {
    if (hm.trang_thai === 'an') return false;
    if (loaiGd === 'chuyen_khoan_noi_bo') return hm.loai_giao_dich === 'chuyen_khoan_noi_bo' || hm.loai_giao_dich === 'tat_ca';
    if (loaiGd === 'dieu_chinh_so_du') return hm.loai_giao_dich === 'dieu_chinh_so_du' || hm.loai_giao_dich === 'tat_ca';
    if (loaiGd === 'thu' || loaiGd === 'chi') {
      return hm.loai_giao_dich === loaiGd
        || hm.loai_giao_dich === 'tat_ca'
        || hm.loai_giao_dich === 'chuyen_khoan_noi_bo';
    }
    return hm.loai_giao_dich === loaiGd || hm.loai_giao_dich === 'tat_ca';
  });
}

function filterHangMucByTaiKhoan(
  candidates: HangMucThuChi[],
  fullList: HangMucThuChi[],
  tkPhamVi?: PhamViTaiKhoan,
): HangMucThuChi[] {
  const allowed = allowedHangMucPhamVi(tkPhamVi);
  if (!allowed) return candidates;

  const candidateIds = new Set(candidates.map(h => h.id));
  const allowedIds = new Set<number>();
  for (const hm of candidates) {
    if (allowed.has(hangMucPhamViForFilter(hm))) allowedIds.add(hm.id);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...allowedIds]) {
      const hm = fullList.find(h => h.id === id);
      if (hm?.parent_id != null && candidateIds.has(hm.parent_id) && !allowedIds.has(hm.parent_id)) {
        allowedIds.add(hm.parent_id);
        changed = true;
      }
    }
  }
  return candidates.filter(hm => allowedIds.has(hm.id));
}

function ensureSelectedHangMuc(
  filtered: HangMucThuChi[],
  selectedId: string,
  fullList: HangMucThuChi[],
): HangMucThuChi[] {
  if (!selectedId || filtered.some(h => String(h.id) === selectedId)) return filtered;
  const selected = fullList.find(h => String(h.id) === selectedId);
  return selected ? [...filtered, selected] : filtered;
}

function filterHangMucForContext(
  fullList: HangMucThuChi[],
  loaiGd: LoaiGiaoDich,
  taiKhoanPhamVi?: PhamViTaiKhoan,
  selectedId?: string,
): HangMucThuChi[] {
  if (!taiKhoanPhamVi) {
    return ensureSelectedHangMuc([], selectedId || '', fullList);
  }
  const byLoai = filterHangMucByLoaiGd(fullList, loaiGd);
  return ensureSelectedHangMuc(byLoai, selectedId || '', fullList);
}

function isCaNhanChiRoot(hm: HangMucThuChi): boolean {
  if (hm.ma_hang_muc === 'CHI.CN') return true;
  const ten = (hm.ten_hang_muc || '').toLowerCase();
  return !hm.parent_id
    && hm.pham_vi === 'ca_nhan'
    && hm.loai_giao_dich === 'chi'
    && ten.includes('chi phí cá nhân');
}

function sortHangMucRoots(roots: HangMucThuChi[], opts?: BuildHangMucOpts): HangMucThuChi[] {
  const nonCompany = opts?.taiKhoanPhamVi && opts.taiKhoanPhamVi !== 'cong_ty';
  if (!nonCompany) {
    return [...roots].sort((a, b) => (a.thu_tu ?? 0) - (b.thu_tu ?? 0));
  }

  const score = (hm: HangMucThuChi): number => {
    const loai = opts?.loaiGd;
    if (loai === 'chi') {
      if (isCaNhanChiRoot(hm)) return 0;
      if (hm.ma_hang_muc === 'CHI.OTO' || hm.pham_vi === 'oto') return 1;
      if (hm.ma_hang_muc === 'CK') return 2;
      if (hm.ma_hang_muc === 'VAINO') return 3;
      return 10;
    }
    if (loai === 'thu') {
      if (hm.ma_hang_muc === 'VAINO') return 0;
      if (hm.ma_hang_muc === 'THU.OTO' || hm.pham_vi === 'oto') return 1;
      if (hm.ma_hang_muc === 'THU.CN' || (hm.pham_vi === 'ca_nhan' && !hm.parent_id && hm.loai_giao_dich === 'thu')) return 2;
      if (hm.ma_hang_muc === 'THU.CT' || hm.ma_hang_muc === 'THU') return 3;
      if (hm.ma_hang_muc === 'CK') return 4;
      return 10;
    }
    if (loai === 'chuyen_khoan_noi_bo' && hm.ma_hang_muc === 'CK') return 0;
    return 10;
  };

  return [...roots].sort((a, b) => {
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return (a.thu_tu ?? 0) - (b.thu_tu ?? 0);
  });
}

function buildHangMucOptions(list: HangMucThuChi[], opts?: BuildHangMucOpts): HangMucSelectOption[] {
  const ids = new Set(list.map((h) => h.id));
  const visible = list.map((h) => (
    h.parent_id && !ids.has(h.parent_id) ? { ...h, parent_id: null } : h
  ));
  const byParent: Record<number | string, HangMucThuChi[]> = {};
  const parentIds = new Set<number>();
  for (const hm of visible) {
    const key = hm.parent_id ?? 'root';
    if (!byParent[key]) byParent[key] = [];
    byParent[key].push(hm);
    if (hm.parent_id) parentIds.add(hm.parent_id);
  }
  for (const children of Object.values(byParent)) {
    children.sort((a, b) => (a.thu_tu ?? 0) - (b.thu_tu ?? 0));
  }

  const result: HangMucSelectOption[] = [];
  function walkChildren(parentId: number, depth: number) {
    for (const hm of byParent[parentId] || []) {
      result.push({
        id: hm.id,
        label: hm.ten_hang_muc,
        indent: depth,
        isParent: parentIds.has(hm.id),
        tone: 'all',
      });
      walkChildren(hm.id, depth + 1);
    }
  }

  const roots = sortHangMucRoots(byParent['root'] || [], opts);

  for (const hm of roots) {
    result.push({
      id: hm.id,
      label: hm.ten_hang_muc,
      indent: 0,
      isParent: parentIds.has(hm.id),
      tone: 'all',
    });
    walkChildren(hm.id, 1);
  }
  return prependFrequentHangMuc(list, result, opts?.useCount, opts?.pinnedIds);
}

function rootHangMuc(hm: HangMucThuChi, byId: Map<number, HangMucThuChi>): HangMucThuChi {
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

function isLeafHangMuc(hm: HangMucThuChi, list: HangMucThuChi[]): boolean {
  return !list.some((other) => other.parent_id === hm.id);
}

/** Mục hay dùng lên đầu, vẫn gom theo hạng mục lớn. Ưu tiên mục nhỏ đã ghim. */
function prependFrequentHangMuc(
  list: HangMucThuChi[],
  tree: HangMucSelectOption[],
  useCount?: Record<number, number>,
  pinnedIds?: number[],
): HangMucSelectOption[] {
  if (!list.length) return tree;
  const byId = new Map(list.map((h) => [h.id, h]));
  const pinned = (pinnedIds || [])
    .map((id) => byId.get(id))
    .filter((hm): hm is HangMucThuChi => !!hm && isLeafHangMuc(hm, list));
  const used = pinned.length > 0
    ? pinned
    : (useCount
      ? list
        .filter((h) => isLeafHangMuc(h, list) && (useCount[h.id] || 0) > 0)
        .sort((a, b) => (useCount[b.id] || 0) - (useCount[a.id] || 0))
        .slice(0, 12)
      : []);
  if (!used.length) return tree;

  const groups = new Map<number, { root: HangMucThuChi; items: HangMucThuChi[] }>();
  for (const hm of used) {
    const root = rootHangMuc(hm, byId);
    let group = groups.get(root.id);
    if (!group) {
      group = { root, items: [] };
      groups.set(root.id, group);
    }
    group.items.push(hm);
  }

  const ordered = [...groups.values()].sort(
    (a, b) => (a.root.thu_tu ?? 0) - (b.root.thu_tu ?? 0) || a.root.ten_hang_muc.localeCompare(b.root.ten_hang_muc, 'vi'),
  );
  for (const group of ordered) {
    group.items.sort((a, b) => (a.thu_tu ?? 0) - (b.thu_tu ?? 0) || a.ten_hang_muc.localeCompare(b.ten_hang_muc, 'vi'));
  }

  const frequent: HangMucSelectOption[] = [
    { id: -1, label: 'Hay dùng', indent: 0, isParent: true, disabled: true, tone: 'frequent' },
  ];
  let sep = -2;
  for (const group of ordered) {
    frequent.push({
      id: sep,
      label: group.root.ten_hang_muc,
      indent: 1,
      isParent: true,
      disabled: true,
      tone: 'frequent',
    });
    sep -= 1;
    for (const hm of group.items) {
      frequent.push({
        id: hm.id,
        label: hm.ten_hang_muc,
        indent: 2,
        isParent: false,
        tone: 'frequent',
      });
    }
  }
  frequent.push({
    id: sep,
    label: 'Tất cả hạng mục',
    indent: 0,
    isParent: true,
    disabled: true,
    tone: 'all',
  });
  return [...frequent, ...tree];
}

function renderHangMucSelectOptions(
  options: HangMucSelectOption[],
  indentMultiplier = 2,
) {
  return options.map((o, idx) => (
    <option
      key={`${idx}-${o.id}`}
      value={o.disabled ? `__sep_${idx}` : o.id}
      disabled={o.disabled}
      className={o.isParent ? 'font-bold' : ''}
      style={{
        fontWeight: o.isParent || o.disabled ? 700 : 400,
        color: o.tone === 'frequent' ? '#92400e' : '#0f766e',
        backgroundColor: o.tone === 'frequent' ? '#fef3c7' : '#ffffff',
      }}
    >
      {'\u00A0'.repeat(o.indent * indentMultiplier)}
      {o.isParent ? '▸ ' : ''}
      {o.label}
    </option>
  ));
}

function HangMucDropdown({
  value,
  onChange,
  options,
  disabled,
  placeholder,
  allowClear = false,
  buttonClassName = 'w-full text-left text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white',
}: {
  value: string;
  onChange: (value: string) => void;
  options: HangMucSelectOption[];
  disabled?: boolean;
  placeholder: string;
  allowClear?: boolean;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  function placeMenu() {
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 8;
    const gap = 6;
    const width = Math.max(rect.width, 320);
    const spaceRight = window.innerWidth - rect.right - margin - gap;
    const spaceLeft = rect.left - margin - gap;
    const openRight = spaceRight >= width || spaceRight >= spaceLeft;
    const left = openRight
      ? Math.min(rect.right + gap, window.innerWidth - width - margin)
      : Math.max(margin, rect.left - width - gap);
    const maxHeight = Math.max(280, window.innerHeight - margin * 2);
    const preferredTop = Math.min(
      Math.max(margin, rect.top),
      window.innerHeight - margin - Math.min(maxHeight, window.innerHeight - margin * 2),
    );
    setBox({
      top: preferredTop,
      left: Math.max(margin, left),
      width,
      maxHeight,
    });
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    function closeOnScroll(e: Event) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || rootRef.current?.contains(target)) return;
      setOpen(false);
    }
    placeMenu();
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', placeMenu);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', placeMenu);
    };
  }, [open]);

  const selected = options.find((o) => !o.disabled && String(o.id) === String(value));

  function toggle() {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    placeMenu();
    setOpen(true);
  }

  return (
    <div ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={toggle}
        className={`${buttonClassName} disabled:bg-gray-100 disabled:text-gray-400 truncate`}
      >
        {selected ? selected.label : placeholder}
      </button>
      {open && box && createPortal(
        <div
          ref={menuRef}
          className="fixed z-[80] overflow-y-auto rounded-lg border border-gray-200 shadow-lg bg-white"
          style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
        >
          {allowClear && (
            <button
              type="button"
              onClick={() => { onChange(''); setOpen(false); }}
              className="block w-full text-left text-sm px-2 py-1.5 bg-white text-gray-500 hover:bg-slate-50"
            >
              {placeholder}
            </button>
          )}
          {options.map((o, idx) => {
            const frequent = o.tone === 'frequent';
            if (o.disabled) {
              return (
                <div
                  key={`${idx}-${o.id}`}
                  className={`px-2 py-1.5 text-[11px] font-bold uppercase tracking-wide ${
                    frequent ? 'bg-amber-200 text-amber-950' : 'bg-slate-200 text-slate-800'
                  }`}
                  style={{ paddingLeft: 8 + o.indent * 10 }}
                >
                  {o.label}
                </div>
              );
            }
            const active = String(o.id) === String(value);
            return (
              <button
                key={`${idx}-${o.id}`}
                type="button"
                onClick={() => {
                  onChange(String(o.id));
                  setOpen(false);
                }}
                className={`block w-full text-left text-sm py-1.5 pr-2 ${
                  frequent
                    ? 'bg-amber-50 text-amber-950 hover:bg-amber-100'
                    : 'bg-white text-gray-800 hover:bg-teal-50'
                } ${active ? 'font-semibold' : ''} ${o.isParent ? 'font-semibold' : ''}`}
                style={{ paddingLeft: 8 + o.indent * 12 }}
              >
                {o.isParent ? '▸ ' : ''}{o.label}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}

function isHangMucChuyenKhoanNoiBo(hangMucId: string, list: HangMucThuChi[]): boolean {
  if (!hangMucId) return false;
  let cur = list.find((h) => String(h.id) === hangMucId);
  while (cur) {
    if (cur.loai_giao_dich === 'chuyen_khoan_noi_bo') return true;
    const ma = cur.ma_hang_muc || '';
    if (ma === 'CK' || ma.startsWith('CK.')) return true;
    if (!cur.parent_id) break;
    cur = list.find((h) => h.id === cur!.parent_id);
  }
  return false;
}

function resolveImportLoaiGd(row: ExcelRow, list: HangMucThuChi[]): LoaiGiaoDich {
  if (isHangMucChuyenKhoanNoiBo(row.hang_muc_thu_chi_id, list)) {
    return 'chuyen_khoan_noi_bo';
  }
  return row.ghi_co > 0 ? 'thu' : 'chi';
}

function isHangMucHopDongCongTrinh(hm: HangMucThuChi, list: HangMucThuChi[]): boolean {
  let cur: HangMucThuChi | undefined = hm;
  while (cur) {
    if (cur.tinh_chat === 'chi_phi_cong_trinh') return true;
    const ma = cur.ma_hang_muc || '';
    if (ma === 'CHI.CT.HD' || ma.startsWith('CHI.CT.HD.')) return true;
    const ten = (cur.ten_hang_muc || '').toLowerCase();
    if (ten.includes('chi phí hợp đồng') && ten.includes('công trình')) return true;
    if (!cur.parent_id) break;
    cur = list.find((h) => h.id === cur!.parent_id);
  }
  return false;
}

/** Gắn KH / NCC / Hợp đồng khi chọn Chi phí hợp đồng / công trình (hoặc hạng mục thu có liên kết HĐ). */
function showDoiTuongTagFields(hangMucId: string, list: HangMucThuChi[]): boolean {
  if (!hangMucId) return false;
  const hm = list.find((h) => String(h.id) === hangMucId);
  if (!hm) return false;
  if (isHangMucHopDongCongTrinh(hm, list)) return true;
  return !!hm.ap_dung_cho_hop_dong;
}

function hangMucOptionsForImportRow(
  row: ExcelRow,
  list: HangMucThuChi[],
  taiKhoanPhamVi?: PhamViTaiKhoan,
  useCount?: Record<number, number>,
  pinnedIds?: number[],
): HangMucSelectOption[] {
  if (!taiKhoanPhamVi) return [];
  const loaiGd: LoaiGiaoDich = row.ghi_co > 0 ? 'thu' : 'chi';
  const filtered = filterHangMucForContext(list, loaiGd, taiKhoanPhamVi, row.hang_muc_thu_chi_id);
  return buildHangMucOptions(filtered, { loaiGd, taiKhoanPhamVi, useCount, pinnedIds });
}

function isImportRowReady(row: ExcelRow): boolean {
  return row.valid && !!row.hang_muc_thu_chi_id;
}

function clearInvalidImportHangMuc(
  rows: ExcelRow[],
  list: HangMucThuChi[],
  tkPhamVi?: PhamViTaiKhoan,
): ExcelRow[] {
  if (!tkPhamVi) {
    return rows.map((row) => ({
      ...row,
      hang_muc_thu_chi_id: '',
      khach_hang_id: '',
      don_vi_san_xuat: '',
      nha_cung_cap_id: '',
      hop_dong_id: '',
    }));
  }
  return rows.map((row) => {
    const loaiGd: LoaiGiaoDich = row.ghi_co > 0 ? 'thu' : 'chi';
    const stillValid = !row.hang_muc_thu_chi_id || filterHangMucForContext(
      list, loaiGd, tkPhamVi, row.hang_muc_thu_chi_id,
    ).some((h) => String(h.id) === row.hang_muc_thu_chi_id);
    if (stillValid) return row;
    return {
      ...row,
      hang_muc_thu_chi_id: '',
      khach_hang_id: '',
      don_vi_san_xuat: '',
      nha_cung_cap_id: '',
      hop_dong_id: '',
    };
  });
}

// ─── Excel import types ───────────────────────────────────────────────────────
interface ExcelRow {
  stt: number;
  ngay_gd: string;
  ngay_gt: string;
  ngay_iso: string;
  dien_giai: string;
  ghi_no: number;  // debit from bank = chi
  ghi_co: number;  // credit from bank = thu
  so_du: number;
  /** Cột số dư Excel có giá trị (kể cả 0) — dùng bắt buộc với TK TP */
  has_so_du: boolean;
  tk_doi_ung: string;
  chu_tk: string;
  ma_giao_dich_ngan_hang: string;
  valid: boolean;
  error?: string;
  khach_hang_id: string;
  don_vi_san_xuat: string;
  nha_cung_cap_id: string;
  hop_dong_id: string;
  hang_muc_thu_chi_id: string;
  ghi_chu: string;
}

/** Siết valid/error khi nhập Excel vào TK TP (bắt buộc mã GD + số dư). */
function applyTpImportRules(rows: ExcelRow[], tk?: TaiKhoanTien | null): ExcelRow[] {
  if (!isTpBankAccount(tk)) return rows;
  return rows.map((r) => {
    if (!r.ngay_iso) return { ...r, valid: false, error: r.error || 'Ngày không hợp lệ' };
    if (!r.dien_giai) return { ...r, valid: false, error: r.error || 'Thiếu diễn giải' };
    if (r.ghi_no === 0 && r.ghi_co === 0) {
      return { ...r, valid: false, error: r.error || 'Không có số tiền' };
    }
    if (!String(r.ma_giao_dich_ngan_hang || '').trim()) {
      return { ...r, valid: false, error: 'Thiếu mã giao dịch (bắt buộc với TK TP)' };
    }
    if (!r.has_so_du) {
      return { ...r, valid: false, error: 'Thiếu số dư (bắt buộc với TK TP)' };
    }
    return { ...r, valid: true, error: undefined };
  });
}

interface ImportDuplicateInfo {
  stt: number;
  ma_giao_dich_ngan_hang: string;
  ngay_gd: string;
  dien_giai: string;
  so_tien: number;
  reason: 'he_thong' | 'trong_lo';
}

function importRowSoTien(row: ExcelRow): number {
  return row.ghi_co > 0 ? row.ghi_co : row.ghi_no;
}

function normalizeMaGiaoDichNganHang(s: string): string {
  return String(s || '').trim().toUpperCase();
}

function normalizeImportText(s: string): string {
  return String(s || '').trim().replace(/\s+/g, ' ');
}

function normalizeImportMoney(n: number | string | null | undefined): string {
  return String(Math.round(Number(n) || 0));
}

/** Khóa trùng: tất cả cột sao kê Excel phải giống hệt nhau. */
function saoKeImportDupKey(parts: {
  ngay_gd: string;
  ngay_gt: string;
  dien_giai: string;
  ghi_no: number;
  ghi_co: number;
  so_du: number;
  tk_doi_ung: string;
  chu_tk: string;
  ma_giao_dich_ngan_hang: string;
}): string {
  return [
    normalizeImportText(parts.ngay_gd),
    normalizeImportText(parts.ngay_gt),
    normalizeImportText(parts.dien_giai),
    normalizeImportMoney(parts.ghi_no),
    normalizeImportMoney(parts.ghi_co),
    normalizeImportMoney(parts.so_du),
    normalizeImportText(parts.tk_doi_ung),
    normalizeImportText(parts.chu_tk),
    normalizeMaGiaoDichNganHang(parts.ma_giao_dich_ngan_hang),
  ].join('|');
}

function bankGhiNoCoFromRecord(d: DongTienMoi): { ghi_no: number; ghi_co: number } {
  const tien = Number(d.so_tien) || 0;
  if (d.loai_giao_dich === 'thu') return { ghi_no: 0, ghi_co: tien };
  if (d.loai_giao_dich === 'chi') return { ghi_no: tien, ghi_co: 0 };
  if (d.loai_giao_dich === 'chuyen_khoan_noi_bo') {
    if (d.chieu_tien === 'thu') return { ghi_no: 0, ghi_co: tien };
    if (d.chieu_tien === 'chi') return { ghi_no: tien, ghi_co: 0 };
  }
  return { ghi_no: 0, ghi_co: 0 };
}

function importRowDupKey(row: ExcelRow): string {
  return saoKeImportDupKey(row);
}

function existingRecordDupKey(d: DongTienMoi): string {
  const { ghi_no, ghi_co } = bankGhiNoCoFromRecord(d);
  return saoKeImportDupKey({
    ngay_gd: d.ngay_giao_dich || '',
    ngay_gt: d.ngay_hach_toan || '',
    dien_giai: d.mo_ta_giao_dich || '',
    ghi_no,
    ghi_co,
    so_du: Number(d.so_du_sau_giao_dich) || 0,
    tk_doi_ung: d.so_tai_khoan_doi_ung || '',
    chu_tk: d.ten_tai_khoan_doi_ung || '',
    ma_giao_dich_ngan_hang: d.ma_giao_dich_ngan_hang || '',
  });
}

function findImportDuplicates(
  validRows: ExcelRow[],
  existingKeys: Set<string>,
): ImportDuplicateInfo[] {
  const dupes: ImportDuplicateInfo[] = [];
  const batchKeys = new Set<string>();

  for (const row of validRows) {
    const key = importRowDupKey(row);
    const soTien = importRowSoTien(row);
    if (existingKeys.has(key)) {
      dupes.push({
        stt: row.stt,
        ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang,
        ngay_gd: row.ngay_gd, dien_giai: row.dien_giai,
        so_tien: soTien, reason: 'he_thong',
      });
    } else if (batchKeys.has(key)) {
      dupes.push({
        stt: row.stt,
        ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang,
        ngay_gd: row.ngay_gd, dien_giai: row.dien_giai,
        so_tien: soTien, reason: 'trong_lo',
      });
    } else {
      batchKeys.add(key);
    }
  }
  return dupes;
}

function parseExcelDate(s: string): string {
  if (!s || !s.trim()) return '';
  const trimmed = s.trim();
  const dmySlash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmySlash) {
    const [, d, m, y] = dmySlash;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dmyDash = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (dmyDash) {
    const [, d, m, y] = dmyDash;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  return '';
}

function isoToDmySlash(iso: string, time?: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return '';
  const base = `${d}/${m}/${y}`;
  return time ? `${base} ${time}` : base;
}

function resolveImportNgay(cols: string[]): { ngayISO: string; ngayGD: string } {
  const col0 = (cols[0] || '').trim();
  const col1 = (cols[1] || '').trim();
  const ngayISO = parseExcelDate(col0) || parseExcelDate(col1);
  if (!ngayISO) return { ngayISO: '', ngayGD: col0 || col1 };
  const timeMatch = col0.match(/\s+(\d{2}:\d{2}:\d{2})/);
  const timePart = timeMatch?.[1] || '';
  if (parseExcelDate(col1)) {
    return { ngayISO, ngayGD: isoToDmySlash(ngayISO, timePart) };
  }
  return { ngayISO, ngayGD: isoToDmySlash(ngayISO, timePart) || col0 };
}

function isTaiKhoanTheTinDung(ten?: string): boolean {
  const n = (ten || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return n === 'the tin dung';
}

function isTheTinDungHeader(cols: string[]): boolean {
  const joined = cols.join(' ').toLowerCase();
  return joined.includes('ngày giao dịch')
    || joined.includes('ngay giao dich')
    || joined.includes('ghi nợ')
    || joined.includes('ghi no')
    || cols[0]?.trim().toLowerCase() === 'tt';
}

/** Sao kê thẻ: TT, Ngày GD, Ngày hệ thống, Mô tả, Số tham chiếu, Số tiền gốc, Loại tiền, Ghi nợ VND, Ghi có VND, Biến động. */
function parseTheTinDungPaste(text: string): ExcelRow[] {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  const rows: ExcelRow[] = [];
  let stt = 1;
  for (const line of lines) {
    const cols = line.split('\t').map(c => c.trim());
    if (cols.length < 8) continue;
    if (isTheTinDungHeader(cols)) continue;

    const hasTt = !parseExcelDate(cols[0] || '') && !!parseExcelDate(cols[1] || '');
    const base = hasTt ? 1 : 0;
    const ngayGdRaw = cols[base] || '';
    const ngayHtRaw = cols[base + 1] || '';
    const dienGiai = cols[base + 2] || '';
    const soThamChieu = cols[base + 3] || '';
    const soTienGocRaw = cols[base + 4] || '';
    const loaiTien = (cols[base + 5] || '').trim().toUpperCase();
    const ghiNo = Math.round(Math.abs(parseExcelNum(cols[base + 6] || '')));
    const ghiCo = Math.round(Math.abs(parseExcelNum(cols[base + 7] || '')));
    const ngayISO = parseExcelDate(ngayGdRaw) || parseExcelDate(ngayHtRaw);
    if (!dienGiai && ghiNo === 0 && ghiCo === 0) continue;

    const ngayGD = ngayISO ? isoToDmySlash(ngayISO) : ngayGdRaw;
    const loaiKhacVnd = !!loaiTien && loaiTien !== 'VND' && !/^\d/.test(loaiTien);
    const valid = !!ngayISO && !!dienGiai && (ghiNo > 0 || ghiCo > 0);
    rows.push({
      stt: stt++,
      ngay_gd: ngayGD,
      ngay_gt: ngayHtRaw,
      ngay_iso: ngayISO,
      dien_giai: dienGiai,
      ghi_no: ghiNo,
      ghi_co: ghiCo,
      so_du: 0,
      has_so_du: false,
      tk_doi_ung: '',
      chu_tk: '',
      ma_giao_dich_ngan_hang: soThamChieu,
      valid,
      error: !ngayISO ? 'Ngày không hợp lệ'
        : !dienGiai ? 'Thiếu mô tả'
          : ghiNo === 0 && ghiCo === 0 ? 'Không có số tiền VND' : undefined,
      khach_hang_id: '',
      don_vi_san_xuat: '',
      nha_cung_cap_id: '',
      hop_dong_id: '',
      hang_muc_thu_chi_id: '',
      ghi_chu: loaiKhacVnd && soTienGocRaw ? `Số tiền gốc: ${soTienGocRaw} ${loaiTien}` : '',
    });
  }
  return rows;
}

function parsePastedStatement(text: string, tenTaiKhoan?: string): ExcelRow[] {
  if (isTaiKhoanTheTinDung(tenTaiKhoan)) return parseTheTinDungPaste(text);
  return parseExcelPaste(text);
}

function parseExcelPaste(text: string): ExcelRow[] {
  const lines = text.trim().split('\n').filter(l => l.trim());
  const rows: ExcelRow[] = [];
  let stt = 1;
  for (const line of lines) {
    const cols = line.split('\t');
    if (cols.length < 3) continue;
    const ngayGt = (cols[1] || '').trim();
    const { ngayISO, ngayGD } = resolveImportNgay(cols);
    const dienGiai = (cols[2] || '').trim();
    const ghiNo = parseExcelNum(cols[3] || '');
    const ghiCo = parseExcelNum(cols[4] || '');
    const soDuRaw = (cols[5] || '').trim();
    const hasSoDu = soDuRaw !== '';
    const soDu = hasSoDu ? parseExcelNum(soDuRaw) : 0;
    const tkDoiUng = (cols[6] || '').trim();
    const chuTK = (cols[7] || '').trim();
    const maGiaoDichNganHang = (cols[8] || '').trim();
    const expectsMaCol = cols.length >= 9;
    if (!dienGiai && ghiNo === 0 && ghiCo === 0) continue;
    if (!ngayISO && !dienGiai) continue;
    const valid = !!ngayISO && !!dienGiai && (ghiNo > 0 || ghiCo > 0)
      && (!expectsMaCol || !!maGiaoDichNganHang);
    rows.push({
      stt: stt++, ngay_gd: ngayGD, ngay_gt: ngayGt, ngay_iso: ngayISO,
      dien_giai: dienGiai, ghi_no: ghiNo, ghi_co: ghiCo, so_du: soDu, has_so_du: hasSoDu,
      tk_doi_ung: tkDoiUng, chu_tk: chuTK, ma_giao_dich_ngan_hang: maGiaoDichNganHang, valid,
      error: !ngayISO ? 'Ngày không hợp lệ'
        : !dienGiai ? 'Thiếu diễn giải'
          : ghiNo === 0 && ghiCo === 0 ? 'Không có số tiền'
            : expectsMaCol && !maGiaoDichNganHang ? 'Thiếu mã giao dịch' : undefined,
      khach_hang_id: '', don_vi_san_xuat: '', nha_cung_cap_id: '', hop_dong_id: '', hang_muc_thu_chi_id: '', ghi_chu: '',
    });
  }
  return rows;
}

// ─── Form values ──────────────────────────────────────────────────────────────
interface FormValues {
  loai_giao_dich: LoaiGiaoDich;
  ngay_giao_dich: string;
  tai_khoan_tien_id: string;
  tai_khoan_nhan_id: string;
  so_tien: number;
  hang_muc_thu_chi_id: string;
  khach_hang_id: string;
  hop_dong_id: string;
  /** Text — chọn từ danh sách NCC (không FK) */
  don_vi_san_xuat: string;
  /** FK NCC — liên kết / lọc hợp đồng mua */
  nha_cung_cap_id: string;
  hop_dong_mua_id: string;
  mo_ta_giao_dich: string;
  so_tai_khoan_doi_ung: string;
  ten_tai_khoan_doi_ung: string;
  ma_giao_dich_ngan_hang: string;
  /** Chuỗi — trống = chưa nhập; bắt buộc với TK TP */
  so_du_sau_giao_dich: string;
  ghi_chu: string;
  trang_thai: string;
}

const emptyForm: FormValues = {
  loai_giao_dich: 'thu',
  ngay_giao_dich: getTodayInputValue(),
  tai_khoan_tien_id: '',
  tai_khoan_nhan_id: '',
  so_tien: 0,
  hang_muc_thu_chi_id: '',
  khach_hang_id: '',
  hop_dong_id: '',
  don_vi_san_xuat: '',
  nha_cung_cap_id: '',
  hop_dong_mua_id: '',
  mo_ta_giao_dich: '',
  so_tai_khoan_doi_ung: '',
  ten_tai_khoan_doi_ung: '',
  ma_giao_dich_ngan_hang: '',
  so_du_sau_giao_dich: '',
  ghi_chu: '',
  trang_thai: 'hoan_thanh',
};

interface Filters {
  dateFrom: string;
  dateTo: string;
  loai_giao_dich: string;
  tai_khoan_tien_id: string;
  pham_vi: string;
  hang_muc_thu_chi_id: string;
  khach_hang_id: string;
  hop_dong_id: string;
  don_vi_san_xuat: string;
  nha_cung_cap_id: string;
  ten_tai_khoan_doi_ung: string;
  search: string;
}

const emptyFilters: Filters = {
  dateFrom: '', dateTo: '', loai_giao_dich: '', tai_khoan_tien_id: '',
  pham_vi: '', hang_muc_thu_chi_id: '', khach_hang_id: '', hop_dong_id: '',
  don_vi_san_xuat: '', nha_cung_cap_id: '', ten_tai_khoan_doi_ung: '', search: '',
};

// ─── Component ───────────────────────────────────────────────────────────────
export default function DongTienMoiList() {
  const addToast = useToastStore(s => s.addToast);
  const isAdmin = useAuthStore(s => s.isAdmin);

  // ── Master data ────────────────────────────────────────────────────────────
  const [taiKhoanList, setTaiKhoanList] = useState<TaiKhoanTien[]>([]);
  const [hangMucList, setHangMucList] = useState<HangMucThuChi[]>([]);
  const [hangMucUseCount, setHangMucUseCount] = useState<Record<number, number>>({});
  const [pinnedHangMucIds, setPinnedHangMucIds] = useState<number[]>(() => loadPinnedHangMuc());
  const [pinHangMucOpen, setPinHangMucOpen] = useState(false);
  const [pinSearch, setPinSearch] = useState('');
  const [khachHangList, setKhachHangList] = useState<KhachHang[]>([]);
  const [nhaCungCapList, setNhaCungCapList] = useState<NhaCungCap[]>([]);
  const [hopDongList, setHopDongList] = useState<HopDong[]>([]);
  const [hopDongMuaList, setHopDongMuaList] = useState<HopDongMua[]>([]);

  // ── Table state ────────────────────────────────────────────────────────────
  const [data, setData] = useState<DongTienMoi[]>([]);
  const [allFilteredRows, setAllFilteredRows] = useState<DongTienMoi[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const [sortBy, setSortBy] = useState('ngay_giao_dich');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // ── Summary ────────────────────────────────────────────────────────────────

  // ── Filters ────────────────────────────────────────────────────────────────
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [filtersApplied, setFiltersApplied] = useState<Filters>(emptyFilters);
  const [exporting, setExporting] = useState(false);
  const hasActiveFilters = Object.values(filtersApplied).some(v => v !== '');

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(
        column === 'ngay_giao_dich'
          || column === 'so_tien'
          || column === 'thu'
          || column === 'chi'
          || column === 'so_du_sau_giao_dich'
          ? 'desc'
          : 'asc',
      );
    }
  }

  function SortHeader({
    column,
    label,
    align = 'left',
  }: {
    column: string;
    label: string;
    align?: 'left' | 'right';
  }) {
    const active = sortBy === column;
    const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th
        className={`px-2 py-2 text-xs font-semibold uppercase tracking-wider bg-gray-50 whitespace-nowrap ${
          align === 'right' ? 'text-right' : 'text-left'
        }`}
      >
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 font-semibold hover:text-teal-700 ${
            align === 'right' ? 'ml-auto flex-row-reverse' : ''
          } ${active ? 'text-teal-700' : 'text-gray-500'}`}
          title="Sắp xếp"
        >
          {label}
          <Icon className="w-3.5 h-3.5 shrink-0" />
        </button>
      </th>
    );
  }

  // ── Modal ──────────────────────────────────────────────────────────────────
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DongTienMoi | null>(null);

  const formTaiKhoan = taiKhoanList.find(t => String(t.id) === form.tai_khoan_tien_id);
  const hangMucFiltered = filterHangMucForContext(
    hangMucList,
    form.loai_giao_dich,
    formTaiKhoan?.pham_vi,
    form.hang_muc_thu_chi_id,
  );
  const hangMucOptions = buildHangMucOptions(hangMucFiltered, {
    loaiGd: form.loai_giao_dich,
    taiKhoanPhamVi: formTaiKhoan?.pham_vi,
    useCount: hangMucUseCount,
    pinnedIds: pinnedHangMucIds,
  });
  const isPersonalTaiKhoan = formTaiKhoan?.pham_vi != null && formTaiKhoan.pham_vi !== 'cong_ty';
  const showDoiTuongModal = showDoiTuongTagFields(form.hang_muc_thu_chi_id, hangMucList);
  const showKhHopDongChi =
    showDoiTuongModal || !!(form.khach_hang_id || form.hop_dong_id);
  const showKhHopDongThu =
    showDoiTuongModal || !!(form.khach_hang_id || form.hop_dong_id);

  // ── Filtered hop dong by khach hang ───────────────────────────────────────
  const hopDongFiltered = form.khach_hang_id
    ? hopDongList.filter(hd => String((hd as any).khach_hang_id) === form.khach_hang_id)
    : hopDongList;

  const filterHopDongOptions = filters.khach_hang_id
    ? hopDongList.filter((hd) => String((hd as { khach_hang_id?: number }).khach_hang_id) === filters.khach_hang_id)
    : [];

  // ── Excel import ───────────────────────────────────────────────────────────
  const [showImport, setShowImport] = useState(false);
  const [importTaiKhoanId, setImportTaiKhoanId] = useState('');
  const importTaiKhoan = taiKhoanList.find(t => String(t.id) === importTaiKhoanId);
  const [pasteText, setPasteText] = useState('');
  const [excelRows, setExcelRows] = useState<ExcelRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importDupDialogOpen, setImportDupDialogOpen] = useState(false);
  const [importDuplicates, setImportDuplicates] = useState<ImportDuplicateInfo[]>([]);
  const [importDuplicateStts, setImportDuplicateStts] = useState<Set<number>>(new Set());
  const importExistingKeysRef = useRef<Set<string>>(new Set());
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [khSearchMap, setKhSearchMap] = useState<Record<number, string>>({});
  const [khDropMap, setKhDropMap] = useState<Record<number, boolean>>({});
  const [khResultsMap, setKhResultsMap] = useState<Record<number, KhachHang[]>>({});
  const khTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  function searchKhForRow(stt: number, q: string) {
    if (khTimers.current[stt]) clearTimeout(khTimers.current[stt]);
    khTimers.current[stt] = setTimeout(async () => {
      try {
        const res = await khachHangApi.list({
          search: q.trim() || undefined,
          limit: 15,
        });
        setKhResultsMap((m) => ({ ...m, [stt]: (res.data as KhachHang[]) || [] }));
      } catch {
        const localQ = q.trim().toLowerCase();
        const fallback = localQ
          ? khachHangList.filter((k) => k.ten_cong_ty.toLowerCase().includes(localQ))
          : khachHangList;
        setKhResultsMap((m) => ({ ...m, [stt]: fallback.slice(0, 15) }));
      }
    }, 250);
  }

  const [dvsxSearchMap, setDvsxSearchMap] = useState<Record<number, string>>({});
  const [dvsxDropMap, setDvsxDropMap] = useState<Record<number, boolean>>({});
  const [dvsxResultsMap, setDvsxResultsMap] = useState<Record<number, NhaCungCap[]>>({});
  const dvsxTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  function searchDvsxForRow(stt: number, q: string) {
    if (dvsxTimers.current[stt]) clearTimeout(dvsxTimers.current[stt]);
    dvsxTimers.current[stt] = setTimeout(async () => {
      try {
        const res = await nhaCungCapApi.list({
          search: q.trim() || undefined,
          limit: 15,
        });
        setDvsxResultsMap((m) => ({ ...m, [stt]: (res.data as NhaCungCap[]) || [] }));
      } catch {
        const localQ = q.trim().toLowerCase();
        const fallback = localQ
          ? nhaCungCapList.filter((n) => n.ten_nha_cung_cap.toLowerCase().includes(localQ))
          : nhaCungCapList;
        setDvsxResultsMap((m) => ({ ...m, [stt]: fallback.slice(0, 15) }));
      }
    }, 250);
  }

  const [nccSearchMap, setNccSearchMap] = useState<Record<number, string>>({});
  const [nccDropMap, setNccDropMap] = useState<Record<number, boolean>>({});
  const [nccResultsMap, setNccResultsMap] = useState<Record<number, NhaCungCap[]>>({});
  const nccTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  function searchNccForRow(stt: number, q: string) {
    if (nccTimers.current[stt]) clearTimeout(nccTimers.current[stt]);
    nccTimers.current[stt] = setTimeout(async () => {
      try {
        const res = await nhaCungCapApi.list({
          search: q.trim() || undefined,
          limit: 15,
        });
        setNccResultsMap((m) => ({ ...m, [stt]: (res.data as NhaCungCap[]) || [] }));
      } catch {
        const localQ = q.trim().toLowerCase();
        const fallback = localQ
          ? nhaCungCapList.filter((n) => n.ten_nha_cung_cap.toLowerCase().includes(localQ))
          : nhaCungCapList;
        setNccResultsMap((m) => ({ ...m, [stt]: fallback.slice(0, 15) }));
      }
    }, 250);
  }

  const [hdSearchMap, setHdSearchMap] = useState<Record<number, string>>({});
  const [hdDropMap, setHdDropMap] = useState<Record<number, boolean>>({});
  const [hdResultsMap, setHdResultsMap] = useState<Record<number, HopDong[]>>({});
  const hdTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const [copyDownOpen, setCopyDownOpen] = useState<number | null>(null);
  const [copyDownCount, setCopyDownCount] = useState(1);
  const [selectedImportStts, setSelectedImportStts] = useState<Set<number>>(new Set());
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [shiftHeld, setShiftHeld] = useState(false);
  const [anchorIdx, setAnchorIdx] = useState<number | null>(null);
  const [anchorMode, setAnchorMode] = useState<'add' | 'remove'>('add');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const lastSelectIdxRef = useRef<number | null>(null);
  const shiftHeldRef = useRef(false);
  const skipClickRef = useRef(false);
  const simpleToggleRef = useRef<(idx: number) => void>(() => {});
  const dragSelectRef = useRef<{ start: number; base: Set<number>; moved: boolean } | null>(null);
  const anchorModeRef = useRef<'add' | 'remove'>('add');
  const selectedSttsRef = useRef<Set<number>>(new Set());
  const shiftBaseRef = useRef<Set<number>>(new Set());
  const shiftGestureActiveRef = useRef(false);
  const lastShiftClickRef = useRef<number | null>(null);
  selectedSttsRef.current = selectedImportStts;
  const importOnlySttsRef = useRef<Set<number>>(new Set());

  function resetImportTagMaps() {
    setKhSearchMap({});
    setKhDropMap({});
    setKhResultsMap({});
    setDvsxSearchMap({});
    setDvsxDropMap({});
    setDvsxResultsMap({});
    setNccSearchMap({});
    setNccDropMap({});
    setNccResultsMap({});
    setHdSearchMap({});
    setHdDropMap({});
    setHdResultsMap({});
    setCopyDownOpen(null);
    setCopyDownCount(1);
  }

  function searchHdForRow(stt: number, q: string, khachHangId: string) {
    if (hdTimers.current[stt]) clearTimeout(hdTimers.current[stt]);
    hdTimers.current[stt] = setTimeout(async () => {
      try {
        const res = await hopDongApi.list({
          search: q.trim() || undefined,
          khach_hang_id: khachHangId || undefined,
          limit: 20,
        });
        setHdResultsMap((m) => ({ ...m, [stt]: (res.data as HopDong[]) || [] }));
      } catch {
        setHdResultsMap((m) => ({ ...m, [stt]: [] }));
      }
    }, 250);
  }

  // ── Load master data ───────────────────────────────────────────────────────
  useEffect(() => {
    taiKhoanTienApi.list().then(({ data }) => setTaiKhoanList((data as TaiKhoanTien[]) ?? [])).catch(console.error);
    hangMucThuChiApi.list().then(({ data }) => setHangMucList((data as HangMucThuChi[]) ?? [])).catch(console.error);
    dongTienMoiApi.hangMucHayDung().then(({ data }) => {
      const map: Record<number, number> = {};
      for (const row of data || []) map[Number(row.id)] = Number(row.so_lan) || 0;
      setHangMucUseCount(map);
    }).catch(console.error);
    khachHangApi.list({ limit: 1000 }).then(({ data }) => setKhachHangList((data as KhachHang[]) ?? [])).catch(console.error);
    nhaCungCapApi.list({ limit: 1000 }).then(({ data }) => setNhaCungCapList((data as NhaCungCap[]) ?? [])).catch(console.error);
    hopDongApi.list({ limit: 1000 }).then(({ data }) => setHopDongList((data as HopDong[]) ?? [])).catch(console.error);
    hopDongMuaApi.list({ limit: 1000 }).then(({ data }) => setHopDongMuaList((data as HopDongMua[]) ?? [])).catch(console.error);
  }, []);

  // ── Fetch data ─────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const f = filtersApplied;
      const params: Record<string, string | number | undefined> = { page: currentPage, limit: PAGE_SIZE };
      if (f.dateFrom) params.date_from = f.dateFrom;
      if (f.dateTo) params.date_to = f.dateTo;
      if (f.loai_giao_dich) params.loai_giao_dich = f.loai_giao_dich;
      if (f.tai_khoan_tien_id) params.tai_khoan_tien_id = f.tai_khoan_tien_id;
      if (f.pham_vi) params.pham_vi = f.pham_vi;
      if (f.hang_muc_thu_chi_id) params.hang_muc_thu_chi_id = f.hang_muc_thu_chi_id;
      if (f.khach_hang_id) params.khach_hang_id = f.khach_hang_id;
      if (f.hop_dong_id) params.hop_dong_id = f.hop_dong_id;
      if (f.don_vi_san_xuat.trim()) params.don_vi_san_xuat = f.don_vi_san_xuat.trim();
      if (f.nha_cung_cap_id) params.nha_cung_cap_id = f.nha_cung_cap_id;
      if (f.ten_tai_khoan_doi_ung.trim()) params.ten_tai_khoan_doi_ung = f.ten_tai_khoan_doi_ung.trim();
      if (f.search.trim()) params.search = f.search.trim();
      params.sort_by = sortBy;
      params.sort_dir = sortDir;

      const { data: rows, total } = await dongTienMoiApi.list(params);
      setData(rows as DongTienMoi[]);
      setTotalCount(total);
      setAllFilteredRows(rows as DongTienMoi[]);
    } catch (err) {
      console.error(err);
      addToast('error', 'Không thể tải danh sách dòng tiền');
    } finally {
      setLoading(false);
    }
  }, [currentPage, filtersApplied, sortBy, sortDir, addToast]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { setCurrentPage(1); }, [filtersApplied]);

  // ── Filter actions ─────────────────────────────────────────────────────────
  function applyFilters() { setFiltersApplied({ ...filters }); setCurrentPage(1); }
  function clearFilters() { setFilters(emptyFilters); setFiltersApplied(emptyFilters); setCurrentPage(1); }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const f = filtersApplied;
      const baseParams = {
        date_from: f.dateFrom || undefined,
        date_to: f.dateTo || undefined,
        loai_giao_dich: f.loai_giao_dich || undefined,
        tai_khoan_tien_id: f.tai_khoan_tien_id || undefined,
        pham_vi: f.pham_vi || undefined,
        hang_muc_thu_chi_id: f.hang_muc_thu_chi_id || undefined,
        khach_hang_id: f.khach_hang_id || undefined,
        hop_dong_id: f.hop_dong_id || undefined,
        don_vi_san_xuat: f.don_vi_san_xuat.trim() || undefined,
        nha_cung_cap_id: f.nha_cung_cap_id || undefined,
        ten_tai_khoan_doi_ung: f.ten_tai_khoan_doi_ung.trim() || undefined,
        search: f.search || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
      };
      const pageSize = 5000;
      const list: DongTienMoi[] = [];
      let page = 1;
      let total = Infinity;
      while (list.length < total && page <= 40) {
        const { data: rows, total: t } = await dongTienMoiApi.list({
          ...baseParams,
          page,
          limit: pageSize,
        });
        total = Number(t) || 0;
        const batch = (rows as DongTienMoi[]) || [];
        if (batch.length === 0) break;
        list.push(...batch);
        page += 1;
      }
      if (list.length === 0) {
        addToast('warning', 'Không có giao dịch nào khớp bộ lọc để xuất');
        return;
      }
      downloadDongTienExcel(list, {
        hangMucList,
        taiKhoanList,
        khachHangList,
        nhaCungCapList,
        hopDongList,
        hopDongMuaList,
      });
      addToast('success', `Đã xuất ${list.length} giao dịch ra Excel`);
    } catch (err) {
      console.error(err);
      addToast('error', 'Không thể xuất Excel');
    } finally {
      setExporting(false);
    }
  }

  // ── Modal open ─────────────────────────────────────────────────────────────
  function openAddModal() {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  }

  function openEditModal(row: DongTienMoi) {
    setEditingId(row.id);
    const hmId = row.hang_muc_thu_chi_id ? String(row.hang_muc_thu_chi_id) : '';
    const loaiGd = isHangMucChuyenKhoanNoiBo(hmId, hangMucList)
      ? 'chuyen_khoan_noi_bo'
      : row.loai_giao_dich;
    setForm({
      loai_giao_dich: loaiGd,
      ngay_giao_dich: toInputDateValue(row.ngay_giao_dich) || getTodayInputValue(),
      tai_khoan_tien_id: String(row.tai_khoan_tien_id),
      tai_khoan_nhan_id: row.tai_khoan_nhan_id ? String(row.tai_khoan_nhan_id) : '',
      so_tien: Number(row.so_tien) || 0,
      hang_muc_thu_chi_id: row.hang_muc_thu_chi_id ? String(row.hang_muc_thu_chi_id) : '',
      khach_hang_id: row.khach_hang_id ? String(row.khach_hang_id) : '',
      hop_dong_id: row.hop_dong_id ? String(row.hop_dong_id) : '',
      don_vi_san_xuat: row.don_vi_san_xuat || '',
      nha_cung_cap_id: row.nha_cung_cap_id ? String(row.nha_cung_cap_id) : '',
      hop_dong_mua_id: row.hop_dong_mua_id ? String(row.hop_dong_mua_id) : '',
      mo_ta_giao_dich: row.mo_ta_giao_dich || '',
      so_tai_khoan_doi_ung: row.so_tai_khoan_doi_ung || '',
      ten_tai_khoan_doi_ung: row.ten_tai_khoan_doi_ung || '',
      ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang || '',
      so_du_sau_giao_dich:
        row.so_du_sau_giao_dich != null && Number.isFinite(Number(row.so_du_sau_giao_dich))
          ? String(Number(row.so_du_sau_giao_dich))
          : '',
      ghi_chu: row.ghi_chu || '',
      trang_thai: row.trang_thai || 'hoan_thanh',
    });
    setModalOpen(true);
  }

  // ── Save ───────────────────────────────────────────────────────────────────
  async function handleSave() {
    const loaiGd = isHangMucChuyenKhoanNoiBo(form.hang_muc_thu_chi_id, hangMucList)
      ? 'chuyen_khoan_noi_bo'
      : form.loai_giao_dich;

    if (!form.tai_khoan_tien_id) { addToast('warning', 'Vui lòng chọn tài khoản tiền'); return; }
    if (!form.so_tien || form.so_tien <= 0) { addToast('warning', 'Số tiền phải lớn hơn 0'); return; }
    if (!form.ngay_giao_dich) { addToast('warning', 'Vui lòng nhập ngày giao dịch'); return; }
    if (loaiGd === 'dieu_chinh_so_du' && !form.ghi_chu.trim()) {
      addToast('warning', 'Điều chỉnh số dư cần có ghi chú lý do'); return;
    }

    const formTk = taiKhoanList.find((t) => String(t.id) === form.tai_khoan_tien_id);
    const soDuTrim = form.so_du_sau_giao_dich.trim();
    const soDuVal = soDuTrim === '' ? null : Number(soDuTrim.replace(/,/g, ''));
    const tpErr = validateTpBankRequiredFields({
      taiKhoan: formTk,
      maGiaoDichNganHang: form.ma_giao_dich_ngan_hang,
      soDuSau: soDuVal,
    });
    if (tpErr) { addToast('warning', tpErr); return; }

    setSaving(true);
    try {
      const payload = {
        loai_giao_dich: loaiGd,
        chieu_tien: loaiGd === 'chuyen_khoan_noi_bo' ? 'chi' : null,
        ngay_giao_dich: form.ngay_giao_dich,
        tai_khoan_tien_id: Number(form.tai_khoan_tien_id),
        tai_khoan_nhan_id: form.tai_khoan_nhan_id ? Number(form.tai_khoan_nhan_id) : null,
        so_tien: form.so_tien,
        hang_muc_thu_chi_id: form.hang_muc_thu_chi_id ? Number(form.hang_muc_thu_chi_id) : null,
        khach_hang_id: form.khach_hang_id ? Number(form.khach_hang_id) : null,
        hop_dong_id: form.hop_dong_id ? Number(form.hop_dong_id) : null,
        don_vi_san_xuat: form.don_vi_san_xuat.trim() || null,
        nha_cung_cap_id: form.nha_cung_cap_id ? Number(form.nha_cung_cap_id) : null,
        hop_dong_mua_id: form.hop_dong_mua_id ? Number(form.hop_dong_mua_id) : null,
        mo_ta_giao_dich: form.mo_ta_giao_dich.trim() || null,
        so_tai_khoan_doi_ung: form.so_tai_khoan_doi_ung.trim() || null,
        ten_tai_khoan_doi_ung: form.ten_tai_khoan_doi_ung.trim() || null,
        ma_giao_dich_ngan_hang: form.ma_giao_dich_ngan_hang.trim() || null,
        so_du_sau_giao_dich: soDuVal,
        ghi_chu: form.ghi_chu.trim() || null,
        trang_thai: form.trang_thai,
      };

      if (editingId) {
        await dongTienMoiApi.update(editingId, payload);
        addToast('success', 'Cập nhật giao dịch thành công');
      } else {
        await dongTienMoiApi.create(payload);
        addToast('success', 'Thêm giao dịch thành công');
      }
      setModalOpen(false);
      fetchData();
    } catch (err: unknown) {
      console.error(err);
      const msg = err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: string }).message || '')
        : '';
      addToast('error', msg && !msg.startsWith('HTTP') ? msg : 'Không thể lưu giao dịch');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await dongTienMoiApi.delete(deleteTarget.id);
      addToast('success', 'Xóa giao dịch thành công');
      fetchData();
    } catch {
      addToast('error', 'Không thể xóa giao dịch');
    } finally {
      setDeleteTarget(null);
    }
  }

  // ── Excel import ───────────────────────────────────────────────────────────
  function clearImportDuplicateState() {
    setImportDupDialogOpen(false);
    setImportDuplicates([]);
    setImportDuplicateStts(new Set());
  }

  function handleParsePaste() {
    if (!pasteText.trim()) { addToast('warning', 'Vui lòng dán dữ liệu Excel'); return; }
    const rows = applyTpImportRules(
      parsePastedStatement(pasteText, importTaiKhoan?.ten_tai_khoan),
      importTaiKhoan,
    );
    if (rows.length === 0) { addToast('warning', 'Không tìm thấy dữ liệu hợp lệ'); return; }
    resetImportTagMaps();
    clearImportDuplicateState();
    setSelectedImportStts(new Set());
    rememberImportAnchor(null);
    setExcelRows(rows);
    addToast('success', `Đã bóc tách ${rows.length} dòng`);
  }

  function updateExcelRow(stt: number, field: keyof ExcelRow, value: string) {
    if (field === 'hang_muc_thu_chi_id' && !showDoiTuongTagFields(value, hangMucList)) {
      setKhSearchMap((m) => ({ ...m, [stt]: '' }));
      setDvsxSearchMap((m) => ({ ...m, [stt]: '' }));
      setNccSearchMap((m) => ({ ...m, [stt]: '' }));
      setHdSearchMap((m) => ({ ...m, [stt]: '' }));
    }
    if (field === 'khach_hang_id') {
      setHdSearchMap((m) => ({ ...m, [stt]: '' }));
    }
    setExcelRows(prev => prev.map(r => {
      if (r.stt !== stt) return r;
      const updated = { ...r, [field]: value };
      if (field === 'khach_hang_id') updated.hop_dong_id = '';
      if (field === 'hang_muc_thu_chi_id' && !showDoiTuongTagFields(value, hangMucList)) {
        updated.khach_hang_id = '';
        updated.don_vi_san_xuat = '';
        updated.nha_cung_cap_id = '';
        updated.hop_dong_id = '';
      }
      return updated;
    }));
  }

  function copyTagsDown(fromIdx: number, count: number) {
    setCopyDownOpen(null);
    const khUpdates: Record<number, string> = {};
    const dvsxUpdates: Record<number, string> = {};
    const nccUpdates: Record<number, string> = {};
    const hdUpdates: Record<number, string> = {};
    let copied = 0;

    setExcelRows(prev => {
      const src = prev[fromIdx];
      if (!src) return prev;
      const khName = khachHangList.find(k => String(k.id) === src.khach_hang_id)?.ten_cong_ty || '';
      const nccName = nhaCungCapList.find((n) => String(n.id) === src.nha_cung_cap_id)?.ten_nha_cung_cap || '';
      const hdSo = hopDongList.find(h => String(h.id) === src.hop_dong_id)?.so_hop_dong || '';
      const next = [...prev];
      for (let i = fromIdx + 1; i <= fromIdx + count && i < next.length; i++) {
        const target = next[i];
        next[i] = {
          ...target,
          khach_hang_id: src.khach_hang_id,
          don_vi_san_xuat: src.don_vi_san_xuat,
          nha_cung_cap_id: src.nha_cung_cap_id,
          hop_dong_id: src.hop_dong_id,
          hang_muc_thu_chi_id: src.hang_muc_thu_chi_id,
          ghi_chu: src.ghi_chu,
        };
        khUpdates[target.stt] = khName;
        dvsxUpdates[target.stt] = src.don_vi_san_xuat || '';
        nccUpdates[target.stt] = nccName;
        hdUpdates[target.stt] = hdSo;
        copied++;
      }
      return next;
    });
    if (copied === 0) return;
    setKhSearchMap(m => ({ ...m, ...khUpdates }));
    setDvsxSearchMap((m) => ({ ...m, ...dvsxUpdates }));
    setNccSearchMap((m) => ({ ...m, ...nccUpdates }));
    setHdSearchMap(m => ({ ...m, ...hdUpdates }));
    addToast('success', `Đã copy tag cho ${copied} dòng bên dưới`);
  }

  useEffect(() => {
    if (copyDownOpen === null) return;
    function handlePointerDown(e: MouseEvent) {
      const el = e.target as Element;
      if (!el.closest('[data-copy-down-root]')) setCopyDownOpen(null);
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [copyDownOpen]);

  useEffect(() => {
    const syncShift = (down: boolean) => {
      if (shiftHeldRef.current === down) return;
      shiftHeldRef.current = down;
      setShiftHeld(down);
    };
    const endShiftGesture = () => {
      if (lastShiftClickRef.current != null) {
        lastSelectIdxRef.current = lastShiftClickRef.current;
        setAnchorIdx(lastShiftClickRef.current);
      }
      lastShiftClickRef.current = null;
      shiftGestureActiveRef.current = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.code !== 'ShiftLeft' && e.code !== 'ShiftRight') return;
      if (!shiftHeldRef.current) {
        shiftBaseRef.current = new Set(selectedSttsRef.current);
        shiftGestureActiveRef.current = true;
        lastShiftClickRef.current = null;
      }
      syncShift(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.code !== 'ShiftLeft' && e.code !== 'ShiftRight') return;
      if (shiftHeldRef.current) endShiftGesture();
      syncShift(false);
    };
    const onWindowBlur = () => {
      if (shiftHeldRef.current) endShiftGesture();
      syncShift(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onWindowBlur);
    const onMouseUp = () => {
      const drag = dragSelectRef.current;
      dragSelectRef.current = null;
      if (drag && !drag.moved) simpleToggleRef.current(drag.start);
      window.setTimeout(() => { skipClickRef.current = false; }, 0);
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  function isShiftSelect(e: { shiftKey: boolean; getModifierState?: (key: string) => boolean }) {
    return e.shiftKey || !!e.getModifierState?.('Shift') || shiftHeldRef.current;
  }

  function rememberImportAnchor(idx: number | null) {
    lastSelectIdxRef.current = idx;
    setAnchorIdx(idx);
    if (idx == null) setImportAnchorMode('add');
  }

  function setImportAnchorMode(mode: 'add' | 'remove') {
    anchorModeRef.current = mode;
    setAnchorMode(mode);
  }

  function toggleImportSelect(idx: number, shift: boolean) {
    const row = excelRows[idx];
    if (!row) return;
    const turningOff = selectedImportStts.has(row.stt);
    if (!shift) setImportAnchorMode(turningOff ? 'remove' : 'add');
    setSelectedImportStts((prev) => {
      const next = new Set(prev);
      if (shift && lastSelectIdxRef.current != null) {
        const a = Math.min(lastSelectIdxRef.current, idx);
        const b = Math.max(lastSelectIdxRef.current, idx);
        const mode = anchorModeRef.current;
        for (let i = a; i <= b; i++) {
          const stt = excelRows[i].stt;
          if (mode === 'remove') next.delete(stt);
          else next.add(stt);
        }
        return next;
      }
      if (next.has(row.stt)) next.delete(row.stt);
      else next.add(row.stt);
      selectedSttsRef.current = next;
      return next;
    });
    rememberImportAnchor(idx);
  }

  simpleToggleRef.current = (idx: number) => toggleImportSelect(idx, false);

  function applyImportIndexRange(from: number, to: number, base: Set<number>, mode: 'add' | 'remove', moveAnchor: boolean) {
    const next = new Set(base);
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    for (let i = a; i <= b; i++) {
      const row = excelRows[i];
      if (!row) continue;
      if (mode === 'remove') next.delete(row.stt);
      else next.add(row.stt);
    }
    selectedSttsRef.current = next;
    setSelectedImportStts(next);
    if (moveAnchor) rememberImportAnchor(to);
  }

  function selectImportIndexRange(from: number, to: number, base: Set<number>) {
    applyImportIndexRange(from, to, base, 'add', true);
  }

  function shiftImportIndexRange(to: number) {
    const from = lastSelectIdxRef.current;
    if (from == null) return;
    if (!shiftGestureActiveRef.current) {
      shiftBaseRef.current = new Set(selectedSttsRef.current);
      shiftGestureActiveRef.current = true;
    }
    applyImportIndexRange(from, to, shiftBaseRef.current, anchorModeRef.current, false);
    lastShiftClickRef.current = to;
  }

  function importEventEl(target: EventTarget | null): Element | null {
    if (target instanceof Element) return target;
    if (target instanceof Node) return target.parentElement;
    return null;
  }

  function isImportEditorTarget(el: Element | null) {
    return !!el?.closest('button, textarea, select, a, input:not([type="checkbox"]), [contenteditable="true"]');
  }

  function onImportRowMouseDown(e: MouseEvent, idx: number) {
    if (e.button !== 0) return;
    const el = importEventEl(e.target);
    if (isImportEditorTarget(el)) return;
    const onPicker = !!el?.closest('[data-import-select]');
    const shift = isShiftSelect(e);
    if (shift && lastSelectIdxRef.current != null) {
      e.preventDefault();
      skipClickRef.current = true;
      shiftImportIndexRange(idx);
      return;
    }
    if (!onPicker) return;
    e.preventDefault();
    skipClickRef.current = true;
    dragSelectRef.current = { start: idx, base: new Set(selectedImportStts), moved: false };
  }

  function onImportRowMouseEnter(idx: number) {
    const drag = dragSelectRef.current;
    if (!drag || idx === drag.start) return;
    drag.moved = true;
    selectImportIndexRange(drag.start, idx, drag.base);
  }

  function onImportRowClick(e: MouseEvent, idx: number) {
    if (skipClickRef.current) return;
    const el = importEventEl(e.target);
    if (isImportEditorTarget(el)) return;
    if (isShiftSelect(e) && lastSelectIdxRef.current != null) {
      shiftImportIndexRange(idx);
      return;
    }
    if (!el?.closest('[data-import-select]')) return;
    toggleImportSelect(idx, false);
  }

  function selectReadyImportRows() {
    setSelectedImportStts(new Set(excelRows.filter(isImportRowReady).map((r) => r.stt)));
    rememberImportAnchor(null);
  }

  function selectAllImportRows() {
    setSelectedImportStts(new Set(excelRows.filter((r) => r.valid).map((r) => r.stt)));
    rememberImportAnchor(null);
  }

  function selectImportRange() {
    const from = Number(rangeFrom);
    const to = Number(rangeTo);
    if (!from || !to) {
      addToast('warning', 'Nhập STT dòng bắt đầu và dòng kết thúc');
      return;
    }
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const picked = excelRows.filter((r) => r.stt >= lo && r.stt <= hi);
    if (picked.length === 0) {
      addToast('warning', 'Không có dòng nào trong khoảng STT này');
      return;
    }
    setSelectedImportStts((prev) => {
      const next = new Set(prev);
      picked.forEach((r) => next.add(r.stt));
      return next;
    });
    rememberImportAnchor(excelRows.findIndex((r) => r.stt === picked[picked.length - 1].stt));
    addToast('success', `Đã chọn ${picked.length} dòng (STT ${lo}–${hi})`);
  }

  async function runImportExcel(skipStts: Set<number>, onlyStts: Set<number>) {
    const validRows = excelRows.filter(r => r.valid && onlyStts.has(r.stt));
    const existingKeys = importExistingKeysRef.current;
    const savedStts = new Set<number>();
    let ok = 0, skipped = 0, err = 0;

    for (const row of validRows) {
      if (skipStts.has(row.stt)) {
        skipped++;
        continue;
      }
      try {
        const loaiGD = resolveImportLoaiGd(row, hangMucList);
        const soTien = importRowSoTien(row);
        const dupKey = importRowDupKey(row);
        if (existingKeys.has(dupKey)) {
          skipped++;
          continue;
        }

        const chieuTien = loaiGD === 'chuyen_khoan_noi_bo'
          ? (row.ghi_co > 0 ? 'thu' : 'chi')
          : null;
        let counterpart = loaiGD === 'chuyen_khoan_noi_bo'
          ? findCkCounterpartForImport(taiKhoanList, importTaiKhoanId, [
            parseMoTaCounterpart(row.dien_giai),
            row.chu_tk,
          ])
          : undefined;
        if (counterpart && String(counterpart.id) === String(importTaiKhoanId)) {
          counterpart = undefined;
        }

        await dongTienMoiApi.create({
          loai_giao_dich: loaiGD,
          chieu_tien: chieuTien,
          ngay_giao_dich: row.ngay_gd,
          ngay_hach_toan: row.ngay_gt || null,
          tai_khoan_tien_id: Number(importTaiKhoanId),
          tai_khoan_nhan_id: counterpart?.id ?? null,
          so_tien: soTien,
          mo_ta_giao_dich: row.dien_giai,
          so_tai_khoan_doi_ung: row.tk_doi_ung || null,
          ten_tai_khoan_doi_ung: row.chu_tk || null,
          so_du_sau_giao_dich: row.has_so_du ? row.so_du : null,
          ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang || null,
          khach_hang_id: row.khach_hang_id ? Number(row.khach_hang_id) : null,
          don_vi_san_xuat: row.don_vi_san_xuat.trim() || null,
          nha_cung_cap_id: row.nha_cung_cap_id ? Number(row.nha_cung_cap_id) : null,
          hop_dong_id: row.hop_dong_id ? Number(row.hop_dong_id) : null,
          hang_muc_thu_chi_id: row.hang_muc_thu_chi_id ? Number(row.hang_muc_thu_chi_id) : null,
          ghi_chu: row.ghi_chu.trim() || null,
          nguon_du_lieu: 'import_excel',
        });
        existingKeys.add(dupKey);
        savedStts.add(row.stt);
        ok++;
      } catch { err++; }
    }

    if (ok > 0 || skipped > 0) {
      const parts = [];
      if (ok > 0) parts.push(`Đã nhập ${ok} giao dịch`);
      if (skipped > 0) parts.push(`bỏ qua ${skipped} trùng`);
      if (err > 0) parts.push(`${err} lỗi`);
      addToast(ok > 0 ? 'success' : 'warning', parts.join(', '));
    } else {
      addToast('error', 'Không nhập được giao dịch nào');
    }

    if (ok > 0) {
      clearImportDuplicateState();
      setExcelRows((prev) => prev.filter((r) => !savedStts.has(r.stt)));
      setSelectedImportStts((prev) => {
        const next = new Set(prev);
        savedStts.forEach((stt) => next.delete(stt));
        return next;
      });
      if (excelRows.every((r) => savedStts.has(r.stt))) setPasteText('');
      fetchData();
      dongTienMoiApi.hangMucHayDung().then(({ data }) => {
        const map: Record<number, number> = {};
        for (const row of data || []) map[Number(row.id)] = Number(row.so_lan) || 0;
        setHangMucUseCount(map);
      }).catch(() => {});
    }
  }

  function importTargetRows(): ExcelRow[] {
    const selected = excelRows.filter((r) => r.valid && selectedImportStts.has(r.stt));
    if (selected.length > 0) return selected;
    return excelRows.filter(isImportRowReady);
  }

  async function handleImportExcel() {
    if (!importTaiKhoanId) { addToast('warning', 'Vui lòng chọn tài khoản'); return; }
    const validRows = importTargetRows();
    if (validRows.length === 0) {
      addToast('warning', 'Chưa có dòng đã gắn hạng mục. Gắn hạng mục, hoặc chọn các dòng cần nhập.');
      return;
    }
    importOnlySttsRef.current = new Set(validRows.map((r) => r.stt));
    setImporting(true);
    try {
      const dates = validRows.map(r => r.ngay_iso).filter(Boolean).sort();
      const existing = await dongTienMoiApi.list({
        tai_khoan_tien_id: importTaiKhoanId,
        date_from: dates[0],
        date_to: dates[dates.length - 1],
        limit: 9999,
      });
      const existingKeys = new Set(
        ((existing.data || []) as DongTienMoi[]).map(existingRecordDupKey),
      );
      importExistingKeysRef.current = existingKeys;

      const duplicates = findImportDuplicates(validRows, existingKeys);
      if (duplicates.length > 0) {
        setImportDuplicates(duplicates);
        setImportDuplicateStts(new Set(duplicates.map(d => d.stt)));
        setImportDupDialogOpen(true);
        addToast('warning', `Phát hiện ${duplicates.length} giao dịch trùng — vui lòng xác nhận trước khi lưu`);
        return;
      }

      await runImportExcel(new Set(), importOnlySttsRef.current);
    } catch {
      addToast('error', 'Lỗi khi nhập dữ liệu');
    } finally {
      setImporting(false);
    }
  }

  async function handleImportSkipDuplicates() {
    const skipStts = new Set(importDuplicates.map(d => d.stt));
    const onlyStts = importOnlySttsRef.current;
    const remaining = excelRows.filter(r => onlyStts.has(r.stt) && r.valid && !skipStts.has(r.stt));
    if (remaining.length === 0) {
      addToast('warning', 'Tất cả giao dịch đều trùng — không có gì để lưu');
      setImportDupDialogOpen(false);
      return;
    }
    setImportDupDialogOpen(false);
    setImporting(true);
    try {
      await runImportExcel(skipStts, onlyStts);
    } catch {
      addToast('error', 'Lỗi khi nhập dữ liệu');
    } finally {
      setImporting(false);
    }
  }

  const readyImportRows = excelRows.filter(isImportRowReady);
  const selectedImportRows = excelRows.filter(r => r.valid && selectedImportStts.has(r.stt));
  const importButtonCount = selectedImportRows.length > 0 ? selectedImportRows.length : readyImportRows.length;
  const importButtonLabel = selectedImportRows.length > 0
    ? `Nhập ${selectedImportRows.length} dòng đã chọn`
    : readyImportRows.length > 0
      ? `Nhập ${readyImportRows.length} dòng đã gắn hạng mục`
      : 'Nhập dòng đã hoàn thiện';
  const validImportRows = excelRows.filter((r) => r.valid);
  const allValidSelected = validImportRows.length > 0
    && validImportRows.every((r) => selectedImportStts.has(r.stt));
  const importDupSkipStts = new Set(importDuplicates.map(d => d.stt));
  const importTargetStts = new Set(
    (selectedImportRows.length > 0 ? selectedImportRows : readyImportRows).map((r) => r.stt),
  );
  const importSaveableCount = excelRows.filter(
    (r) => importTargetStts.has(r.stt) && r.valid && !importDupSkipStts.has(r.stt),
  ).length;

  // ── Helpers ────────────────────────────────────────────────────────────────
  function getTaiKhoanLabel(id?: number | null) {
    if (!id) return '--';
    const tk = taiKhoanList.find(t => t.id === id);
    return tk ? tk.ten_tai_khoan : '--';
  }

  function togglePinnedHangMuc(id: number) {
    setPinnedHangMucIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem(HANG_MUC_GHIM_KEY, JSON.stringify(next));
      return next;
    });
  }

  const pinLeafGroups = (() => {
    const leaves = hangMucList.filter((hm) => isLeafHangMuc(hm, hangMucList));
    const byId = new Map(hangMucList.map((h) => [h.id, h]));
    const q = pinSearch.trim();
    const groups = new Map<number, { root: HangMucThuChi; items: HangMucThuChi[] }>();
    for (const hm of leaves) {
      if (q && !textMatchesQuery(hm.ten_hang_muc, q)) continue;
      const root = rootHangMuc(hm, byId);
      let group = groups.get(root.id);
      if (!group) {
        group = { root, items: [] };
        groups.set(root.id, group);
      }
      group.items.push(hm);
    }
    return [...groups.values()]
      .sort((a, b) => (a.root.thu_tu ?? 0) - (b.root.thu_tu ?? 0) || a.root.ten_hang_muc.localeCompare(b.root.ten_hang_muc, 'vi'))
      .map((group) => ({
        ...group,
        items: [...group.items].sort((a, b) => (a.thu_tu ?? 0) - (b.thu_tu ?? 0) || a.ten_hang_muc.localeCompare(b.ten_hang_muc, 'vi')),
      }));
  })();

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-3">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-bold text-gray-900">Dòng tiền</h1>
        <div className="flex items-center gap-1.5 flex-wrap justify-end">
          <button
            type="button"
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-50 transition-colors disabled:opacity-50"
            onClick={handleExportExcel}
            disabled={exporting}
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
          <button
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-teal-600 text-white rounded-lg text-xs font-semibold hover:bg-teal-700 transition-colors"
            onClick={() => setShowImport(!showImport)}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Nhập Excel
            <ChevronDown className={`w-3 h-3 transition-transform ${showImport ? 'rotate-180' : ''}`} />
          </button>
          <button className="btn-primary flex items-center gap-1.5 text-xs px-2.5 py-1.5" onClick={openAddModal}>
            <Plus className="w-3.5 h-3.5" />
            Thêm GD
          </button>
        </div>
      </div>

      {/* ── Excel Import Panel ─────────────────────────────────────────────── */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col overflow-hidden">
          <div className="bg-teal-600 px-5 py-3 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-3">
              <FileSpreadsheet className="w-5 h-5 text-white" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">Nhập liệu từ sao kê ngân hàng</h2>
            </div>
            <button onClick={() => { setShowImport(false); setPasteText(''); setExcelRows([]); setSelectedImportStts(new Set()); resetImportTagMaps(); clearImportDuplicateState(); }} className="text-teal-100 hover:text-white p-1">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-shrink-0 px-5 py-4 border-b border-gray-200 bg-gray-50 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
              <div>
                <label className="block text-sm font-semibold text-teal-700 mb-1.5">1. Chọn tài khoản <span className="text-red-500">*</span></label>
                <select value={importTaiKhoanId} onChange={e => {
                    const newId = e.target.value;
                    setImportTaiKhoanId(newId);
                    const newTk = taiKhoanList.find((t) => String(t.id) === newId);
                    if (pasteText.trim()) {
                      const rows = applyTpImportRules(
                        parsePastedStatement(pasteText, newTk?.ten_tai_khoan),
                        newTk,
                      );
                      resetImportTagMaps();
                      clearImportDuplicateState();
                      setSelectedImportStts(new Set());
                      rememberImportAnchor(null);
                      setExcelRows(rows);
                    } else {
                      setExcelRows((rows) => applyTpImportRules(
                        clearInvalidImportHangMuc(rows, hangMucList, newTk?.pham_vi),
                        newTk,
                      ));
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border-2 border-teal-300 rounded-lg focus:outline-none focus:border-teal-500 bg-white">
                  <option value="">-- Chọn tài khoản --</option>
                  {taiKhoanList.map(tk => <option key={tk.id} value={tk.id}>{tk.ten_tai_khoan}</option>)}
                </select>
                {isTpBankAccount(importTaiKhoan) && (
                  <p className="mt-1 text-[11px] text-amber-700">TK TP: mỗi dòng phải có <strong>mã GD</strong> và <strong>số dư</strong>.</p>
                )}
              </div>
              <div className="lg:col-span-2">
                <label className="block text-sm font-semibold text-teal-700 mb-1.5">2. Dán dữ liệu từ Excel</label>
                <div className="flex gap-2 items-start">
                  <textarea ref={pasteRef} value={pasteText} onChange={e => setPasteText(e.target.value)}
                    className="flex-1 h-16 px-3 py-2 text-xs border-2 border-dashed border-teal-300 rounded-lg focus:outline-none focus:border-teal-500 font-mono resize-none bg-white placeholder-teal-400"
                    placeholder={isTaiKhoanTheTinDung(importTaiKhoan?.ten_tai_khoan)
                      ? 'Dán sao kê thẻ: TT, Ngày giao dịch, Ngày hệ thống, Mô tả, Số tham chiếu...'
                      : 'Dán (Ctrl+V) dữ liệu Excel vào đây...'} />
                  <button onClick={handleParsePaste}
                    className="flex items-center gap-2 px-3 py-2 bg-teal-600 text-white rounded-lg text-xs font-bold hover:bg-teal-700 transition-colors whitespace-nowrap self-start">
                    <RefreshCw className="w-3.5 h-3.5" /> Bóc tách
                  </button>
                </div>
              </div>
              <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-700 self-end">
                <span className="w-5 h-5 rounded-full bg-teal-600 text-white flex items-center justify-center font-bold flex-shrink-0 mt-0.5">i</span>
                <span>
                  {isTaiKhoanTheTinDung(importTaiKhoan?.ten_tai_khoan)
                    ? <>Thẻ tín dụng: <strong>TT · Ngày giao dịch · Ngày hệ thống · Mô tả · Số tham chiếu · Số tiền gốc · Loại tiền · Ghi nợ (VND) · Ghi có (VND) · Biến động</strong>. Tiền lấy từ Ghi nợ / Ghi có (bỏ dấu âm). Biến động không ghi vào số dư.</>
                    : <>Cột: <strong>Ngày GD · Ngày GT · Diễn giải · Nợ · Có · Số dư · TK đối ứng · Chủ TK · Mã GD</strong> — trùng khi <strong>tất cả các cột</strong> giống hệt dòng đã có</>}
                </span>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-auto px-5 py-4">
            {excelRows.length > 0 ? (
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-between mb-2 flex-shrink-0 gap-3 flex-wrap">
                  <span className="text-sm font-semibold text-teal-700">
                    3. Kiểm tra & gắn tag
                    <span className="ml-2 text-xs font-normal text-gray-500">{validImportRows.length}/{excelRows.length} hợp lệ · {readyImportRows.length} đã gắn hạng mục · {selectedImportStts.size} đang chọn</span>
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button type="button" onClick={selectAllImportRows}
                      disabled={validImportRows.length === 0}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40">
                      Chọn tất cả
                    </button>
                    <button type="button" onClick={selectReadyImportRows}
                      disabled={readyImportRows.length === 0}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100 disabled:opacity-40">
                      Chọn dòng đã gắn hạng mục
                    </button>
                    <div className="flex items-center gap-1 text-xs text-gray-600">
                      <span>STT</span>
                      <input
                        type="number"
                        min={1}
                        value={rangeFrom}
                        onChange={(e) => setRangeFrom(e.target.value)}
                        placeholder="từ"
                        className="w-14 px-1.5 py-1 border border-gray-300 rounded"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        min={1}
                        value={rangeTo}
                        onChange={(e) => setRangeTo(e.target.value)}
                        placeholder="đến"
                        className="w-14 px-1.5 py-1 border border-gray-300 rounded"
                      />
                      <button type="button" onClick={selectImportRange}
                        className="px-2 py-1 rounded-lg border border-teal-200 text-teal-700 font-semibold hover:bg-teal-50">
                        Chọn dải
                      </button>
                    </div>
                    <button type="button" onClick={() => { setSelectedImportStts(new Set()); rememberImportAnchor(null); }}
                      disabled={selectedImportStts.size === 0}
                      className="text-xs px-2.5 py-1 rounded-lg text-gray-600 border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
                      Bỏ chọn
                    </button>
                    {shiftHeld && anchorIdx != null
                      ? <span className={`text-[11px] font-semibold ${anchorMode === 'remove' ? 'text-rose-700' : 'text-teal-700'}`}>
                        Shift đang giữ — {anchorMode === 'remove' ? 'bỏ chọn' : 'chọn'} từ dòng {excelRows[anchorIdx]?.stt} đến dòng bạn bấm. Thả Shift để chốt.
                      </span>
                      : <span className="text-[11px] text-gray-500">Bấm một dòng, giữ Shift rồi bấm dòng khác. Chưa thả Shift thì mọi lần bấm vẫn tính từ dòng đó.</span>}
                    <button type="button" onClick={() => setPinHangMucOpen(true)}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white text-teal-700 border border-teal-200 hover:bg-teal-50">
                      Chọn mục hay dùng
                    </button>
                    <button onClick={() => { setPasteText(''); setExcelRows([]); setSelectedImportStts(new Set()); rememberImportAnchor(null); resetImportTagMaps(); clearImportDuplicateState(); }}
                      className="text-xs text-gray-400 hover:text-red-500 flex items-center gap-1">
                      <X className="w-3 h-3" /> Xóa tất cả
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-lg border border-gray-200 flex-1">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-teal-600 text-white">
                        <th className="px-2 py-2 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={allValidSelected}
                            onChange={() => {
                              if (allValidSelected) setSelectedImportStts(new Set());
                              else selectAllImportRows();
                            }}
                            title="Chọn tất cả dòng"
                            className="accent-white w-4 h-4"
                          />
                        </th>
                        <th className="px-2 py-2 w-8 text-center">STT</th>
                        <th className="px-2 py-2 w-32 text-left">NGÀY GD</th>
                        <th className="px-2 py-2 w-56 text-left">DIỄN GIẢI</th>
                        <th className="px-2 py-2 w-24 text-right">NỢ (CHI)</th>
                        <th className="px-2 py-2 w-24 text-right">CÓ (THU)</th>
                        <th className="px-2 py-2 w-24 text-right">SỐ DƯ</th>
                        <th className="px-2 py-2 w-24 text-left">TK ĐỐI ỨNG</th>
                        <th className="px-2 py-2 w-40 text-left">CHỦ TK</th>
                        <th className="px-2 py-2 w-32 text-left font-mono">MÃ GD</th>
                        <th className="px-2 py-2 w-44 text-left bg-teal-700">HẠNG MỤC</th>
                        <th className="px-2 py-2 w-44 text-left bg-teal-700">KHÁCH HÀNG</th>
                        <th className="px-2 py-2 w-44 text-left bg-teal-700">ĐƠN VỊ SẢN XUẤT</th>
                        <th className="px-2 py-2 w-44 text-left bg-teal-700">NHÀ CUNG CẤP</th>
                        <th className="px-2 py-2 w-36 text-left bg-teal-700">SỐ HỢP ĐỒNG</th>
                        <th className="px-2 py-2 w-28 text-left bg-teal-700">GHI CHÚ</th>
                        <th className="px-2 py-2 w-16 text-center bg-teal-700">COPY</th>
                        <th className="px-2 py-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {excelRows.map((row, idx) => {
                        const khName = khachHangList.find(k => String(k.id) === row.khach_hang_id)?.ten_cong_ty || '';
                        const nccName =
                          nhaCungCapList.find((n) => String(n.id) === row.nha_cung_cap_id)?.ten_nha_cung_cap
                          || (nccResultsMap[row.stt] || []).find((n) => String(n.id) === row.nha_cung_cap_id)?.ten_nha_cung_cap
                          || '';
                        const selectedHd =
                          hopDongList.find(h => String(h.id) === row.hop_dong_id)
                          || (hdResultsMap[row.stt] || []).find(h => String(h.id) === row.hop_dong_id);
                        const hdSo = selectedHd?.so_hop_dong || '';
                        const hmOptions = hangMucOptionsForImportRow(row, hangMucList, importTaiKhoan?.pham_vi, hangMucUseCount, pinnedHangMucIds);
                        const isSelected = selectedImportStts.has(row.stt);
                        const showDoiTuong = showDoiTuongTagFields(row.hang_muc_thu_chi_id, hangMucList);
                        const isThu = row.ghi_co > 0;
                        const isChi = row.ghi_no > 0;
                        const isCopyOpen = copyDownOpen === row.stt;
                        const rowsBelow = excelRows.length - 1 - idx;
                        const isDuplicate = importDuplicateStts.has(row.stt);
                        const hasHangMuc = !!row.hang_muc_thu_chi_id;
                        const rowBg = !row.valid
                          ? 'bg-rose-50 hover:bg-rose-100'
                          : hasHangMuc
                            ? 'bg-emerald-50 hover:bg-emerald-100'
                            : 'bg-orange-50 hover:bg-orange-100';
                        const tagCellBg = !row.valid
                          ? 'bg-rose-100'
                          : hasHangMuc
                            ? 'bg-emerald-100'
                            : 'bg-orange-100';
                        const inShiftPreview = shiftHeld && anchorIdx != null && hoverIdx != null
                          && idx >= Math.min(anchorIdx, hoverIdx) && idx <= Math.max(anchorIdx, hoverIdx);
                        const shiftPreviewRing = anchorMode === 'remove' ? 'ring-rose-400' : 'ring-teal-300';
                        return (
                          <tr
                            key={row.stt}
                            className={`${rowBg} ${inShiftPreview ? `ring-2 ring-inset ${shiftPreviewRing}` : isSelected ? 'ring-2 ring-inset ring-teal-500' : ''} ${shiftHeld ? 'select-none' : ''}`}
                            onMouseDown={(e) => onImportRowMouseDown(e, idx)}
                            onClick={(e) => onImportRowClick(e, idx)}
                            onMouseEnter={() => { setHoverIdx(idx); onImportRowMouseEnter(idx); }}
                          >
                            <td
                              data-import-select=""
                              className="px-2 py-1 text-center cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                readOnly
                                className="accent-teal-600 w-4 h-4 pointer-events-none"
                              />
                            </td>
                            <td
                              data-import-select=""
                              className="px-2 py-1 text-center text-gray-500 cursor-pointer font-medium select-none"
                              title="Bấm để chọn một dòng. Giữ chuột và kéo đến dòng khác để chọn cả vùng"
                            >
                              {row.stt}
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap">
                              <span className={`text-xs font-medium ${row.ngay_iso ? 'text-teal-700' : 'text-red-500'}`}>
                                {row.ngay_gd || '—'}
                              </span>
                            </td>
                            <td className="px-2 py-1" style={{ maxWidth: 224 }}>
                              <div className="text-gray-800 break-words leading-tight">{row.dien_giai || <span className="italic text-red-400">Trống</span>}</div>
                              {isDuplicate && <div className="text-amber-700 text-[10px] font-medium">Trùng toàn bộ cột sao kê với giao dịch đã có hoặc dòng khác trong danh sách</div>}
                              {row.error && <div className="text-red-500 text-[10px]">{row.error}</div>}
                            </td>
                            <td className="px-2 py-1 text-right whitespace-nowrap">
                              {row.ghi_no > 0 ? <span className="font-medium text-red-600">{formatVND(row.ghi_no)}</span> : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-2 py-1 text-right whitespace-nowrap">
                              {row.ghi_co > 0 ? <span className="font-medium text-green-600">{formatVND(row.ghi_co)}</span> : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-2 py-1 text-right whitespace-nowrap text-gray-600">
                              {row.so_du > 0 ? formatVND(row.so_du) : '—'}
                            </td>
                            <td className="px-2 py-1 text-gray-600 font-mono text-[11px]">{row.tk_doi_ung || '—'}</td>
                            <td className="px-2 py-1 text-gray-600 text-[11px] break-words" style={{ maxWidth: 160 }}>{row.chu_tk || '—'}</td>
                            <td className="px-2 py-1 text-gray-700 font-mono text-[10px] whitespace-nowrap">{row.ma_giao_dich_ngan_hang || '—'}</td>
                            {/* Hạng mục — chọn trước KH/NCC/HĐ */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 160 }}>
                              <HangMucDropdown
                                value={row.hang_muc_thu_chi_id}
                                disabled={!importTaiKhoanId}
                                placeholder={importTaiKhoanId ? '— Hạng mục —' : 'Chọn TK trước'}
                                options={hmOptions}
                                onChange={(v) => updateExcelRow(row.stt, 'hang_muc_thu_chi_id', v)}
                                buttonClassName="w-full text-left text-xs px-1.5 py-1 border border-teal-200 rounded bg-white"
                              />
                            </td>
                            {/* KH — thu: KH+HĐ; chi HĐ/công trình: KH+NCC+HĐ */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 160 }}>
                              {showDoiTuong && (isThu || isChi) ? (
                                <div className="relative">
                                  <input type="text" value={khSearchMap[row.stt] !== undefined ? khSearchMap[row.stt] : khName}
                                    placeholder="Tìm khách..."
                                    className="w-full text-xs px-1.5 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white"
                                    onChange={e => {
                                      const v = e.target.value;
                                      setKhSearchMap(m => ({ ...m, [row.stt]: v }));
                                      setKhDropMap(m => ({ ...m, [row.stt]: true }));
                                      if (!v || (row.khach_hang_id && v !== khName)) {
                                        updateExcelRow(row.stt, 'khach_hang_id', '');
                                      }
                                      searchKhForRow(row.stt, v);
                                    }}
                                    onFocus={() => { setKhDropMap(m => ({ ...m, [row.stt]: true })); searchKhForRow(row.stt, khSearchMap[row.stt] || khName || ''); }}
                                    onBlur={() => setTimeout(() => setKhDropMap(m => ({ ...m, [row.stt]: false })), 200)}
                                  />
                                  {row.khach_hang_id && (
                                    <button type="button" onClick={() => { updateExcelRow(row.stt, 'khach_hang_id', ''); setKhSearchMap(m => ({ ...m, [row.stt]: '' })); }}
                                      className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-400">
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                  {khDropMap[row.stt] && (khResultsMap[row.stt] || []).length > 0 && (
                                    <div className="absolute left-0 top-full mt-0.5 z-50 bg-white border border-teal-200 rounded shadow-lg max-h-40 overflow-y-auto min-w-[180px]">
                                      {(khResultsMap[row.stt] || []).map(kh => (
                                        <button key={kh.id} type="button"
                                          className="w-full text-left px-2 py-1 text-xs hover:bg-teal-50 text-gray-800"
                                          onMouseDown={() => {
                                            updateExcelRow(row.stt, 'khach_hang_id', String(kh.id));
                                            setKhSearchMap(m => ({ ...m, [row.stt]: kh.ten_cong_ty }));
                                            setKhDropMap(m => ({ ...m, [row.stt]: false }));
                                          }}>{kh.ten_cong_ty}</button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-gray-300 text-xs px-1.5">—</span>
                              )}
                            </td>
                            {/* Đơn vị sản xuất — tìm theo tên NCC (lưu text) */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 160 }}>
                              {showDoiTuong && isChi ? (
                                <div className="relative" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                                  <input
                                    type="text"
                                    value={dvsxSearchMap[row.stt] !== undefined ? dvsxSearchMap[row.stt] : row.don_vi_san_xuat}
                                    placeholder="Tìm ĐVSX..."
                                    className="w-full text-xs px-1.5 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white"
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setDvsxSearchMap((m) => ({ ...m, [row.stt]: v }));
                                      setDvsxDropMap((m) => ({ ...m, [row.stt]: true }));
                                      if (!v || (row.don_vi_san_xuat && v !== row.don_vi_san_xuat)) {
                                        updateExcelRow(row.stt, 'don_vi_san_xuat', '');
                                      }
                                      searchDvsxForRow(row.stt, v);
                                    }}
                                    onFocus={() => {
                                      setDvsxDropMap((m) => ({ ...m, [row.stt]: true }));
                                      searchDvsxForRow(row.stt, dvsxSearchMap[row.stt] ?? row.don_vi_san_xuat ?? '');
                                    }}
                                    onBlur={() => setTimeout(() => setDvsxDropMap((m) => ({ ...m, [row.stt]: false })), 200)}
                                  />
                                  {row.don_vi_san_xuat && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateExcelRow(row.stt, 'don_vi_san_xuat', '');
                                        setDvsxSearchMap((m) => ({ ...m, [row.stt]: '' }));
                                      }}
                                      className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-400"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                  {dvsxDropMap[row.stt] && (dvsxResultsMap[row.stt] || []).length > 0 && (
                                    <div className="absolute left-0 top-full mt-0.5 z-50 bg-white border border-teal-200 rounded shadow-lg max-h-40 overflow-y-auto min-w-[180px]">
                                      {(dvsxResultsMap[row.stt] || []).map((ncc) => (
                                        <button
                                          key={ncc.id}
                                          type="button"
                                          className="w-full text-left px-2 py-1 text-xs hover:bg-teal-50 text-gray-800"
                                          onMouseDown={() => {
                                            updateExcelRow(row.stt, 'don_vi_san_xuat', ncc.ten_nha_cung_cap);
                                            setDvsxSearchMap((m) => ({ ...m, [row.stt]: ncc.ten_nha_cung_cap }));
                                            setDvsxDropMap((m) => ({ ...m, [row.stt]: false }));
                                          }}
                                        >
                                          {ncc.ten_nha_cung_cap}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-gray-300 text-xs px-1.5">—</span>
                              )}
                            </td>
                            {/* Nhà cung cấp — tìm theo tên, lưu id */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 160 }}>
                              {showDoiTuong && isChi ? (
                                <div className="relative" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                                  <input
                                    type="text"
                                    value={nccSearchMap[row.stt] !== undefined ? nccSearchMap[row.stt] : nccName}
                                    placeholder="Tìm NCC..."
                                    className="w-full text-xs px-1.5 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white"
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setNccSearchMap((m) => ({ ...m, [row.stt]: v }));
                                      setNccDropMap((m) => ({ ...m, [row.stt]: true }));
                                      if (!v || (row.nha_cung_cap_id && v !== nccName)) {
                                        updateExcelRow(row.stt, 'nha_cung_cap_id', '');
                                      }
                                      searchNccForRow(row.stt, v);
                                    }}
                                    onFocus={() => {
                                      setNccDropMap((m) => ({ ...m, [row.stt]: true }));
                                      searchNccForRow(row.stt, nccSearchMap[row.stt] || nccName || '');
                                    }}
                                    onBlur={() => setTimeout(() => setNccDropMap((m) => ({ ...m, [row.stt]: false })), 200)}
                                  />
                                  {row.nha_cung_cap_id && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateExcelRow(row.stt, 'nha_cung_cap_id', '');
                                        setNccSearchMap((m) => ({ ...m, [row.stt]: '' }));
                                      }}
                                      className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-400"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                  {nccDropMap[row.stt] && (nccResultsMap[row.stt] || []).length > 0 && (
                                    <div className="absolute left-0 top-full mt-0.5 z-50 bg-white border border-teal-200 rounded shadow-lg max-h-40 overflow-y-auto min-w-[180px]">
                                      {(nccResultsMap[row.stt] || []).map((ncc) => (
                                        <button
                                          key={ncc.id}
                                          type="button"
                                          className="w-full text-left px-2 py-1 text-xs hover:bg-teal-50 text-gray-800"
                                          onMouseDown={() => {
                                            updateExcelRow(row.stt, 'nha_cung_cap_id', String(ncc.id));
                                            setNccSearchMap((m) => ({ ...m, [row.stt]: ncc.ten_nha_cung_cap }));
                                            setNccDropMap((m) => ({ ...m, [row.stt]: false }));
                                          }}
                                        >
                                          {ncc.ten_nha_cung_cap}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-gray-300 text-xs px-1.5">—</span>
                              )}
                            </td>
                            {/* Số HĐ */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 130 }}>
                              {showDoiTuong && (isThu || isChi) ? (
                                <div className="relative">
                                  <input
                                    type="text"
                                    value={hdSearchMap[row.stt] !== undefined ? hdSearchMap[row.stt] : hdSo}
                                    placeholder="Tìm số HĐ..."
                                    className="w-full text-xs px-1.5 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white"
                                    onChange={e => {
                                      const v = e.target.value;
                                      setHdSearchMap(m => ({ ...m, [row.stt]: v }));
                                      setHdDropMap(m => ({ ...m, [row.stt]: true }));
                                      if (!v) updateExcelRow(row.stt, 'hop_dong_id', '');
                                      searchHdForRow(row.stt, v, row.khach_hang_id);
                                    }}
                                    onFocus={() => {
                                      setHdDropMap(m => ({ ...m, [row.stt]: true }));
                                      searchHdForRow(row.stt, hdSearchMap[row.stt] || hdSo || '', row.khach_hang_id);
                                    }}
                                    onBlur={() => setTimeout(() => setHdDropMap(m => ({ ...m, [row.stt]: false })), 200)}
                                  />
                                  {row.hop_dong_id && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateExcelRow(row.stt, 'hop_dong_id', '');
                                        setHdSearchMap(m => ({ ...m, [row.stt]: '' }));
                                      }}
                                      className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-400"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                  {hdDropMap[row.stt] && (hdResultsMap[row.stt] || []).length > 0 && (
                                    <div className="absolute left-0 top-full mt-0.5 z-50 bg-white border border-teal-200 rounded shadow-lg max-h-48 overflow-y-auto w-[420px] max-w-[min(420px,calc(100vw-2rem))]">
                                      <table className="w-full table-fixed text-xs border-collapse">
                                        <thead className="sticky top-0 bg-teal-50 z-10">
                                          <tr className="border-b border-teal-100 text-[10px] font-semibold text-teal-700 uppercase">
                                            <th className="text-left px-2 py-1.5 w-[42%]">Số HĐ</th>
                                            <th className="text-left px-2 py-1.5 w-[58%]">Dự án</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {(hdResultsMap[row.stt] || []).map(hd => (
                                            <tr
                                              key={hd.id}
                                              className="border-b border-gray-50 last:border-0 hover:bg-teal-50 cursor-pointer"
                                              onMouseDown={() => {
                                                updateExcelRow(row.stt, 'hop_dong_id', String(hd.id));
                                                setHdSearchMap(m => ({ ...m, [row.stt]: hd.so_hop_dong }));
                                                setHdDropMap(m => ({ ...m, [row.stt]: false }));
                                              }}
                                            >
                                              <td className="px-2 py-1.5 align-top">
                                                <span
                                                  className="block font-medium text-teal-800 truncate"
                                                  title={hd.so_hop_dong}
                                                >
                                                  {hd.so_hop_dong}
                                                </span>
                                              </td>
                                              <td className="px-2 py-1.5 align-top text-gray-600">
                                                <span className="block break-words leading-tight" title={hd.ten_du_an || undefined}>
                                                  {hd.ten_du_an || '—'}
                                                </span>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-gray-300 text-xs px-1.5">—</span>
                              )}
                            </td>
                            {/* Ghi chú */}
                            <td className={`px-1 py-1 ${tagCellBg}`} style={{ minWidth: 110 }}>
                              <input type="text" value={row.ghi_chu} onChange={e => updateExcelRow(row.stt, 'ghi_chu', e.target.value)}
                                className="w-full text-xs px-1.5 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white" placeholder="Ghi chú..." />
                            </td>
                            {/* Copy tag xuống */}
                            <td className={`px-1 py-1 text-center relative ${tagCellBg}`}>
                              {rowsBelow > 0 && (
                                <div className="relative inline-block" data-copy-down-root>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCopyDownOpen(isCopyOpen ? null : row.stt);
                                    }}
                                    className="flex items-center gap-0.5 px-1.5 py-1 rounded text-xs font-medium bg-teal-100 text-teal-700 hover:bg-teal-200 transition-colors whitespace-nowrap"
                                  >
                                    Copy <ChevronDown className="w-3 h-3" />
                                  </button>
                                  {isCopyOpen && (
                                    <div
                                      className="absolute right-0 top-full mt-1 z-50 bg-white border border-teal-200 rounded-lg shadow-lg p-2 min-w-[160px]"
                                      onMouseDown={(e) => e.stopPropagation()}
                                    >
                                      <p className="text-[10px] text-gray-500 mb-1.5 font-medium">Copy tag xuống:</p>
                                      <button type="button" onMouseDown={() => copyTagsDown(idx, 1)} className="w-full text-left px-2 py-1 text-xs rounded hover:bg-teal-50 text-gray-700">1 dòng</button>
                                      {rowsBelow >= 3 && <button type="button" onMouseDown={() => copyTagsDown(idx, 3)} className="w-full text-left px-2 py-1 text-xs rounded hover:bg-teal-50 text-gray-700">3 dòng</button>}
                                      {rowsBelow >= 5 && <button type="button" onMouseDown={() => copyTagsDown(idx, 5)} className="w-full text-left px-2 py-1 text-xs rounded hover:bg-teal-50 text-gray-700">5 dòng</button>}
                                      <button type="button" onMouseDown={() => copyTagsDown(idx, rowsBelow)} className="w-full text-left px-2 py-1 text-xs rounded hover:bg-teal-50 text-teal-700 font-medium">Tất cả ({rowsBelow})</button>
                                      <hr className="my-1 border-gray-100" />
                                      <div className="flex items-center gap-1">
                                        <input type="number" min={1} max={rowsBelow} value={copyDownCount}
                                          onChange={e => setCopyDownCount(Math.max(1, Math.min(rowsBelow, Number(e.target.value))))}
                                          className="w-12 text-xs px-1.5 py-0.5 border border-gray-200 rounded focus:outline-none" />
                                        <button type="button" onMouseDown={() => copyTagsDown(idx, copyDownCount)} className="flex-1 text-xs px-1.5 py-0.5 bg-teal-600 text-white rounded hover:bg-teal-700">OK</button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-1 py-1 text-center">
                              <button onClick={() => {
                                setExcelRows(prev => prev.filter(r => r.stt !== row.stt));
                                setSelectedImportStts((prev) => {
                                  const next = new Set(prev);
                                  next.delete(row.stt);
                                  return next;
                                });
                              }}
                                className="p-0.5 rounded text-gray-300 hover:text-red-500 hover:bg-red-50">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-400">
                <div className="text-center">
                  <FileSpreadsheet className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Dán dữ liệu Excel và nhấn "Bóc tách" để bắt đầu</p>
                </div>
              </div>
            )}
          </div>

          <div className="flex-shrink-0 px-5 py-3 border-t border-gray-200 bg-gray-50 flex items-center gap-3">
            <button onClick={handleImportExcel} disabled={importing || importButtonCount === 0 || !importTaiKhoanId}
              className="flex items-center gap-2 px-5 py-2 bg-teal-600 text-white rounded-lg text-sm font-bold hover:bg-teal-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">
              <Save className="w-4 h-4" />
              {importing ? 'Đang nhập...' : importButtonLabel}
            </button>
            {!importTaiKhoanId && <span className="text-xs text-amber-600 font-medium">Vui lòng chọn tài khoản trước</span>}
            <button onClick={() => { setShowImport(false); setPasteText(''); setExcelRows([]); setSelectedImportStts(new Set()); resetImportTagMaps(); clearImportDuplicateState(); }}
              className="ml-auto flex items-center gap-2 px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-100">
              <X className="w-4 h-4" /> Đóng
            </button>
          </div>
        </div>
      )}

      {/* ── Filters ────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-lg border border-gray-200 text-[11px] px-2.5 py-1.5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-1.5 gap-y-1.5">
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Từ ngày</label>
            <input type="date" value={sanitizeInputDateValue(filters.dateFrom)} onChange={e => setFilters(f => ({ ...f, dateFrom: sanitizeInputDateValue(e.target.value) }))} className="input-field w-full !text-[11px] !py-1 !h-7" />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Đến ngày</label>
            <input type="date" value={sanitizeInputDateValue(filters.dateTo)} onChange={e => setFilters(f => ({ ...f, dateTo: sanitizeInputDateValue(e.target.value) }))} className="input-field w-full !text-[11px] !py-1 !h-7" />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Loại GD</label>
            <select value={filters.loai_giao_dich} onChange={e => setFilters(f => ({ ...f, loai_giao_dich: e.target.value }))} className="select-field w-full !text-[11px] !py-1 !h-7">
              <option value="">Tất cả</option>
              <option value="thu">Thu</option>
              <option value="chi">Chi</option>
              <option value="chuyen_khoan_noi_bo">CK nội bộ</option>
              <option value="dieu_chinh_so_du">Điều chỉnh</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Tài khoản</label>
            <select value={filters.tai_khoan_tien_id} onChange={e => setFilters(f => ({ ...f, tai_khoan_tien_id: e.target.value }))} className="select-field w-full !text-[11px] !py-1 !h-7">
              <option value="">Tất cả</option>
              {taiKhoanList.map(tk => <option key={tk.id} value={tk.id}>{tk.ten_tai_khoan}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Phạm vi</label>
            <select value={filters.pham_vi} onChange={e => setFilters(f => ({ ...f, pham_vi: e.target.value }))} className="select-field w-full !text-[11px] !py-1 !h-7">
              <option value="">Tất cả</option>
              <option value="cong_ty">Công ty</option>
              <option value="ca_nhan">Cá nhân</option>
              <option value="oto">Ô tô</option>
              <option value="vay_no">Vay nợ</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between gap-1 mb-0.5">
              <label className="block text-[10px] font-medium text-gray-500">Hạng mục</label>
              <button type="button" onClick={() => setPinHangMucOpen(true)} className="text-[10px] font-semibold text-teal-700 hover:text-teal-900">
                Hay dùng
              </button>
            </div>
            <HangMucDropdown
              value={filters.hang_muc_thu_chi_id}
              placeholder="Tất cả"
              allowClear
              options={buildHangMucOptions(hangMucList, { useCount: hangMucUseCount, pinnedIds: pinnedHangMucIds })}
              onChange={(v) => setFilters(f => ({ ...f, hang_muc_thu_chi_id: v }))}
              buttonClassName="select-field w-full text-left !text-[11px] !py-1 !h-7"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Khách hàng</label>
            <KhachHangFilterField
              value={filters.khach_hang_id}
              onChange={(id) => setFilters(f => ({ ...f, khach_hang_id: id, hop_dong_id: '' }))}
              placeholder="Tìm KH..."
              className="w-full [&_input]:!text-[11px] [&_input]:!py-1 [&_input]:!h-7 [&_input]:!pl-7"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Số hợp đồng</label>
            <select
              value={filters.hop_dong_id}
              onChange={(e) => setFilters((f) => ({ ...f, hop_dong_id: e.target.value }))}
              disabled={!filters.khach_hang_id}
              className="select-field w-full !text-[11px] !py-1 !h-7 disabled:bg-gray-50 disabled:text-gray-400"
              title={!filters.khach_hang_id ? 'Chọn khách hàng trước' : undefined}
            >
              <option value="">
                {!filters.khach_hang_id ? 'Chọn KH trước' : 'Tất cả'}
              </option>
              {filterHopDongOptions.map((hd) => (
                <option key={hd.id} value={hd.id}>
                  {hd.so_hop_dong}{hd.ten_du_an ? ` — ${hd.ten_du_an}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Đơn vị sản xuất</label>
            <NhaCungCapFilterField
              value={filters.don_vi_san_xuat}
              valueMode="name"
              onChange={(ten) => setFilters((f) => ({ ...f, don_vi_san_xuat: ten }))}
              options={nhaCungCapList}
              placeholder="Tìm ĐVSX..."
              emptyLabel="Không tìm thấy đơn vị sản xuất"
              clearTitle="Xóa lọc đơn vị sản xuất"
              className="w-full [&_input]:!text-[11px] [&_input]:!py-1 [&_input]:!h-7 [&_input]:!pl-7"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Nhà cung cấp</label>
            <NhaCungCapFilterField
              value={filters.nha_cung_cap_id}
              onChange={(id) => setFilters((f) => ({ ...f, nha_cung_cap_id: id }))}
              options={nhaCungCapList}
              placeholder="Tìm NCC..."
              className="w-full [&_input]:!text-[11px] [&_input]:!py-1 [&_input]:!h-7 [&_input]:!pl-7"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Chủ TK đối ứng</label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={filters.ten_tai_khoan_doi_ung}
                onChange={(e) => setFilters((f) => ({ ...f, ten_tai_khoan_doi_ung: e.target.value }))}
                placeholder="Tìm chủ TK..."
                className="input-field w-full !text-[11px] !py-1 !h-7 !pl-7"
                onKeyDown={(e) => { if (e.key === 'Enter') applyFilters(); }}
              />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Tìm kiếm</label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
              <input type="text" value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
                placeholder="Mô tả, KH, ĐVSX..." className="input-field w-full !text-[11px] !py-1 !h-7 !pl-7"
                onKeyDown={(e) => { if (e.key === 'Enter') applyFilters(); }}
              />
            </div>
          </div>
          <div className="flex items-end gap-1.5">
            <button type="button" className="btn-primary !text-[11px] !px-2 !py-1 !h-7" onClick={applyFilters}>Áp dụng</button>
            {hasActiveFilters && (
              <button type="button" className="btn-secondary !text-[11px] !px-2 !py-1 !h-7" onClick={clearFilters}>Xóa</button>
            )}
          </div>
        </div>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center">
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </div>
      )}

      {/* ── Transaction list ───────────────────────────────────────────────── */}
      {loading || data.length > 0 ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <SortHeader column="ngay_giao_dich" label="Ngày GD" />
                  <SortHeader column="loai_giao_dich" label="Loại" />
                  <SortHeader column="mo_ta_giao_dich" label="Mô tả" />
                  <SortHeader column="ten_cong_ty" label="Đối tượng" />
                  <SortHeader column="don_vi_san_xuat" label="Đơn vị sản xuất" />
                  <SortHeader column="ten_nha_cung_cap" label="Nhà cung cấp" />
                  <SortHeader column="so_hop_dong" label="Hợp đồng" />
                  <SortHeader column="ten_tai_khoan" label="Tài khoản" />
                  <SortHeader column="ten_hang_muc" label="Hạng mục" />
                  <SortHeader column="ten_tai_khoan_doi_ung" label="Chủ TK đối ứng" />
                  <SortHeader column="thu" label="Thu" align="right" />
                  <SortHeader column="chi" label="Chi" align="right" />
                  <SortHeader column="so_du_sau_giao_dich" label="Số dư" align="right" />
                  <SortHeader column="ghi_chu" label="Ghi chú" />
                  {isAdmin() && <th className="px-2 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider bg-gray-50 w-16"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {loading ? (
                  <tr>
                    <td colSpan={isAdmin() ? 15 : 14} className="py-12 text-center">
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                        <p className="text-sm text-gray-500">Đang tải...</p>
                      </div>
                    </td>
                  </tr>
                ) : data.map(row => {
                  const ckChieu = row.loai_giao_dich === 'chuyen_khoan_noi_bo'
                    ? resolveCkChieu(row, taiKhoanList, allFilteredRows)
                    : null;
                  const ckCounterpart = ckChieu
                    ? resolveCkCounterpartName(row, taiKhoanList, allFilteredRows, ckChieu)
                    : '';
                  return (
                  <tr key={row.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-2 py-1.5 text-xs text-gray-500 whitespace-nowrap">
                      {formatDateTime(row.ngay_giao_dich)}
                    </td>
                    <td className="px-2 py-1.5 text-xs whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${LOAI_GD_COLOR[row.loai_giao_dich]}`}>
                        {row.loai_giao_dich === 'thu' && <ArrowUpRight className="w-3 h-3" />}
                        {row.loai_giao_dich === 'chi' && <ArrowDownRight className="w-3 h-3" />}
                        {row.loai_giao_dich === 'chuyen_khoan_noi_bo' && <ArrowLeftRight className="w-3 h-3" />}
                        {row.loai_giao_dich === 'dieu_chinh_so_du' && <Settings2 className="w-3 h-3" />}
                        {LOAI_GD_LABEL[row.loai_giao_dich]}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-900 max-w-[240px]">
                      <span className="font-medium leading-snug">{row.mo_ta_giao_dich || '--'}</span>
                      {row.loai_giao_dich === 'chuyen_khoan_noi_bo' && ckCounterpart && (
                        <div className={`mt-0.5 ${ckChieu === 'thu' ? 'text-green-600' : 'text-red-600'}`}>
                          {ckChieu === 'thu' ? '←' : '→'} {ckCounterpart}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-700 max-w-[160px]">
                      {row.ten_cong_ty || row.ten_doi_tuong || '--'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-700 max-w-[160px]">
                      {row.don_vi_san_xuat || '--'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-700 max-w-[160px]">
                      {row.ten_nha_cung_cap || '--'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-600 whitespace-nowrap">
                      {row.so_hop_dong || row.so_hop_dong_mua || '--'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-700 whitespace-nowrap">
                      {getTaiKhoanLabel(row.tai_khoan_tien_id)}
                    </td>
                    <td className="px-2 py-1.5 text-xs whitespace-nowrap">
                      {row.ten_hang_muc ? (
                        <span className="text-gray-600">{row.ten_hang_muc}</span>
                      ) : (
                        <span className="text-amber-500 italic">Chưa phân loại</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-700 max-w-[160px]">
                      {row.ten_tai_khoan_doi_ung || '--'}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right whitespace-nowrap">
                      {row.loai_giao_dich === 'thu' || ckChieu === 'thu'
                        ? <span className="font-semibold text-green-600">{formatVND(row.so_tien)}</span>
                        : <span className="text-gray-300">--</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right whitespace-nowrap">
                      {row.loai_giao_dich === 'chi' || ckChieu === 'chi'
                        ? <span className="font-semibold text-red-600">{formatVND(row.so_tien)}</span>
                        : <span className="text-gray-300">--</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-right whitespace-nowrap font-medium text-gray-800">
                      {row.so_du_sau_giao_dich != null && Number.isFinite(Number(row.so_du_sau_giao_dich))
                        ? formatVND(Number(row.so_du_sau_giao_dich))
                        : <span className="text-gray-300">--</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-gray-500 max-w-[140px]">
                      {row.ghi_chu || '--'}
                    </td>
                    {isAdmin() && (
                      <td className="px-2 py-1.5 text-xs">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => openEditModal(row)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-primary-50 transition-colors" title="Sửa">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => setDeleteTarget(row)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="Xóa">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
          )}
        </div>
      ) : (
        <EmptyState
          icon={Banknote}
          title="Chưa có giao dịch"
          description="Bắt đầu thêm giao dịch thu chi để quản lý dòng tiền"
          action={{ label: 'Thêm giao dịch', onClick: openAddModal }}
        />
      )}

      {/* ── Add/Edit Modal ─────────────────────────────────────────────────── */}
      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Sửa giao dịch' : 'Thêm giao dịch'}
        panelClassName="max-w-3xl sm:max-w-4xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>Hủy</button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Loại giao dịch */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Loại giao dịch <span className="text-red-500">*</span></label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['thu', 'chi', 'chuyen_khoan_noi_bo', 'dieu_chinh_so_du'] as LoaiGiaoDich[]).map(loai => (
                <button key={loai} type="button"
                  onClick={() => setForm(f => ({ ...f, loai_giao_dich: loai, hang_muc_thu_chi_id: '', tai_khoan_nhan_id: '' }))}
                  className={`flex flex-col items-center gap-1 px-3 py-2.5 rounded-lg border-2 text-xs font-medium transition-colors ${form.loai_giao_dich === loai
                    ? loai === 'thu' ? 'border-green-500 bg-green-50 text-green-700'
                      : loai === 'chi' ? 'border-red-500 bg-red-50 text-red-700'
                        : loai === 'chuyen_khoan_noi_bo' ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-amber-500 bg-amber-50 text-amber-700'
                    : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                  {loai === 'thu' && <ArrowUpRight className="w-4 h-4" />}
                  {loai === 'chi' && <ArrowDownRight className="w-4 h-4" />}
                  {loai === 'chuyen_khoan_noi_bo' && <ArrowLeftRight className="w-4 h-4" />}
                  {loai === 'dieu_chinh_so_du' && <Settings2 className="w-4 h-4" />}
                  {LOAI_GD_LABEL[loai]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Ngày giao dịch */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Ngày giao dịch <span className="text-red-500">*</span></label>
              <input type="date" value={sanitizeInputDateValue(form.ngay_giao_dich) || getTodayInputValue()}
                onChange={e => setForm(f => ({ ...f, ngay_giao_dich: sanitizeInputDateValue(e.target.value) || getTodayInputValue() }))} className="input-field w-full" />
            </div>

            {/* Số tiền */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Số tiền <span className="text-red-500">*</span></label>
              <NumInput
                value={form.so_tien}
                onChange={(v) => setForm(f => ({ ...f, so_tien: v }))}
                className="input-field w-full text-right"
                min={0}
                isInteger
                format="money"
              />
            </div>
          </div>

          <div className={`grid grid-cols-1 gap-4 ${form.loai_giao_dich === 'chuyen_khoan_noi_bo' ? 'sm:grid-cols-2' : ''}`}>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {form.loai_giao_dich === 'chuyen_khoan_noi_bo' ? 'Tài khoản nguồn' : 'Tài khoản tiền'} <span className="text-red-500">*</span>
              </label>
              <select value={form.tai_khoan_tien_id}
                onChange={e => {
                  const newTkId = e.target.value;
                  const newTk = taiKhoanList.find(t => String(t.id) === newTkId);
                  setForm((f) => {
                    const stillValid = !f.hang_muc_thu_chi_id || filterHangMucForContext(
                      hangMucList, f.loai_giao_dich, newTk?.pham_vi, f.hang_muc_thu_chi_id,
                    ).some(h => String(h.id) === f.hang_muc_thu_chi_id);
                    return {
                      ...f,
                      tai_khoan_tien_id: newTkId,
                      hang_muc_thu_chi_id: stillValid ? f.hang_muc_thu_chi_id : '',
                      ...(stillValid ? {} : { khach_hang_id: '', hop_dong_id: '', don_vi_san_xuat: '', nha_cung_cap_id: '', hop_dong_mua_id: '' }),
                    };
                  });
                }}
                className="select-field w-full">
                <option value="">-- Chọn tài khoản --</option>
                {taiKhoanList.map(tk => <option key={tk.id} value={tk.id}>{tk.ten_tai_khoan}</option>)}
              </select>
            </div>

            {form.loai_giao_dich === 'chuyen_khoan_noi_bo' && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tài khoản nhận</label>
                <select value={form.tai_khoan_nhan_id}
                  onChange={e => setForm(f => ({ ...f, tai_khoan_nhan_id: e.target.value }))} className="select-field w-full">
                  <option value="">-- Chọn tài khoản nhận --</option>
                  {taiKhoanList.filter(tk => String(tk.id) !== form.tai_khoan_tien_id).map(tk => (
                    <option key={tk.id} value={tk.id}>{tk.ten_tai_khoan}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {isTpBankAccount(formTaiKhoan) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Mã giao dịch ngân hàng <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.ma_giao_dich_ngan_hang}
                  onChange={(e) => setForm((f) => ({ ...f, ma_giao_dich_ngan_hang: e.target.value }))}
                  className="input-field w-full font-mono text-sm"
                  placeholder="VD: 031ITC3263440071"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Số dư sau giao dịch <span className="text-red-500">*</span>
                </label>
                <NumInput
                  value={form.so_du_sau_giao_dich === '' ? 0 : Number(form.so_du_sau_giao_dich) || 0}
                  onChange={(v) => setForm((f) => ({ ...f, so_du_sau_giao_dich: String(v) }))}
                  className="input-field w-full text-right"
                  isInteger
                  format="money"
                />
                <p className="mt-1 text-[11px] text-amber-800">Bắt buộc với TK TP Cá nhân / TPBank công ty</p>
              </div>
            </div>
          )}

          <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-sm font-medium text-gray-700">Hạng mục thu chi</label>
                <button type="button" onClick={() => setPinHangMucOpen(true)} className="text-xs font-semibold text-teal-700 hover:text-teal-900">
                  Chọn mục hay dùng
                </button>
              </div>
              <HangMucDropdown
                value={form.hang_muc_thu_chi_id}
                placeholder="-- Chọn hạng mục --"
                options={hangMucOptions}
                buttonClassName="select-field w-full text-left"
                onChange={(v) => {
                  setForm((f) => {
                    const wasShow = showDoiTuongTagFields(f.hang_muc_thu_chi_id, hangMucList);
                    const nowShow = showDoiTuongTagFields(v, hangMucList);
                    const isCk = isHangMucChuyenKhoanNoiBo(v, hangMucList);
                    const leavingCk = f.loai_giao_dich === 'chuyen_khoan_noi_bo' && !isCk;
                    return {
                      ...f,
                      hang_muc_thu_chi_id: v,
                      loai_giao_dich: isCk
                        ? 'chuyen_khoan_noi_bo'
                        : leavingCk
                          ? 'chi'
                          : f.loai_giao_dich,
                      ...(leavingCk ? { tai_khoan_nhan_id: '' } : {}),
                      ...(wasShow !== nowShow
                        ? { khach_hang_id: '', hop_dong_id: '', don_vi_san_xuat: '', nha_cung_cap_id: '', hop_dong_mua_id: '' }
                        : {}),
                    };
                  });
                }}
              />
              {isPersonalTaiKhoan && form.loai_giao_dich === 'thu' && (
                <p className="mt-1 text-xs text-violet-600">
                  Tài khoản cá nhân: ưu tiên Vay nợ / Thu khác / Chuyển khoản nội bộ
                </p>
              )}
              {isPersonalTaiKhoan && form.loai_giao_dich === 'chi' && (
                <p className="mt-1 text-xs text-violet-600">
                  Tài khoản cá nhân: ưu tiên Chi phí cá nhân, Chi phí ô tô, Chuyển khoản nội bộ
                </p>
              )}
              {hangMucOptions.length === 0 && (
                <p className="mt-1 text-xs text-amber-600">Chưa có hạng mục phù hợp — hãy chọn loại giao dịch và tài khoản</p>
              )}
          </div>

          {/* Mô tả */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mô tả giao dịch</label>
            <input type="text" value={form.mo_ta_giao_dich}
              onChange={e => setForm(f => ({ ...f, mo_ta_giao_dich: e.target.value }))}
              className="input-field w-full" placeholder="Nhập mô tả..." />
          </div>

          {/* Đối tượng — theo loại giao dịch và hạng mục */}
              {form.loai_giao_dich === 'thu' && showKhHopDongThu && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Khách hàng</label>
                <KhachHangFilterField
                  value={form.khach_hang_id}
                  onChange={(id) => setForm((f) => ({ ...f, khach_hang_id: id, hop_dong_id: '' }))}
                  placeholder="Tìm khách hàng..."
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Hợp đồng bán</label>
                <select value={form.hop_dong_id}
                  onChange={e => setForm(f => ({ ...f, hop_dong_id: e.target.value }))} className="select-field w-full"
                  disabled={!form.khach_hang_id}>
                  <option value="">{!form.khach_hang_id ? 'Chọn KH trước' : '-- Hợp đồng --'}</option>
                  {hopDongFiltered.map(hd => <option key={hd.id} value={hd.id}>{hd.so_hop_dong}</option>)}
                </select>
              </div>
            </div>
          )}

          {form.loai_giao_dich === 'chi' && (
            <div className="space-y-4">
              {showKhHopDongChi && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Khách hàng</label>
                    <KhachHangFilterField
                      value={form.khach_hang_id}
                      onChange={(id) => setForm((f) => ({ ...f, khach_hang_id: id, hop_dong_id: '' }))}
                      placeholder="Tìm khách hàng..."
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Hợp đồng bán</label>
                    <select value={form.hop_dong_id}
                      onChange={e => setForm(f => ({ ...f, hop_dong_id: e.target.value }))} className="select-field w-full"
                      disabled={!form.khach_hang_id}>
                      <option value="">{!form.khach_hang_id ? 'Chọn KH trước' : '-- Hợp đồng --'}</option>
                      {hopDongFiltered.map(hd => <option key={hd.id} value={hd.id}>{hd.so_hop_dong}</option>)}
                    </select>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Đơn vị sản xuất</label>
                  <NhaCungCapFilterField
                    value={form.don_vi_san_xuat}
                    valueMode="name"
                    onChange={(ten) => setForm((f) => ({ ...f, don_vi_san_xuat: ten }))}
                    options={nhaCungCapList}
                    placeholder="Gõ tên để tìm đơn vị sản xuất..."
                    emptyLabel="Không tìm thấy đơn vị sản xuất"
                    clearTitle="Xóa đơn vị sản xuất"
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nhà cung cấp</label>
                  <NhaCungCapFilterField
                    value={form.nha_cung_cap_id}
                    valueMode="id"
                    onChange={(id) =>
                      setForm((f) => ({
                        ...f,
                        nha_cung_cap_id: id,
                        hop_dong_mua_id: '',
                      }))
                    }
                    options={nhaCungCapList}
                    placeholder="Gõ tên để tìm nhà cung cấp..."
                    emptyLabel="Không tìm thấy nhà cung cấp"
                    clearTitle="Xóa nhà cung cấp"
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Hợp đồng mua</label>
                  <select
                    value={form.hop_dong_mua_id}
                    onChange={(e) => setForm((f) => ({ ...f, hop_dong_mua_id: e.target.value }))}
                    className="select-field w-full"
                  >
                    <option value="">
                      {form.nha_cung_cap_id ? '-- Hợp đồng mua --' : 'Chọn NCC trước'}
                    </option>
                    {hopDongMuaList
                      .filter(
                        (hdm) =>
                          !form.nha_cung_cap_id ||
                          String(hdm.nha_cung_cap_id) === form.nha_cung_cap_id,
                      )
                      .map((hdm) => (
                        <option key={hdm.id} value={hdm.id}>
                          {hdm.so_hop_dong}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TK đối ứng */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Số TK đối ứng</label>
              <input type="text" value={form.so_tai_khoan_doi_ung}
                onChange={e => setForm(f => ({ ...f, so_tai_khoan_doi_ung: e.target.value }))}
                className="input-field w-full" placeholder="Số tài khoản..." />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Chủ TK đối ứng</label>
              <input type="text" value={form.ten_tai_khoan_doi_ung}
                onChange={e => setForm(f => ({ ...f, ten_tai_khoan_doi_ung: e.target.value }))}
                className="input-field w-full" placeholder="Tên chủ tài khoản..." />
            </div>
          </div>

          {/* Ghi chú – bắt buộc khi dieu_chinh_so_du */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Ghi chú {form.loai_giao_dich === 'dieu_chinh_so_du' && <span className="text-red-500">* (bắt buộc lý do)</span>}
            </label>
            <textarea value={form.ghi_chu}
              onChange={e => setForm(f => ({ ...f, ghi_chu: e.target.value }))}
              className="input-field w-full" rows={2} placeholder="Ghi chú (tùy chọn)" />
          </div>

          {/* Trạng thái */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Trạng thái</label>
            <select value={form.trang_thai} onChange={e => setForm(f => ({ ...f, trang_thai: e.target.value }))} className="select-field w-full">
              <option value="hoan_thanh">Hoàn thành</option>
              <option value="cho_doi_soat">Chờ đối soát</option>
              <option value="loi">Lỗi</option>
            </select>
          </div>
        </div>
      </Modal>

      {/* ── Import duplicate dialog ────────────────────────────────────────── */}
      <Modal
        open={importDupDialogOpen}
        onOpenChange={open => { if (!open) setImportDupDialogOpen(false); }}
        title="Phát hiện giao dịch trùng"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setImportDupDialogOpen(false)}>
              Quay lại sửa
            </button>
            <button
              className="btn-primary"
              onClick={handleImportSkipDuplicates}
              disabled={importing || importSaveableCount === 0}
            >
              {importing
                ? 'Đang lưu...'
                : importSaveableCount > 0
                  ? `Loại bỏ ${importDuplicates.length} trùng, lưu ${importSaveableCount} giao dịch`
                  : 'Không có giao dịch để lưu'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Có <span className="font-semibold text-amber-700">{importDuplicates.length}</span> giao dịch trùng
            (<strong>tất cả các cột sao kê</strong> giống hệt dữ liệu đã có hoặc dòng khác trong danh sách).
            Bạn có thể <span className="font-medium">quay lại sửa</span> hoặc{' '}
            <span className="font-medium">loại bỏ các giao dịch trùng</span> rồi lưu phần còn lại.
          </p>
          <div className="max-h-52 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/50 divide-y divide-amber-100">
            {importDuplicates.map(d => (
              <div key={d.stt} className="px-3 py-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-700">Dòng {d.stt}</span>
                  <span className="font-mono text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">{d.ma_giao_dich_ngan_hang}</span>
                  <span className="text-gray-500">{d.ngay_gd}</span>
                  <span className="font-medium text-gray-800">{formatVND(d.so_tien)}</span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    d.reason === 'he_thong' ? 'bg-orange-100 text-orange-700' : 'bg-yellow-100 text-yellow-800'
                  }`}>
                    {d.reason === 'he_thong' ? 'Đã có trong hệ thống' : 'Trùng trong danh sách'}
                  </span>
                </div>
                <p className="mt-0.5 text-gray-600 truncate" title={d.dien_giai}>{d.dien_giai}</p>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={pinHangMucOpen}
        onOpenChange={setPinHangMucOpen}
        title="Chọn mục nhỏ cho Hay dùng"
        panelClassName="max-w-2xl"
        footer={
          <button type="button" className="btn-primary" onClick={() => setPinHangMucOpen(false)}>
            Xong
          </button>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Chọn các mục nhỏ. Chúng hiện ở đầu dropdown hạng mục, vẫn chia theo hạng mục lớn.
            Bỏ hết lựa chọn thì nhóm Hay dùng trở lại theo mục bạn dùng nhiều.
          </p>
          <input
            type="text"
            value={pinSearch}
            onChange={(e) => setPinSearch(e.target.value)}
            placeholder="Tìm mục nhỏ..."
            className="input-field w-full text-sm"
          />
          <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100">
            {pinLeafGroups.length === 0 ? (
              <p className="px-3 py-4 text-sm text-gray-400">Không có mục nhỏ phù hợp</p>
            ) : pinLeafGroups.map((group) => (
              <div key={group.root.id} className="px-3 py-2">
                <p className="text-xs font-bold text-teal-800 mb-1">{group.root.ten_hang_muc}</p>
                <div className="space-y-1">
                  {group.items.map((hm) => (
                    <label key={hm.id} className="flex items-center gap-2 text-sm text-gray-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pinnedHangMucIds.includes(hm.id)}
                        onChange={() => togglePinnedHangMuc(hm.id)}
                        className="accent-teal-600"
                      />
                      <span>{hm.ten_hang_muc}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500">Đã chọn {pinnedHangMucIds.length} mục</p>
        </div>
      </Modal>

      {/* ── Delete Dialog ──────────────────────────────────────────────────── */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={open => { if (!open) setDeleteTarget(null); }}
        title="Xóa giao dịch"
        description={`Bạn có chắc muốn xóa giao dịch "${deleteTarget?.mo_ta_giao_dich}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
