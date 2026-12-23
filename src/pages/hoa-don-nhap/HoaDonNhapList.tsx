import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hoaDonNhapApi, hopDongMuaApi, nhaCungCapApi, vatTuApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import {
  formatVND,
  formatDate,
  formatNumber,
  toInputDateValue,
  getTodayInputValue,
  generateSoHopDongMua,
} from '../../lib/utils';
import { matchNhaCungCapByTen, parseHoaDonDienTuXml } from '../../lib/parseHoaDonXml';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import NhaCungCapFilterField from '../../components/shared/NhaCungCapFilterField';
import VatTuFilterField from '../../components/shared/VatTuFilterField';
import HoaDonNhapViewModal from './HoaDonNhapViewModal';
import HopDongMuaViewModal from '../hop-dong-mua/HopDongMuaViewModal';
import {
  FileInput,
  FileUp,
  Plus,
  Pencil,
  Trash2,
  Eye,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  PackagePlus,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import type { HoaDonNhap, HoaDonNhapChiTiet, NhaCungCap, HopDongMua, VatTu } from '../../types';

const PAGE_SIZE = 10;

/** Modal xem hóa đơn nhập / hợp đồng mua: khoảng 4/5 màn hình. */
const VIEW_MODAL_PANEL =
  'w-full sm:w-[80vw] sm:max-w-[80vw] h-[80dvh] sm:h-[80vh] max-h-[80dvh] sm:max-h-[80vh]';

type HoaDonNhapListRow = HoaDonNhap & {
  ten_nha_cung_cap?: string;
  so_hop_dong_mua?: string;
  so_hop_dong_mua_lien_quan?: string;
  hop_dong_mua_ids_lien_quan?: string;
  ten_du_an?: string | null;
  hop_dong_mua?: { so_hop_dong?: string };
};

function tenDuAnCuaHoaDon(hdn: HoaDonNhapListRow): string {
  return String(hdn.ten_du_an || '').trim();
}

function hopDongMuaCuaHoaDon(hdn: HoaDonNhapListRow): Array<{ id: number; so: string }> {
  const items: Array<{ id: number; so: string }> = [];
  const seen = new Set<number>();
  const primaryId = Number(hdn.hop_dong_mua_id) || 0;
  const primarySo = String(hdn.so_hop_dong_mua || hdn.hop_dong_mua?.so_hop_dong || '').trim();
  if (primaryId > 0) {
    items.push({ id: primaryId, so: primarySo || `#${primaryId}` });
    seen.add(primaryId);
  }
  const relatedIds = String(hdn.hop_dong_mua_ids_lien_quan || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((id) => id > 0);
  const relatedSos = String(hdn.so_hop_dong_mua_lien_quan || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  relatedIds.forEach((id, idx) => {
    if (seen.has(id)) return;
    items.push({ id, so: relatedSos[idx] || `#${id}` });
    seen.add(id);
  });
  return items;
}

interface ChiTietForm {
  vat_tu_id: string;
  ma_vat_tu: string;
  hop_dong_mua_chi_tiet_id: string;
  hop_dong_mua_id: string;
  so_hop_dong: string;
  ten_theo_hop_dong: string;
  ten_tren_hoa_don: string;
  don_vi: string;
  so_luong: string;
  don_gia: string;
  thue_suat: string;
  /** Thành tiền trước thuế = SL × ĐG */
  thanh_tien: number;
}

function foldVtName(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Chuẩn hóa thuế % (MySQL DECIMAL "10.00" → "10") để khớp <select>. */
const THUE_SUAT_OPTIONS = ['0', '5', '8', '10'] as const;
function normalizeThueSuat(value: unknown, fallback = 10): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(fallback);
  const rounded = Math.round(n);
  const asStr = String(rounded);
  if ((THUE_SUAT_OPTIONS as readonly string[]).includes(asStr)) return asStr;
  // Giữ số hợp lệ ngoài danh sách (hiếm) — select sẽ không khớp, ưu tiên gần nhất
  if (rounded <= 0) return '0';
  if (rounded <= 5) return '5';
  if (rounded <= 8) return '8';
  return '10';
}

interface FormValues {
  so_hoa_don: string;
  ngay_nhap: string;
  nha_cung_cap_id: string;
  hop_dong_mua_id: string;
  so_hop_dong: string;
  ghi_chu: string;
  chi_tiet: ChiTietForm[];
}

function emptyChiTietRow(): ChiTietForm {
  return {
    vat_tu_id: '',
    ma_vat_tu: '',
    hop_dong_mua_chi_tiet_id: '',
    hop_dong_mua_id: '',
    so_hop_dong: '',
    ten_theo_hop_dong: '',
    ten_tren_hoa_don: '',
    don_vi: '',
    so_luong: '1',
    don_gia: '0',
    thue_suat: '10',
    thanh_tien: 0,
  };
}

function findVatTuByTen(list: VatTu[], ten: string): VatTu | undefined {
  const key = foldVtName(ten);
  if (!key) return undefined;
  return list.find((v) => {
    const a = foldVtName(v.ten_vat_tu || '');
    const b = foldVtName(v.ten_theo_hop_dong_mua || '');
    return a === key || b === key;
  });
}

interface InheritCandidate {
  hop_dong_mua_chi_tiet_id: number;
  hop_dong_mua_id: number;
  so_hop_dong: string;
  ten_san_pham: string;
  ten_hien_thi_hoa_don: string;
  vat_tu_id: number | null;
  ma_vat_tu?: string;
  don_vi: string;
  so_luong_hop_dong: number;
  so_luong_da_xuat_hoa_don: number;
  so_luong_con_lai: number;
  don_gia: number;
  thue_suat?: number;
}

const emptyForm: FormValues = {
  so_hoa_don: '',
  ngay_nhap: getTodayInputValue(),
  nha_cung_cap_id: '',
  hop_dong_mua_id: '',
  so_hop_dong: '',
  ghi_chu: '',
  chi_tiet: [],
};

function calcThanhTienTruocThue(sl: number, dg: number) {
  return sl * dg;
}

function calcTienThue(thanhTien: number, thueSuat: number) {
  return thanhTien * (thueSuat / 100);
}

function summarizeChiTiet(items: ChiTietForm[]) {
  let truocThue = 0;
  let thue8 = 0;
  let thue10 = 0;
  let thueKhac = 0;
  for (const item of items) {
    const tt = item.thanh_tien || 0;
    const thue = Number(item.thue_suat) || 0;
    truocThue += tt;
    const tienThue = calcTienThue(tt, thue);
    if (thue === 8) thue8 += tienThue;
    else if (thue === 10) thue10 += tienThue;
    else thueKhac += tienThue;
  }
  return {
    truocThue,
    thue8,
    thue10,
    thueKhac,
    sauThue: truocThue + thue8 + thue10 + thueKhac,
  };
}

export default function HoaDonNhapList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [nhaCungCapList, setNhaCungCapList] = useState<NhaCungCap[]>([]);
  const [vatTuList, setVatTuList] = useState<VatTu[]>([]);
  const [hopDongMuaList, setHopDongMuaList] = useState<HopDongMua[]>([]);
  /** HĐ mua còn SL chưa xuất hết HĐ — dùng trong form tạo/sửa HĐN */
  const [formHopDongMuaList, setFormHopDongMuaList] = useState<HopDongMua[]>([]);
  const [filterNhaCungCap, setFilterNhaCungCap] = useState('');
  const [filterHopDongMua, setFilterHopDongMua] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  /** Mặc định: ngày mới → cũ */
  const [sortBy, setSortBy] = useState('ngay_nhap');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<HoaDonNhap | null>(null);
  const [viewId, setViewId] = useState<number | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewHdmId, setViewHdmId] = useState<number | null>(null);
  const [viewHdmOpen, setViewHdmOpen] = useState(false);
  /** Tạo mới: HĐ mua → phiếu nhập → HĐN cùng lúc */
  const [taoDongThoi, setTaoDongThoi] = useState(false);
  const [importingXml, setImportingXml] = useState(false);
  const xmlInputRef = useRef<HTMLInputElement>(null);
  const [xmlLinkOpen, setXmlLinkOpen] = useState(false);
  const [xmlLinkLoading, setXmlLinkLoading] = useState(false);
  const [xmlLinkSuggestTaoMoi, setXmlLinkSuggestTaoMoi] = useState(true);
  const [xmlLinkSuggestions, setXmlLinkSuggestions] = useState<
    Array<{
      score: number;
      coverage: number;
      hop_dong_mua: {
        id: number;
        so_hop_dong: string;
        ngay_ky: string | null;
        chi_tiet?: Array<{
          id: number;
          ma_vat_tu: string;
          ten_vat_tu: string;
          ten_san_pham: string;
          ten_tren_hoa_don: string;
          don_vi: string;
          so_luong: number;
          don_gia: number;
          thue_suat: number;
          thanh_tien: number;
          vat_tu_id: number | null;
          so_luong_da_nhap?: number;
          so_luong_da_xuat_hoa_don?: number;
          so_luong_con_lai?: number;
        }>;
      } | null;
      line_matches: Array<{
        score: number;
        xml_idx: number;
        xml_ten: string;
        xml_so_luong: number;
        xml_don_gia: number;
        hop_dong_mua_chi_tiet_id: number | null;
        vat_tu_id: number | null;
        ten_theo_hop_dong: string;
        ten_tren_hoa_don: string;
        don_vi: string;
        so_luong_con_lai?: number;
        ma_vat_tu: string;
      }>;
    }>
  >([]);
  const [xmlLinkSelectedIdx, setXmlLinkSelectedIdx] = useState(0);
  const [pendingXmlForm, setPendingXmlForm] = useState<FormValues | null>(null);

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [expandedData, setExpandedData] = useState<{
    chi_tiet: (HoaDonNhapChiTiet & { vat_tu?: VatTu })[];
    loading: boolean;
  }>({ chi_tiet: [], loading: false });

  const [inheritOpen, setInheritOpen] = useState(false);
  const [inheritLoading, setInheritLoading] = useState(false);
  const [inheritCandidates, setInheritCandidates] = useState<InheritCandidate[]>([]);
  const [inheritSelected, setInheritSelected] = useState<Record<number, boolean>>({});
  const [inheritHdmFilter, setInheritHdmFilter] = useState('');
  /** primary = kế thừa thường; bo-sung = thêm dòng từ HĐ mua khác, giữ HĐ chính */
  const [inheritMode, setInheritMode] = useState<'primary' | 'bo-sung'>('primary');

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  const fetchHoaDonNhap = useCallback(async () => {
    setLoading(true);
    try {
      const { data: rows, total } = await hoaDonNhapApi.list({
        search: search.trim() || undefined,
        nha_cung_cap_id: filterNhaCungCap || undefined,
        hop_dong_mua_id: filterHopDongMua || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        page: currentPage,
        limit: PAGE_SIZE,
      });
      setData(rows || []);
      setTotalCount(total || 0);
    } catch {
      addToast('error', 'Không thể tải danh sách hóa đơn nhập');
    } finally {
      setLoading(false);
    }
  }, [
    search,
    filterNhaCungCap,
    filterHopDongMua,
    filterDateFrom,
    filterDateTo,
    sortBy,
    sortDir,
    currentPage,
    addToast,
  ]);

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'ngay_nhap' || column === 'tong_tien' ? 'desc' : 'asc');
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
      <th className={`table-header ${align === 'right' ? 'text-right' : ''}`}>
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 font-semibold hover:text-blue-700 ${
            align === 'right' ? 'ml-auto' : ''
          } ${active ? 'text-blue-700' : 'text-gray-600'}`}
          title="Sắp xếp"
        >
          {label}
          <Icon className="w-3.5 h-3.5 shrink-0" />
        </button>
      </th>
    );
  }

  useEffect(() => {
    fetchHoaDonNhap();
  }, [fetchHoaDonNhap]);

  useEffect(() => {
    nhaCungCapApi.list({ limit: 9999 }).then((r) => setNhaCungCapList((r.data as NhaCungCap[]) || []));
    vatTuApi.list({ limit: 9999 }).then((r) => setVatTuList((r.data as VatTu[]) || [])).catch(() => setVatTuList([]));
  }, []);

  // Mở xem / sửa từ query (?xem=id | ?sua=id)
  useEffect(() => {
    const xem = searchParams.get('xem');
    const sua = searchParams.get('sua');
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (xem) {
      const id = Number(xem);
      if (id > 0) {
        setViewId(id);
        setViewOpen(true);
      }
      next.delete('xem');
      changed = true;
    }
    if (sua) {
      const id = Number(sua);
      if (id > 0) void openEditModal({ id });
      next.delete('sua');
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openViewModal(hdn: { id: number }) {
    setViewId(hdn.id);
    setViewOpen(true);
  }

  function openHopDongMuaModal(hopDongMuaId: number | undefined) {
    const id = Number(hopDongMuaId);
    if (!(id > 0)) return;
    setViewHdmId(id);
    setViewHdmOpen(true);
  }

  useEffect(() => {
    hopDongMuaApi
      .list({
        nha_cung_cap_id: filterNhaCungCap || undefined,
        limit: 9999,
      })
      .then((r) => setHopDongMuaList((r.data as HopDongMua[]) || []))
      .catch(() => setHopDongMuaList([]));
  }, [filterNhaCungCap]);

  useEffect(() => {
    if (!form.nha_cung_cap_id) {
      setFormHopDongMuaList([]);
      return;
    }
    let cancelled = false;
    hopDongMuaApi
      .list({
        nha_cung_cap_id: form.nha_cung_cap_id,
        chua_xuat_hoa_don: 1,
        exclude_hoa_don_nhap_id: editingId || undefined,
        limit: 9999,
      })
      .then((r) => {
        if (cancelled) return;
        const rows = (r.data as HopDongMua[]) || [];
        // Giữ HĐ đang chọn (khi sửa) nếu không còn trong danh sách chưa xuất hết
        const selectedId = Number(form.hop_dong_mua_id) || 0;
        if (
          selectedId > 0 &&
          !rows.some((h) => h.id === selectedId) &&
          form.so_hop_dong
        ) {
          setFormHopDongMuaList([
            ...rows,
            {
              id: selectedId,
              so_hop_dong: form.so_hop_dong,
            } as HopDongMua,
          ]);
          return;
        }
        setFormHopDongMuaList(rows);
      })
      .catch(() => {
        if (!cancelled) setFormHopDongMuaList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.nha_cung_cap_id, form.hop_dong_mua_id, form.so_hop_dong, editingId]);

  function openAddModal() {
    setEditingId(null);
    setTaoDongThoi(false);
    setForm({
      ...emptyForm,
      ngay_nhap: getTodayInputValue(),
      so_hop_dong: generateSoHopDongMua(),
      chi_tiet: [],
    });
    setModalOpen(true);
  }

  function openXmlFormAsTaoMoi(base: FormValues) {
    setEditingId(null);
    setTaoDongThoi(true);
    setForm({
      ...base,
      hop_dong_mua_id: '',
      so_hop_dong: base.so_hop_dong || generateSoHopDongMua(),
    });
    setModalOpen(true);
  }

  function applyXmlLinkSuggestion(
    base: FormValues,
    suggestion: (typeof xmlLinkSuggestions)[number],
  ) {
    const byXmlIdx = new Map(suggestion.line_matches.map((m) => [m.xml_idx, m]));
    const hdmId = suggestion.hop_dong_mua ? String(suggestion.hop_dong_mua.id) : '';
    const soHdm = suggestion.hop_dong_mua?.so_hop_dong || '';
    const chiTiet = base.chi_tiet.map((ct, idx) => {
      const m = byXmlIdx.get(idx);
      // Mọi dòng gắn HĐ mua đã chọn; chỉ dòng khớp tên mới có hop_dong_mua_chi_tiet_id / mã VT
      if (!m) {
        return {
          ...ct,
          hop_dong_mua_id: hdmId || ct.hop_dong_mua_id,
          so_hop_dong: soHdm || ct.so_hop_dong,
        };
      }
      return {
        ...ct,
        vat_tu_id: m.vat_tu_id ? String(m.vat_tu_id) : ct.vat_tu_id,
        ma_vat_tu: m.ma_vat_tu || ct.ma_vat_tu,
        hop_dong_mua_chi_tiet_id: m.hop_dong_mua_chi_tiet_id
          ? String(m.hop_dong_mua_chi_tiet_id)
          : '',
        hop_dong_mua_id: hdmId,
        so_hop_dong: soHdm,
        ten_theo_hop_dong: m.ten_theo_hop_dong || ct.ten_theo_hop_dong,
        // Giữ tên trên HĐ từ XML
        ten_tren_hoa_don: ct.ten_tren_hoa_don || m.ten_tren_hoa_don || m.xml_ten,
        don_vi: ct.don_vi || m.don_vi || '',
      };
    });

    setEditingId(null);
    setTaoDongThoi(false);
    setForm({
      ...base,
      nha_cung_cap_id: base.nha_cung_cap_id,
      hop_dong_mua_id: hdmId,
      so_hop_dong: soHdm,
      chi_tiet: chiTiet,
    });
    setModalOpen(true);
    const matched = suggestion.line_matches.length;
    const total = base.chi_tiet.length;
    addToast(
      'success',
      matched < total
        ? `Đã gắn HĐ mua ${soHdm || '—'} (${matched}/${total} dòng khớp tên — dòng còn lại cần «Kế thừa» hoặc chọn VT thủ công)`
        : `Đã gắn gợi ý HĐ mua ${soHdm || '—'}`,
    );
  }

  async function handleImportXmlFile(file: File | null | undefined) {
    if (!file) return;
    setImportingXml(true);
    try {
      const xmlText = await file.text();
      const parsed = parseHoaDonDienTuXml(xmlText);

      let nccList = nhaCungCapList;
      try {
        const r = await nhaCungCapApi.list({ limit: 9999 });
        nccList = (r.data as NhaCungCap[]) || [];
        setNhaCungCapList(nccList);
      } catch {
        /* dùng list đang có */
      }

      let vtList = vatTuList;
      try {
        const r = await vatTuApi.list({ limit: 9999 });
        vtList = (r.data as VatTu[]) || [];
        setVatTuList(vtList);
      } catch {
        /* giữ list đang có */
      }

      const matched = matchNhaCungCapByTen(nccList, parsed.nha_cung_cap_ten);
      const chiTiet: ChiTietForm[] = parsed.chi_tiet.map((line) => {
        const found = findVatTuByTen(vtList, line.ten);
        return {
          ...emptyChiTietRow(),
          vat_tu_id: found ? String(found.id) : '',
          ma_vat_tu: found?.ma_vat_tu || '',
          ten_theo_hop_dong: line.ten,
          ten_tren_hoa_don: line.ten,
          don_vi: line.don_vi || found?.don_vi_tinh || '',
          so_luong: String(line.so_luong),
          don_gia: String(line.don_gia),
          thue_suat: normalizeThueSuat(line.thue_suat, 10),
          thanh_tien: line.thanh_tien || calcThanhTienTruocThue(line.so_luong, line.don_gia),
        };
      });

      const baseForm: FormValues = {
        so_hoa_don: parsed.so, // chỉ <SHDon>
        ngay_nhap: parsed.ngay_lap,
        nha_cung_cap_id: matched ? String(matched.id) : '',
        hop_dong_mua_id: '',
        so_hop_dong: generateSoHopDongMua(),
        ghi_chu: '',
        chi_tiet: chiTiet,
      };

      // Kiểm tra HĐ đã có trong CSDL trước khi mở modal liên kết / form tạo mới
      try {
        const { exists, data: trung } = await hoaDonNhapApi.checkSoTrung({
          so_hoa_don: parsed.so,
          nha_cung_cap_id: matched?.id,
        });
        if (exists) {
          const ngay = trung?.ngay_nhap ? ` (ngày ${formatDate(trung.ngay_nhap)})` : '';
          const nccTen = trung?.ten_nha_cung_cap ? ` — ${trung.ten_nha_cung_cap}` : '';
          addToast(
            'error',
            `Số hóa đơn «${parsed.so}» đã có trong dữ liệu${ngay}${nccTen}. Không thể nhập trùng từ XML.`,
          );
          return;
        }
      } catch {
        addToast('error', 'Không kiểm tra được số hóa đơn trùng. Hủy nhập XML.');
        return;
      }

      if (!matched) {
        setPendingXmlForm(null);
        openXmlFormAsTaoMoi(baseForm);
        addToast(
          'warning',
          `Đã đọc XML (số HĐ ${parsed.so}, ${chiTiet.length} dòng) nhưng chưa khớp NCC «${parsed.nha_cung_cap_ten}». Hãy chọn NCC rồi lưu (tạo HĐM → PNH → HĐN).`,
        );
        return;
      }

      setXmlLinkLoading(true);
      try {
        const res = await hoaDonNhapApi.goiYLienKet({
          nha_cung_cap_id: matched.id,
          chi_tiet: parsed.chi_tiet.map((line) => ({
            ten: line.ten,
            so_luong: line.so_luong,
            don_gia: line.don_gia,
          })),
        });
        const suggestions = res.data || [];
        const canhBao = res.canh_bao_chua_nhap || [];
        if (!suggestions.length) {
          setPendingXmlForm(null);
          setXmlLinkSuggestions([]);
          const chuaNhap = canhBao.filter((c) => c.ly_do === 'chua_phieu_nhap');
          const hetSl = canhBao.filter((c) => c.ly_do === 'het_sl_xuat_hoa_don');
          if (chuaNhap.length) {
            const soList = chuaNhap.map((c) => c.so_hop_dong).join(', ');
            openXmlFormAsTaoMoi(baseForm);
            addToast(
              'warning',
              `XML khớp HĐ mua ${soList} nhưng chưa có phiếu nhập. Hãy tạo phiếu nhập cho HĐ đó trước — không nên tạo HĐ mua mới trùng.`,
            );
            return;
          }
          if (hetSl.length) {
            const soList = hetSl.map((c) => c.so_hop_dong).join(', ');
            openXmlFormAsTaoMoi(baseForm);
            addToast(
              'warning',
              `XML khớp HĐ mua ${soList} nhưng đã xuất hết HĐN theo SL đã nhập. Kiểm tra lại trước khi tạo mới.`,
            );
            return;
          }
          openXmlFormAsTaoMoi(baseForm);
          addToast(
            'info',
            `Đã đọc XML (số HĐ ${parsed.so}, ${chiTiet.length} dòng) — không tìm thấy HĐ mua khớp đã nhập kho. Có thể tạo mới HĐM → PNH → HĐN.`,
          );
          return;
        }
        setPendingXmlForm(baseForm);
        setXmlLinkSelectedIdx(0);
        setXmlLinkSuggestions(suggestions);
        setXmlLinkSuggestTaoMoi(!!res.goi_y_tao_moi);
        setXmlLinkOpen(true);
        if (canhBao.length) {
          const soList = canhBao.map((c) => c.so_hop_dong).join(', ');
          addToast(
            'warning',
            `Ngoài gợi ý đang hiện: còn HĐ mua ${soList} khớp tên nhưng chưa nhập kho / hết SL xuất HĐN.`,
          );
        }
        addToast(
          'success',
          `Đã đọc XML: số HĐ ${parsed.so} — ${chiTiet.length} dòng — NCC: ${matched.ten_nha_cung_cap}. Xác nhận liên kết HĐ mua.`,
        );
      } catch {
        setPendingXmlForm(null);
        setXmlLinkSuggestions([]);
        openXmlFormAsTaoMoi(baseForm);
        addToast(
          'warning',
          `Đã đọc XML nhưng không gợi ý được liên kết. Đã mở form tạo mới HĐM → PNH → HĐN.`,
        );
      } finally {
        setXmlLinkLoading(false);
      }
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không đọc được file XML');
    } finally {
      setImportingXml(false);
      if (xmlInputRef.current) xmlInputRef.current.value = '';
    }
  }

  function triggerXmlImport() {
    xmlInputRef.current?.click();
  }

  async function openEditModal(hdn: any) {
    setEditingId(hdn.id);
    setTaoDongThoi(false);
    setModalOpen(true);
    try {
      vatTuApi
        .list({ limit: 9999 })
        .then((r) => setVatTuList((r.data as VatTu[]) || []))
        .catch(() => {});
      const { data: detail } = await hoaDonNhapApi.get(hdn.id);
      const ctList = (detail?.chi_tiet || []) as any[];
      setForm({
        so_hoa_don: detail.so_hoa_don || '',
        ngay_nhap: toInputDateValue(detail.ngay_nhap) || getTodayInputValue(),
        nha_cung_cap_id: String(detail.nha_cung_cap_id || ''),
        hop_dong_mua_id: detail.hop_dong_mua_id ? String(detail.hop_dong_mua_id) : '',
        so_hop_dong: detail.so_hop_dong_mua || '',
        ghi_chu: detail.ghi_chu || '',
        chi_tiet:
          ctList.length > 0
            ? ctList.map((ct) => {
                const sl = Number(ct.so_luong) || 0;
                const dg = Number(ct.don_gia) || 0;
                return {
                  vat_tu_id: String(ct.vat_tu_id || ''),
                  ma_vat_tu: ct.ma_vat_tu || ct.vat_tu?.ma_vat_tu || '',
                  hop_dong_mua_chi_tiet_id: ct.hop_dong_mua_chi_tiet_id
                    ? String(ct.hop_dong_mua_chi_tiet_id)
                    : '',
                  hop_dong_mua_id: ct.hop_dong_mua_id ? String(ct.hop_dong_mua_id) : '',
                  so_hop_dong: ct.so_hop_dong || '',
                  ten_theo_hop_dong: ct.ten_theo_hop_dong || '',
                  ten_tren_hoa_don:
                    ct.ten_tren_hoa_don || ct.vat_tu?.ten_vat_tu || ct.ten_vat_tu || '',
                  don_vi: ct.don_vi || ct.don_vi_hien_thi || ct.vat_tu?.don_vi_tinh || '',
                  so_luong: String(ct.so_luong ?? ''),
                  don_gia: String(ct.don_gia ?? ''),
                  thue_suat: normalizeThueSuat(ct.thue_suat, 10),
                  thanh_tien: Number(ct.thanh_tien) || calcThanhTienTruocThue(sl, dg),
                };
              })
            : [],
      });
    } catch {
      addToast('error', 'Không thể tải chi tiết hóa đơn');
      setModalOpen(false);
    }
  }

  function updateChiTiet(idx: number, patch: Partial<ChiTietForm>) {
    setForm((f) => {
      const next = [...f.chi_tiet];
      const row = { ...next[idx], ...patch };
      const sl = Number(row.so_luong) || 0;
      const dg = Number(row.don_gia) || 0;
      row.thanh_tien = calcThanhTienTruocThue(sl, dg);
      next[idx] = row;
      return { ...f, chi_tiet: next };
    });
  }

  function removeChiTietRow(idx: number) {
    setForm((f) => ({ ...f, chi_tiet: f.chi_tiet.filter((_, i) => i !== idx) }));
  }

  const creatingVatTuRef = useRef<Set<number>>(new Set());
  const vatTuListRef = useRef(vatTuList);
  vatTuListRef.current = vatTuList;

  /** Chỉ gắn VT đã có trong CSDL (không tạo mới) — dùng khi gõ/blur. */
  function matchExistingVatTuForRow(idx: number, tenRaw?: string) {
    const ct = form.chi_tiet[idx];
    if (!ct) return;
    const ten = (tenRaw ?? ct.ten_theo_hop_dong ?? '').trim();
    if (!ten) {
      updateChiTiet(idx, { vat_tu_id: '', ma_vat_tu: '' });
      return;
    }
    // Mặc định tên trên HĐ = tên theo HĐ mua khi cột HĐN còn trống
    const defaultTenHdn = !ct.ten_tren_hoa_don.trim() ? { ten_tren_hoa_don: ten } : {};
    const existing = findVatTuByTen(vatTuListRef.current, ten);
    if (existing) {
      updateChiTiet(idx, {
        vat_tu_id: String(existing.id),
        ma_vat_tu: existing.ma_vat_tu || '',
        don_vi: ct.don_vi.trim() || existing.don_vi_tinh || '',
        ten_theo_hop_dong: ten,
        ...defaultTenHdn,
      });
      return;
    }
    // Chưa có trong CSDL — để trống mã; chỉ tạo khi lưu
    updateChiTiet(idx, {
      vat_tu_id: '',
      ma_vat_tu: '',
      ten_theo_hop_dong: ten,
      ...defaultTenHdn,
    });
  }

  /**
   * Gắn VT có sẵn hoặc tạo mới theo tên — chỉ gọi khi lưu HĐ.
   * silent: không toast từng dòng khi tạo hàng loạt lúc lưu.
   */
  async function ensureVatTuForRow(
    idx: number,
    tenRaw?: string,
    opts?: { silent?: boolean },
  ): Promise<{ vat_tu_id: string; ma_vat_tu: string; don_vi: string } | null> {
    if (creatingVatTuRef.current.has(idx)) return null;
    const ct = form.chi_tiet[idx];
    if (!ct) return null;
    const ten = (tenRaw ?? ct.ten_theo_hop_dong ?? '').trim();
    if (!ten) return null;

    const list = vatTuListRef.current;

    if (ct.vat_tu_id) {
      const linked = list.find((v) => String(v.id) === ct.vat_tu_id);
      if (linked) {
        const same =
          foldVtName(linked.ten_vat_tu || '') === foldVtName(ten) ||
          foldVtName(linked.ten_theo_hop_dong_mua || '') === foldVtName(ten);
        if (same) {
          const patch = {
            vat_tu_id: String(linked.id),
            ma_vat_tu: linked.ma_vat_tu || ct.ma_vat_tu || '',
            don_vi: ct.don_vi.trim() || linked.don_vi_tinh || '',
          };
          if (!ct.ma_vat_tu && linked.ma_vat_tu) updateChiTiet(idx, { ma_vat_tu: linked.ma_vat_tu });
          return patch;
        }
      }
    }

    const existing = findVatTuByTen(list, ten);
    if (existing) {
      const patch = {
        vat_tu_id: String(existing.id),
        ma_vat_tu: existing.ma_vat_tu || '',
        don_vi: ct.don_vi.trim() || existing.don_vi_tinh || '',
      };
      updateChiTiet(idx, { ...patch, ten_theo_hop_dong: ten });
      return patch;
    }

    creatingVatTuRef.current.add(idx);
    try {
      const dvt = ct.don_vi.trim() || 'cái';
      const res = await vatTuApi.create({
        ten_vat_tu: ten,
        ten_theo_hop_dong_mua: ten,
        don_vi_tinh: dvt,
      });
      const created = res.data as VatTu;
      setVatTuList((prev) => {
        const next = prev.some((v) => v.id === created.id) ? prev : [...prev, created];
        vatTuListRef.current = next;
        return next;
      });
      const patch = {
        vat_tu_id: String(created.id),
        ma_vat_tu: created.ma_vat_tu || '',
        don_vi: ct.don_vi.trim() || created.don_vi_tinh || dvt,
      };
      updateChiTiet(idx, { ...patch, ten_theo_hop_dong: ten });
      if (!opts?.silent) {
        addToast('success', `Đã tạo vật tư ${created.ma_vat_tu || ''}`.trim());
      }
      return patch;
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không tạo được vật tư');
      return null;
    } finally {
      creatingVatTuRef.current.delete(idx);
    }
  }

  /**
   * Gắn lại dòng HĐN vào đúng dòng chi tiết của HĐ mua chính (theo vat_tu_id, rồi tên).
   * Dùng khi đổi HĐ header — trước đây chỉ đổi số HĐ hiển thị, giữ CT cũ → lỗi lưu.
   */
  function remapChiTietToPrimaryHdm(
    rows: ChiTietForm[],
    primaryId: string,
    primarySo: string,
    pool: InheritCandidate[],
    prevPrimaryId: string,
  ): { next: ChiTietForm[]; remapped: number; cleared: number } {
    const used = new Set<number>();
    let remapped = 0;
    let cleared = 0;
    const next = rows.map((ct) => {
      const isBoSung =
        !!ct.hop_dong_mua_id &&
        ct.hop_dong_mua_id !== prevPrimaryId &&
        ct.hop_dong_mua_id !== primaryId &&
        !!ct.so_hop_dong &&
        ct.so_hop_dong !== primarySo;
      if (isBoSung) return ct;

      const need = Number(ct.so_luong) || 0;
      const vtId = Number(ct.vat_tu_id) || 0;
      const existingId = Number(ct.hop_dong_mua_chi_tiet_id) || 0;
      if (existingId > 0) {
        const already = pool.find((p) => p.hop_dong_mua_chi_tiet_id === existingId);
        if (already && !used.has(existingId)) {
          used.add(existingId);
          return {
            ...ct,
            hop_dong_mua_id: primaryId,
            so_hop_dong: primarySo,
            hop_dong_mua_chi_tiet_id: String(existingId),
            ma_vat_tu: already.ma_vat_tu || ct.ma_vat_tu,
          };
        }
      }

      let best: InheritCandidate | null = null;
      for (const p of pool) {
        if (used.has(p.hop_dong_mua_chi_tiet_id)) continue;
        if (need > 0 && Number(p.so_luong_con_lai) + 1e-9 < need) continue;
        if (vtId > 0 && Number(p.vat_tu_id) === vtId) {
          best = p;
          break;
        }
      }
      if (!best) {
        const tenKey = foldVtName(ct.ten_tren_hoa_don || ct.ten_theo_hop_dong || '');
        if (tenKey) {
          for (const p of pool) {
            if (used.has(p.hop_dong_mua_chi_tiet_id)) continue;
            if (need > 0 && Number(p.so_luong_con_lai) + 1e-9 < need) continue;
            const a = foldVtName(p.ten_san_pham || '');
            const b = foldVtName(p.ten_hien_thi_hoa_don || '');
            if (a === tenKey || b === tenKey) {
              best = p;
              break;
            }
          }
        }
      }

      if (best) {
        used.add(best.hop_dong_mua_chi_tiet_id);
        remapped += 1;
        return {
          ...ct,
          hop_dong_mua_id: primaryId,
          so_hop_dong: primarySo,
          hop_dong_mua_chi_tiet_id: String(best.hop_dong_mua_chi_tiet_id),
          vat_tu_id: best.vat_tu_id ? String(best.vat_tu_id) : ct.vat_tu_id,
          ma_vat_tu: best.ma_vat_tu || ct.ma_vat_tu,
          ten_theo_hop_dong: best.ten_san_pham || ct.ten_theo_hop_dong,
          don_vi: ct.don_vi.trim() || best.don_vi || '',
        };
      }

      cleared += 1;
      return {
        ...ct,
        hop_dong_mua_id: primaryId,
        so_hop_dong: primarySo,
        hop_dong_mua_chi_tiet_id: '',
      };
    });
    return { next, remapped, cleared };
  }

  async function fetchPrimaryRemapPool(hdmId: string): Promise<InheritCandidate[]> {
    if (!form.nha_cung_cap_id || !hdmId) return [];
    const res = await hopDongMuaApi.dongChuaXuatHoaDon({
      nha_cung_cap_id: form.nha_cung_cap_id,
      hop_dong_mua_id: hdmId,
      exclude_hoa_don_nhap_id: editingId || undefined,
    });
    return ((res.data || []) as InheritCandidate[]).filter(
      (c) => Number(c.hop_dong_mua_id) === Number(hdmId),
    );
  }

  async function changePrimaryHopDongMua(id: string) {
    const picked = formHopDongMuaList.find((h) => String(h.id) === id);
    const so = picked?.so_hop_dong || (id ? form.so_hop_dong : '');
    const prevPrimary = form.hop_dong_mua_id;

    if (!id) {
      setForm((f) => ({
        ...f,
        hop_dong_mua_id: '',
        so_hop_dong: '',
        chi_tiet: f.chi_tiet.map((ct) => {
          const wasPrimary =
            !ct.hop_dong_mua_id ||
            ct.hop_dong_mua_id === prevPrimary ||
            !ct.so_hop_dong;
          if (!wasPrimary) return ct;
          return {
            ...ct,
            hop_dong_mua_id: '',
            so_hop_dong: '',
            hop_dong_mua_chi_tiet_id: '',
          };
        }),
      }));
      return;
    }

    try {
      const pool = await fetchPrimaryRemapPool(id);
      const { next, remapped, cleared } = remapChiTietToPrimaryHdm(
        form.chi_tiet,
        id,
        so,
        pool,
        prevPrimary,
      );
      setForm((f) => ({
        ...f,
        hop_dong_mua_id: id,
        so_hop_dong: so,
        chi_tiet: next,
      }));
      if (form.chi_tiet.length > 0) {
        if (remapped > 0 && cleared === 0) {
          addToast('success', `Đã gắn lại ${remapped} dòng vào HĐ ${so || id}`);
        } else if (remapped > 0 || cleared > 0) {
          addToast(
            'warning',
            `Đã gắn lại ${remapped} dòng vào HĐ ${so || id}` +
              (cleared > 0
                ? `; ${cleared} dòng chưa khớp — dùng «Kế thừa từ HĐ mua»`
                : ''),
          );
        }
      }
    } catch (err) {
      // Vẫn đổi header; xóa CT lệch để tránh lưu nhầm HĐ cũ
      setForm((f) => ({
        ...f,
        hop_dong_mua_id: id,
        so_hop_dong: so,
        chi_tiet: f.chi_tiet.map((ct) => {
          const wasPrimary =
            !ct.hop_dong_mua_id ||
            ct.hop_dong_mua_id === prevPrimary ||
            ct.hop_dong_mua_id === id ||
            !ct.so_hop_dong;
          if (!wasPrimary) return ct;
          return {
            ...ct,
            hop_dong_mua_id: id,
            so_hop_dong: so,
            hop_dong_mua_chi_tiet_id: '',
          };
        }),
      }));
      addToast(
        'warning',
        err instanceof Error
          ? err.message
          : 'Đã đổi HĐ nhưng chưa gắn lại dòng — dùng «Kế thừa từ HĐ mua»',
      );
    }
  }

  async function loadInheritCandidates(
    hdmId: string,
    mode: 'primary' | 'bo-sung' = 'primary',
  ) {
    if (!form.nha_cung_cap_id) return;
    setInheritLoading(true);
    try {
      const res = await hopDongMuaApi.dongChuaXuatHoaDon({
        nha_cung_cap_id: form.nha_cung_cap_id,
        hop_dong_mua_id: hdmId || undefined,
        exclude_hoa_don_nhap_id: editingId || undefined,
      });
      const already = new Set(
        form.chi_tiet
          .map((c) => Number(c.hop_dong_mua_chi_tiet_id))
          .filter((id) => id > 0),
      );
      let candidates = ((res.data || []) as InheritCandidate[]).filter(
        (c) => !already.has(c.hop_dong_mua_chi_tiet_id),
      );
      // Bổ sung: chỉ lấy dòng từ HĐ khác HĐ chính
      if (mode === 'bo-sung' && form.hop_dong_mua_id) {
        const primaryId = Number(form.hop_dong_mua_id);
        candidates = candidates.filter((c) => Number(c.hop_dong_mua_id) !== primaryId);
      }
      setInheritCandidates(candidates);
      const sel: Record<number, boolean> = {};
      for (const c of candidates) sel[c.hop_dong_mua_chi_tiet_id] = true;
      setInheritSelected(sel);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không tải được dòng kế thừa');
      setInheritCandidates([]);
    } finally {
      setInheritLoading(false);
    }
  }

  async function openInherit() {
    if (!form.nha_cung_cap_id) {
      addToast('warning', 'Chọn nhà cung cấp trước');
      return;
    }
    setInheritMode('primary');
    setInheritOpen(true);
    setInheritHdmFilter(form.hop_dong_mua_id || '');
    await loadInheritCandidates(form.hop_dong_mua_id || '', 'primary');
  }

  async function openBoSungHopDong() {
    if (!form.nha_cung_cap_id) {
      addToast('warning', 'Chọn nhà cung cấp trước');
      return;
    }
    if (!form.hop_dong_mua_id) {
      addToast('warning', 'Chọn hợp đồng mua chính trước, rồi bổ sung HĐ khác');
      return;
    }
    const others = formHopDongMuaList.filter((h) => String(h.id) !== form.hop_dong_mua_id);
    if (!others.length) {
      addToast('warning', 'Không còn hợp đồng mua khác cùng NCC chưa xuất hết');
      return;
    }
    setInheritMode('bo-sung');
    setInheritOpen(true);
    const defaultHdm = String(others[0].id);
    setInheritHdmFilter(defaultHdm);
    await loadInheritCandidates(defaultHdm, 'bo-sung');
  }

  async function reloadInheritWithHdm(hdmId: string) {
    setInheritHdmFilter(hdmId);
    await loadInheritCandidates(hdmId, inheritMode);
  }

  function confirmInherit() {
    const picked = inheritCandidates.filter((c) => inheritSelected[c.hop_dong_mua_chi_tiet_id]);
    if (!picked.length) {
      addToast('warning', 'Chọn ít nhất một dòng');
      return;
    }
    const withVatTu = picked.filter((c) => c.vat_tu_id);
    if (!withVatTu.length) {
      addToast('warning', 'Dòng HĐ chưa gắn vật tư — mở lại HĐ mua và lưu để tạo mã vật tư');
      return;
    }
    if (withVatTu.length < picked.length) {
      addToast('warning', 'Bỏ qua một số dòng chưa gắn vật tư');
    }
    const newRows: ChiTietForm[] = withVatTu.map((c) => {
      const sl = c.so_luong_con_lai;
      const dg = Number(c.don_gia) || 0;
      return {
        vat_tu_id: String(c.vat_tu_id),
        ma_vat_tu: c.ma_vat_tu || '',
        hop_dong_mua_chi_tiet_id: String(c.hop_dong_mua_chi_tiet_id),
        hop_dong_mua_id: String(c.hop_dong_mua_id),
        so_hop_dong: c.so_hop_dong || '',
        ten_theo_hop_dong: c.ten_san_pham || '',
        ten_tren_hoa_don: c.ten_hien_thi_hoa_don || c.ten_san_pham || '',
        don_vi: c.don_vi || '',
        so_luong: String(sl),
        don_gia: String(dg),
        thue_suat: normalizeThueSuat(c.thue_suat, 10),
        thanh_tien: calcThanhTienTruocThue(sl, dg),
      };
    });
    const hdmIds = [...new Set(withVatTu.map((p) => String(p.hop_dong_mua_id)))];
    const firstPicked = formHopDongMuaList.find((h) => String(h.id) === hdmIds[0]);
    setForm((f) => {
      // Bổ sung: luôn giữ HĐ chính. Kế thừa thường: chỉ gán header nếu chưa có.
      const nextPrimary =
        inheritMode === 'bo-sung'
          ? f.hop_dong_mua_id
          : f.hop_dong_mua_id || (hdmIds.length === 1 ? hdmIds[0] : '');
      const nextSo =
        inheritMode === 'bo-sung'
          ? f.so_hop_dong
          : f.so_hop_dong ||
            (hdmIds.length === 1 ? firstPicked?.so_hop_dong || withVatTu[0]?.so_hop_dong || '' : '');
      return {
        ...f,
        hop_dong_mua_id: nextPrimary,
        so_hop_dong: nextSo,
        chi_tiet: [...f.chi_tiet, ...newRows],
      };
    });
    addToast(
      'success',
      inheritMode === 'bo-sung'
        ? `Đã bổ sung ${newRows.length} dòng từ hợp đồng khác`
        : `Đã thêm ${newRows.length} dòng từ hợp đồng mua`,
    );
    setInheritOpen(false);
  }

  async function handleSave() {
    if (!form.nha_cung_cap_id) {
      addToast('warning', 'Vui lòng chọn nhà cung cấp');
      return;
    }
    if (!form.so_hoa_don.trim()) {
      addToast('warning', 'Vui lòng nhập số hóa đơn');
      return;
    }

    try {
      const { exists, data: trung } = await hoaDonNhapApi.checkSoTrung({
        so_hoa_don: form.so_hoa_don.trim(),
        nha_cung_cap_id: form.nha_cung_cap_id,
        exclude_id: editingId || undefined,
      });
      if (exists) {
        const ngay = trung?.ngay_nhap ? ` (ngày ${formatDate(trung.ngay_nhap)})` : '';
        addToast(
          'error',
          `Số hóa đơn «${form.so_hoa_don.trim()}» đã có trong dữ liệu${ngay}. Không thể lưu trùng.`,
        );
        return;
      }
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không kiểm tra được số hóa đơn');
      return;
    }

    if (!editingId && taoDongThoi) {
      const comboItems = form.chi_tiet.filter((ct) => {
        const ten = (ct.ten_tren_hoa_don || ct.ten_theo_hop_dong || '').trim();
        return ten && Number(ct.so_luong) > 0;
      });
      if (!comboItems.length) {
        addToast('warning', 'Thêm ít nhất một dòng vật tư (tên + số lượng)');
        return;
      }
      if (!form.so_hop_dong.trim()) {
        addToast('warning', 'Vui lòng nhập số hợp đồng mua');
        return;
      }
      setSaving(true);
      try {
        const resolvedItems: Array<{
          tenHd: string;
          tenHdn: string;
          don_vi: string;
          so_luong: number;
          don_gia: number;
          thue_suat: number;
          vat_tu_id: number | null;
        }> = [];
        for (let i = 0; i < form.chi_tiet.length; i++) {
          const ct = form.chi_tiet[i];
          const tenHd = (ct.ten_theo_hop_dong || ct.ten_tren_hoa_don || '').trim();
          const tenHdn = (ct.ten_tren_hoa_don || tenHd).trim();
          if (!tenHd || Number(ct.so_luong) <= 0) continue;
          let vatTuId = ct.vat_tu_id ? Number(ct.vat_tu_id) : null;
          let donVi = ct.don_vi.trim();
          if (!vatTuId) {
            const ensured = await ensureVatTuForRow(i, tenHd, { silent: true });
            if (ensured?.vat_tu_id) {
              vatTuId = Number(ensured.vat_tu_id);
              donVi = ensured.don_vi || donVi;
            }
          }
          resolvedItems.push({
            tenHd,
            tenHdn,
            don_vi: donVi,
            so_luong: Number(ct.so_luong),
            don_gia: Number(ct.don_gia) || 0,
            thue_suat: Number(normalizeThueSuat(ct.thue_suat, 10)),
            vat_tu_id: vatTuId,
          });
        }
        const res = await hoaDonNhapApi.taoDongThoi({
          so_hoa_don: form.so_hoa_don.trim(),
          so_hop_dong: form.so_hop_dong.trim(),
          ngay_nhap: form.ngay_nhap,
          nha_cung_cap_id: Number(form.nha_cung_cap_id),
          ghi_chu: form.ghi_chu.trim() || null,
          chi_tiet: resolvedItems.map((ct) => ({
            ten_san_pham: ct.tenHd,
            ten_theo_hop_dong: ct.tenHd,
            ten_tren_hoa_don: ct.tenHdn,
            don_vi: ct.don_vi || null,
            so_luong: ct.so_luong,
            don_gia: ct.don_gia,
            thue_suat: ct.thue_suat,
            vat_tu_id: ct.vat_tu_id,
          })),
        });
        const soHdm = res.data?.hop_dong_mua?.so_hop_dong || form.so_hop_dong;
        const soPnh = res.data?.phieu_nhap_hang?.so_phieu || '';
        addToast(
          'success',
          `Đã tạo HĐ mua ${soHdm}${soPnh ? ` → phiếu nhập ${soPnh}` : ''} → hóa đơn nhập`,
        );
        setModalOpen(false);
        fetchHoaDonNhap();
      } catch (err) {
        addToast('error', err instanceof Error ? err.message : 'Không thể tạo đồng thời');
      } finally {
        setSaving(false);
      }
      return;
    }

    const validItems = form.chi_tiet.filter(
      (ct) => ct.vat_tu_id && Number(ct.so_luong) > 0 && Number(ct.don_gia) >= 0,
    );
    if (!validItems.length) {
      addToast('warning', 'Kế thừa hoặc thêm ít nhất một dòng vật tư');
      return;
    }

    setSaving(true);
    try {
      let linesToSave = validItems;
      // Trước khi lưu: nếu đã chọn HĐ chính, gắn lại CT lệch (tránh chỉ đổi số HĐ trên UI)
      if (form.hop_dong_mua_id) {
        const pool = await fetchPrimaryRemapPool(form.hop_dong_mua_id);
        const primarySo =
          form.so_hop_dong ||
          formHopDongMuaList.find((h) => String(h.id) === form.hop_dong_mua_id)?.so_hop_dong ||
          '';
        const { next, remapped, cleared } = remapChiTietToPrimaryHdm(
          validItems,
          form.hop_dong_mua_id,
          primarySo,
          pool,
          form.hop_dong_mua_id,
        );
        linesToSave = next;
        if (remapped > 0 || cleared > 0) {
          setForm((f) => ({ ...f, chi_tiet: next }));
        }
        if (cleared > 0) {
          addToast(
            'warning',
            `${cleared} dòng chưa khớp dòng HĐ ${primarySo || ''} — dùng «Kế thừa từ HĐ mua» rồi lưu lại`,
          );
          setSaving(false);
          return;
        }
      }

      const totals = summarizeChiTiet(linesToSave);
      const payload = {
        so_hoa_don: form.so_hoa_don.trim(),
        ngay_nhap: form.ngay_nhap,
        nha_cung_cap_id: Number(form.nha_cung_cap_id),
        hop_dong_mua_id: form.hop_dong_mua_id ? Number(form.hop_dong_mua_id) : null,
        tong_tien: totals.sauThue,
        ghi_chu: form.ghi_chu.trim() || null,
        chi_tiet: linesToSave.map((ct) => ({
          vat_tu_id: Number(ct.vat_tu_id),
          hop_dong_mua_chi_tiet_id: ct.hop_dong_mua_chi_tiet_id
            ? Number(ct.hop_dong_mua_chi_tiet_id)
            : null,
          ten_tren_hoa_don: ct.ten_tren_hoa_don.trim() || null,
          don_vi: ct.don_vi.trim() || null,
          so_luong: Number(ct.so_luong),
          don_gia: Number(ct.don_gia),
          thue_suat: Number(normalizeThueSuat(ct.thue_suat, 10)),
          thanh_tien: ct.thanh_tien,
        })),
      };
      if (editingId) {
        await hoaDonNhapApi.update(editingId, payload);
        addToast('success', 'Cập nhật hóa đơn nhập thành công');
      } else {
        await hoaDonNhapApi.create(payload);
        addToast('success', 'Tạo hóa đơn nhập thành công');
      }
      setModalOpen(false);
      fetchHoaDonNhap();
      if (editingId && expandedId === editingId) fetchExpandedData(editingId);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể lưu hóa đơn nhập');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await hoaDonNhapApi.delete(deleteTarget.id);
      addToast('success', 'Xóa hóa đơn nhập thành công');
      fetchHoaDonNhap();
      if (expandedId === deleteTarget.id) {
        setExpandedId(null);
        setExpandedData({ chi_tiet: [], loading: false });
      }
    } catch {
      addToast('error', 'Không thể xóa hóa đơn nhập');
    } finally {
      setDeleteTarget(null);
    }
  }

  async function fetchExpandedData(hdnId: number) {
    setExpandedData((prev) => ({ ...prev, loading: true }));
    try {
      const hdnDetail = await hoaDonNhapApi.get(hdnId);
      setExpandedData({
        chi_tiet: ((hdnDetail.data as any).chi_tiet || []) as any[],
        loading: false,
      });
    } catch {
      addToast('error', 'Không thể tải dữ liệu chi tiết');
      setExpandedData({ chi_tiet: [], loading: false });
    }
  }

  function toggleExpand(hdnId: number) {
    if (expandedId === hdnId) {
      setExpandedId(null);
      setExpandedData({ chi_tiet: [], loading: false });
    } else {
      setExpandedId(hdnId);
      fetchExpandedData(hdnId);
    }
  }

  const hasFilters = filterNhaCungCap || filterHopDongMua || filterDateFrom || filterDateTo;
  const formTotals = summarizeChiTiet(form.chi_tiet);
  const inheritAllSelected =
    inheritCandidates.length > 0 &&
    inheritCandidates.every((c) => inheritSelected[c.hop_dong_mua_chi_tiet_id]);

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Hóa đơn nhập</h1>
          <p className="mt-1 text-sm text-gray-500">
            Chứng từ giá/VAT — có thể kế thừa từ hợp đồng mua hoặc nhập từ XML HĐĐT
          </p>
        </div>
        <div className="page-actions">
          <input
            ref={xmlInputRef}
            type="file"
            accept=".xml,text/xml,application/xml"
            className="hidden"
            onChange={(e) => void handleImportXmlFile(e.target.files?.[0])}
          />
          <button
            type="button"
            className="btn-secondary flex items-center justify-center gap-2"
            disabled={importingXml}
            onClick={triggerXmlImport}
            title="Chọn file XML hóa đơn điện tử"
          >
            <FileUp className="w-4 h-4" />
            {importingXml ? 'Đang đọc XML...' : 'Nhập XML'}
          </button>
          <button
            type="button"
            className="btn-primary flex items-center justify-center gap-2"
            onClick={openAddModal}
          >
            <Plus className="w-4 h-4" />
            Thêm hóa đơn nhập
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:flex-nowrap md:items-end">
        <div className="min-w-0 md:flex-[1.4] [&>div]:max-w-none">
          <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm theo số hóa đơn..." />
        </div>
        <div className="min-w-0 md:w-[9.75rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
          <input
            type="date"
            value={filterDateFrom}
            onChange={(e) => setFilterDateFrom(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="min-w-0 md:w-[9.75rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
          <input
            type="date"
            value={filterDateTo}
            onChange={(e) => setFilterDateTo(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="min-w-0 md:flex-1">
          <label className="block text-xs font-medium text-gray-500 mb-1">Nhà cung cấp</label>
          <NhaCungCapFilterField
            value={filterNhaCungCap}
            onChange={(id) => {
              setFilterNhaCungCap(id);
              setCurrentPage(1);
            }}
            options={nhaCungCapList}
            placeholder="Lọc NCC..."
            className="min-w-0 w-full"
          />
        </div>
        <div className="min-w-0 md:w-[11rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Hợp đồng mua</label>
          <select
            value={filterHopDongMua}
            onChange={(e) => setFilterHopDongMua(e.target.value)}
            className="select-field"
          >
            <option value="">Tất cả</option>
            {hopDongMuaList.map((hdm) => (
              <option key={hdm.id} value={hdm.id}>
                {hdm.so_hop_dong}
              </option>
            ))}
          </select>
        </div>
        {hasFilters && (
          <button
            onClick={() => {
              setFilterNhaCungCap('');
              setFilterHopDongMua('');
              setFilterDateFrom('');
              setFilterDateTo('');
            }}
            className="btn-secondary text-sm w-full md:w-auto md:shrink-0"
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading || data.length > 0 ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full list-table-mua">
              <thead>
                <tr>
                  <th className="table-header w-10" />
                  <SortHeader column="so_hoa_don" label="Số HĐN" />
                  <SortHeader column="ngay_nhap" label="Ngày" />
                  <SortHeader column="ten_nha_cung_cap" label="Nhà cung cấp" />
                  <SortHeader column="so_hop_dong_mua" label="Hợp đồng mua" />
                  <SortHeader column="ten_du_an" label="Dự án" />
                  <SortHeader column="tong_tien" label="Tổng tiền" align="right" />
                  <th className="table-header">Ghi chú</th>
                  <th className="table-header w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-sm text-gray-500">
                      Đang tải...
                    </td>
                  </tr>
                ) : (
                  data.map((hdn) => {
                    const isExpanded = expandedId === hdn.id;
                    return [
                      <tr key={hdn.id} className="hover:bg-gray-50">
                        <td className="table-cell">
                          <button
                            type="button"
                            onClick={() => toggleExpand(hdn.id)}
                            className="p-1 text-gray-400 hover:text-gray-700"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="table-cell">
                          <button
                            type="button"
                            onClick={() => openViewModal(hdn)}
                            className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            {hdn.so_hoa_don}
                          </button>
                        </td>
                        <td className="table-cell text-gray-500">{formatDate(hdn.ngay_nhap)}</td>
                        <td className="table-cell">
                          {hdn.ten_nha_cung_cap || hdn.nha_cung_cap?.ten_nha_cung_cap || '—'}
                        </td>
                        <td className="table-cell text-gray-500 max-w-[220px]">
                          {(() => {
                            const hopDongs = hopDongMuaCuaHoaDon(hdn as HoaDonNhapListRow);
                            if (!hopDongs.length) return '—';
                            return (
                              <span
                                className="break-words"
                                title={hopDongs.map((h) => h.so).join(', ')}
                              >
                                {hopDongs.map((h, idx) => (
                                  <span key={h.id}>
                                    {idx > 0 ? ', ' : null}
                                    <button
                                      type="button"
                                      onClick={() => openHopDongMuaModal(h.id)}
                                      className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                                    >
                                      {h.so}
                                    </button>
                                  </span>
                                ))}
                              </span>
                            );
                          })()}
                        </td>
                        <td
                          className="table-cell text-gray-700 max-w-[14rem] truncate"
                          title={tenDuAnCuaHoaDon(hdn as HoaDonNhapListRow) || undefined}
                        >
                          {tenDuAnCuaHoaDon(hdn as HoaDonNhapListRow)}
                        </td>
                        <td className="table-cell text-right font-semibold">
                          {formatVND(hdn.tong_tien)}
                        </td>
                        <td className="table-cell text-gray-500 max-w-[160px] truncate">
                          {hdn.ghi_chu || '—'}
                        </td>
                        <td className="table-cell">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openViewModal(hdn)}
                              className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg"
                              title="Xem chi tiết"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(hdn)}
                              className="p-1.5 text-gray-400 hover:text-blue-600"
                              title="Sửa"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {isAdmin() && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(hdn)}
                                className="p-1.5 text-gray-400 hover:text-red-600"
                                title="Xóa"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>,
                      isExpanded ? (
                        <tr key={`${hdn.id}-exp`}>
                          <td colSpan={9} className="bg-slate-50 px-4 py-3">
                            {expandedData.loading ? (
                              <p className="text-xs text-gray-500">Đang tải...</p>
                            ) : expandedData.chi_tiet.length === 0 ? (
                              <p className="text-xs text-gray-500">Không có dòng chi tiết</p>
                            ) : (
                              <table className="w-full text-xs table-fixed">
                                <thead>
                                  <tr className="text-gray-500">
                                    <th className="text-left py-1 w-[10%]">Mã VT</th>
                                    <th className="text-left py-1 w-[22%]">Theo HĐ</th>
                                    <th className="text-left py-1 w-[24%]">Trên hóa đơn</th>
                                    <th className="text-left py-1 w-[6%]">ĐVT</th>
                                    <th className="text-right py-1 w-[7%]">SL</th>
                                    <th className="text-right py-1 w-[9%]">Đơn giá</th>
                                    <th className="text-right py-1 w-[10%]">Thành tiền</th>
                                    <th className="text-right py-1 w-[6%]">Thuế</th>
                                    <th className="text-right py-1 w-[6%]">Sau thuế</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {expandedData.chi_tiet.map((ct) => {
                                    const thue = Number(ct.thue_suat) || 0;
                                    const tt = Number(ct.thanh_tien) || 0;
                                    const tienThue = tt * (thue / 100);
                                    return (
                                      <tr key={ct.id} className="align-top">
                                        <td className="py-1 pr-2 whitespace-nowrap font-medium text-slate-600">
                                          {ct.ma_vat_tu || ct.vat_tu?.ma_vat_tu || '—'}
                                        </td>
                                        <td className="py-1 pr-2 whitespace-normal break-words overflow-hidden">
                                          {ct.ten_theo_hop_dong || ct.vat_tu?.ten_vat_tu || '—'}
                                        </td>
                                        <td className="py-1 pr-2 whitespace-normal break-words overflow-hidden">
                                          {ct.ten_tren_hoa_don || ct.vat_tu?.ten_vat_tu || '—'}
                                        </td>
                                        <td className="py-1 whitespace-normal break-words">
                                          {ct.don_vi_hien_thi || ct.don_vi || ct.vat_tu?.don_vi_tinh || '—'}
                                        </td>
                                        <td className="py-1 text-right whitespace-nowrap">{formatNumber(ct.so_luong)}</td>
                                        <td className="py-1 text-right whitespace-nowrap">{formatVND(ct.don_gia)}</td>
                                        <td className="py-1 text-right whitespace-nowrap">{formatVND(tt)}</td>
                                        <td className="py-1 text-right text-red-600 whitespace-nowrap">
                                          {thue}% · {formatVND(tienThue)}
                                        </td>
                                        <td className="py-1 text-right font-medium whitespace-nowrap">
                                          {formatVND(tt + tienThue)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </td>
                        </tr>
                      ) : null,
                    ];
                  })
                )}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          )}
        </div>
      ) : (
        <EmptyState
          icon={FileInput}
          title="Chưa có hóa đơn nhập"
          description="Tạo thủ công, kế thừa từ hợp đồng mua, hoặc nhập từ file XML HĐĐT"
          action={{ label: 'Thêm hóa đơn nhập', onClick: openAddModal }}
          secondaryAction={{
            label: importingXml ? 'Đang đọc XML...' : 'Nhập XML',
            onClick: triggerXmlImport,
          }}
        />
      )}

      <HoaDonNhapViewModal
        open={viewOpen}
        hoaDonNhapId={viewId}
        onOpenChange={(open) => {
          setViewOpen(open);
          if (!open) setViewId(null);
        }}
        onEdit={(id) => void openEditModal({ id })}
        panelClassName={VIEW_MODAL_PANEL}
      />

      <HopDongMuaViewModal
        open={viewHdmOpen}
        hopDongMuaId={viewHdmId}
        onOpenChange={(open) => {
          setViewHdmOpen(open);
          if (!open) setViewHdmId(null);
        }}
        panelClassName={VIEW_MODAL_PANEL}
      />

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Sửa hóa đơn nhập' : 'Tạo hóa đơn nhập'}
        panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Hủy
            </button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving
                ? 'Đang lưu...'
                : !editingId && taoDongThoi
                  ? 'Lưu HĐ mua + phiếu nhập + HĐN'
                  : 'Lưu hóa đơn'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {!editingId && (
            <>
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg border border-blue-200 bg-blue-50">
                <button
                  type="button"
                  className="btn-secondary inline-flex items-center gap-2 text-sm"
                  disabled={importingXml}
                  onClick={triggerXmlImport}
                >
                  <FileUp className="w-4 h-4" />
                  {importingXml ? 'Đang đọc XML...' : 'Nhập từ XML hóa đơn điện tử'}
                </button>
                <span className="text-xs text-blue-900/80 min-w-0 flex-1">
                  Chọn file <code className="text-[11px] bg-white/70 px-1 rounded">.xml</code> HĐĐT
                  → điền số HĐ, ngày, NCC, dòng hàng và gợi ý khớp hợp đồng mua (đã nhập kho).
                </span>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-emerald-200 bg-emerald-50 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="mt-1 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                  checked={taoDongThoi}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setTaoDongThoi(on);
                    setForm((f) => ({
                      ...f,
                      hop_dong_mua_id: on ? '' : f.hop_dong_mua_id,
                      so_hop_dong: on ? f.so_hop_dong || generateSoHopDongMua() : f.so_hop_dong,
                      chi_tiet: on ? (f.chi_tiet.length ? f.chi_tiet : [emptyChiTietRow()]) : [],
                    }));
                  }}
                />
                <span className="min-w-0">
                  <span className="font-semibold text-sm text-emerald-900 inline-flex items-center gap-1.5">
                    <PackagePlus className="w-4 h-4 shrink-0" />
                    Tạo đồng thời: HĐ mua → phiếu nhập → hóa đơn nhập
                  </span>
                  <span className="block text-xs text-emerald-800/80 mt-0.5">
                    Nhập dòng hàng mới → hệ thống tạo đúng thứ tự HĐ mua, phiếu nhập (tăng tồn), rồi
                    hóa đơn nhập.
                  </span>
                </span>
              </label>
            </>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-600">
                Số hóa đơn <span className="text-red-500">*</span>
              </label>
              <input
                className="input-field text-sm mt-1 w-full"
                value={form.so_hoa_don}
                onChange={(e) => setForm((f) => ({ ...f, so_hoa_don: e.target.value }))}
                placeholder="Gõ số hóa đơn..."
              />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600">Ngày hóa đơn</label>
              <input
                type="date"
                className="input-field text-sm mt-1 w-full"
                value={form.ngay_nhap}
                onChange={(e) => setForm((f) => ({ ...f, ngay_nhap: e.target.value }))}
              />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium text-gray-600">
                Nhà cung cấp <span className="text-red-500">*</span>
              </label>
              <div className="mt-1">
                <NhaCungCapFilterField
                  value={form.nha_cung_cap_id}
                  onChange={(id) =>
                    setForm((f) => ({
                      ...f,
                      nha_cung_cap_id: id,
                      hop_dong_mua_id: '',
                      chi_tiet: taoDongThoi ? f.chi_tiet : [],
                    }))
                  }
                  options={nhaCungCapList}
                  placeholder="Tìm nhà cung cấp..."
                  className="w-full"
                />
              </div>
            </div>
            {taoDongThoi && !editingId ? (
              <div>
                <label className="text-xs font-medium text-gray-600">
                  Số HĐ mua <span className="text-red-500">*</span>
                </label>
                <input
                  className="input-field text-sm mt-1 w-full"
                  value={form.so_hop_dong}
                  onChange={(e) => setForm((f) => ({ ...f, so_hop_dong: e.target.value }))}
                  placeholder="Số hợp đồng mua..."
                />
              </div>
            ) : (
              <div>
                <label className="text-xs font-medium text-gray-600">
                  Hợp đồng mua chính {!form.nha_cung_cap_id ? '' : '(chưa xuất hết)'}
                </label>
                <select
                  className="input-field text-sm mt-1 w-full"
                  value={form.hop_dong_mua_id}
                  disabled={!form.nha_cung_cap_id}
                  onChange={(e) => {
                    void changePrimaryHopDongMua(e.target.value);
                  }}
                >
                  <option value="">
                    {!form.nha_cung_cap_id
                      ? 'Chọn NCC trước'
                      : formHopDongMuaList.length
                        ? 'Chọn HĐ mua chính...'
                        : 'Không còn HĐ chưa xuất hết'}
                  </option>
                  {formHopDongMuaList.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.so_hop_dong}
                    </option>
                  ))}
                </select>
                {(() => {
                  const primarySo =
                    form.so_hop_dong ||
                    formHopDongMuaList.find((h) => String(h.id) === form.hop_dong_mua_id)
                      ?.so_hop_dong ||
                    '';
                  const boSung = [
                    ...new Set(
                      form.chi_tiet
                        .map((c) => c.so_hop_dong)
                        .filter((s) => s && s !== primarySo),
                    ),
                  ];
                  if (!boSung.length) return null;
                  return (
                    <p className="mt-1 text-xs text-amber-700">
                      Bổ sung: {boSung.join(', ')}
                    </p>
                  );
                })()}
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-gray-600">Ghi chú</label>
              <input
                className="input-field text-sm mt-1 w-full"
                value={form.ghi_chu}
                onChange={(e) => setForm((f) => ({ ...f, ghi_chu: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
              <span className="text-xs font-bold text-gray-600 uppercase">Chi tiết hóa đơn</span>
              {taoDongThoi && !editingId ? (
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, chi_tiet: [...f.chi_tiet, emptyChiTietRow()] }))
                  }
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline"
                >
                  <Plus className="w-4 h-4" />
                  Thêm dòng
                </button>
              ) : (
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void openInherit()}
                    disabled={!form.nha_cung_cap_id}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline disabled:opacity-40"
                  >
                    <ClipboardList className="w-4 h-4" />
                    Kế thừa từ HĐ mua
                  </button>
                  <button
                    type="button"
                    onClick={() => void openBoSungHopDong()}
                    disabled={!form.nha_cung_cap_id || !form.hop_dong_mua_id}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 hover:underline disabled:opacity-40"
                    title={
                      !form.hop_dong_mua_id
                        ? 'Chọn HĐ mua chính trước'
                        : 'Thêm dòng từ hợp đồng mua khác cùng NCC'
                    }
                  >
                    <PackagePlus className="w-4 h-4" />
                    Bổ sung hợp đồng
                  </button>
                </div>
              )}
            </div>

            {form.chi_tiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                {taoDongThoi
                  ? 'Bấm «Thêm dòng» và gõ tên vật tư, SL, đơn giá. Vật tư mới chỉ được tạo khi lưu.'
                  : 'Chọn NCC rồi bấm «Kế thừa từ HĐ mua» để lấy dòng còn lại.'}
              </p>
            ) : (
              <div className="rounded-lg border border-gray-200 overflow-hidden">
                <table className="w-full text-sm table-fixed">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-header text-xs w-8">#</th>
                      {taoDongThoi && !editingId ? (
                        <>
                          <th className="table-header text-xs w-[10%]">Mã VT</th>
                          <th className="table-header text-xs w-[22%]">Tên vật tư</th>
                        </>
                      ) : (
                        <>
                          <th className="table-header text-xs w-[12%]">Mã / vật tư</th>
                          <th className="table-header text-xs w-[12%]">Số HĐ</th>
                        </>
                      )}
                      <th className="table-header text-xs w-[20%]">Tên trên hóa đơn</th>
                      <th className="table-header text-xs w-[8%]">Đơn vị</th>
                      <th className="table-header text-xs text-right w-[9%]">Số lượng</th>
                      <th className="table-header text-xs text-right w-[10%]">Đơn giá</th>
                      <th className="table-header text-xs text-right w-[12%]">Thành tiền</th>
                      <th className="table-header text-xs text-center w-[8%]">Thuế %</th>
                      <th className="table-header text-xs w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {form.chi_tiet.map((ct, idx) => (
                        <tr
                          key={`${ct.hop_dong_mua_chi_tiet_id || 'x'}-${idx}`}
                          className="bg-white align-top"
                        >
                          <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                          {taoDongThoi && !editingId ? (
                            <>
                              <td className="table-cell text-xs font-medium text-gray-800 whitespace-nowrap align-middle">
                                {ct.ma_vat_tu ||
                                  vatTuList.find((v) => String(v.id) === ct.vat_tu_id)?.ma_vat_tu ||
                                  '—'}
                              </td>
                              <td className="table-cell p-1 whitespace-normal overflow-hidden align-top">
                                <VatTuFilterField
                                  value={ct.vat_tu_id}
                                  options={vatTuList}
                                  allowFreeText
                                  textValue={ct.ten_theo_hop_dong}
                                  hideTonKho
                                  placeholder="Gõ tên vật tư..."
                                  className="w-full"
                                  onTextChange={(ten) => {
                                    // Không đụng tên trên HĐ khi đang gõ/sửa tên vật tư
                                    updateChiTiet(idx, { ten_theo_hop_dong: ten });
                                  }}
                                  onFreeTextCommit={(ten) => {
                                    // Chỉ khớp VT đã có — tạo mới khi lưu HĐ
                                    matchExistingVatTuForRow(idx, ten);
                                  }}
                                  onChange={(id, picked) => {
                                    if (!id) {
                                      updateChiTiet(idx, { vat_tu_id: '', ma_vat_tu: '' });
                                      return;
                                    }
                                    const ten =
                                      picked?.ten_vat_tu ||
                                      picked?.ten_theo_hop_dong_mua ||
                                      ct.ten_theo_hop_dong;
                                    const patch: Partial<ChiTietForm> = {
                                      vat_tu_id: id,
                                      ma_vat_tu: picked?.ma_vat_tu || '',
                                      ten_theo_hop_dong: ten,
                                      ...(picked?.don_vi_tinh && !ct.don_vi.trim()
                                        ? { don_vi: picked.don_vi_tinh }
                                        : {}),
                                    };
                                    // Mặc định tên trên HĐ = tên theo HĐ mua nếu còn trống
                                    if (!ct.ten_tren_hoa_don.trim() && ten) {
                                      patch.ten_tren_hoa_don = ten;
                                    }
                                    updateChiTiet(idx, patch);
                                  }}
                                />
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="table-cell p-1">
                                <VatTuFilterField
                                  value={ct.vat_tu_id}
                                  options={vatTuList}
                                  showMaInLabel
                                  hideTonKho
                                  placeholder="Chọn mã vật tư..."
                                  className="w-full"
                                  onChange={(id, picked) => {
                                    updateChiTiet(idx, {
                                      vat_tu_id: id,
                                      ma_vat_tu: picked?.ma_vat_tu || '',
                                      ...(picked?.don_vi_tinh && !ct.don_vi.trim()
                                        ? { don_vi: picked.don_vi_tinh }
                                        : {}),
                                    });
                                  }}
                                />
                              </td>
                              <td className="table-cell text-xs text-gray-600 whitespace-nowrap">
                                {ct.so_hop_dong || '—'}
                              </td>
                            </>
                          )}
                          <td className="table-cell p-1 whitespace-normal overflow-hidden align-top">
                            <textarea
                              className="input-field text-xs w-full min-h-[2.5rem] resize-y whitespace-normal break-words"
                              rows={2}
                              value={ct.ten_tren_hoa_don}
                              onChange={(e) =>
                                updateChiTiet(idx, { ten_tren_hoa_don: e.target.value })
                              }
                              placeholder="Tên trên HĐN..."
                            />
                          </td>
                          <td className="table-cell p-1">
                            <input
                              className="input-field text-xs w-full text-center"
                              value={ct.don_vi}
                              onChange={(e) => updateChiTiet(idx, { don_vi: e.target.value })}
                            />
                          </td>
                          <td className="table-cell p-1">
                            <input
                              className="input-field text-xs w-full text-right"
                              value={ct.so_luong}
                              onChange={(e) => updateChiTiet(idx, { so_luong: e.target.value })}
                            />
                          </td>
                          <td className="table-cell p-1">
                            <input
                              className="input-field text-xs w-full text-right"
                              value={ct.don_gia}
                              onChange={(e) => updateChiTiet(idx, { don_gia: e.target.value })}
                            />
                          </td>
                          <td className="table-cell text-xs text-right font-medium whitespace-nowrap">
                            {formatVND(ct.thanh_tien)}
                          </td>
                          <td className="table-cell p-1">
                            <select
                              className="input-field text-xs w-full text-center"
                              value={normalizeThueSuat(ct.thue_suat, 10)}
                              onChange={(e) => updateChiTiet(idx, { thue_suat: e.target.value })}
                            >
                              <option value="0">0%</option>
                              <option value="5">5%</option>
                              <option value="8">8%</option>
                              <option value="10">10%</option>
                            </select>
                          </td>
                          <td className="table-cell p-1 text-center">
                            <button
                              type="button"
                              onClick={() => removeChiTietRow(idx)}
                              className="p-1 text-gray-300 hover:text-red-500"
                              title="Xóa dòng"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-4 ml-auto w-full max-w-sm rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Tiền hàng (trước thuế)</span>
                <span className="font-medium">{formatVND(formTotals.truocThue)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-red-600">Thuế VAT 8%</span>
                <span className="text-red-600">{formatVND(formTotals.thue8)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-red-600">Thuế VAT 10%</span>
                <span className="text-red-600">{formatVND(formTotals.thue10)}</span>
              </div>
              {formTotals.thueKhac > 0 && (
                <div className="flex justify-between">
                  <span className="text-red-600">Thuế khác</span>
                  <span className="text-red-600">{formatVND(formTotals.thueKhac)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-200 pt-2 mt-1">
                <span className="font-bold text-gray-800">Tổng hóa đơn sau thuế</span>
                <span className="text-base font-bold text-blue-700">
                  {formatVND(formTotals.sauThue)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={inheritOpen}
        onOpenChange={setInheritOpen}
        title={
          inheritMode === 'bo-sung'
            ? 'Bổ sung dòng từ hợp đồng mua khác'
            : 'Kế thừa dòng chưa xuất hóa đơn'
        }
        panelClassName="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setInheritOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={confirmInherit}>
              {inheritMode === 'bo-sung' ? 'Bổ sung vào hóa đơn' : 'Thêm vào hóa đơn'}
            </button>
          </>
        }
      >
        <div className="space-y-3 max-h-[60vh] overflow-y-auto">
          {inheritMode === 'bo-sung' && form.so_hop_dong ? (
            <p className="text-xs text-gray-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              HĐ chính giữ nguyên: <span className="font-semibold">{form.so_hop_dong}</span>. Chỉ
              thêm dòng từ HĐ mua khác cùng NCC.
            </p>
          ) : null}
          <div>
            <label className="text-xs text-gray-600">
              {inheritMode === 'bo-sung'
                ? 'Chọn hợp đồng mua bổ sung (chưa xuất hết)'
                : 'Lọc theo hợp đồng mua (chưa xuất hết)'}
            </label>
            <select
              className="input-field text-sm mt-1 w-full"
              value={inheritHdmFilter}
              onChange={(e) => void reloadInheritWithHdm(e.target.value)}
            >
              {inheritMode === 'bo-sung' ? null : (
                <option value="">Tất cả HĐ chưa xuất hết</option>
              )}
              {(inheritMode === 'bo-sung'
                ? formHopDongMuaList.filter((h) => String(h.id) !== form.hop_dong_mua_id)
                : formHopDongMuaList
              ).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.so_hop_dong}
                </option>
              ))}
            </select>
          </div>

          {inheritLoading ? (
            <p className="text-sm text-gray-500 py-6 text-center">Đang tải...</p>
          ) : inheritCandidates.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">
              Không còn dòng nào chưa xuất hóa đơn.
            </p>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={inheritAllSelected}
                  onChange={(e) => {
                    const on = e.target.checked;
                    const next: Record<number, boolean> = {};
                    for (const c of inheritCandidates) next[c.hop_dong_mua_chi_tiet_id] = on;
                    setInheritSelected(next);
                  }}
                />
                Chọn tất cả ({inheritCandidates.length})
              </label>
              <div className="space-y-2">
                {inheritCandidates.map((c) => (
                  <label
                    key={c.hop_dong_mua_chi_tiet_id}
                    className="flex gap-3 items-start border border-gray-200 rounded-lg p-3 hover:bg-blue-50/40 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={!!inheritSelected[c.hop_dong_mua_chi_tiet_id]}
                      onChange={(e) =>
                        setInheritSelected((prev) => ({
                          ...prev,
                          [c.hop_dong_mua_chi_tiet_id]: e.target.checked,
                        }))
                      }
                    />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="font-medium text-gray-900 truncate">
                        {c.ten_hien_thi_hoa_don || c.ten_san_pham}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        HĐ {c.so_hop_dong}
                        {c.ten_san_pham && c.ten_san_pham !== c.ten_hien_thi_hoa_don
                          ? ` · Theo HĐ: ${c.ten_san_pham}`
                          : ''}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        SL HĐ {formatNumber(c.so_luong_hop_dong)} · Đã xuất HĐ{' '}
                        {formatNumber(c.so_luong_da_xuat_hoa_don)} ·{' '}
                        <span className="font-semibold text-amber-700">
                          Còn {formatNumber(c.so_luong_con_lai)}
                        </span>
                        {c.don_gia ? ` · ĐG ${formatVND(c.don_gia)}` : ''}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={xmlLinkOpen}
        onOpenChange={(open) => {
          setXmlLinkOpen(open);
          if (!open) {
            setPendingXmlForm(null);
            setXmlLinkSuggestions([]);
          }
        }}
        title="Xác nhận liên kết hợp đồng mua"
        panelClassName="max-w-[96vw] w-[96vw] h-[94dvh] sm:h-[92vh] max-h-[94dvh] sm:max-h-[92vh]"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setXmlLinkOpen(false);
                setPendingXmlForm(null);
              }}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                if (!pendingXmlForm) return;
                openXmlFormAsTaoMoi(pendingXmlForm);
                setXmlLinkOpen(false);
                setPendingXmlForm(null);
              }}
            >
              Tạo mới HĐM → PNH → HĐN
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!xmlLinkSuggestions.length || xmlLinkLoading}
              onClick={() => {
                if (!pendingXmlForm) return;
                const picked = xmlLinkSuggestions[xmlLinkSelectedIdx];
                if (!picked?.hop_dong_mua) return;
                applyXmlLinkSuggestion(pendingXmlForm, picked);
                setXmlLinkOpen(false);
                setPendingXmlForm(null);
              }}
            >
              Dùng gợi ý đã chọn
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {pendingXmlForm ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 overflow-hidden">
              <div className="px-3 py-2 border-b border-slate-200 bg-white">
                <p className="text-sm font-semibold text-gray-900">Chi tiết hóa đơn từ XML</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Số HĐ <span className="font-medium text-gray-800">{pendingXmlForm.so_hoa_don || '—'}</span>
                  {' · '}Ngày {formatDate(pendingXmlForm.ngay_nhap) || '—'}
                  {' · '}NCC{' '}
                  <span className="font-medium text-gray-800">
                    {nhaCungCapList.find((n) => String(n.id) === pendingXmlForm.nha_cung_cap_id)
                      ?.ten_nha_cung_cap || '—'}
                  </span>
                  {' · '}
                  {pendingXmlForm.chi_tiet.length} dòng
                </p>
              </div>
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100/80 sticky top-0">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-semibold text-gray-600 w-8">#</th>
                      <th className="px-2 py-1.5 text-left font-semibold text-gray-600">Tên trên HĐ</th>
                      <th className="px-2 py-1.5 text-center font-semibold text-gray-600 w-14">ĐV</th>
                      <th className="px-2 py-1.5 text-right font-semibold text-gray-600 w-20">SL</th>
                      <th className="px-2 py-1.5 text-right font-semibold text-gray-600 w-24">Đơn giá</th>
                      <th className="px-2 py-1.5 text-right font-semibold text-gray-600 w-28">
                        Thành tiền
                      </th>
                      <th className="px-2 py-1.5 text-center font-semibold text-gray-600 w-14">VAT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {pendingXmlForm.chi_tiet.map((ct, idx) => (
                      <tr key={`xml-preview-${idx}`}>
                        <td className="px-2 py-1.5 text-gray-400">{idx + 1}</td>
                        <td className="px-2 py-1.5 text-gray-800 break-words whitespace-normal">
                          {ct.ten_tren_hoa_don || ct.ten_theo_hop_dong || '—'}
                        </td>
                        <td className="px-2 py-1.5 text-center text-gray-600">{ct.don_vi || '—'}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                          {formatNumber(Number(ct.so_luong) || 0)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                          {formatVND(Number(ct.don_gia) || 0)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-medium text-gray-900">
                          {formatVND(ct.thanh_tien || 0)}
                        </td>
                        <td className="px-2 py-1.5 text-center text-gray-600">
                          {ct.thue_suat ? `${ct.thue_suat}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200">
                      <td colSpan={5} className="px-2 py-1.5 text-right text-gray-600 font-medium">
                        Tổng trước thuế
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-gray-900">
                        {formatVND(
                          pendingXmlForm.chi_tiet.reduce((s, ct) => s + (ct.thanh_tien || 0), 0),
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            <p className="text-sm text-gray-600">
              Gợi ý hợp đồng mua còn SL xuất HĐN (đã nhập kho − đã xuất HĐN). Chọn một HĐ mua để
              gắn, hoặc tạo mới HĐM → phiếu nhập → HĐN.
            </p>
            {xmlLinkLoading ? (
              <p className="text-sm text-gray-500 py-6 text-center">Đang tìm liên kết...</p>
            ) : xmlLinkSuggestions.length === 0 ? (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                Không tìm thấy HĐ mua khớp (hoặc chưa nhập kho). Nên chọn «Tạo mới HĐM → PNH → HĐN».
              </p>
            ) : (
              <div className="space-y-3">
                {xmlLinkSuggestTaoMoi ? (
                  <p className="text-xs text-amber-700">
                    Độ khớp chưa cao — kiểm tra kỹ trước khi dùng gợi ý, hoặc tạo mới.
                  </p>
                ) : null}
                {xmlLinkSuggestions.map((s, idx) => {
                  const hdmLines = s.hop_dong_mua?.chi_tiet || [];
                  const hdmKey = s.hop_dong_mua?.id ?? idx;
                  return (
                    <label
                      key={`${hdmKey}-${idx}`}
                      className={`flex gap-3 p-3 rounded-lg border cursor-pointer ${
                        xmlLinkSelectedIdx === idx
                          ? 'border-blue-400 bg-blue-50'
                          : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="xml_link_suggest"
                        className="mt-1 shrink-0"
                        checked={xmlLinkSelectedIdx === idx}
                        onChange={() => setXmlLinkSelectedIdx(idx)}
                      />
                      <div className="min-w-0 flex-1 text-sm space-y-2">
                        <div>
                          <div className="font-semibold text-gray-900">
                            HĐ mua {s.hop_dong_mua?.so_hop_dong || '—'}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5">
                            {s.hop_dong_mua?.ngay_ky
                              ? `Ngày ký ${formatDate(s.hop_dong_mua.ngay_ky)} · `
                              : ''}
                            Khớp {Math.round(s.coverage * 100)}% dòng · điểm {s.score.toFixed(2)}
                          </div>
                        </div>

                        {s.hop_dong_mua ? (
                          <div className="rounded-md border border-gray-200 overflow-hidden bg-white">
                            <div className="px-2 py-1.5 bg-amber-50 border-b border-amber-100 text-xs font-semibold text-amber-900">
                              Chi tiết HĐ mua {s.hop_dong_mua.so_hop_dong}
                              {hdmLines.length ? ` · ${hdmLines.length} dòng` : ''}
                            </div>
                            {hdmLines.length === 0 ? (
                              <p className="px-2 py-2 text-xs text-gray-500">Không có dòng chi tiết</p>
                            ) : (
                              <div className="overflow-x-auto max-h-52 overflow-y-auto">
                                <table className="w-full text-xs">
                                  <thead className="bg-gray-50 sticky top-0">
                                    <tr>
                                      <th className="px-2 py-1 text-left font-semibold text-gray-600 w-8">
                                        #
                                      </th>
                                      <th className="px-2 py-1 text-left font-semibold text-gray-600 w-16">
                                        Mã
                                      </th>
                                      <th className="px-2 py-1 text-left font-semibold text-gray-600">
                                        Tên theo HĐ
                                      </th>
                                      <th className="px-2 py-1 text-center font-semibold text-gray-600 w-12">
                                        ĐV
                                      </th>
                                      <th className="px-2 py-1 text-right font-semibold text-gray-600 w-14">
                                        Đã nhập
                                      </th>
                                      <th className="px-2 py-1 text-right font-semibold text-gray-600 w-14">
                                        Đã HĐN
                                      </th>
                                      <th className="px-2 py-1 text-right font-semibold text-gray-600 w-14">
                                        Còn
                                      </th>
                                      <th className="px-2 py-1 text-right font-semibold text-gray-600 w-24">
                                        Đơn giá
                                      </th>
                                      <th className="px-2 py-1 text-center font-semibold text-gray-600 w-12">
                                        VAT
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-gray-100">
                                    {hdmLines.map((ct, li) => (
                                      <tr key={ct.id}>
                                        <td className="px-2 py-1 text-gray-400">{li + 1}</td>
                                        <td className="px-2 py-1 text-slate-600 whitespace-nowrap">
                                          {ct.ma_vat_tu || '—'}
                                        </td>
                                        <td className="px-2 py-1 text-gray-800 break-words whitespace-normal">
                                          {ct.ten_san_pham || ct.ten_vat_tu || '—'}
                                        </td>
                                        <td className="px-2 py-1 text-center text-gray-600">
                                          {ct.don_vi || '—'}
                                        </td>
                                        <td className="px-2 py-1 text-right tabular-nums text-green-700">
                                          {formatNumber(ct.so_luong_da_nhap || 0)}
                                        </td>
                                        <td className="px-2 py-1 text-right tabular-nums text-gray-600">
                                          {formatNumber(ct.so_luong_da_xuat_hoa_don || 0)}
                                        </td>
                                        <td className="px-2 py-1 text-right tabular-nums font-medium text-amber-700">
                                          {formatNumber(ct.so_luong_con_lai ?? 0)}
                                        </td>
                                        <td className="px-2 py-1 text-right tabular-nums">
                                          {formatVND(ct.don_gia)}
                                        </td>
                                        <td className="px-2 py-1 text-center text-gray-600">
                                          {ct.thue_suat != null ? `${ct.thue_suat}%` : '—'}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        ) : null}

                        <ul className="space-y-0.5 text-xs text-gray-600">
                          {s.line_matches.slice(0, 4).map((m) => (
                            <li key={`${hdmKey}-${m.xml_idx}`} className="break-words">
                              XML: {m.xml_ten}
                              {m.ten_theo_hop_dong || m.ten_tren_hoa_don
                                ? ` → ${m.ten_tren_hoa_don || m.ten_theo_hop_dong}`
                                : ''}
                              {m.ma_vat_tu ? ` (${m.ma_vat_tu})` : ''}
                            </li>
                          ))}
                          {s.line_matches.length > 4 ? (
                            <li className="text-gray-400">… +{s.line_matches.length - 4} dòng khớp</li>
                          ) : null}
                        </ul>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Xóa hóa đơn nhập"
        description={`Xóa hóa đơn «${deleteTarget?.so_hoa_don}»? (Không ảnh hưởng tồn kho — tồn do phiếu nhập.)`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
