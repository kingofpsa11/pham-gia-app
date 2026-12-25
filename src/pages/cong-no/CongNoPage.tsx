import { useState, useEffect, useCallback, useMemo } from 'react';
import { congNoApi, dongTienMoiApi, phieuGiaoHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatDate, formatDateTime, formatNumber, getTodayInputValue } from '../../lib/utils';
import { textMatchesQuery } from '../../lib/searchText';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import EmptyState from '../../components/ui/EmptyState';
import ListTableFooter from '../../components/ui/ListTableFooter';
import { Receipt, ArrowUpRight, ArrowDownRight, Users, FileText } from 'lucide-react';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_BODY_CLASS,
  LIST_DOC_NO_CELL,
  LIST_MONEY_CELL,
  LIST_COL_CN_CLOSE,
  LIST_COL_CN_MOVE,
  LIST_COL_CN_OPEN,
  LIST_COL_NAME,
  LIST_PAGE_SHELL,
  LIST_TABLE_CARD,
  LIST_TABLE_CLASS,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  listTableMinStyle,
} from '../../lib/listTable';
import type { PhieuGiaoHang, DongTienMoi } from '../../types';

// ─── Types ───────────────────────────────────────────────────────────────────

interface HopDongDebt {
  hop_dong_id: number | null;
  so_hop_dong: string;
  ten_du_an: string;
  tong_gia_tri_ghi_no: number;
  tong_gia_tri_hop_dong: number;
  tong_da_thanh_toan: number;
  cong_no_dau_ky: number;
  phat_sinh_tang: number;
  phat_sinh_giam: number;
  cong_no_cuoi_ky: number;
  con_phai_thu: number;
}

interface CustomerDebt {
  khach_hang_id: number;
  ten_cong_ty: string;
  tong_gia_tri_ghi_no: number;
  tong_gia_tri_hop_dong: number;
  tong_da_thanh_toan: number;
  cong_no_dau_ky: number;
  phat_sinh_tang: number;
  phat_sinh_giam: number;
  cong_no_cuoi_ky: number;
  con_phai_thu: number;
  hop_dong?: HopDongDebt[];
}

type FilterMode = 'all' | 'debt' | 'paid';

function firstDayOfMonthInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function ymdOf(value?: string | null): string {
  if (!value) return '';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return '';
}

function customerLabel(debt: Pick<CustomerDebt, 'ten_cong_ty' | 'khach_hang_id'>) {
  const name = String(debt.ten_cong_ty || '').trim();
  if (name) return name;
  return `Khách hàng #${debt.khach_hang_id}`;
}

