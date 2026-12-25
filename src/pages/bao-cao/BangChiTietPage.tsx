import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { bangChiTietApi, type BangChiTietParams } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatNumber, formatDate, formatPercent } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import EmptyState from '../../components/ui/EmptyState';
import Pagination from '../../components/ui/Pagination';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import NhaCungCapFilterField from '../../components/shared/NhaCungCapFilterField';
import { Download, RefreshCw, Table2, BookOpen, BookMarked, FileInput } from 'lucide-react';

type TabKey = 'hop-dong-ban' | 'hop-dong-mua' | 'hoa-don-nhap';

const TABS: { key: TabKey; label: string; icon: typeof BookOpen }[] = [
  { key: 'hop-dong-ban', label: 'Hợp đồng bán', icon: BookOpen },
  { key: 'hop-dong-mua', label: 'Hợp đồng mua', icon: BookMarked },
  { key: 'hoa-don-nhap', label: 'Hóa đơn nhập', icon: FileInput },
];

const PAGE_SIZE_MAX = 80;

function stampNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function filterParams(opts: {
  tab: TabKey;
  search: string;
  dateFrom: string;
  dateTo: string;
  khachHangId: string;
  nhaCungCapId: string;
  soLuong: string;
  donGia: string;
  soHopDong: string;
}): BangChiTietParams {
  const params: BangChiTietParams = {
    search: opts.search.trim() || undefined,
    date_from: opts.dateFrom || undefined,
    date_to: opts.dateTo || undefined,
    so_luong: opts.soLuong.trim() || undefined,
    don_gia: opts.donGia.trim() || undefined,
    so_hop_dong: opts.soHopDong.trim() || undefined,
  };
  if (opts.tab === 'hop-dong-ban') params.khach_hang_id = opts.khachHangId || undefined;
  else params.nha_cung_cap_id = opts.nhaCungCapId || undefined;
  return params;
}

