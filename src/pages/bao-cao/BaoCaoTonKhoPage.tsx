import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  baoCaoTonKhoApi,
  phieuGiaoHangApi,
  hopDongApi,
  hopDongMuaApi,
  hoaDonNhapApi,
  phieuNhapHangApi,
} from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { formatNumber, formatDate, getTodayInputValue } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import EmptyState from '../../components/ui/EmptyState';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Modal from '../../components/ui/Modal';
import HoaDonNhapViewModal from '../hoa-don-nhap/HoaDonNhapViewModal';
import PhieuNhapHangViewModal from '../phieu-nhap-hang/PhieuNhapHangViewModal';
import HopDongMuaViewModal from '../hop-dong-mua/HopDongMuaViewModal';
import PhieuGiaoHangViewModal from '../phieu-giao-hang/PhieuGiaoHangViewModal';
import HopDongViewModal from '../hop-dong/HopDongViewModal';
import PhieuGiaoHangForm from '../phieu-giao-hang/PhieuGiaoHangForm';
import HopDongForm from '../hop-dong/HopDongForm';
import HopDongMuaForm from '../hop-dong-mua/HopDongMuaForm';
import {
  Warehouse,
  Download,
  Package,
  ChevronDown,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';

interface HoaDonNhapLink {
  id: number;
  so_hoa_don: string;
}

interface NguonNhap {
  phieu_nhap_hang_id: number | null;
  so_phieu: string;
  ngay_nhap: string | null;
  so_luong: number;
  hoa_don_nhap_id: number | null;
  so_hoa_don: string;
  hoa_don_links?: HoaDonNhapLink[];
  hop_dong_mua_id: number | null;
  so_hop_dong: string;
}

interface NguonXuat {
  phieu_giao_hang_id: number | null;
  so_phieu: string;
  ngay_giao: string | null;
  so_luong: number;
  hop_dong_id: number | null;
  so_hop_dong: string;
}

interface TonKhoRow {
  vat_tu_id: number;
  ma_vat_tu: string;
  ten_vat_tu: string;
  don_vi_tinh: string;
  ton_dau: number;
  nhap_ky: number;
  xuat_ky: number;
  ton_cuoi: number;
  nguon_nhap?: NguonNhap[];
  nguon_xuat?: NguonXuat[];
}

interface Summary {
  so_mat_hang: number;
  so_con_ton: number;
  so_het_hang: number;
  tong_ton_dau: number;
  tong_nhap: number;
  tong_xuat: number;
  tong_ton_cuoi: number;
}

function startOfMonthInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

const emptySummary: Summary = {
  so_mat_hang: 0,
  so_con_ton: 0,
  so_het_hang: 0,
  tong_ton_dau: 0,
  tong_nhap: 0,
  tong_xuat: 0,
  tong_ton_cuoi: 0,
};

export default function BaoCaoTonKhoPage() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [dateFrom, setDateFrom] = useState(startOfMonthInput);
  const [dateTo, setDateTo] = useState(getTodayInputValue);
  const [search, setSearch] = useState('');
  const [chiConTon, setChiConTon] = useState(false);

  const [rows, setRows] = useState<TonKhoRow[]>([]);
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  const [syncingPgh, setSyncingPgh] = useState(false);

  const [viewPnhId, setViewPnhId] = useState<number | null>(null);
  const [viewPnhOpen, setViewPnhOpen] = useState(false);
  const [viewHdnId, setViewHdnId] = useState<number | null>(null);
  const [viewHdnOpen, setViewHdnOpen] = useState(false);
  const [viewHdmId, setViewHdmId] = useState<number | null>(null);
  const [viewHdmOpen, setViewHdmOpen] = useState(false);
  const [viewPghId, setViewPghId] = useState<number | null>(null);
  const [viewPghOpen, setViewPghOpen] = useState(false);
  const [viewHdId, setViewHdId] = useState<number | null>(null);
  const [viewHdOpen, setViewHdOpen] = useState(false);

  const [editPghId, setEditPghId] = useState<number | null>(null);
  const [editHdId, setEditHdId] = useState<number | null>(null);
  const [editHdData, setEditHdData] = useState<any | null>(null);
  const [editHdmId, setEditHdmId] = useState<number | null>(null);
  const [editHdmData, setEditHdmData] = useState<any | null>(null);
  const [editLoading, setEditLoading] = useState(false);

  const [deletePnh, setDeletePnh] = useState<{ id: number; so_phieu: string } | null>(null);
  const [deleteHdn, setDeleteHdn] = useState<{ id: number; so_hoa_don: string } | null>(null);
  const [deleteHdm, setDeleteHdm] = useState<{ id: number; so_hop_dong: string } | null>(null);
  const [deletePgh, setDeletePgh] = useState<{ id: number; so_phieu: string } | null>(null);
  const [deleteHd, setDeleteHd] = useState<{ id: number; so_hop_dong: string } | null>(null);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await baoCaoTonKhoApi.list({
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        search: search.trim() || undefined,
        chi_con_ton: chiConTon ? 1 : undefined,
      });
      setRows((res.data || []) as TonKhoRow[]);
      setSummary((res.summary || emptySummary) as Summary);
      setExpandedIds(new Set());
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể tải báo cáo tồn kho');
      setRows([]);
      setSummary(emptySummary);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, search, chiConTon, addToast]);

  useEffect(() => {
    const t = setTimeout(fetchReport, 200);
    return () => clearTimeout(t);
  }, [fetchReport]);

  function toggleExpand(vatTuId: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(vatTuId)) next.delete(vatTuId);
      else next.add(vatTuId);
      return next;
    });
  }

  async function handleSyncTuPgh() {
    if (syncingPgh) return;
    setSyncingPgh(true);
    try {
      const res = await phieuGiaoHangApi.dongBoTonKho();
      addToast(
        'success',
        `Đồng bộ xuất kho từ PGH: ${res.processed}/${res.total_phieu} phiếu · ${res.movements} bút toán`,
      );
      await fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể đồng bộ từ phiếu giao hàng');
    } finally {
      setSyncingPgh(false);
    }
  }

  async function openEditHopDong(id: number) {
    setEditLoading(true);
    setEditHdId(id);
    try {
      const { data } = await hopDongApi.get(id);
      if (!data) {
        addToast('error', 'Không tìm thấy hợp đồng bán');
        setEditHdId(null);
        return;
      }
      setEditHdData(data);
    } catch {
      addToast('error', 'Không thể tải hợp đồng bán');
      setEditHdId(null);
    } finally {
      setEditLoading(false);
    }
  }

  async function openEditHopDongMua(id: number) {
    setEditLoading(true);
    setEditHdmId(id);
    try {
      const { data } = await hopDongMuaApi.get(id);
      if (!data) {
        addToast('error', 'Không tìm thấy hợp đồng mua');
        setEditHdmId(null);
        return;
      }
      setEditHdmData(data);
    } catch {
      addToast('error', 'Không thể tải hợp đồng mua');
      setEditHdmId(null);
    } finally {
      setEditLoading(false);
    }
  }

  async function confirmDeletePnh() {
    if (!deletePnh) return;
    try {
      await phieuNhapHangApi.delete(deletePnh.id);
      addToast('success', `Đã xóa phiếu nhập «${deletePnh.so_phieu}»`);
      fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phiếu nhập');
    } finally {
      setDeletePnh(null);
    }
  }

  async function confirmDeleteHdn() {
    if (!deleteHdn) return;
    try {
      await hoaDonNhapApi.delete(deleteHdn.id);
      addToast('success', `Đã xóa hóa đơn nhập «${deleteHdn.so_hoa_don}»`);
      fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa hóa đơn nhập');
    } finally {
      setDeleteHdn(null);
    }
  }

  async function confirmDeleteHdm() {
    if (!deleteHdm) return;
    try {
      await hopDongMuaApi.delete(deleteHdm.id);
      addToast('success', `Đã xóa hợp đồng mua «${deleteHdm.so_hop_dong}»`);
      fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa hợp đồng mua');
    } finally {
      setDeleteHdm(null);
    }
  }

  async function confirmDeletePgh() {
    if (!deletePgh) return;
    try {
      await phieuGiaoHangApi.delete(deletePgh.id);
      addToast('success', `Đã xóa phiếu giao «${deletePgh.so_phieu}»`);
      fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phiếu giao');
    } finally {
      setDeletePgh(null);
    }
  }

  async function confirmDeleteHd() {
    if (!deleteHd) return;
    try {
      await hopDongApi.delete(deleteHd.id);
      addToast('success', `Đã xóa hợp đồng bán «${deleteHd.so_hop_dong}»`);
      fetchReport();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa hợp đồng bán');
    } finally {
      setDeleteHd(null);
    }
  }

  function exportExcel() {
    if (!rows.length) {
      addToast('warning', 'Không có dữ liệu để xuất');
      return;
    }
    const headers = [
      'STT',
      'Mã vật tư',
      'Tên vật tư',
      'ĐVT',
      'Tồn đầu kỳ',
      'Nhập trong kỳ',
      'Xuất trong kỳ',
      'Tồn cuối kỳ',
    ];
    const body = rows.map((r, i) => [
      i + 1,
      r.ma_vat_tu,
      r.ten_vat_tu,
      r.don_vi_tinh,
      r.ton_dau,
      r.nhap_ky,
      r.xuat_ky,
      r.ton_cuoi,
    ]);
    const footer = [
      '',
      '',
      'TỔNG',
      '',
      summary.tong_ton_dau,
      summary.tong_nhap,
      summary.tong_xuat,
      summary.tong_ton_cuoi,
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, ...body, footer]);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 36 },
      { wch: 8 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
    ];

    const nguonHeaders = [
      'Mã VT',
      'Tên vật tư',
      'Ngày nhập',
      'Số phiếu nhập',
      'Số hóa đơn nhập',
      'Số hợp đồng mua',
      'Số lượng',
      'ĐVT',
    ];
    const nguonBody: (string | number)[][] = [];
    for (const r of rows) {
      const list = r.nguon_nhap || [];
      if (!list.length) continue;
      for (const n of list) {
        nguonBody.push([
          r.ma_vat_tu,
          r.ten_vat_tu,
          n.ngay_nhap ? String(n.ngay_nhap).slice(0, 10) : '',
          n.so_phieu || '',
          n.so_hoa_don || '',
          n.so_hop_dong || '',
          n.so_luong,
          r.don_vi_tinh || '',
        ]);
      }
    }
    const wsNguon = XLSX.utils.aoa_to_sheet([nguonHeaders, ...nguonBody]);
    wsNguon['!cols'] = [
      { wch: 14 },
      { wch: 36 },
      { wch: 12 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 12 },
      { wch: 8 },
    ];

    const xuatHeaders = [
      'Mã VT',
      'Tên vật tư',
      'Ngày giao',
      'Số phiếu giao',
      'Số hợp đồng bán',
      'Số lượng',
      'ĐVT',
    ];
    const xuatBody: (string | number)[][] = [];
    for (const r of rows) {
      const list = r.nguon_xuat || [];
      if (!list.length) continue;
      for (const n of list) {
        xuatBody.push([
          r.ma_vat_tu,
          r.ten_vat_tu,
          n.ngay_giao ? String(n.ngay_giao).slice(0, 10) : '',
          n.so_phieu || '',
          n.so_hop_dong || '',
          n.so_luong,
          r.don_vi_tinh || '',
        ]);
      }
    }
    const wsXuat = XLSX.utils.aoa_to_sheet([xuatHeaders, ...xuatBody]);
    wsXuat['!cols'] = [
      { wch: 14 },
      { wch: 36 },
      { wch: 12 },
      { wch: 16 },
      { wch: 18 },
      { wch: 12 },
      { wch: 8 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ton kho');
    XLSX.utils.book_append_sheet(wb, wsNguon, 'Nguon nhap');
    XLSX.utils.book_append_sheet(wb, wsXuat, 'Nguon xuat');
    const stamp = `${dateFrom}_${dateTo}`.replace(/-/g, '');
    XLSX.writeFile(wb, `bao-cao-ton-kho-${stamp}.xlsx`);
    addToast('success', 'Đã xuất Excel (kèm nguồn nhập / xuất)');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Báo cáo tồn kho</h1>
          <p className="mt-1 text-sm text-gray-500">
            Chỉ hiện vật tư có nhập hoặc xuất trong kỳ — bấm dòng để xem nguồn nhập / xuất
          </p>
        </div>
        <div className="flex items-center gap-2 self-start flex-wrap">
          <button
            type="button"
            className="btn-secondary inline-flex items-center gap-2"
            onClick={handleSyncTuPgh}
            disabled={syncingPgh || loading}
            title="Ghi lại xuất kho từ toàn bộ phiếu giao hàng"
          >
            <RefreshCw className={`w-4 h-4 ${syncingPgh ? 'animate-spin' : ''}`} />
            {syncingPgh ? 'Đang đồng bộ...' : 'Đồng bộ từ PGH'}
          </button>
          <button
            type="button"
            className="btn-secondary inline-flex items-center gap-2"
            onClick={exportExcel}
            disabled={loading || !rows.length}
          >
            <Download className="w-4 h-4" />
            Xuất Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs font-medium text-gray-500 uppercase">Mặt hàng</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(summary.so_mat_hang)}</p>
          <p className="text-xs text-gray-500 mt-1">
            Còn tồn {formatNumber(summary.so_con_ton)} · Hết {formatNumber(summary.so_het_hang)}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs font-medium text-gray-500 uppercase">Tồn đầu kỳ</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{formatNumber(summary.tong_ton_dau)}</p>
        </div>
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
          <p className="text-xs font-medium text-emerald-700 uppercase">Nhập trong kỳ</p>
          <p className="mt-1 text-2xl font-bold text-emerald-800">{formatNumber(summary.tong_nhap)}</p>
        </div>
        <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4">
          <p className="text-xs font-medium text-amber-700 uppercase">Xuất trong kỳ</p>
          <p className="mt-1 text-2xl font-bold text-amber-800">{formatNumber(summary.tong_xuat)}</p>
          <p className="text-xs text-gray-600 mt-1">
            Tồn cuối: <span className="font-semibold">{formatNumber(summary.tong_ton_cuoi)}</span>
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã / tên vật tư..." />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
            <input
              type="date"
              className="input-field"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
            <input
              type="date"
              className="input-field"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-gray-700 pb-2 cursor-pointer select-none">
            <input
              type="checkbox"
              className="rounded border-gray-300 text-blue-600"
              checked={chiConTon}
              onChange={(e) => setChiConTon(e.target.checked)}
            />
            Chỉ còn tồn cuối kỳ
          </label>
        </div>
      </div>

      {loading || rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full min-w-[900px] list-table-mua">
            <thead className="bg-gray-50">
              <tr>
                <th className="table-header w-10" />
                <th className="table-header w-12">STT</th>
                <th className="table-header">Mã VT</th>
                <th className="table-header">Tên vật tư</th>
                <th className="table-header">ĐVT</th>
                <th className="table-header text-right">Tồn đầu</th>
                <th className="table-header text-right">Nhập</th>
                <th className="table-header text-right">Xuất</th>
                <th className="table-header text-right">Tồn cuối</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-sm text-gray-500">
                    Đang tải báo cáo...
                  </td>
                </tr>
              ) : (
                <>
                  {rows.map((r, idx) => {
                    const isExpanded = expandedIds.has(r.vat_tu_id);
                    const nguon = r.nguon_nhap || [];
                    const nguonXuat = r.nguon_xuat || [];
                    const canExpand = nguon.length > 0 || nguonXuat.length > 0;
                    return [
                      <tr
                        key={r.vat_tu_id}
                        className={`hover:bg-gray-50 ${canExpand ? 'cursor-pointer' : ''}`}
                        onClick={() => canExpand && toggleExpand(r.vat_tu_id)}
                      >
                        <td className="table-cell">
                          {canExpand ? (
                            <span className="text-gray-400 inline-flex">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </span>
                          ) : null}
                        </td>
                        <td className="table-cell text-gray-400">{idx + 1}</td>
                        <td className="table-cell font-medium text-gray-900 whitespace-nowrap">
                          {r.ma_vat_tu}
                        </td>
                        <td className="table-cell text-gray-800 whitespace-normal break-words">
                          {r.ten_vat_tu}
                        </td>
                        <td className="table-cell text-gray-500">{r.don_vi_tinh || '—'}</td>
                        <td className="table-cell text-right">{formatNumber(r.ton_dau)}</td>
                        <td className="table-cell text-right text-emerald-700 font-medium">
                          {r.nhap_ky ? formatNumber(r.nhap_ky) : '—'}
                          {nguon.length > 0 ? (
                            <span className="block text-[10px] font-normal text-emerald-600/80">
                              {nguon.length} chứng từ
                            </span>
                          ) : null}
                        </td>
                        <td className="table-cell text-right text-amber-700 font-medium">
                          {r.xuat_ky ? formatNumber(r.xuat_ky) : '—'}
                          {nguonXuat.length > 0 ? (
                            <span className="block text-[10px] font-normal text-amber-600/80">
                              {nguonXuat.length} PGH
                            </span>
                          ) : null}
                        </td>
                        <td
                          className={`table-cell text-right font-semibold ${
                            r.ton_cuoi > 0 ? 'text-gray-900' : 'text-gray-400'
                          }`}
                        >
                          {formatNumber(r.ton_cuoi)}
                        </td>
                      </tr>,
                      isExpanded ? (
                        <tr key={`${r.vat_tu_id}-nguon`}>
                          <td colSpan={9} className="bg-slate-50 px-4 py-3 space-y-4">
                            {nguon.length > 0 ? (
                              <div>
                                <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2">
                                  Nguồn nhập trong kỳ — {r.ma_vat_tu}
                                </p>
                                <table className="w-full text-xs table-fixed">
                                  <thead>
                                    <tr className="text-gray-500">
                                      <th className="text-left py-1 w-[12%]">Ngày</th>
                                      <th className="text-left py-1 w-[18%]">Phiếu nhập</th>
                                      <th className="text-left py-1 w-[18%]">Hóa đơn nhập</th>
                                      <th className="text-left py-1 w-[22%]">Hợp đồng mua</th>
                                      <th className="text-right py-1 w-[12%]">Số lượng</th>
                                      <th className="text-left py-1 w-[10%]">ĐVT</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {nguon.map((n, ni) => (
                                      <tr
                                        key={`${r.vat_tu_id}-n-${ni}`}
                                        className="border-t border-slate-200/80 align-top"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <td className="py-1.5 whitespace-nowrap">
                                          {n.ngay_nhap ? formatDate(n.ngay_nhap) : '—'}
                                        </td>
                                        <td className="py-1.5">
                                          {n.so_phieu && n.phieu_nhap_hang_id ? (
                                            <button
                                              type="button"
                                              className="text-blue-600 hover:underline font-medium text-left"
                                              onClick={() => {
                                                setViewPnhId(n.phieu_nhap_hang_id);
                                                setViewPnhOpen(true);
                                              }}
                                            >
                                              {n.so_phieu}
                                            </button>
                                          ) : (
                                            '—'
                                          )}
                                        </td>
                                        <td className="py-1.5">
                                          {(n.hoa_don_links && n.hoa_don_links.length > 0
                                            ? n.hoa_don_links
                                            : n.so_hoa_don && n.hoa_don_nhap_id
                                              ? [{ id: n.hoa_don_nhap_id, so_hoa_don: n.so_hoa_don }]
                                              : []
                                          ).length > 0 ? (
                                            <span className="inline-flex flex-wrap gap-x-1 gap-y-0.5">
                                              {(n.hoa_don_links && n.hoa_don_links.length > 0
                                                ? n.hoa_don_links
                                                : [{ id: n.hoa_don_nhap_id as number, so_hoa_don: n.so_hoa_don }]
                                              ).map((link, li) => (
                                                <span key={`${r.vat_tu_id}-hdn-${link.id}-${li}`}>
                                                  {li > 0 ? <span className="text-gray-400">, </span> : null}
                                                  <button
                                                    type="button"
                                                    className="text-blue-600 hover:underline font-medium text-left"
                                                    onClick={() => {
                                                      setViewHdnId(link.id);
                                                      setViewHdnOpen(true);
                                                    }}
                                                  >
                                                    {link.so_hoa_don}
                                                  </button>
                                                </span>
                                              ))}
                                            </span>
                                          ) : n.so_hoa_don ? (
                                            n.so_hoa_don
                                          ) : (
                                            <span className="text-gray-400">—</span>
                                          )}
                                        </td>
                                        <td className="py-1.5 whitespace-normal break-words">
                                          {n.so_hop_dong && n.hop_dong_mua_id ? (
                                            <button
                                              type="button"
                                              className="text-blue-600 hover:underline font-medium text-left"
                                              onClick={() => {
                                                setViewHdmId(n.hop_dong_mua_id);
                                                setViewHdmOpen(true);
                                              }}
                                            >
                                              {n.so_hop_dong}
                                            </button>
                                          ) : n.so_hop_dong ? (
                                            n.so_hop_dong
                                          ) : (
                                            <span className="text-gray-400">—</span>
                                          )}
                                        </td>
                                        <td className="py-1.5 text-right font-semibold text-emerald-800">
                                          {formatNumber(n.so_luong)}
                                        </td>
                                        <td className="py-1.5 text-gray-500">{r.don_vi_tinh || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : null}

                            {nguonXuat.length > 0 ? (
                              <div>
                                <p className="text-xs font-semibold text-amber-800 uppercase tracking-wide mb-2">
                                  Nguồn xuất trong kỳ — {r.ma_vat_tu}
                                </p>
                                <table className="w-full text-xs table-fixed">
                                  <thead>
                                    <tr className="text-gray-500">
                                      <th className="text-left py-1 w-[14%]">Ngày giao</th>
                                      <th className="text-left py-1 w-[22%]">Phiếu giao</th>
                                      <th className="text-left py-1 w-[28%]">Hợp đồng bán</th>
                                      <th className="text-right py-1 w-[14%]">Số lượng</th>
                                      <th className="text-left py-1 w-[10%]">ĐVT</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {nguonXuat.map((n, ni) => (
                                      <tr
                                        key={`${r.vat_tu_id}-x-${ni}`}
                                        className="border-t border-slate-200/80 align-top"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <td className="py-1.5 whitespace-nowrap">
                                          {n.ngay_giao ? formatDate(n.ngay_giao) : '—'}
                                        </td>
                                        <td className="py-1.5">
                                          {n.so_phieu && n.phieu_giao_hang_id ? (
                                            <button
                                              type="button"
                                              className="text-blue-600 hover:underline font-medium text-left"
                                              onClick={() => {
                                                setViewPghId(n.phieu_giao_hang_id);
                                                setViewPghOpen(true);
                                              }}
                                            >
                                              {n.so_phieu}
                                            </button>
                                          ) : (
                                            n.so_phieu || '—'
                                          )}
                                        </td>
                                        <td className="py-1.5 whitespace-normal break-words">
                                          {n.so_hop_dong && n.hop_dong_id ? (
                                            <button
                                              type="button"
                                              className="text-blue-600 hover:underline font-medium text-left"
                                              onClick={() => {
                                                setViewHdId(n.hop_dong_id);
                                                setViewHdOpen(true);
                                              }}
                                            >
                                              {n.so_hop_dong}
                                            </button>
                                          ) : (
                                            n.so_hop_dong || <span className="text-gray-400">—</span>
                                          )}
                                        </td>
                                        <td className="py-1.5 text-right font-semibold text-amber-800">
                                          {formatNumber(n.so_luong)}
                                        </td>
                                        <td className="py-1.5 text-gray-500">{r.don_vi_tinh || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ) : null,
                    ];
                  })}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="table-cell" colSpan={5}>
                      Tổng ({formatNumber(summary.so_mat_hang)} mặt hàng)
                    </td>
                    <td className="table-cell text-right">{formatNumber(summary.tong_ton_dau)}</td>
                    <td className="table-cell text-right text-emerald-800">
                      {formatNumber(summary.tong_nhap)}
                    </td>
                    <td className="table-cell text-right text-amber-800">
                      {formatNumber(summary.tong_xuat)}
                    </td>
                    <td className="table-cell text-right text-blue-700">
                      {formatNumber(summary.tong_ton_cuoi)}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={Warehouse}
          title="Không có dữ liệu tồn kho"
          description="Thử đổi khoảng ngày hoặc bỏ bộ lọc. Tồn phát sinh từ phiếu nhập / phiếu giao."
        />
      )}

      <p className="text-xs text-gray-400 flex items-start gap-2">
        <Package className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>
          Nhập từ phiếu nhập hàng · Xuất từ phiếu giao hàng (BOM hoặc khớp tên sản phẩm HĐ bán).
          Bấm dòng có phát sinh để xem chứng từ nguồn. Dùng «Đồng bộ từ PGH» nếu báo cáo thiếu xuất.
        </span>
      </p>

      <PhieuNhapHangViewModal
        open={viewPnhOpen}
        phieuNhapHangId={viewPnhId}
        onOpenChange={(open) => {
          setViewPnhOpen(open);
          if (!open) setViewPnhId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => navigate(`/phieu-nhap-hang?sua=${id}`)}
        onDelete={(pnh) => setDeletePnh(pnh)}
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
        onDelete={(hdn) => setDeleteHdn(hdn)}
      />
      <HopDongMuaViewModal
        open={viewHdmOpen}
        hopDongMuaId={viewHdmId}
        onOpenChange={(open) => {
          setViewHdmOpen(open);
          if (!open) setViewHdmId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => void openEditHopDongMua(id)}
        onDelete={(hdm) => setDeleteHdm(hdm)}
      />
      <PhieuGiaoHangViewModal
        open={viewPghOpen}
        phieuGiaoHangId={viewPghId}
        onOpenChange={(open) => {
          setViewPghOpen(open);
          if (!open) setViewPghId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => setEditPghId(id)}
        onDelete={(pgh) => setDeletePgh(pgh)}
      />
      <HopDongViewModal
        open={viewHdOpen}
        hopDongId={viewHdId}
        onOpenChange={(open) => {
          setViewHdOpen(open);
          if (!open) setViewHdId(null);
        }}
        canDelete={isAdmin()}
        onEdit={(id) => void openEditHopDong(id)}
        onDelete={(hd) => setDeleteHd(hd)}
      />

      <Modal
        open={!!editPghId}
        onOpenChange={(open) => {
          if (!open) setEditPghId(null);
        }}
        title="Sửa phiếu giao hàng"
        panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      >
        {editPghId ? (
          <PhieuGiaoHangForm
            mode="edit"
            editId={editPghId}
            onCancel={() => setEditPghId(null)}
            onDeleted={() => {
              setEditPghId(null);
              fetchReport();
            }}
            onSuccess={() => {
              setEditPghId(null);
              fetchReport();
            }}
          />
        ) : null}
      </Modal>

      <Modal
        open={!!editHdId}
        onOpenChange={(open) => {
          if (!open) {
            setEditHdId(null);
            setEditHdData(null);
          }
        }}
        title="Sửa hợp đồng bán"
        panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      >
        {editLoading || !editHdData ? (
          <div className="py-16 flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
            <p className="text-sm text-gray-500">Đang tải hợp đồng...</p>
          </div>
        ) : (
          <HopDongForm
            mode="edit"
            hopDongId={editHdId!}
            initialData={editHdData}
            onCancel={() => {
              setEditHdId(null);
              setEditHdData(null);
            }}
            onSaved={() => {
              setEditHdId(null);
              setEditHdData(null);
              fetchReport();
            }}
          />
        )}
      </Modal>

      <Modal
        open={!!editHdmId}
        onOpenChange={(open) => {
          if (!open) {
            setEditHdmId(null);
            setEditHdmData(null);
          }
        }}
        title="Sửa hợp đồng mua"
        panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      >
        {editLoading || !editHdmData ? (
          <div className="py-16 flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
            <p className="text-sm text-gray-500">Đang tải hợp đồng mua...</p>
          </div>
        ) : (
          <HopDongMuaForm
            mode="edit"
            hopDongMuaId={editHdmId!}
            initialData={editHdmData}
            onCancel={() => {
              setEditHdmId(null);
              setEditHdmData(null);
            }}
            onSaved={() => {
              setEditHdmId(null);
              setEditHdmData(null);
              fetchReport();
            }}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={!!deletePnh}
        onOpenChange={(open) => {
          if (!open) setDeletePnh(null);
        }}
        title="Xóa phiếu nhập"
        description={`Xóa «${deletePnh?.so_phieu}» sẽ hoàn lại tồn kho đã nhập. Tiếp tục?`}
        onConfirm={confirmDeletePnh}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
      <ConfirmDialog
        open={!!deleteHdn}
        onOpenChange={(open) => {
          if (!open) setDeleteHdn(null);
        }}
        title="Xóa hóa đơn nhập"
        description={`Xóa hóa đơn «${deleteHdn?.so_hoa_don}»? (Không ảnh hưởng tồn kho — tồn do phiếu nhập.)`}
        onConfirm={confirmDeleteHdn}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
      <ConfirmDialog
        open={!!deleteHdm}
        onOpenChange={(open) => {
          if (!open) setDeleteHdm(null);
        }}
        title="Xóa hợp đồng mua"
        description={`Bạn có chắc muốn xóa hợp đồng mua «${deleteHdm?.so_hop_dong}»?`}
        onConfirm={confirmDeleteHdm}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
      <ConfirmDialog
        open={!!deletePgh}
        onOpenChange={(open) => {
          if (!open) setDeletePgh(null);
        }}
        title="Xóa phiếu giao hàng"
        description={`Xóa «${deletePgh?.so_phieu}» sẽ hoàn lại tồn kho đã xuất. Tiếp tục?`}
        onConfirm={confirmDeletePgh}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
      <ConfirmDialog
        open={!!deleteHd}
        onOpenChange={(open) => {
          if (!open) setDeleteHd(null);
        }}
        title="Xóa hợp đồng bán"
        description={`Bạn có chắc muốn xóa hợp đồng bán «${deleteHd?.so_hop_dong}»?`}
        onConfirm={confirmDeleteHd}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
