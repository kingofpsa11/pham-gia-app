import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  phieuNhapHangApi,
  nhaCungCapApi,
  hopDongMuaApi,
} from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import {
  formatDate,
  formatNumber,
  toInputDateValue,
  getTodayInputValue,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import NhaCungCapFilterField from '../../components/shared/NhaCungCapFilterField';
import {
  PackagePlus,
  Plus,
  Pencil,
  Trash2,
  ClipboardList,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type { NhaCungCap, HopDongMua, PhieuNhapHang } from '../../types';
import PhieuNhapHangViewModal from './PhieuNhapHangViewModal';
import HopDongMuaViewModal from '../hop-dong-mua/HopDongMuaViewModal';
import HoaDonNhapViewModal from '../hoa-don-nhap/HoaDonNhapViewModal';
import {
  LIST_COL_ACTION,
  LIST_COL_DATE,
  LIST_COL_DOC,
  LIST_COL_NAME,
  LIST_TABLE_CARD,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  listTableMinStyle,
} from '../../lib/listTable';

const PAGE_SIZE_MIN = 8;
const PAGE_SIZE_MAX = 80;
const ROW_HEIGHT_FALLBACK = 53;
const TABLE_CLASS =
  'w-full max-w-full table-fixed list-table-mua bang-chi-tiet-table [&_.table-header]:px-1 [&_.table-header]:py-1.5 [&_.table-header]:normal-case [&_.table-header]:tracking-normal [&_.table-cell]:px-1 [&_.table-cell]:py-1.5 [&_td]:overflow-hidden';
const WRAP_CELL = 'table-cell !whitespace-normal break-words align-top';
const DOC_NO_CELL_LINE =
  'table-cell !whitespace-normal break-words [overflow-wrap:anywhere] !overflow-visible align-top font-medium leading-snug text-[12px] sm:text-[13px]';
const DATE_CELL = 'table-cell whitespace-nowrap align-top text-gray-500';
/** Modal xem HĐ mua / HĐN từ danh sách: khoảng 4/5 màn hình, giống trang Hóa đơn nhập. */
const VIEW_MODAL_PANEL =
  'w-full sm:w-[80vw] sm:max-w-[80vw] h-[80dvh] sm:h-[80vh] max-h-[80dvh] sm:max-h-[80vh]';

function estimateListPageSize(): number {
  if (typeof window === 'undefined') return 20;
  const usable = window.innerHeight - 280;
  return Math.max(
    PAGE_SIZE_MIN,
    Math.min(PAGE_SIZE_MAX, Math.floor(usable / ROW_HEIGHT_FALLBACK) || PAGE_SIZE_MIN),
  );
}

function parseHoaDonNhapLinks(row: PhieuNhapHang): Array<{ id: number; so: string }> {
  const ids = String(row.hoa_don_nhap_ids || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((id) => id > 0);
  const labels = String(row.so_hoa_don || '')
    .split(', ')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) return [];
  return ids.map((id, i) => ({ id, so: labels[i] || String(id) }));
}

interface ChiTietForm {
  vat_tu_id: string;
  hop_dong_mua_chi_tiet_id: string;
  ten_vat_tu: string;
  ma_vat_tu: string;
  don_vi: string;
  so_luong_hop_dong: number;
  so_luong_da_nhap: number;
  so_luong_con_lai: number;
  so_luong: string;
  ghi_chu: string;
}

interface FormValues {
  so_phieu: string;
  ngay_nhap: string;
  nha_cung_cap_id: string;
  hop_dong_mua_id: string;
  hoa_don_nhap_id: string;
  ghi_chu: string;
  chi_tiet: ChiTietForm[];
}

interface InheritCandidate {
  hop_dong_mua_chi_tiet_id: number;
  vat_tu_id: number;
  ten_hien_thi: string;
  ten_san_pham: string;
  ma_vat_tu: string;
  don_vi_hien_thi: string;
  so_luong_hop_dong: number;
  so_luong_da_nhap: number;
  so_luong_con_lai: number;
}

const emptyForm: FormValues = {
  so_phieu: '',
  ngay_nhap: getTodayInputValue(),
  nha_cung_cap_id: '',
  hop_dong_mua_id: '',
  hoa_don_nhap_id: '',
  ghi_chu: '',
  chi_tiet: [],
};

export default function PhieuNhapHangList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<PhieuNhapHang[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(estimateListPageSize);
  const [totalCount, setTotalCount] = useState(0);
  const [sortBy, setSortBy] = useState('ngay_nhap');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const pageSizeRef = useRef(pageSize);
  const fittingRef = useRef(false);
  pageSizeRef.current = pageSize;

  const [nhaCungCapList, setNhaCungCapList] = useState<NhaCungCap[]>([]);
  const [hopDongMuaList, setHopDongMuaList] = useState<HopDongMua[]>([]);
  const [filterNcc, setFilterNcc] = useState('');
  const [filterHdmId, setFilterHdmId] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PhieuNhapHang | null>(null);
  const [viewId, setViewId] = useState<number | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewHdmId, setViewHdmId] = useState<number | null>(null);
  const [viewHdmOpen, setViewHdmOpen] = useState(false);
  const [viewHdnId, setViewHdnId] = useState<number | null>(null);
  const [viewHdnOpen, setViewHdnOpen] = useState(false);

  const [inheritOpen, setInheritOpen] = useState(false);
  const [inheritLoading, setInheritLoading] = useState(false);
  const [inheritCandidates, setInheritCandidates] = useState<InheritCandidate[]>([]);
  const [inheritSelected, setInheritSelected] = useState<Record<number, boolean>>({});

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const { data: rows, total } = await phieuNhapHangApi.list({
        search: search.trim() || undefined,
        nha_cung_cap_id: filterNcc || undefined,
        hop_dong_mua_id: filterHdmId || undefined,
        page: currentPage,
        limit: pageSize,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setData((rows as PhieuNhapHang[]) || []);
      setTotalCount(total || 0);
    } catch {
      addToast('error', 'Không thể tải phiếu nhập hàng');
    } finally {
      setLoading(false);
    }
  }, [search, filterNcc, filterHdmId, currentPage, pageSize, sortBy, sortDir, addToast]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useLayoutEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap || loading || data.length === 0) return;

    const applyPageSize = (next: number) => {
      const clamped = Math.max(PAGE_SIZE_MIN, Math.min(PAGE_SIZE_MAX, next));
      if (clamped === pageSizeRef.current) return;
      fittingRef.current = true;
      setPageSize(clamped);
      requestAnimationFrame(() => {
        fittingRef.current = false;
      });
    };

    const fitRows = () => {
      if (fittingRef.current) return;
      const thead = wrap.querySelector('thead');
      const bodyRows = Array.from(wrap.querySelectorAll('tbody tr')) as HTMLTableRowElement[];
      if (!thead || bodyRows.length === 0) return;

      const avail = wrap.clientHeight - thead.getBoundingClientRect().height;
      if (avail <= 0) return;

      let used = 0;
      let fit = 0;
      let maxH = ROW_HEIGHT_FALLBACK;
      for (const tr of bodyRows) {
        const h = tr.getBoundingClientRect().height;
        maxH = Math.max(maxH, h);
        if (used + h > avail + 0.5) break;
        used += h;
        fit += 1;
      }

      const current = pageSizeRef.current;
      if (fit < bodyRows.length) {
        applyPageSize(Math.max(PAGE_SIZE_MIN, fit));
        return;
      }

      // Chỉ nới thêm khi đang hiện đủ pageSize dòng (không phải trang cuối thiếu dòng)
      if (bodyRows.length === current && current < PAGE_SIZE_MAX && totalCount > current) {
        const leftover = avail - used;
        if (leftover >= maxH + 2) {
          applyPageSize(current + Math.max(1, Math.floor(leftover / maxH)));
        }
      }
    };

    fitRows();
    const raf1 = requestAnimationFrame(() => {
      fitRows();
      requestAnimationFrame(fitRows);
    });
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) fitRows();
    });
    const ro = new ResizeObserver(() => fitRows());
    ro.observe(wrap);
    const onResize = () => {
      applyPageSize(PAGE_SIZE_MAX);
      requestAnimationFrame(fitRows);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [loading, data, pageSize, totalCount]);

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'ngay_nhap' ? 'desc' : 'asc');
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
      <th className={`table-header whitespace-nowrap ${align === 'right' ? 'text-right' : ''}`}>
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 font-semibold hover:text-blue-700 ${
            align === 'right' ? 'ml-auto' : ''
          } ${active ? 'text-blue-700' : ''}`}
          title="Sắp xếp"
        >
          {label}
          <Icon className="w-3 h-3 shrink-0" />
        </button>
      </th>
    );
  }

  function openViewModal(row: { id: number }) {
    setViewId(row.id);
    setViewOpen(true);
  }

  function openHopDongMuaModal(hopDongMuaId: number | undefined | null) {
    const id = Number(hopDongMuaId);
    if (!(id > 0)) return;
    setViewHdmId(id);
    setViewHdmOpen(true);
  }

  function openHoaDonNhapModal(hoaDonNhapId: number | undefined | null) {
    const id = Number(hoaDonNhapId);
    if (!(id > 0)) return;
    setViewHdnId(id);
    setViewHdnOpen(true);
  }

  useEffect(() => {
    nhaCungCapApi.list({ limit: 9999 }).then((r) => setNhaCungCapList((r.data as NhaCungCap[]) || []));
  }, []);

  useEffect(() => {
    if (!form.nha_cung_cap_id) {
      setHopDongMuaList([]);
      return;
    }
    let cancelled = false;
    hopDongMuaApi
      .list({
        nha_cung_cap_id: form.nha_cung_cap_id,
        chua_nhap_het: 1,
        // Khi sửa: trừ phiếu hiện tại để HĐ của phiếu này vẫn hiện
        exclude_phieu_nhap_hang_id: editingId || undefined,
        limit: 9999,
      })
      .then(async (r) => {
        if (cancelled) return;
        let rows = (r.data as HopDongMua[]) || [];
        // Bảo đảm HĐ đang chọn vẫn có trong list (trường hợp lệch dữ liệu cũ)
        const selectedId = Number(form.hop_dong_mua_id);
        if (selectedId > 0 && !rows.some((h) => Number(h.id) === selectedId)) {
          try {
            const detail = await hopDongMuaApi.get(selectedId);
            if (detail.data) rows = [detail.data as HopDongMua, ...rows];
          } catch {
            /* ignore */
          }
        }
        setHopDongMuaList(rows);
      })
      .catch(() => {
        if (!cancelled) setHopDongMuaList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.nha_cung_cap_id, form.hop_dong_mua_id, editingId]);

  async function openAddModal() {
    setEditingId(null);
    let so = '';
    try {
      const res = await phieuNhapHangApi.soTiepTheo(new Date().getFullYear());
      so = res.data?.so || '';
    } catch {
      so = '';
    }
    setForm({ ...emptyForm, so_phieu: so, ngay_nhap: getTodayInputValue(), chi_tiet: [] });
    setModalOpen(true);
  }

  async function loadRemainForLines(
    hdmId: string,
    lines: Array<{
      hop_dong_mua_chi_tiet_id: string;
      so_luong: string;
      ghi_chu: string;
      vat_tu_id?: string;
      ten_vat_tu?: string;
      ma_vat_tu?: string;
      don_vi?: string;
    }>,
    excludePnhId?: number | null,
  ): Promise<ChiTietForm[]> {
    if (!hdmId || !lines.length) return [];
    const remainMap = new Map<number, InheritCandidate>();
    const detailMap = new Map<number, any>();
    try {
      const [remainRes, detail] = await Promise.all([
        hopDongMuaApi.dongChuaNhap({
          hop_dong_mua_id: hdmId,
          exclude_phieu_nhap_hang_id: excludePnhId || undefined,
        }),
        hopDongMuaApi.get(Number(hdmId)),
      ]);
      for (const c of (remainRes.data || []) as InheritCandidate[]) {
        remainMap.set(Number(c.hop_dong_mua_chi_tiet_id), c);
      }
      for (const ct of detail.data?.chi_tiet || []) {
        detailMap.set(Number(ct.id), ct);
      }
    } catch {
      // fallback xuống dữ liệu sẵn có trên dòng phiếu
    }

    return lines.map((line) => {
      const id = Number(line.hop_dong_mua_chi_tiet_id) || 0;
      const fromRemain = id ? remainMap.get(id) : undefined;
      const fromDetail = id ? detailMap.get(id) : undefined;
      const thisQty = Number(line.so_luong) || 0;
      const slHd = Number(fromRemain?.so_luong_hop_dong ?? fromDetail?.so_luong) || 0;
      const daNhapRaw = Number(
        fromRemain?.so_luong_da_nhap ?? fromDetail?.so_luong_da_nhap ?? 0,
      );
      // dongChuaNhap (có exclude) đã trừ phiếu đang sửa; detail thì da_nhap còn gồm phiếu này
      const daNhap = fromRemain ? daNhapRaw : Math.max(0, daNhapRaw - thisQty);
      const conLai = fromRemain
        ? Number(fromRemain.so_luong_con_lai) || 0
        : Math.max(0, slHd - daNhap);
      return {
        vat_tu_id: String(
          fromRemain?.vat_tu_id || fromDetail?.vat_tu_id || line.vat_tu_id || '',
        ),
        hop_dong_mua_chi_tiet_id: id ? String(id) : '',
        ten_vat_tu:
          fromRemain?.ten_hien_thi ||
          fromDetail?.ten_san_pham ||
          fromDetail?.vat_tu_ten ||
          line.ten_vat_tu ||
          '',
        ma_vat_tu:
          fromRemain?.ma_vat_tu || fromDetail?.ma_vat_tu || line.ma_vat_tu || '',
        don_vi:
          fromRemain?.don_vi_hien_thi ||
          fromDetail?.don_vi ||
          fromDetail?.vat_tu_don_vi ||
          line.don_vi ||
          '',
        so_luong_hop_dong: slHd,
        so_luong_da_nhap: daNhap,
        so_luong_con_lai: Math.max(conLai, thisQty),
        so_luong: line.so_luong,
        ghi_chu: line.ghi_chu || '',
      };
    });
  }

  // Mở xem / sửa / lọc HĐ mua từ query (?xem= | ?sua= | ?hop_dong_mua_id=)
  useEffect(() => {
    const xem = searchParams.get('xem');
    const sua = searchParams.get('sua');
    const hdm = searchParams.get('hop_dong_mua_id');
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (xem) {
      const id = Number(xem);
      if (id > 0) openViewModal({ id });
      next.delete('xem');
      changed = true;
    }
    if (sua) {
      const id = Number(sua);
      if (id > 0) void openEditModal({ id } as PhieuNhapHang);
      next.delete('sua');
      changed = true;
    }
    if (hdm) {
      const id = Number(hdm);
      if (id > 0) {
        setFilterHdmId(String(id));
        setCurrentPage(1);
      }
      next.delete('hop_dong_mua_id');
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openEditModal(row: PhieuNhapHang) {
    setEditingId(row.id);
    setModalOpen(true);
    try {
      const { data: detail } = await phieuNhapHangApi.get(row.id);
      const ct = (detail?.chi_tiet || []) as any[];
      const hdmId = detail.hop_dong_mua_id ? String(detail.hop_dong_mua_id) : '';
      const baseLines = ct.map((c) => ({
        hop_dong_mua_chi_tiet_id: c.hop_dong_mua_chi_tiet_id
          ? String(c.hop_dong_mua_chi_tiet_id)
          : '',
        so_luong: String(c.so_luong ?? ''),
        ghi_chu: c.ghi_chu || '',
        vat_tu_id: String(c.vat_tu_id || ''),
        ten_vat_tu: c.vat_tu?.ten_vat_tu || c.ten_vat_tu || '',
        ma_vat_tu: c.vat_tu?.ma_vat_tu || c.ma_vat_tu || '',
        don_vi: c.vat_tu?.don_vi_tinh || c.don_vi_tinh || '',
      }));

      let chiTiet: ChiTietForm[] = [];
      if (hdmId && baseLines.length > 0) {
        // Enrich mọi dòng (kể cả thiếu hdct_id) — luôn giữ mã/tên từ phiếu làm fallback
        chiTiet = await loadRemainForLines(hdmId, baseLines, row.id);
      } else {
        chiTiet = baseLines.map((l) => ({
          vat_tu_id: l.vat_tu_id,
          hop_dong_mua_chi_tiet_id: l.hop_dong_mua_chi_tiet_id,
          ten_vat_tu: l.ten_vat_tu,
          ma_vat_tu: l.ma_vat_tu,
          don_vi: l.don_vi,
          so_luong_hop_dong: 0,
          so_luong_da_nhap: 0,
          so_luong_con_lai: Number(l.so_luong) || 0,
          so_luong: l.so_luong,
          ghi_chu: l.ghi_chu,
        }));
      }

      setForm({
        so_phieu: detail.so_phieu || '',
        ngay_nhap: toInputDateValue(detail.ngay_nhap) || getTodayInputValue(),
        nha_cung_cap_id: String(detail.nha_cung_cap_id || ''),
        hop_dong_mua_id: hdmId,
        hoa_don_nhap_id: '',
        ghi_chu: detail.ghi_chu || '',
        chi_tiet: chiTiet,
      });
    } catch {
      addToast('error', 'Không thể tải chi tiết phiếu nhập');
      setModalOpen(false);
    }
  }

  function updateChiTiet(idx: number, patch: Partial<ChiTietForm>) {
    setForm((prev) => {
      const next = [...prev.chi_tiet];
      const row = { ...next[idx], ...patch };
      if (patch.so_luong !== undefined) {
        const max = row.so_luong_con_lai;
        let sl = Number(row.so_luong);
        if (Number.isFinite(sl) && sl > max) {
          row.so_luong = String(max);
        }
      }
      next[idx] = row;
      return { ...prev, chi_tiet: next };
    });
  }

  async function openInherit() {
    if (!form.hop_dong_mua_id) {
      addToast('warning', 'Chọn hợp đồng mua trước');
      return;
    }
    setInheritOpen(true);
    setInheritLoading(true);
    try {
      const res = await hopDongMuaApi.dongChuaNhap({
        hop_dong_mua_id: form.hop_dong_mua_id,
        exclude_phieu_nhap_hang_id: editingId || undefined,
      });
      const already = new Set(
        form.chi_tiet
          .map((c) => Number(c.hop_dong_mua_chi_tiet_id))
          .filter((id) => id > 0),
      );
      const candidates = ((res.data || []) as InheritCandidate[]).filter(
        (c) => !already.has(c.hop_dong_mua_chi_tiet_id),
      );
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

  function confirmInherit() {
    const picked = inheritCandidates.filter((c) => inheritSelected[c.hop_dong_mua_chi_tiet_id]);
    if (!picked.length) {
      addToast('warning', 'Chọn ít nhất một dòng');
      return;
    }
    const newRows: ChiTietForm[] = picked.map((c) => ({
      vat_tu_id: String(c.vat_tu_id),
      hop_dong_mua_chi_tiet_id: String(c.hop_dong_mua_chi_tiet_id),
      ten_vat_tu: c.ten_hien_thi || c.ten_san_pham || '',
      ma_vat_tu: c.ma_vat_tu || '',
      don_vi: c.don_vi_hien_thi || '',
      so_luong_hop_dong: c.so_luong_hop_dong,
      so_luong_da_nhap: c.so_luong_da_nhap,
      so_luong_con_lai: c.so_luong_con_lai,
      so_luong: String(c.so_luong_con_lai),
      ghi_chu: '',
    }));
    setForm((f) => ({ ...f, chi_tiet: [...f.chi_tiet, ...newRows] }));
    setInheritOpen(false);
  }

  async function handleSave() {
    if (!form.nha_cung_cap_id) {
      addToast('warning', 'Vui lòng chọn nhà cung cấp');
      return;
    }
    if (!form.hop_dong_mua_id) {
      addToast('warning', 'Vui lòng chọn hợp đồng mua');
      return;
    }
    if (!form.so_phieu.trim()) {
      addToast('warning', 'Vui lòng nhập số phiếu');
      return;
    }
    const valid = form.chi_tiet.filter(
      (c) =>
        c.vat_tu_id &&
        c.hop_dong_mua_chi_tiet_id &&
        Number(c.so_luong) > 0,
    );
    if (!valid.length) {
      addToast('warning', 'Kế thừa ít nhất một dòng từ hợp đồng');
      return;
    }
    for (const c of valid) {
      const sl = Number(c.so_luong);
      if (sl > c.so_luong_con_lai + 1e-9) {
        addToast(
          'warning',
          `«${c.ten_vat_tu}»: SL ${sl} vượt còn lại ${c.so_luong_con_lai}`,
        );
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        so_phieu: form.so_phieu.trim(),
        ngay_nhap: form.ngay_nhap,
        nha_cung_cap_id: Number(form.nha_cung_cap_id),
        hop_dong_mua_id: Number(form.hop_dong_mua_id),
        hoa_don_nhap_id: null,
        ghi_chu: form.ghi_chu.trim() || null,
        chi_tiet: valid.map((c) => ({
          vat_tu_id: Number(c.vat_tu_id),
          hop_dong_mua_chi_tiet_id: Number(c.hop_dong_mua_chi_tiet_id),
          so_luong: Number(c.so_luong),
          don_gia: null,
          ghi_chu: c.ghi_chu || '',
        })),
      };
      if (editingId) {
        await phieuNhapHangApi.update(editingId, payload);
        addToast('success', 'Cập nhật phiếu nhập thành công');
      } else {
        await phieuNhapHangApi.create(payload);
        addToast('success', 'Tạo phiếu nhập thành công — đã tăng tồn kho');
      }
      setModalOpen(false);
      fetchList();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể lưu phiếu nhập');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await phieuNhapHangApi.delete(deleteTarget.id);
      addToast('success', 'Đã xóa phiếu nhập và hoàn tồn');
      fetchList();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phiếu nhập');
    } finally {
      setDeleteTarget(null);
    }
  }

  const inheritAllSelected =
    inheritCandidates.length > 0 &&
    inheritCandidates.every((c) => inheritSelected[c.hop_dong_mua_chi_tiet_id]);

  return (
    <div className="flex flex-col gap-3 min-h-0 min-w-0 w-full max-w-full h-[calc(100dvh-5.5rem)] lg:h-[calc(100dvh-7rem)] overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <PackagePlus className="w-6 h-6 text-primary-600" />
            Phiếu nhập hàng
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Kế thừa từ hợp đồng mua — tăng tồn kho theo SL còn lại
          </p>
        </div>
        <button type="button" onClick={openAddModal} className="btn-primary inline-flex items-center gap-2">
          <Plus className="w-4 h-4" />
          Tạo phiếu nhập
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 flex-wrap items-stretch sm:items-center shrink-0">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setCurrentPage(1);
          }}
          placeholder="Tìm số phiếu..."
        />
        <NhaCungCapFilterField
          value={filterNcc}
          onChange={(id) => {
            setFilterNcc(id);
            setCurrentPage(1);
          }}
          options={nhaCungCapList}
          placeholder="Lọc theo nhà cung cấp..."
          className="sm:w-72 w-full"
        />
        {filterHdmId ? (
          <button
            type="button"
            className="text-xs px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
            onClick={() => {
              setFilterHdmId('');
              setCurrentPage(1);
            }}
            title="Bỏ lọc theo hợp đồng mua"
          >
            Đang lọc theo HĐ mua #{filterHdmId} · Bỏ lọc
          </button>
        ) : null}
      </div>

      <div className={LIST_TABLE_CARD}>
        {loading && data.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">Đang tải...</div>
        ) : data.length === 0 ? (
          <EmptyState
            icon={PackagePlus}
            title="Chưa có phiếu nhập"
            description="Tạo phiếu nhập từ hợp đồng mua để tăng tồn kho"
            action={{ label: 'Tạo phiếu nhập', onClick: openAddModal }}
          />
        ) : (
          <>
          <div ref={tableWrapRef} className={LIST_TABLE_WRAP}>
            <table className={TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.phieuNhapHang)}>
              <colgroup>
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_DATE} />
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr className="bg-gray-50 border-b">
                  <SortHeader column="so_phieu" label="Số phiếu" />
                  <SortHeader column="ngay_nhap" label="Ngày nhập" />
                  <SortHeader column="ten_nha_cung_cap" label="Nhà cung cấp" />
                  <SortHeader column="so_hop_dong_mua" label="HĐ mua" />
                  <th className="table-header whitespace-nowrap">HĐN (cùng HĐM)</th>
                  <th className="table-header w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 [&_tr]:min-h-[53px]">
                {data.map((row) => {
                  const soHdm = String(row.so_hop_dong_mua || '').trim();
                  const hdmId = Number(row.hop_dong_mua_id) || 0;
                  const soHdn = String(row.so_hoa_don || '').trim();
                  const hdnLinks = parseHoaDonNhapLinks(row);
                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-blue-50/50 cursor-pointer transition-colors"
                      onClick={() => openViewModal(row)}
                    >
                      <td className={`${DOC_NO_CELL_LINE} text-blue-700`}>{row.so_phieu}</td>
                      <td className={DATE_CELL}>{formatDate(row.ngay_nhap)}</td>
                      <td className={`${WRAP_CELL} text-gray-700`}>{row.ten_nha_cung_cap || '—'}</td>
                      <td
                        className={DOC_NO_CELL_LINE}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {soHdm && hdmId > 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openHopDongMuaModal(hdmId);
                            }}
                            className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                            title={soHdm}
                          >
                            {soHdm}
                          </button>
                        ) : (
                          <span className="text-gray-500">{soHdm || '—'}</span>
                        )}
                      </td>
                      <td
                        className={DOC_NO_CELL_LINE}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!soHdn ? (
                          <span className="text-gray-500">—</span>
                        ) : hdnLinks.length === 0 ? (
                          <span className="text-gray-500">{soHdn}</span>
                        ) : (
                          <span className="inline-flex flex-wrap gap-x-1 gap-y-0.5">
                            {hdnLinks.map((link, idx) => (
                              <span key={link.id} className="inline-flex items-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openHoaDonNhapModal(link.id);
                                  }}
                                  className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                                  title={link.so}
                                >
                                  {link.so}
                                </button>
                                {idx < hdnLinks.length - 1 ? (
                                  <span className="text-gray-400">,</span>
                                ) : null}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td className="table-cell align-middle">
                        <div className="flex items-center gap-0.5 justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(row);
                            }}
                            className="p-0.5 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50"
                            title="Sửa"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin() && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(row);
                              }}
                              className="p-0.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50"
                              title="Xóa"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-sm text-gray-500">
              Tổng {totalCount} phiếu
              {totalPages > 1 ? ` · Trang ${currentPage}/${totalPages}` : ''}
              {` · ${pageSize} dòng/trang`}
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </div>
          </>
        )}
      </div>

      <Modal
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) setModalOpen(false);
        }}
        title={editingId ? 'Sửa phiếu nhập hàng' : 'Tạo phiếu nhập hàng'}
        panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Hủy
            </button>
            <button type="button" className="btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Đang lưu...' : 'Lưu phiếu'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-600">Số phiếu</label>
              <input
                className="input-field text-sm mt-1 w-full"
                value={form.so_phieu}
                onChange={(e) => setForm((f) => ({ ...f, so_phieu: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600">Ngày nhập</label>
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
                      hoa_don_nhap_id: '',
                      chi_tiet: [],
                    }))
                  }
                  options={nhaCungCapList}
                  placeholder="Tìm nhà cung cấp..."
                  className="w-full"
                />
              </div>
            </div>
            <div className="col-span-2 lg:col-span-2">
              <label className="text-xs font-medium text-gray-600">
                Hợp đồng mua <span className="text-red-500">*</span>
              </label>
              <select
                className="input-field text-sm mt-1 w-full"
                value={form.hop_dong_mua_id}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    hop_dong_mua_id: e.target.value,
                    chi_tiet: [],
                  }))
                }
                disabled={!form.nha_cung_cap_id}
              >
                <option value="">
                  {form.nha_cung_cap_id
                    ? hopDongMuaList.length
                      ? '— Chọn HĐ còn SL chưa nhập —'
                      : '— Không còn HĐ chưa nhập hết —'
                    : '— Chọn NCC trước —'}
                </option>
                {hopDongMuaList.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.so_hop_dong}
                    {h.ngay_ky ? ` (${formatDate(h.ngay_ky)})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 lg:col-span-6">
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
              <span className="text-xs font-bold text-gray-600 uppercase">Chi tiết nhập kho</span>
              <button
                type="button"
                onClick={openInherit}
                disabled={!form.hop_dong_mua_id}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline disabled:opacity-40"
              >
                <ClipboardList className="w-4 h-4" />
                Kế thừa từ hợp đồng (còn SL)
              </button>
            </div>

            {form.chi_tiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                Chọn NCC + HĐ mua, rồi bấm «Kế thừa từ hợp đồng» — không nhập tay tên vật tư.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-header text-xs w-8">#</th>
                      <th className="table-header text-xs">Mã VT</th>
                      <th className="table-header text-xs min-w-[200px]">Tên vật tư (theo HĐ)</th>
                      <th className="table-header text-xs w-20">Đơn vị</th>
                      <th className="table-header text-xs text-right w-24">SL HĐ</th>
                      <th className="table-header text-xs text-right w-24">Đã nhập</th>
                      <th className="table-header text-xs text-right w-24">Còn lại</th>
                      <th className="table-header text-xs text-right w-28">SL nhập</th>
                      <th className="table-header text-xs min-w-[120px]">Ghi chú</th>
                      <th className="table-header text-xs w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {form.chi_tiet.map((ct, idx) => {
                      const over =
                        Number(ct.so_luong) > ct.so_luong_con_lai + 1e-9;
                      return (
                        <tr key={`${ct.hop_dong_mua_chi_tiet_id}-${idx}`} className="bg-white">
                          <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                          <td className="table-cell text-xs font-medium whitespace-nowrap">
                            {ct.ma_vat_tu || '—'}
                          </td>
                          <td className="table-cell text-sm text-gray-900">{ct.ten_vat_tu}</td>
                          <td className="table-cell text-xs text-center text-gray-600">
                            {ct.don_vi || '—'}
                          </td>
                          <td className="table-cell text-xs text-right">
                            {formatNumber(ct.so_luong_hop_dong)}
                          </td>
                          <td className="table-cell text-xs text-right text-gray-500">
                            {formatNumber(ct.so_luong_da_nhap)}
                          </td>
                          <td className="table-cell text-xs text-right font-semibold text-amber-700">
                            {formatNumber(ct.so_luong_con_lai)}
                          </td>
                          <td className="table-cell p-1">
                            <input
                              className={`input-field text-xs w-full text-right ${
                                over ? 'border-red-400 ring-1 ring-red-200' : ''
                              }`}
                              value={ct.so_luong}
                              onChange={(e) => updateChiTiet(idx, { so_luong: e.target.value })}
                              onBlur={() => {
                                const sl = Number(ct.so_luong);
                                if (!Number.isFinite(sl) || sl < 0) {
                                  updateChiTiet(idx, { so_luong: '0' });
                                } else if (sl > ct.so_luong_con_lai) {
                                  updateChiTiet(idx, { so_luong: String(ct.so_luong_con_lai) });
                                  addToast(
                                    'warning',
                                    `«${ct.ten_vat_tu}»: tối đa ${ct.so_luong_con_lai}`,
                                  );
                                }
                              }}
                            />
                          </td>
                          <td className="table-cell p-1">
                            <input
                              className="input-field text-xs w-full"
                              value={ct.ghi_chu}
                              onChange={(e) => updateChiTiet(idx, { ghi_chu: e.target.value })}
                            />
                          </td>
                          <td className="table-cell p-1 text-center">
                            <button
                              type="button"
                              className="p-1 text-gray-300 hover:text-red-500"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  chi_tiet: f.chi_tiet.filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={inheritOpen}
        onOpenChange={setInheritOpen}
        title="Kế thừa dòng còn SL từ hợp đồng mua"
        panelClassName="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setInheritOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={confirmInherit}>
              Thêm vào phiếu
            </button>
          </>
        }
      >
        <div className="space-y-3 max-h-[60vh] overflow-y-auto">
          {inheritLoading ? (
            <p className="text-sm text-gray-500 py-6 text-center">Đang tải...</p>
          ) : inheritCandidates.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">
              Không còn dòng nào chưa nhập đủ trên hợp đồng này.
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
                        {c.ten_hien_thi || c.ten_san_pham}
                        {c.ma_vat_tu ? (
                          <span className="ml-2 text-xs font-normal text-gray-500">
                            {c.ma_vat_tu}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        ĐVT {c.don_vi_hien_thi || '—'} · SL HĐ {formatNumber(c.so_luong_hop_dong)} ·
                        Đã nhập {formatNumber(c.so_luong_da_nhap)} ·{' '}
                        <span className="font-semibold text-amber-700">
                          Còn {formatNumber(c.so_luong_con_lai)}
                        </span>
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      </Modal>

      <PhieuNhapHangViewModal
        open={viewOpen}
        phieuNhapHangId={viewId}
        onOpenChange={(open) => {
          setViewOpen(open);
          if (!open) setViewId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => void openEditModal({ id } as PhieuNhapHang)}
        onDelete={(pnh) => setDeleteTarget(pnh as PhieuNhapHang)}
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

      <HoaDonNhapViewModal
        open={viewHdnOpen}
        hoaDonNhapId={viewHdnId}
        onOpenChange={(open) => {
          setViewHdnOpen(open);
          if (!open) setViewHdnId(null);
        }}
        panelClassName={VIEW_MODAL_PANEL}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Xóa phiếu nhập"
        description={`Xóa «${deleteTarget?.so_phieu}» sẽ hoàn lại tồn kho đã nhập. Tiếp tục?`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