export default function BangChiTietPage() {
  const addToast = useToastStore((s) => s.addToast);
  const [tab, setTab] = useState<TabKey>('hop-dong-ban');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [khachHangId, setKhachHangId] = useState('');
  const [nhaCungCapId, setNhaCungCapId] = useState('');
  const [soLuong, setSoLuong] = useState('');
  const [donGia, setDonGia] = useState('');
  const [soHopDong, setSoHopDong] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_MAX);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const pageSizeRef = useRef(pageSize);
  const fittingRef = useRef(false);
  pageSizeRef.current = pageSize;

  const currentParams = useCallback(
    () =>
      filterParams({
        tab,
        search,
        dateFrom,
        dateTo,
        khachHangId,
        nhaCungCapId,
        soLuong,
        donGia,
        soHopDong,
      }),
    [tab, search, dateFrom, dateTo, khachHangId, nhaCungCapId, soLuong, donGia, soHopDong],
  );

  const fetchTab = useCallback(async () => {
    setLoading(true);
    try {
      const params = currentParams();
      let res: { data: any[]; total: number };
      if (tab === 'hop-dong-ban') res = await bangChiTietApi.hopDongBan(params);
      else if (tab === 'hop-dong-mua') res = await bangChiTietApi.hopDongMua(params);
      else res = await bangChiTietApi.hoaDonNhap(params);
      setRows(res.data || []);
      setPageSize(PAGE_SIZE_MAX);
    } catch (err) {
      console.error(err);
      addToast('error', 'Không thể tải bảng chi tiết');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, currentParams, addToast]);

  useEffect(() => {
    fetchTab();
  }, [fetchTab]);

  useEffect(() => {
    setPage(1);
  }, [tab, search, dateFrom, dateTo, khachHangId, nhaCungCapId, soLuong, donGia, soHopDong]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize) || 1);
  const safePage = Math.min(page, totalPages);
  const pageRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useLayoutEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap || loading || pageRows.length === 0) return;

    const applyPageSize = (next: number) => {
      const clamped = Math.max(1, Math.min(PAGE_SIZE_MAX, next));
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
      let maxH = 32;
      for (const tr of bodyRows) {
        const h = tr.getBoundingClientRect().height;
        maxH = Math.max(maxH, h);
        if (used + h > avail + 0.5) break;
        used += h;
        fit += 1;
      }

      const current = pageSizeRef.current;
      if (fit < bodyRows.length) {
        applyPageSize(Math.max(1, fit));
        return;
      }

      // Chỉ nới thêm khi đang hiện đủ pageSize dòng (không phải trang cuối thiếu dòng)
      if (bodyRows.length === current && current < PAGE_SIZE_MAX && rows.length > current) {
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
  }, [loading, pageRows, rows.length, tab]);

  const hasFilters = Boolean(
    search || dateFrom || dateTo || khachHangId || nhaCungCapId || soLuong || donGia || soHopDong,
  );

  function clearFilters() {
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setKhachHangId('');
    setNhaCungCapId('');
    setSoLuong('');
    setDonGia('');
    setSoHopDong('');
  }

  function changeTab(next: TabKey) {
    setTab(next);
    setKhachHangId('');
    setNhaCungCapId('');
    setPageSize(PAGE_SIZE_MAX);
  }

  async function handleExportAll() {
    setExporting(true);
    try {
      const shared = {
        search: search.trim() || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        so_luong: soLuong.trim() || undefined,
        don_gia: donGia.trim() || undefined,
        so_hop_dong: soHopDong.trim() || undefined,
      };
      const [ban, mua, hdn] = await Promise.all([
        bangChiTietApi.hopDongBan({ ...shared, khach_hang_id: khachHangId || undefined }),
        bangChiTietApi.hopDongMua({ ...shared, nha_cung_cap_id: nhaCungCapId || undefined }),
        bangChiTietApi.hoaDonNhap({ ...shared, nha_cung_cap_id: nhaCungCapId || undefined }),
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

  const tableClass =
    'w-full table-fixed list-table-mua bang-chi-tiet-table [&_.table-header]:px-1 [&_.table-header]:py-1.5 [&_.table-header]:normal-case [&_.table-header]:tracking-normal [&_.table-cell]:px-1 [&_.table-cell]:py-1.5 [&_td]:overflow-hidden';
  const wrapCell = 'table-cell !whitespace-normal break-words align-top';
  const nameCell = 'table-cell !whitespace-normal break-words align-top max-w-[450px]';
  const nameText = 'break-words';
  const nameCol = { width: 450, maxWidth: 450 };
  const docNoCell =
    'table-cell whitespace-nowrap align-top font-medium text-gray-900 leading-snug text-[12px] sm:text-[13px]';
  const dateCell = 'table-cell whitespace-nowrap align-top text-gray-500';
  const moneyCell = 'table-cell whitespace-nowrap align-top text-right tabular-nums text-[13px]';

  return (
    <div className="flex flex-col gap-3 min-h-0 min-w-0 w-full max-w-full h-[calc(100dvh-5.5rem)] lg:h-[calc(100dvh-7rem)] overflow-hidden">
      <div className="page-header shrink-0">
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

      <div className="shrink-0 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-nowrap lg:items-end lg:gap-1.5">
        <div className="min-w-0 sm:col-span-2 lg:min-w-[18.75rem] lg:flex-[2.2] [&>div]:max-w-none">
          <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm số chứng từ, tên SP, mã VT..." />
        </div>
        <div className="min-w-0 lg:w-[7.9rem] lg:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field px-1.5" />
        </div>
        <div className="min-w-0 lg:w-[7.9rem] lg:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field px-1.5" />
        </div>
        <div className="min-w-0 lg:min-w-[7.25rem] lg:flex-1">
          <label className="block text-xs font-medium text-gray-500 mb-1">
            {tab === 'hop-dong-ban' ? 'Khách hàng' : 'Nhà cung cấp'}
          </label>
          {tab === 'hop-dong-ban' ? (
            <KhachHangFilterField
              value={khachHangId}
              onChange={setKhachHangId}
              placeholder="Tìm KH..."
              className="w-full min-w-0"
              portal
            />
          ) : (
            <NhaCungCapFilterField
              value={nhaCungCapId}
              onChange={setNhaCungCapId}
              placeholder="Tìm NCC..."
              className="w-full min-w-0"
            />
          )}
        </div>
        <div className="min-w-0 lg:w-[5.4rem] lg:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Số lượng</label>
          <input
            type="text"
            inputMode="decimal"
            value={soLuong}
            onChange={(e) => setSoLuong(e.target.value)}
            placeholder="SL"
            className="input-field px-2"
          />
        </div>
        <div className="min-w-0 lg:w-[6.6rem] lg:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Đơn giá</label>
          <input
            type="text"
            inputMode="decimal"
            value={donGia}
            onChange={(e) => setDonGia(e.target.value)}
            placeholder="Đơn giá"
            className="input-field px-2"
          />
        </div>
        <div className="min-w-0 lg:w-[7.1rem] lg:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Số hợp đồng</label>
          <input
            type="text"
            value={soHopDong}
            onChange={(e) => setSoHopDong(e.target.value)}
            placeholder="Số HĐ"
            className="input-field px-2"
          />
        </div>
        {hasFilters && (
          <button
            type="button"
            className="btn-secondary text-sm w-full lg:w-auto lg:shrink-0 lg:px-2"
            onClick={clearFilters}
            title="Xóa bộ lọc"
          >
            Xóa
          </button>
        )}
      </div>

      <div className="border-b border-gray-200 shrink-0">
        <nav className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => changeTab(t.key)}
                className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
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
        <div className="flex-1 min-h-0 py-16 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex-1 min-h-0">
          <EmptyState icon={Table2} title="Không có dữ liệu" description="Thử đổi bộ lọc hoặc khoảng ngày" />
        </div>
      ) : (
        <div className="card overflow-x-hidden overflow-y-hidden flex-1 min-h-0 min-w-0 w-full max-w-full flex flex-col">
          <div ref={tableWrapRef} className="flex-1 min-h-0 min-w-0 w-full max-w-full overflow-x-hidden overflow-y-hidden">
            {tab === 'hop-dong-ban' && (
              <table className={`${tableClass} min-w-0`} style={{ minWidth: 0 }}>
                <colgroup>
                  <col style={{ width: 203 }} />
                  <col style={{ width: 89 }} />
                  <col />
                  <col style={{ width: 78 }} />
                  <col style={nameCol} />
                  <col style={nameCol} />
                  <col style={{ width: 68 }} />
                  <col style={{ width: 108 }} />
                  <col style={{ width: 118 }} />
                  <col style={{ width: 44 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="table-header whitespace-nowrap">Số HĐ</th>
                    <th className="table-header whitespace-nowrap">Ngày</th>
                    <th className="table-header">Khách hàng</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header max-w-[450px]">Tên CSDL</th>
                    <th className="table-header max-w-[450px]">Tên trên HĐ</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Giá HĐ</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {pageRows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className={docNoCell}>{r.so_hop_dong}</td>
                      <td className={dateCell}>{formatDate(r.ngay_hop_dong)}</td>
                      <td className={`${wrapCell} text-gray-700`}>{r.ten_cong_ty || '—'}</td>
                      <td className={`${wrapCell} text-slate-600`}>{r.ma_vat_tu || '—'}</td>
                      <td className={`${nameCell} text-gray-700`}><span className={nameText}>{r.ten_theo_vat_tu || '—'}</span></td>
                      <td className={`${nameCell} text-gray-900`}><span className={nameText}>{r.ten_san_pham || '—'}</span></td>
                      <td className={`${moneyCell}`}>
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className={moneyCell}>{formatVND(r.gia_hop_dong)}</td>
                      <td className={`${moneyCell} font-semibold`}>{formatVND(r.thanh_tien)}</td>
                      <td className={moneyCell}>{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'hop-dong-mua' && (
              <table className={`${tableClass} min-w-0`} style={{ minWidth: 0 }}>
                <colgroup>
                  <col style={{ width: 188 }} />
                  <col style={{ width: 88 }} />
                  <col />
                  <col style={{ width: 65 }} />
                  <col style={nameCol} />
                  <col style={nameCol} />
                  <col style={{ width: 81 }} />
                  <col style={{ width: 107 }} />
                  <col style={{ width: 119 }} />
                  <col style={{ width: 44 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="table-header whitespace-nowrap">Số HĐ mua</th>
                    <th className="table-header whitespace-nowrap">Ngày ký</th>
                    <th className="table-header">NCC</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header max-w-[450px]">Tên SP</th>
                    <th className="table-header max-w-[450px]">Tên trên HĐN</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Đơn giá</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {pageRows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className={docNoCell}>{r.so_hop_dong}</td>
                      <td className={dateCell}>{formatDate(r.ngay_ky)}</td>
                      <td className={`${wrapCell} text-gray-700`}>{r.ten_nha_cung_cap || '—'}</td>
                      <td className={`${wrapCell} text-slate-600`}>{r.ma_vat_tu || '—'}</td>
                      <td className={`${nameCell} text-gray-900`}><span className={nameText}>{r.ten_san_pham || '—'}</span></td>
                      <td className={`${nameCell} text-gray-700`}><span className={nameText}>{r.ten_tren_hoa_don || '—'}</span></td>
                      <td className={moneyCell}>
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className={moneyCell}>{formatVND(r.don_gia)}</td>
                      <td className={`${moneyCell} font-semibold`}>{formatVND(r.thanh_tien)}</td>
                      <td className={moneyCell}>{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === 'hoa-don-nhap' && (
              <table className={`${tableClass} min-w-0`} style={{ minWidth: 0 }}>
                <colgroup>
                  <col style={{ width: 76 }} />
                  <col style={{ width: 88 }} />
                  <col />
                  <col style={{ width: 185 }} />
                  <col style={{ width: 63 }} />
                  <col style={nameCol} />
                  <col style={nameCol} />
                  <col style={{ width: 81 }} />
                  <col style={{ width: 95 }} />
                  <col style={{ width: 119 }} />
                  <col style={{ width: 40 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="table-header whitespace-nowrap">Số HĐN</th>
                    <th className="table-header whitespace-nowrap">Ngày nhập</th>
                    <th className="table-header">NCC</th>
                    <th className="table-header whitespace-nowrap">HĐ mua</th>
                    <th className="table-header">Mã VT</th>
                    <th className="table-header max-w-[450px]">Tên VT</th>
                    <th className="table-header max-w-[450px]">Tên trên HĐN</th>
                    <th className="table-header text-right">SL</th>
                    <th className="table-header text-right">Đơn giá</th>
                    <th className="table-header text-right">Thành tiền</th>
                    <th className="table-header text-right">Thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {pageRows.map((r) => (
                    <tr key={r.chi_tiet_id} className="hover:bg-gray-50">
                      <td className={docNoCell}>{r.so_hoa_don}</td>
                      <td className={dateCell}>{formatDate(r.ngay_nhap)}</td>
                      <td className={`${wrapCell} text-gray-700`}>{r.ten_nha_cung_cap || '—'}</td>
                      <td className={`${docNoCell} text-gray-700`}>{r.so_hop_dong_mua || '—'}</td>
                      <td className={`${wrapCell} text-slate-600`}>{r.ma_vat_tu || '—'}</td>
                      <td className={`${nameCell} text-gray-700`}><span className={nameText}>{r.ten_vat_tu || '—'}</span></td>
                      <td className={`${nameCell} text-gray-900`}><span className={nameText}>{r.ten_tren_hoa_don || '—'}</span></td>
                      <td className={moneyCell}>
                        {formatNumber(r.so_luong)} {r.don_vi || ''}
                      </td>
                      <td className={moneyCell}>{formatVND(r.don_gia)}</td>
                      <td className={`${moneyCell} font-semibold`}>{formatVND(r.thanh_tien)}</td>
                      <td className={moneyCell}>{formatPercent(r.thue_suat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="px-3 py-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-sm text-gray-500">
              Tổng {rows.length} dòng
              {totalPages > 1 ? ` · Trang ${safePage}/${totalPages}` : ''}
              {` · ${pageSize} dòng/trang`}
            </div>
            <Pagination currentPage={safePage} totalPages={totalPages} onPageChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
