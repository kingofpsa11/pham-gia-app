import { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { bangChiTietApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatNumber, formatDate, formatPercent } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import EmptyState from '../../components/ui/EmptyState';
import { Download, RefreshCw, Table2, BookOpen, BookMarked, FileInput } from 'lucide-react';

type TabKey = 'hop-dong-ban' | 'hop-dong-mua' | 'hoa-don-nhap';

const TABS: { key: TabKey; label: string; icon: typeof BookOpen }[] = [
  { key: 'hop-dong-ban', label: 'Hợp đồng bán', icon: BookOpen },
  { key: 'hop-dong-mua', label: 'Hợp đồng mua', icon: BookMarked },
  { key: 'hoa-don-nhap', label: 'Hóa đơn nhập', icon: FileInput },
];

function stampNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export default function BangChiTietPage() {
  const addToast = useToastStore((s) => s.addToast);
  const [tab, setTab] = useState<TabKey>('hop-dong-ban');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [exporting, setExporting] = useState(false);

  const fetchTab = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        search: search.trim() || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      };
      let res: { data: any[]; total: number };
      if (tab === 'hop-dong-ban') res = await bangChiTietApi.hopDongBan(params);
      else if (tab === 'hop-dong-mua') res = await bangChiTietApi.hopDongMua(params);
      else res = await bangChiTietApi.hoaDonNhap(params);
      setRows(res.data || []);
    } catch (err) {
      console.error(err);
      addToast('error', 'Không thể tải bảng chi tiết');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, search, dateFrom, dateTo, addToast]);

  useEffect(() => {
    fetchTab();
  }, [fetchTab]);

  async function handleExportAll() {
    setExporting(true);
    try {
      const params = {
        search: search.trim() || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      };
      const [ban, mua, hdn] = await Promise.all([
        bangChiTietApi.hopDongBan(params),
        bangChiTietApi.hopDongMua(params),
        bangChiTietApi.hoaDonNhap(params),
      ]);

      const sheetBan = (ban.data || []).map((r) => ({
        'Số HĐ': r.so_hop_dong,
        'Ngày HĐ': r.ngay_hop_dong,
        'Khách hàng': r.ten_cong_ty,
        'Dự án': r.ten_du_an,
        'Trạng thái': r.trang_thai,
        'Mã VT': r.ma_vat_tu,
        'Tên theo CSDL': r.ten_theo_vat_tu,
        'Tên trên HĐ': r.ten_san_pham,
        'ĐVT': r.don_vi,
        'Số lượng': Number(r.so_luong) || 0,
        'Đơn giá vốn': Number(r.don_gia_von) || 0,
        'Giá bán': Number(r.gia_ban_thuc_te) || 0,
        'Chênh lệch %': Number(r.chenh_lech_phan_tram) || 0,
        'Giá HĐ': Number(r.gia_hop_dong) || 0,
        'Thuế %': Number(r.thue_suat) || 0,
        'Thành tiền': Number(r.thanh_tien) || 0,
        'NCC dòng': r.ten_nha_cung_cap,
      }));

      const sheetMua = (mua.data || []).map((r) => ({
        'Số HĐ mua': r.so_hop_dong,
        'Ngày ký': r.ngay_ky,
        'Nhà cung cấp': r.ten_nha_cung_cap,
        'Mã VT': r.ma_vat_tu,
        'Tên SP': r.ten_san_pham,
        'Tên trên HĐN': r.ten_tren_hoa_don,
        'ĐVT': r.don_vi,
        'Số lượng': Number(r.so_luong) || 0,
        'Đơn giá': Number(r.don_gia) || 0,
        'Thuế %': Number(r.thue_suat) || 0,
        'Thành tiền': Number(r.thanh_tien) || 0,
      }));

      const sheetHdn = (hdn.data || []).map((r) => ({
        'Số HĐN': r.so_hoa_don,
        'Ngày nhập': r.ngay_nhap,
        'Nhà cung cấp': r.ten_nha_cung_cap,
        'Số HĐ mua': r.so_hop_dong_mua,
        'Mã VT': r.ma_vat_tu,
        'Tên VT': r.ten_vat_tu,
        'Tên trên HĐN': r.ten_tren_hoa_don,
        'ĐVT': r.don_vi,
        'Số lượng': Number(r.so_luong) || 0,
        'Đơn giá': Number(r.don_gia) || 0,
        'Thuế %': Number(r.thue_suat) || 0,
        'Thành tiền': Number(r.thanh_tien) || 0,
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheetBan), 'HD ban');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheetMua), 'HD mua');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheetHdn), 'Hoa don nhap');
      XLSX.writeFile(wb, `bang-chi-tiet-${stampNow()}.xlsx`);
      addToast(
        'success',
        `Đã xuất Excel: HĐ bán ${sheetBan.length} · HĐ mua ${sheetMua.length} · HĐN ${sheetHdn.length} dòng`,
      );
    } catch (err) {
      console.error(err);
      addToast('error', 'Xuất Excel thất bại');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Table2 className="w-6 h-6 text-primary-600" />
            Bảng chi tiết
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Toàn bộ dòng chi tiết hợp đồng bán, hợp đồng mua và hóa đơn nhập
          </p>
        </div>
        <div className="page-actions flex items-center gap-2">
          <button type="button" className="btn-secondary flex items-center gap-2" onClick={fetchTab} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>
          <button
            type="button"
            className="btn-primary flex items-center gap-2"
            onClick={handleExportAll}
            disabled={exporting}
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Đang xuất...' : 'Xuất Excel (3 sheet)'}
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Tìm số chứng từ, tên SP, mã VT..." />
        <div className="filter-grid">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field" />
          </div>
          {(dateFrom || dateTo || search) && (
            <button
              type="button"
              className="btn-secondary text-sm w-full sm:w-auto"
              onClick={() => {
                setSearch('');
                setDateFrom('');
                setDateTo('');
              }}
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      <div className="border-b border-gray-200">
        <nav className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-primary-600 text-primary-700'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
                {!loading && tab === t.key && (
                  <span className="text-xs font-normal text-gray-400">({rows.length})</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={Table2} title="Không có dữ liệu" description="Thử đổi bộ lọc hoặc khoảng ngày" />
      ) : (
        <div className="card overflow-hidden">
          <div className="table-scroll">
            {tab === 'hop-dong-ban' && (
              <table className="w-full min-w-[1100px] list-table-mua">
                <thead>
                  <tr>
                    <th className="table-header">Số HĐ</th>
                    <th className="table-header">Ngày</th>
                    <th className="table-header">Khách hàng</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header">Tên CSDL</th>
                    <th className="table-header">Tên trên HĐ</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Giá HĐ</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {rows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className="table-cell font-medium text-gray-900">{r.so_hop_dong}</td>
                      <td className="table-cell text-gray-500">{formatDate(r.ngay_hop_dong)}</td>
                      <td className="table-cell text-gray-700">{r.ten_cong_ty || '—'}</td>
                      <td className="table-cell text-slate-600 whitespace-nowrap">{r.ma_vat_tu || '—'}</td>
                      <td className="table-cell text-gray-700">{r.ten_theo_vat_tu || '—'}</td>
                      <td className="table-cell text-gray-900">{r.ten_san_pham || '—'}</td>
                      <td className="table-cell text-right tabular-nums">
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className="table-cell text-right tabular-nums">{formatVND(r.gia_hop_dong)}</td>
                      <td className="table-cell text-right tabular-nums font-semibold">{formatVND(r.thanh_tien)}</td>
                      <td className="table-cell text-right tabular-nums">{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'hop-dong-mua' && (
              <table className="w-full min-w-[1000px] list-table-mua">
                <thead>
                  <tr>
                    <th className="table-header">Số HĐ mua</th>
                    <th className="table-header">Ngày ký</th>
                    <th className="table-header">NCC</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header">Tên SP</th>
                    <th className="table-header">Tên trên HĐN</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Đơn giá</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {rows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className="table-cell font-medium text-gray-900">{r.so_hop_dong}</td>
                      <td className="table-cell text-gray-500">{formatDate(r.ngay_ky)}</td>
                      <td className="table-cell text-gray-700">{r.ten_nha_cung_cap || '—'}</td>
                      <td className="table-cell text-slate-600 whitespace-nowrap">{r.ma_vat_tu || '—'}</td>
                      <td className="table-cell text-gray-900">{r.ten_san_pham || '—'}</td>
                      <td className="table-cell text-gray-700">{r.ten_tren_hoa_don || '—'}</td>
                      <td className="table-cell text-right tabular-nums">
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className="table-cell text-right tabular-nums">{formatVND(r.don_gia)}</td>
                      <td className="table-cell text-right tabular-nums font-semibold">{formatVND(r.thanh_tien)}</td>
                      <td className="table-cell text-right tabular-nums">{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'hoa-don-nhap' && (
              <table className="w-full min-w-[1000px] list-table-mua">
                <thead>
                  <tr>
                    <th className="table-header">Số HĐN</th>
                    <th className="table-header">Ngày nhập</th>
                    <th className="table-header">NCC</th>
                    <th className="table-header">HĐ mua</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header">Tên VT</th>
                    <th className="table-header">Tên trên HĐN</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Đơn giá</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {rows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className="table-cell font-medium text-gray-900">{r.so_hoa_don}</td>
                      <td className="table-cell text-gray-500">{formatDate(r.ngay_nhap)}</td>
                      <td className="table-cell text-gray-700">{r.ten_nha_cung_cap || '—'}</td>
                      <td className="table-cell text-gray-700">{r.so_hop_dong_mua || '—'}</td>
                      <td className="table-cell text-slate-600 whitespace-nowrap">{r.ma_vat_tu || '—'}</td>
                      <td className="table-cell text-gray-700">{r.ten_vat_tu || '—'}</td>
                      <td className="table-cell text-gray-900">{r.ten_tren_hoa_don || '—'}</td>
                      <td className="table-cell text-right tabular-nums">
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className="table-cell text-right tabular-nums">{formatVND(r.don_gia)}</td>
                      <td className="table-cell text-right tabular-nums font-semibold">{formatVND(r.thanh_tien)}</td>
                      <td className="table-cell text-right tabular-nums">{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="px-4 py-3 border-t border-gray-100 text-sm text-gray-500">
            Tổng {rows.length} dòng
          </div>
        </div>
      )}
    </div>
  );
}
