import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { hopDongMuaApi, hoaDonNhapApi, nhaCungCapApi, dongTienMoiApi, taiKhoanApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import {
  formatVND,
  formatDate,
  getTodayInputValue,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import ListTableFooter from '../../components/ui/ListTableFooter';
import EmptyState from '../../components/ui/EmptyState';
import NumInput from '../../components/ui/NumInput';
import {
  BookMarked,
  Plus,
  Pencil,
  Trash2,
  Banknote,
  Eye,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type { HopDongMua, NhaCungCap, TaiKhoan } from '../../types';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import NhaCungCapFilterField from '../../components/shared/NhaCungCapFilterField';
import HopDongMuaViewModal from './HopDongMuaViewModal';
import HoaDonNhapViewModal from '../hoa-don-nhap/HoaDonNhapViewModal';
import PhieuNhapHangViewModal from '../phieu-nhap-hang/PhieuNhapHangViewModal';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_BODY_CLASS_WRAP,
  LIST_DATE_CELL,
  LIST_DOC_NO_CELL_LINE,
  LIST_MONEY_CELL,
  LIST_COL_ACTION,
  LIST_COL_DATE,
  LIST_COL_DOC,
  LIST_COL_MONEY,
  LIST_COL_NAME,
  LIST_COL_NOTE_HDM,
  LIST_COL_PROJECT,
  LIST_COL_STATUS,
  LIST_PAGE_SHELL,
  LIST_TABLE_CARD,
  LIST_TABLE_CLASS,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  LIST_WRAP_CELL,
  listTableMinStyle,
} from '../../lib/listTable';

function openEditInNewTab(id: number) {
  window.open(`/hop-dong-mua/${id}?edit=1`, '_blank', 'noopener,noreferrer');
}


type TrangThaiHoaDon = 'chua' | 'mot_phan' | 'het' | '';

const TRANG_THAI_HOA_DON_LABEL: Record<Exclude<TrangThaiHoaDon, ''>, string> = {
  chua: 'Chưa xuất HĐ',
  mot_phan: 'Xuất một phần',
  het: 'Đã xuất hết',
};

function trangThaiHoaDonBadge(status?: string | null) {
  if (status === 'het') return { label: TRANG_THAI_HOA_DON_LABEL.het, className: 'badge-success' };
  if (status === 'mot_phan') return { label: TRANG_THAI_HOA_DON_LABEL.mot_phan, className: 'badge-info' };
  return { label: TRANG_THAI_HOA_DON_LABEL.chua, className: 'badge-warning' };
}

type HoaDonNhapLink = { id: number; so_hoa_don: string };
type PhieuNhapLink = { id: number; so_phieu: string };

function parseIdLabelLinks(
  idsRaw: string | null | undefined,
  labelsRaw: string | null | undefined,
  labelKey: 'so_hoa_don' | 'so_phieu',
): Array<{ id: number } & Record<string, string>> {
  const ids = String(idsRaw || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((id) => id > 0);
  const labels = String(labelsRaw || '')
    .split(', ')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) return [];
  return ids.map((id, i) => ({ id, [labelKey]: labels[i] || String(id) }));
}

function parseHoaDonNhapLinks(row: {
  so_hoa_don_nhap?: string | null;
  hoa_don_nhap_ids?: string | null;
}): HoaDonNhapLink[] {
  return parseIdLabelLinks(row.hoa_don_nhap_ids, row.so_hoa_don_nhap, 'so_hoa_don') as HoaDonNhapLink[];
}

function parsePhieuNhapLinks(row: {
  so_phieu_nhap?: string | null;
  phieu_nhap_hang_ids?: string | null;
}): PhieuNhapLink[] {
  return parseIdLabelLinks(row.phieu_nhap_hang_ids, row.so_phieu_nhap, 'so_phieu') as PhieuNhapLink[];
}

// ── Payment form ──────────────────────────────────────────────────────────────
interface PaymentFormValues {
  ngay_giao_dich: string;
  tai_khoan_tien_id: string;
  mo_ta_giao_dich: string;
  so_tien: number;
  ghi_chu: string;
  hop_dong_mua_id: string;
  nha_cung_cap_id: string;
}

const emptyPaymentForm = (): PaymentFormValues => ({
  ngay_giao_dich: getTodayInputValue(),
  tai_khoan_tien_id: '',
  mo_ta_giao_dich: '',
  so_tien: 0,
  ghi_chu: '',
  hop_dong_mua_id: '',
  nha_cung_cap_id: '',
});

export default function HopDongMuaList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  // ── List state ──────────────────────────────────────────────────────────────
  const [data, setData] = useState<HopDongMua[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });

  // ── Filters ─────────────────────────────────────────────────────────────────
  const [nhaCungCapList, setNhaCungCapList] = useState<NhaCungCap[]>([]);
  const [taiKhoanList, setTaiKhoanList] = useState<TaiKhoan[]>([]);
  const [filterNhaCungCap, setFilterNhaCungCap] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterTrangThaiHoaDon, setFilterTrangThaiHoaDon] = useState<TrangThaiHoaDon>('');
  /** Mặc định: ngày ký mới → cũ */
  const [sortBy, setSortBy] = useState('ngay_ky');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // ── Delete confirm ──────────────────────────────────────────────────────────
  const [deleteTarget, setDeleteTarget] = useState<HopDongMua | null>(null);
  const [deleteHdnTarget, setDeleteHdnTarget] = useState<{ id: number; so_hoa_don: string } | null>(null);

  // ── View modal ──────────────────────────────────────────────────────────────
  const [viewId, setViewId] = useState<number | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewHdnId, setViewHdnId] = useState<number | null>(null);
  const [viewHdnOpen, setViewHdnOpen] = useState(false);
  const [viewPnhId, setViewPnhId] = useState<number | null>(null);
  const [viewPnhOpen, setViewPnhOpen] = useState(false);

  function openViewModal(hdm: { id: number }) {
    setViewId(hdm.id);
    setViewOpen(true);
  }

  function openHdnViewModal(id: number) {
    setViewHdnId(id);
    setViewHdnOpen(true);
  }

  function openPnhViewModal(id: number) {
    setViewPnhId(id);
    setViewPnhOpen(true);
  }

  // ── Payment modal ───────────────────────────────────────────────────────────
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState<PaymentFormValues>(emptyPaymentForm());
  const [paymentSaving, setPaymentSaving] = useState(false);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  useEffect(() => {
    nhaCungCapApi.list({ limit: 1000 }).then(({ data: d }) => setNhaCungCapList(d as NhaCungCap[]));
    taiKhoanApi.list().then(({ data: d }) => setTaiKhoanList(d as TaiKhoan[]));
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const { data: rows, total } = await hopDongMuaApi.list({
        search: search.trim() || undefined,
        nha_cung_cap_id: filterNhaCungCap || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        trang_thai_hoa_don: filterTrangThaiHoaDon || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        page: currentPage,
        limit: pageSize,
      });
      setData(rows as HopDongMua[]);
      setTotalCount(total || 0);
    } catch {
      addToast('error', 'Không thể tải danh sách hợp đồng mua');
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    pageSize,
    search,
    filterNhaCungCap,
    filterDateFrom,
    filterDateTo,
    filterTrangThaiHoaDon,
    sortBy,
    sortDir,
    addToast,
  ]);

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'ngay_ky' || column === 'tong_gia_tri' ? 'desc' : 'asc');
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
          } ${active ? 'text-blue-700' : 'text-gray-600'}`}
          title="Sắp xếp"
        >
          {label}
          <Icon className="w-3.5 h-3.5 shrink-0" />
        </button>
      </th>
    );
  }

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterNhaCungCap, filterDateFrom, filterDateTo, filterTrangThaiHoaDon]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  // ── Delete ───────────────────────────────────────────────────────────────────
  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await hopDongMuaApi.delete(deleteTarget.id);
      addToast('success', 'Xóa hợp đồng mua thành công');
      fetchData();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa hợp đồng mua');
    } finally {
      setDeleteTarget(null);
    }
  }

  async function handleDeleteHdn() {
    if (!deleteHdnTarget) return;
    try {
      await hoaDonNhapApi.delete(deleteHdnTarget.id);
      addToast('success', 'Xóa hóa đơn nhập thành công');
      fetchData();
    } catch {
      addToast('error', 'Không thể xóa hóa đơn nhập');
    } finally {
      setDeleteHdnTarget(null);
    }
  }

  // ── Payment ──────────────────────────────────────────────────────────────────
  function openPaymentModal(hdm: HopDongMua) {
    const tenNcc =
      (hdm as { ten_nha_cung_cap?: string }).ten_nha_cung_cap ||
      (hdm.nha_cung_cap as NhaCungCap | undefined)?.ten_nha_cung_cap ||
      '';
    setPaymentForm({
      ...emptyPaymentForm(),
      nha_cung_cap_id: String(hdm.nha_cung_cap_id),
      hop_dong_mua_id: String(hdm.id),
      mo_ta_giao_dich: tenNcc
        ? `Thanh toán HĐM ${hdm.so_hop_dong} - ${tenNcc}`
        : `Thanh toán HĐM ${hdm.so_hop_dong}`,
    });
    setPaymentModalOpen(true);
  }

  async function handlePaymentSave() {
    if (!paymentForm.tai_khoan_tien_id) { addToast('warning', 'Vui lòng chọn tài khoản'); return; }
    if (!paymentForm.so_tien || paymentForm.so_tien <= 0) { addToast('warning', 'Vui lòng nhập số tiền thanh toán'); return; }
    if (!paymentForm.mo_ta_giao_dich.trim()) { addToast('warning', 'Vui lòng nhập mô tả giao dịch'); return; }

    setPaymentSaving(true);
    try {
      const hdmPay = data.find((h) => h.id === Number(paymentForm.hop_dong_mua_id));
      const tenNcc =
        (hdmPay as { ten_nha_cung_cap?: string } | undefined)?.ten_nha_cung_cap ||
        hdmPay?.nha_cung_cap?.ten_nha_cung_cap ||
        nhaCungCapList.find((n) => n.id === Number(paymentForm.nha_cung_cap_id))?.ten_nha_cung_cap ||
        '';
      await dongTienMoiApi.create({
        loai_giao_dich: 'chi',
        ngay_giao_dich: paymentForm.ngay_giao_dich,
        tai_khoan_tien_id: Number(paymentForm.tai_khoan_tien_id),
        so_tien: paymentForm.so_tien,
        mo_ta_giao_dich: paymentForm.mo_ta_giao_dich.trim(),
        don_vi_san_xuat: tenNcc.trim() || null,
        nha_cung_cap_id: Number(paymentForm.nha_cung_cap_id) || null,
        hop_dong_mua_id: Number(paymentForm.hop_dong_mua_id) || null,
        ghi_chu: paymentForm.ghi_chu.trim() || null,
        nguon_du_lieu: 'manual',
      });

      addToast('success', 'Tạo dòng tiền thanh toán thành công');
      setPaymentModalOpen(false);
      fetchData();
    } catch {
      addToast('error', 'Không thể tạo dòng tiền thanh toán');
    } finally {
      setPaymentSaving(false);
    }
  }

  const hasFilters =
    filterNhaCungCap || filterDateFrom || filterDateTo || filterTrangThaiHoaDon;

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Hợp đồng mua</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách hợp đồng mua</p>
        </div>
        <button className="btn-primary flex items-center gap-2" onClick={() => navigate('/hop-dong-mua/tao-moi')}>
          <Plus className="w-4 h-4" />
          Thêm hợp đồng mua
        </button>
      </div>

      <div className="space-y-3 shrink-0">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-nowrap lg:items-end">
          <div className="min-w-0 sm:col-span-2 lg:min-w-[16rem] lg:flex-[1.6] [&>div]:max-w-none">
            <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
            <SearchInput value={search} onChange={setSearch} placeholder="Tìm theo số HĐ hoặc tên dự án..." />
          </div>
          <div className="min-w-0 lg:w-[9.75rem] lg:shrink-0">
            <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
            <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="input-field" />
          </div>
          <div className="min-w-0 lg:w-[9.75rem] lg:shrink-0">
            <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
            <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="input-field" />
          </div>
          <div className="min-w-0 lg:min-w-[12rem] lg:flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">Nhà cung cấp</label>
            <NhaCungCapFilterField
              value={filterNhaCungCap}
              onChange={setFilterNhaCungCap}
              options={nhaCungCapList}
              placeholder="Gõ để tìm nhà cung cấp..."
              className="w-full min-w-0"
            />
          </div>
          <div className="min-w-0 lg:w-[10.5rem] lg:shrink-0">
            <label className="block text-xs font-medium text-gray-500 mb-1">Xuất hóa đơn</label>
            <select
              value={filterTrangThaiHoaDon}
              onChange={(e) => setFilterTrangThaiHoaDon(e.target.value as TrangThaiHoaDon)}
              className="input-field"
            >
              <option value="">Tất cả</option>
              <option value="chua">{TRANG_THAI_HOA_DON_LABEL.chua}</option>
              <option value="mot_phan">{TRANG_THAI_HOA_DON_LABEL.mot_phan}</option>
              <option value="het">{TRANG_THAI_HOA_DON_LABEL.het}</option>
            </select>
          </div>
        </div>
        {hasFilters && (
          <button
            onClick={() => {
              setFilterNhaCungCap('');
              setFilterDateFrom('');
              setFilterDateTo('');
              setFilterTrangThaiHoaDon('');
            }}
            className="btn-secondary text-sm"
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading && data.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          icon={BookMarked}
          title="Chưa có hợp đồng mua"
          description="Bắt đầu tạo hợp đồng mua để quản lý"
          action={{ label: 'Thêm hợp đồng mua', onClick: () => navigate('/hop-dong-mua/tao-moi') }}
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div ref={tableWrapRef} className={LIST_TABLE_WRAP}>
            <table className={LIST_TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.hopDongMua)}>
              <colgroup>
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_PROJECT} />
                <col className={LIST_COL_DATE} />
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_STATUS} />
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_MONEY} />
                <col className={LIST_COL_NOTE_HDM} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader column="so_hop_dong" label="Số HĐ" />
                  <SortHeader column="ten_du_an" label="Tên dự án" />
                  <SortHeader column="ngay_ky" label="Ngày ký" />
                  <SortHeader column="ten_nha_cung_cap" label="Nhà cung cấp" />
                  <SortHeader column="trang_thai_hoa_don" label="Trạng thái HĐN" />
                  <SortHeader column="so_hoa_don_nhap" label="Hóa đơn mua" />
                  <SortHeader column="so_phieu_nhap" label="Phiếu nhập hàng" />
                  <SortHeader column="tong_gia_tri" label="Tổng giá trị" align="right" />
                  <SortHeader column="ghi_chu" label="Ghi chú" />
                  <th className="table-header w-28"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS_WRAP}>
                {data.map((hdm) => {
                  const tenNcc =
                    (hdm as { ten_nha_cung_cap?: string }).ten_nha_cung_cap ||
                    (hdm.nha_cung_cap as NhaCungCap | undefined)?.ten_nha_cung_cap ||
                    '';
                  return (
                    <tr key={hdm.id} data-list-row="" className="hover:bg-gray-50 transition-colors">
                      <td className={LIST_DOC_NO_CELL_LINE}>
                        <button
                          type="button"
                          onClick={() => openViewModal(hdm)}
                          className="font-medium text-blue-600 hover:text-blue-800 hover:underline transition-colors"
                        >
                          {hdm.so_hop_dong}
                        </button>
                      </td>
                      <td className={`${LIST_WRAP_CELL} text-gray-700`} title={hdm.ten_du_an || undefined}>
                        {hdm.ten_du_an || '—'}
                      </td>
                      <td className={LIST_DATE_CELL}>{formatDate(hdm.ngay_ky)}</td>
                      <td className={`${LIST_WRAP_CELL} text-gray-700`}>{tenNcc || '—'}</td>
                      <td className="table-cell align-top">
                        {(() => {
                          const badge = trangThaiHoaDonBadge(hdm.trang_thai_hoa_don);
                          return <span className={badge.className}>{badge.label}</span>;
                        })()}
                      </td>
                      <td className={`${LIST_DOC_NO_CELL_LINE} text-gray-700`}>
                        {(() => {
                          const links = parseHoaDonNhapLinks(hdm);
                          if (!links.length) return <span>—</span>;
                          return (
                            <div className="flex flex-wrap gap-x-1 gap-y-0.5">
                              {links.map((link, idx) => (
                                <span key={link.id} className="inline-flex items-center">
                                  <button
                                    type="button"
                                    onClick={() => openHdnViewModal(link.id)}
                                    className="font-medium text-blue-600 hover:text-blue-800 hover:underline transition-colors"
                                    title={link.so_hoa_don}
                                  >
                                    {link.so_hoa_don}
                                  </button>
                                  {idx < links.length - 1 ? (
                                    <span className="text-gray-400 ml-1">,</span>
                                  ) : null}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className={`${LIST_DOC_NO_CELL_LINE} text-gray-700`}>
                        {(() => {
                          const links = parsePhieuNhapLinks(hdm);
                          if (!links.length) return <span>—</span>;
                          return (
                            <div className="flex flex-wrap gap-x-1 gap-y-0.5">
                              {links.map((link, idx) => (
                                <span key={link.id} className="inline-flex items-center">
                                  <button
                                    type="button"
                                    onClick={() => openPnhViewModal(link.id)}
                                    className="font-medium text-blue-600 hover:text-blue-800 hover:underline transition-colors"
                                    title={link.so_phieu}
                                  >
                                    {link.so_phieu}
                                  </button>
                                  {idx < links.length - 1 ? (
                                    <span className="text-gray-400 ml-1">,</span>
                                  ) : null}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className={`${LIST_MONEY_CELL} font-semibold text-gray-900`}>
                        {formatVND(hdm.tong_gia_tri)}
                      </td>
                      <td className={`${LIST_WRAP_CELL} text-gray-500`}>{hdm.ghi_chu || '--'}</td>
                      <td className="table-cell align-middle">
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => openViewModal(hdm)}
                            className="p-0.5 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                            title="Xem chi tiết"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openPaymentModal(hdm)}
                            className="p-0.5 rounded text-gray-400 hover:text-green-600 hover:bg-green-50 transition-colors"
                            title="Thanh toán"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditInNewTab(hdm.id)}
                            className="p-0.5 rounded text-gray-400 hover:text-primary-600 hover:bg-primary-50 transition-colors"
                            title="Chỉnh sửa (tab mới)"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin() && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(hdm)}
                              className="p-0.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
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
          <ListTableFooter
            total={totalCount}
            unit="hợp đồng"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* Payment Modal */}
      <Modal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        title="Tạo dòng tiền thanh toán"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPaymentModalOpen(false)} disabled={paymentSaving}>Hủy</button>
            <button className="btn-primary" onClick={handlePaymentSave} disabled={paymentSaving}>
              {paymentSaving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Ngày thanh toán <span className="text-red-500">*</span></label>
            <input
              type="date"
              value={paymentForm.ngay_giao_dich}
              onChange={(e) => setPaymentForm((f) => ({ ...f, ngay_giao_dich: e.target.value }))}
              className="input-field w-full"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Tài khoản <span className="text-red-500">*</span></label>
            <select
              value={paymentForm.tai_khoan_tien_id}
              onChange={(e) => setPaymentForm((f) => ({ ...f, tai_khoan_tien_id: e.target.value }))}
              className="select-field w-full"
            >
              <option value="">-- Chọn tài khoản --</option>
              {taiKhoanList.map((tk) => (
                <option key={tk.id} value={tk.id}>{tk.ten_tai_khoan}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nhà cung cấp</label>
            <input
              type="text"
              value={nhaCungCapList.find((n) => n.id === Number(paymentForm.nha_cung_cap_id))?.ten_nha_cung_cap || ''}
              className="input-field w-full bg-gray-50"
              disabled
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Hợp đồng mua</label>
            <input
              type="text"
              value={data.find((h) => h.id === Number(paymentForm.hop_dong_mua_id))?.so_hop_dong || ''}
              className="input-field w-full bg-gray-50"
              disabled
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mô tả giao dịch <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={paymentForm.mo_ta_giao_dich}
              onChange={(e) => setPaymentForm((f) => ({ ...f, mo_ta_giao_dich: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập mô tả giao dịch"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Số tiền thanh toán <span className="text-red-500">*</span></label>
            <NumInput
              value={paymentForm.so_tien}
              onChange={(v) => setPaymentForm((f) => ({ ...f, so_tien: v }))}
              className="input-field w-full text-right"
              min={0}
              isInteger
              format="money"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Ghi chú</label>
            <textarea
              value={paymentForm.ghi_chu}
              onChange={(e) => setPaymentForm((f) => ({ ...f, ghi_chu: e.target.value }))}
              className="input-field w-full"
              rows={2}
              placeholder="Ghi chú (tùy chọn)"
            />
          </div>
        </div>
      </Modal>

      <HopDongMuaViewModal
        open={viewOpen}
        hopDongMuaId={viewId}
        onOpenChange={(open) => {
          setViewOpen(open);
          if (!open) setViewId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => openEditInNewTab(id)}
        onDelete={(hdm) => setDeleteTarget(hdm as HopDongMua)}
      />

      <HoaDonNhapViewModal
        open={viewHdnOpen}
        hoaDonNhapId={viewHdnId}
        onOpenChange={(open) => {
          setViewHdnOpen(open);
          if (!open) setViewHdnId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => navigate(`/hoa-don-nhap?sua=${id}`)}
        onDelete={(hdn) => setDeleteHdnTarget(hdn)}
      />

      <PhieuNhapHangViewModal
        open={viewPnhOpen}
        phieuNhapHangId={viewPnhId}
        onOpenChange={(open) => {
          setViewPnhOpen(open);
          if (!open) setViewPnhId(null);
        }}
        onEdit={(id) => navigate(`/phieu-nhap-hang?sua=${id}`)}
      />

      {/* Delete Confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Xóa hợp đồng mua"
        description={`Bạn có chắc muốn xóa hợp đồng mua "${deleteTarget?.so_hop_dong}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />

      <ConfirmDialog
        open={!!deleteHdnTarget}
        onOpenChange={(open) => { if (!open) setDeleteHdnTarget(null); }}
        title="Xóa hóa đơn nhập"
        description={`Xóa hóa đơn «${deleteHdnTarget?.so_hoa_don}»? (Không ảnh hưởng tồn kho — tồn do phiếu nhập.)`}
        onConfirm={handleDeleteHdn}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