function amountClass(n: number) {
  if (n > 0) return 'text-red-600';
  if (n < 0) return 'text-blue-600';
  return 'text-gray-400';
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function CongNoPage() {
  const addToast = useToastStore((s) => s.addToast);

  const [tongCongNoPhaiThu, setTongCongNoPhaiThu] = useState(0);
  const [soKhachHangDangNo, setSoKhachHangDangNo] = useState(0);
  const [tongPhatSinhTang, setTongPhatSinhTang] = useState(0);
  const [tongPhatSinhGiam, setTongPhatSinhGiam] = useState(0);

  const [customerDebts, setCustomerDebts] = useState<CustomerDebt[]>([]);
  const [loading, setLoading] = useState(true);

  const [dateFrom, setDateFrom] = useState(firstDayOfMonthInput);
  const [dateTo, setDateTo] = useState(getTodayInputValue);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [currentPage, setCurrentPage] = useState(1);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailCustomer, setDetailCustomer] = useState<CustomerDebt | null>(null);
  const [phieuGiaoHangDetails, setPhieuGiaoHangDetails] = useState<PhieuGiaoHang[]>([]);
  const [dongTienDetails, setDongTienDetails] = useState<DongTienMoi[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await congNoApi.list({
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      setTongCongNoPhaiThu(Number(res.tong_cong_no_phai_thu) || 0);
      setSoKhachHangDangNo(Number(res.so_khach_hang_dang_no) || 0);
      setTongPhatSinhTang(Number(res.tong_phat_sinh_tang) || 0);
      setTongPhatSinhGiam(Number(res.tong_phat_sinh_giam) || 0);
      setCustomerDebts(((res.data || []) as CustomerDebt[]).filter((d) => d.khach_hang_id > 0));
    } catch (err) {
      console.error('Lỗi tải dữ liệu công nợ:', err);
      addToast('error', 'Không thể tải dữ liệu công nợ');
    } finally {
      setLoading(false);
    }
  }, [addToast, dateFrom, dateTo]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterMode, dateFrom, dateTo]);

  // Đồng bộ modal khi đổi kỳ / reload danh sách
  useEffect(() => {
    if (!detailOpen || !detailCustomer) return;
    const next = customerDebts.find((d) => d.khach_hang_id === detailCustomer.khach_hang_id) || null;
    setDetailCustomer(next);
    if (!next) setDetailOpen(false);
  }, [customerDebts, detailOpen, detailCustomer?.khach_hang_id]);

  const filteredDebts = customerDebts.filter((d) => {
    if (search.trim()) {
      const matchKh = textMatchesQuery(customerLabel(d), search);
      const matchHd = (d.hop_dong || []).some(
        (hd) => textMatchesQuery(hd.so_hop_dong, search) || textMatchesQuery(hd.ten_du_an, search),
      );
      if (!matchKh && !matchHd) return false;
    }
    const cuoi = d.cong_no_cuoi_ky ?? d.con_phai_thu;
    if (filterMode === 'debt' && cuoi <= 0) return false;
    if (filterMode === 'paid' && cuoi > 0) return false;
    return true;
  });

  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && customerDebts.length === 0,
    visibleCount: filteredDebts.length,
    totalCount: filteredDebts.length,
  });
  const totalPages = Math.max(1, Math.ceil(filteredDebts.length / pageSize) || 1);
  const pageRows = filteredDebts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const periodPgh = useMemo(() => {
    return phieuGiaoHangDetails.filter((pgh) => {
      const day = ymdOf(pgh.ngay_giao);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [phieuGiaoHangDetails, dateFrom, dateTo]);

  const periodPayments = useMemo(() => {
    return dongTienDetails.filter((dt) => {
      const day = ymdOf(dt.ngay_giao_dich);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [dongTienDetails, dateFrom, dateTo]);

  async function loadCustomerDetails(khachHangId: number) {
    setLoadingDetails(true);
    setPhieuGiaoHangDetails([]);
    setDongTienDetails([]);
    try {
      const [phieuRes, dongTienRes] = await Promise.all([
        phieuGiaoHangApi.byKhachHang(khachHangId),
        dongTienMoiApi.list({ khach_hang_id: String(khachHangId), loai_giao_dich: 'thu', limit: 500 }),
      ]);
      setPhieuGiaoHangDetails((phieuRes.data as PhieuGiaoHang[]) || []);
      setDongTienDetails((dongTienRes.data as DongTienMoi[]) || []);
    } catch (err) {
      console.error('Lỗi tải chi tiết công nợ:', err);
      addToast('error', 'Không thể tải chi tiết công nợ');
    } finally {
      setLoadingDetails(false);
    }
  }

  function openDetailModal(debt: CustomerDebt) {
    setDetailCustomer(debt);
    setDetailOpen(true);
    loadCustomerDetails(debt.khach_hang_id);
  }

  const kyLabel =
    dateFrom || dateTo
      ? `${dateFrom ? formatDate(dateFrom) : '…'} → ${dateTo ? formatDate(dateTo) : '…'}`
      : 'Toàn thời gian';

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="shrink-0">
        <h1 className="text-2xl font-bold text-gray-900">Công nợ phải thu</h1>
        <p className="mt-1 text-sm text-gray-500">
          Theo kỳ {kyLabel} — chọn khách hàng để xem chi tiết
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 shrink-0">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Công nợ cuối kỳ</p>
              <p className="text-lg font-bold text-gray-900">{formatVND(tongCongNoPhaiThu)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
              <Users className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Khách đang nợ (cuối kỳ)</p>
              <p className="text-lg font-bold text-gray-900">{formatNumber(soKhachHangDangNo)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-orange-50 flex items-center justify-center">
              <ArrowDownRight className="w-5 h-5 text-orange-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">PS tăng (giao hàng)</p>
              <p className="text-lg font-bold text-orange-700">{formatVND(tongPhatSinhTang)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">PS giảm (thu tiền)</p>
              <p className="text-lg font-bold text-green-600">{formatVND(tongPhatSinhGiam)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 shrink-0">
        <div className="flex flex-col sm:flex-row items-start sm:items-end gap-3 flex-wrap">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="input-field"
            />
          </div>
          <button
            type="button"
            className="btn-secondary text-sm"
            onClick={() => {
              setDateFrom(firstDayOfMonthInput());
              setDateTo(getTodayInputValue());
            }}
          >
            Tháng này
          </button>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo khách hàng, số hợp đồng, dự án..."
          />
        </div>

        <div className="flex items-center gap-2">
          {(['all', 'debt', 'paid'] as FilterMode[]).map((mode) => {
            const labels: Record<FilterMode, string> = {
              all: 'Tất cả',
              debt: 'Đang nợ',
              paid: 'Đã thanh toán',
            };
            return (
              <button
                key={mode}
                onClick={() => setFilterMode(mode)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filterMode === mode
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {labels[mode]}
              </button>
            );
          })}
        </div>
      </div>

      {loading && customerDebts.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : filteredDebts.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Không có công nợ"
          description="Chưa có dữ liệu công nợ trong kỳ đã chọn"
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div ref={tableWrapRef} className={LIST_TABLE_WRAP}>
            <table className={LIST_TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.congNo)}>
              <colgroup>
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_CN_OPEN} />
                <col className={LIST_COL_CN_MOVE} />
                <col className={LIST_COL_CN_MOVE} />
                <col className={LIST_COL_CN_CLOSE} />
              </colgroup>
              <thead>
                <tr>
                  <th className="table-header">Khách hàng</th>
                  <th className="table-header text-right">Đầu kỳ</th>
                  <th className="table-header text-right">PS tăng (giao hàng)</th>
                  <th className="table-header text-right">PS giảm (thu tiền)</th>
                  <th className="table-header text-right">Cuối kỳ</th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {pageRows.map((debt) => {
                  const cuoi = debt.cong_no_cuoi_ky ?? debt.con_phai_thu;
                  return (
                    <tr
                      key={debt.khach_hang_id}
                      data-list-row=""
                      className="hover:bg-gray-50 transition-colors cursor-pointer"
                      onClick={() => openDetailModal(debt)}
                    >
                      <td className={LIST_DOC_NO_CELL}>
                        <span className="text-gray-900">{customerLabel(debt)}</span>
                      </td>
                      <td className={`${LIST_MONEY_CELL} text-gray-900`}>
                        {formatVND(debt.cong_no_dau_ky || 0)}
                      </td>
                      <td className={`${LIST_MONEY_CELL} text-orange-700`}>
                        {formatVND(debt.phat_sinh_tang || 0)}
                      </td>
                      <td className={`${LIST_MONEY_CELL} text-green-600`}>
                        {formatVND(debt.phat_sinh_giam || 0)}
                      </td>
                      <td className={LIST_MONEY_CELL}>
                        <span className={`font-semibold ${amountClass(cuoi)}`}>
                          {formatVND(cuoi)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ListTableFooter
            total={filteredDebts.length}
            unit="khách hàng"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      <Modal
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title={detailCustomer ? `Công nợ — ${customerLabel(detailCustomer)}` : 'Chi tiết công nợ'}
        panelClassName="max-w-5xl"
        footer={
          <button className="btn-secondary" onClick={() => setDetailOpen(false)}>
            Đóng
          </button>
        }
      >
        {detailCustomer && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-end gap-3 flex-wrap">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="input-field"
                />
              </div>
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={() => {
                  setDateFrom(firstDayOfMonthInput());
                  setDateTo(getTodayInputValue());
                }}
              >
                Tháng này
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <p className="text-xs font-medium text-gray-600 uppercase tracking-wide">Đầu kỳ</p>
                <p className="mt-1 text-lg font-bold text-gray-900">
                  {formatVND(detailCustomer.cong_no_dau_ky || 0)}
                </p>
              </div>
              <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
                <p className="text-xs font-medium text-orange-800 uppercase tracking-wide">
                  PS tăng (giao hàng)
                </p>
                <p className="mt-1 text-lg font-bold text-orange-900">
                  {formatVND(detailCustomer.phat_sinh_tang || 0)}
                </p>
              </div>
              <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-medium text-green-800 uppercase tracking-wide">
                  PS giảm (thu tiền)
                </p>
                <p className="mt-1 text-lg font-bold text-green-900">
                  {formatVND(detailCustomer.phat_sinh_giam || 0)}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-medium text-amber-800 uppercase tracking-wide">Cuối kỳ</p>
                <p className={`mt-1 text-lg font-bold ${amountClass(detailCustomer.cong_no_cuoi_ky ?? detailCustomer.con_phai_thu)}`}>
                  {formatVND(detailCustomer.cong_no_cuoi_ky ?? detailCustomer.con_phai_thu)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-primary-500" />
                Theo hợp đồng bán (trong kỳ)
              </h4>
              {(detailCustomer.hop_dong || []).length === 0 ? (
                <p className="text-sm text-gray-400 italic">Chưa có hợp đồng liên quan</p>
              ) : (
                <div className="overflow-x-auto rounded border border-gray-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-white">
                        <th className="px-3 py-2 text-left font-medium text-gray-600">Số hợp đồng</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-600">Dự án</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Đầu kỳ</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">PS tăng</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">PS giảm</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Cuối kỳ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(detailCustomer.hop_dong || []).map((hd) => (
                        <tr key={`${detailCustomer.khach_hang_id}-${hd.hop_dong_id ?? 'none'}`} className="bg-white">
                          <td className="px-3 py-1.5 font-medium text-gray-900 whitespace-nowrap">
                            {hd.so_hop_dong}
                          </td>
                          <td className="px-3 py-1.5 text-gray-600 max-w-[160px] truncate">
                            {hd.ten_du_an || '--'}
                          </td>
                          <td className="px-3 py-1.5 text-right text-gray-900 whitespace-nowrap">
                            {formatVND(hd.cong_no_dau_ky || 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right text-orange-700 whitespace-nowrap">
                            {formatVND(hd.phat_sinh_tang || 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right text-green-600 whitespace-nowrap">
                            {formatVND(hd.phat_sinh_giam || 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap">
                            <span className={`font-semibold ${amountClass(hd.cong_no_cuoi_ky ?? hd.con_phai_thu)}`}>
                              {formatVND(hd.cong_no_cuoi_ky ?? hd.con_phai_thu)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-gray-50 border-t border-gray-200">
                        <td colSpan={2} className="px-3 py-2 text-right font-semibold text-gray-700">
                          Tổng
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-gray-900 whitespace-nowrap">
                          {formatVND(
                            (detailCustomer.hop_dong || []).reduce((s, hd) => s + (Number(hd.cong_no_dau_ky) || 0), 0),
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-orange-700 whitespace-nowrap">
                          {formatVND(
                            (detailCustomer.hop_dong || []).reduce((s, hd) => s + (Number(hd.phat_sinh_tang) || 0), 0),
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-green-600 whitespace-nowrap">
                          {formatVND(
                            (detailCustomer.hop_dong || []).reduce((s, hd) => s + (Number(hd.phat_sinh_giam) || 0), 0),
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-bold whitespace-nowrap">
                          <span className={amountClass(
                            (detailCustomer.hop_dong || []).reduce(
                              (s, hd) => s + (Number(hd.cong_no_cuoi_ky ?? hd.con_phai_thu) || 0),
                              0,
                            ),
                          )}>
                            {formatVND(
                              (detailCustomer.hop_dong || []).reduce(
                                (s, hd) => s + (Number(hd.cong_no_cuoi_ky ?? hd.con_phai_thu) || 0),
                                0,
                              ),
                            )}
                          </span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {loadingDetails ? (
              <div className="flex items-center justify-center py-6">
                <div className="w-6 h-6 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                <span className="ml-2 text-sm text-gray-500">Đang tải chi tiết...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-amber-500" />
                    Phiếu giao hàng trong kỳ
                  </h4>
                  {periodPgh.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">Không có phiếu giao trong kỳ</p>
                  ) : (
                    <div className="overflow-x-auto rounded border border-gray-200">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-white">
                            <th className="px-3 py-2 text-left font-medium text-gray-600">Số phiếu</th>
                            <th className="px-3 py-2 text-left font-medium text-gray-600">Ngày giao</th>
                            <th className="px-3 py-2 text-right font-medium text-gray-600">Giá trị ghi nợ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {periodPgh.map((pgh) => (
                            <tr key={pgh.id} className="bg-white">
                              <td className="px-3 py-1.5 text-gray-900">{pgh.so_phieu}</td>
                              <td className="px-3 py-1.5 text-gray-600">{formatDate(pgh.ngay_giao)}</td>
                              <td className="px-3 py-1.5 text-right font-medium text-gray-900">
                                {formatVND(pgh.gia_tri_ghi_no)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                    <ArrowUpRight className="w-4 h-4 text-green-500" />
                    Thanh toán trong kỳ
                  </h4>
                  {periodPayments.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">Không có thanh toán trong kỳ</p>
                  ) : (
                    <div className="overflow-x-auto rounded border border-gray-200">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-white">
                            <th className="px-3 py-2 text-left font-medium text-gray-600">Ngày thực hiện</th>
                            <th className="px-3 py-2 text-left font-medium text-gray-600">Mô tả</th>
                            <th className="px-3 py-2 text-right font-medium text-gray-600">Số tiền</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {periodPayments.map((dt) => (
                            <tr key={dt.id} className="bg-white">
                              <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">
                                {formatDateTime(dt.ngay_giao_dich)}
                              </td>
                              <td className="px-3 py-1.5 text-gray-900 max-w-[200px] truncate">
                                {dt.mo_ta_giao_dich || '--'}
                              </td>
                              <td className="px-3 py-1.5 text-right font-medium text-green-600">
                                {formatVND(dt.so_tien)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
