import { useState, useEffect, useCallback } from 'react';
import { congNoApi, dongTienMoiApi, phieuGiaoHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatDate, formatDateTime, formatNumber } from '../../lib/utils';
import { textMatchesQuery } from '../../lib/searchText';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import EmptyState from '../../components/ui/EmptyState';
import { Receipt, ArrowUpRight, Users, FileText } from 'lucide-react';
import type { PhieuGiaoHang, DongTienMoi } from '../../types';

// ─── Types ───────────────────────────────────────────────────────────────────

interface HopDongDebt {
  hop_dong_id: number | null;
  so_hop_dong: string;
  ten_du_an: string;
  tong_gia_tri_ghi_no: number;
  tong_gia_tri_hop_dong: number;
  tong_da_thanh_toan: number;
  con_phai_thu: number;
}

interface CustomerDebt {
  khach_hang_id: number;
  ten_cong_ty: string;
  tong_gia_tri_ghi_no: number;
  tong_gia_tri_hop_dong: number;
  tong_da_thanh_toan: number;
  con_phai_thu: number;
  hop_dong?: HopDongDebt[];
}

type FilterMode = 'all' | 'debt' | 'paid';

function customerLabel(debt: Pick<CustomerDebt, 'ten_cong_ty' | 'khach_hang_id'>) {
  const name = String(debt.ten_cong_ty || '').trim();
  if (name) return name;
  return `Khách hàng #${debt.khach_hang_id}`;
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function CongNoPage() {
  const addToast = useToastStore((s) => s.addToast);

  const [tongCongNoPhaiThu, setTongCongNoPhaiThu] = useState(0);
  const [soKhachHangDangNo, setSoKhachHangDangNo] = useState(0);
  const [tongDaThuThangNay, setTongDaThuThangNay] = useState(0);

  const [customerDebts, setCustomerDebts] = useState<CustomerDebt[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailCustomer, setDetailCustomer] = useState<CustomerDebt | null>(null);
  const [phieuGiaoHangDetails, setPhieuGiaoHangDetails] = useState<PhieuGiaoHang[]>([]);
  const [dongTienDetails, setDongTienDetails] = useState<DongTienMoi[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await congNoApi.list();
      setTongCongNoPhaiThu(Number(res.tong_cong_no_phai_thu) || 0);
      setSoKhachHangDangNo(Number(res.so_khach_hang_dang_no) || 0);
      setTongDaThuThangNay(Number(res.tong_da_thu_thang_nay) || 0);
      setCustomerDebts(((res.data || []) as CustomerDebt[]).filter((d) => d.khach_hang_id > 0));
    } catch (err) {
      console.error('Lỗi tải dữ liệu công nợ:', err);
      addToast('error', 'Không thể tải dữ liệu công nợ');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredDebts = customerDebts.filter((d) => {
    if (search.trim()) {
      const matchKh = textMatchesQuery(customerLabel(d), search);
      const matchHd = (d.hop_dong || []).some(
        (hd) => textMatchesQuery(hd.so_hop_dong, search) || textMatchesQuery(hd.ten_du_an, search),
      );
      if (!matchKh && !matchHd) return false;
    }
    if (filterMode === 'debt' && d.con_phai_thu <= 0) return false;
    if (filterMode === 'paid' && d.con_phai_thu > 0) return false;
    return true;
  });

  async function loadCustomerDetails(khachHangId: number) {
    setLoadingDetails(true);
    setPhieuGiaoHangDetails([]);
    setDongTienDetails([]);
    try {
      const [phieuRes, dongTienRes] = await Promise.all([
        phieuGiaoHangApi.list({ khach_hang_id: String(khachHangId), limit: 500 }),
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Công nợ phải thu</h1>
        <p className="mt-1 text-sm text-gray-500">Chọn khách hàng để xem chi tiết công nợ</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Tổng công nợ phải thu</p>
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
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Số khách hàng đang nợ</p>
              <p className="text-lg font-bold text-gray-900">{formatNumber(soKhachHangDangNo)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Tổng đã thu tháng này</p>
              <p className="text-lg font-bold text-green-600">{formatVND(tongDaThuThangNay)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo khách hàng, số hợp đồng, dự án..."
        />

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

      {loading || filteredDebts.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-header">Khách hàng</th>
                <th className="table-header text-right">Số HĐ</th>
                <th className="table-header text-right">Hàng đã bàn giao</th>
                <th className="table-header text-right">Đã thanh toán</th>
                <th className="table-header text-right">Còn phải thu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                      <p className="text-sm text-gray-500">Đang tải...</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredDebts.map((debt) => (
                  <tr
                    key={debt.khach_hang_id}
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => openDetailModal(debt)}
                  >
                    <td className="table-cell">
                      <span className="font-medium text-gray-900">{customerLabel(debt)}</span>
                    </td>
                    <td className="table-cell text-right text-gray-600">
                      {formatNumber((debt.hop_dong || []).length)}
                    </td>
                    <td className="table-cell text-right whitespace-nowrap font-medium text-gray-900">
                      {formatVND(debt.tong_gia_tri_ghi_no)}
                    </td>
                    <td className="table-cell text-right whitespace-nowrap text-green-600">
                      {formatVND(debt.tong_da_thanh_toan)}
                    </td>
                    <td className="table-cell text-right whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          debt.con_phai_thu > 0
                            ? 'text-red-600'
                            : debt.con_phai_thu < 0
                              ? 'text-blue-600'
                              : 'text-gray-400'
                        }`}
                      >
                        {formatVND(debt.con_phai_thu)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={Receipt}
          title="Không có công nợ"
          description="Chưa có dữ liệu công nợ phải thu"
        />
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-medium text-amber-800 uppercase tracking-wide">
                  Tổng giá trị hàng hoá đã bàn giao
                </p>
                <p className="mt-1 text-lg font-bold text-amber-900">
                  {formatVND(detailCustomer.tong_gia_tri_ghi_no)}
                </p>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
                <p className="text-xs font-medium text-blue-800 uppercase tracking-wide">
                  Tổng giá trị hợp đồng
                </p>
                <p className="mt-1 text-lg font-bold text-blue-900">
                  {formatVND(detailCustomer.tong_gia_tri_hop_dong || 0)}
                </p>
              </div>
              <div className="rounded-lg border border-green-200 bg-green-50 p-3">
                <p className="text-xs font-medium text-green-800 uppercase tracking-wide">
                  Tổng giá trị đã thanh toán
                </p>
                <p className="mt-1 text-lg font-bold text-green-900">
                  {formatVND(detailCustomer.tong_da_thanh_toan)}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700">Còn phải thu</span>
              <span
                className={`text-base font-bold ${
                  detailCustomer.con_phai_thu > 0
                    ? 'text-red-600'
                    : detailCustomer.con_phai_thu < 0
                      ? 'text-blue-600'
                      : 'text-gray-500'
                }`}
              >
                {formatVND(detailCustomer.con_phai_thu)}
              </span>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-primary-500" />
                Theo hợp đồng bán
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
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Giá trị HĐ</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Đã bàn giao</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Đã thanh toán</th>
                        <th className="px-3 py-2 text-right font-medium text-gray-600">Còn phải thu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(detailCustomer.hop_dong || []).map((hd) => (
                        <tr key={`${detailCustomer.khach_hang_id}-${hd.hop_dong_id ?? 'none'}`} className="bg-white">
                          <td className="px-3 py-1.5 font-medium text-gray-900 whitespace-nowrap">
                            {hd.so_hop_dong}
                          </td>
                          <td className="px-3 py-1.5 text-gray-600 max-w-[180px] truncate">
                            {hd.ten_du_an || '--'}
                          </td>
                          <td className="px-3 py-1.5 text-right text-gray-900 whitespace-nowrap">
                            {formatVND(hd.tong_gia_tri_hop_dong || 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right text-gray-900 whitespace-nowrap">
                            {formatVND(hd.tong_gia_tri_ghi_no)}
                          </td>
                          <td className="px-3 py-1.5 text-right text-green-600 whitespace-nowrap">
                            {formatVND(hd.tong_da_thanh_toan)}
                          </td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                hd.con_phai_thu > 0
                                  ? 'text-red-600'
                                  : hd.con_phai_thu < 0
                                    ? 'text-blue-600'
                                    : 'text-gray-400'
                              }`}
                            >
                              {formatVND(hd.con_phai_thu)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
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
                    Phiếu giao hàng
                  </h4>
                  {phieuGiaoHangDetails.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">Chưa có phiếu giao hàng</p>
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
                          {phieuGiaoHangDetails.map((pgh) => (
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
                    Thanh toán
                  </h4>
                  {dongTienDetails.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">Chưa có thanh toán</p>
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
                          {dongTienDetails.map((dt) => (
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
