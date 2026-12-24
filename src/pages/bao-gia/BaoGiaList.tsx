import { useState, useEffect, useCallback } from 'react';
import { baoGiaApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { useNavigate, Link } from 'react-router-dom';
import { formatDate, formatVND, sortTheoNgayMoiNhat } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import ListTableFooter from '../../components/ui/ListTableFooter';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import { Plus, Trash2, FileText } from 'lucide-react';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_ACTION_BTN,
  LIST_BODY_CLASS,
  LIST_DATE_CELL,
  LIST_DOC_NO_CELL,
  LIST_MONEY_CELL,
  LIST_PAGE_SHELL,
  LIST_TABLE_CLASS,
  LIST_WRAP_CELL,
} from '../../lib/listTable';
import type { BaoGia, KhachHang } from '../../types';

interface BaoGiaRow extends BaoGia {
  khach_hang?: KhachHang;
  tong_thanh_toan?: number;
}

export default function BaoGiaList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<BaoGiaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });

  const [filterKhachHang, setFilterKhachHang] = useState('');
  const [filterMauBaoGia, setFilterMauBaoGia] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<BaoGiaRow | null>(null);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const fetchBaoGia = useCallback(async () => {
    setLoading(true);
    try {
      const result = await baoGiaApi.list({
        search: search.trim() || undefined,
        khach_hang_id: filterKhachHang || undefined,
        mau_bao_gia: filterMauBaoGia || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        page: currentPage,
        limit: pageSize,
      });

      const mappedRows: BaoGiaRow[] = (result.data || []).map((r: any) => ({
        ...r,
        khach_hang: r.khach_hang ?? (r.ten_cong_ty ? { ten_cong_ty: r.ten_cong_ty } : undefined),
      }));
      setData(sortTheoNgayMoiNhat(mappedRows, (r) => r.ngay_bao_gia));
      setTotalCount(result.total || 0);
    } catch (err) {
      console.error('Loi tai danh sach bao gia:', err);
      addToast('error', 'Không thể tải danh sách báo giá');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, search, filterKhachHang, filterMauBaoGia, filterDateFrom, filterDateTo, addToast]);

  useEffect(() => {
    fetchBaoGia();
  }, [fetchBaoGia]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterKhachHang, filterMauBaoGia, filterDateFrom, filterDateTo]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await baoGiaApi.delete(deleteTarget.id);
      addToast('success', 'Xóa báo giá thành công');
      fetchBaoGia();
    } catch (err) {
      console.error('Loi xoa bao gia:', err);
      addToast('error', 'Không thể xóa báo giá');
    } finally {
      setDeleteTarget(null);
    }
  }

  function clearFilters() {
    setFilterKhachHang('');
    setFilterMauBaoGia('');
    setFilterDateFrom('');
    setFilterDateTo('');
  }

  const hasFilters = filterKhachHang || filterMauBaoGia || filterDateFrom || filterDateTo;

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="page-header shrink-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Báo giá</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách báo giá</p>
        </div>
        <div className="page-actions">
          <Link to="/bao-gia/tao-moi" className="btn-primary flex items-center justify-center gap-2 w-full sm:w-auto">
            <Plus className="w-4 h-4" />
            Thêm báo giá
          </Link>
        </div>
      </div>

      <div className="space-y-4 shrink-0">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo số báo giá, dự án..."
        />

        <div className="filter-grid">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
            <input
              type="date"
              value={filterDateFrom}
              onChange={(e) => setFilterDateFrom(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
            <input
              type="date"
              value={filterDateTo}
              onChange={(e) => setFilterDateTo(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Khách hàng</label>
            <KhachHangFilterField
              value={filterKhachHang}
              onChange={setFilterKhachHang}
              placeholder="Tìm khách hàng..."
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Mẫu báo giá</label>
            <select
              value={filterMauBaoGia}
              onChange={(e) => setFilterMauBaoGia(e.target.value)}
              className="select-field"
            >
              <option value="">Tất cả</option>
              <option value="Hapulico">Hapulico</option>
              <option value="Khac">Khác</option>
            </select>
          </div>
          {hasFilters && (
            <button
              onClick={clearFilters}
              className="btn-secondary text-sm w-full sm:w-auto"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {loading && data.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Chưa có báo giá"
          description="Bắt đầu tạo báo giá để quản lý"
          action={{ label: 'Thêm báo giá', onClick: () => navigate('/bao-gia/tao-moi') }}
        />
      ) : (
        <div className="card overflow-hidden flex-1 min-h-0 flex flex-col">
          <div className="mobile-list flex-1 min-h-0 overflow-auto p-3">
            {data.map((bg) => (
              <div
                key={bg.id}
                className="mobile-list-card"
                onClick={() => navigate(`/bao-gia/${bg.id}`)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{bg.so_bao_gia}</p>
                    <p className="text-sm text-gray-600 truncate mt-0.5">
                      {bg.khach_hang?.ten_cong_ty || '--'}
                    </p>
                    {bg.ten_du_an && (
                      <p className="text-xs text-gray-500 truncate mt-0.5">{bg.ten_du_an}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {bg.hop_dong_id ? (
                      <span className="badge-success">Đã chuyển</span>
                    ) : (
                      <span className="badge-warning">Chưa chuyển</span>
                    )}
                    {isAdmin() && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(bg);
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Xóa"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                  <span className="text-gray-500">{formatDate(bg.ngay_bao_gia)}</span>
                  <span className="font-semibold text-gray-900">
                    {formatVND(Number(bg.tong_thanh_toan) || 0)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div ref={tableWrapRef} className="desktop-only-table flex-1 min-h-0 overflow-hidden">
            <table className={LIST_TABLE_CLASS}>
              <thead>
                <tr>
                  <th className="table-header w-16">STT</th>
                  <th className="table-header">Số báo giá</th>
                  <th className="table-header">Ngày</th>
                  <th className="table-header">Khách hàng</th>
                  <th className="table-header">Dự án</th>
                  <th className="table-header">Phiên bản</th>
                  <th className="table-header">Mẫu</th>
                  <th className="table-header text-right">Tổng (gồm thuế)</th>
                  <th className="table-header">Trạng thái</th>
                  <th className="table-header w-20"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {data.map((bg) => (
                  <tr
                    key={bg.id}
                    data-list-row=""
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => navigate(`/bao-gia/${bg.id}`)}
                  >
                    <td className="table-cell text-gray-500 font-medium align-top">
                      {bg.stt ? String(bg.stt).padStart(2, '0') : '--'}
                    </td>
                    <td className={LIST_DOC_NO_CELL}>
                      <span className="text-gray-900">{bg.so_bao_gia}</span>
                    </td>
                    <td className={LIST_DATE_CELL}>{formatDate(bg.ngay_bao_gia)}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{bg.khach_hang?.ten_cong_ty || '--'}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{bg.ten_du_an || '--'}</td>
                    <td className="table-cell align-top">
                      <span className="badge-info">PB{bg.phien_ban}</span>
                    </td>
                    <td className={`${LIST_WRAP_CELL} text-gray-500`}>{bg.mau_bao_gia || '--'}</td>
                    <td className={`${LIST_MONEY_CELL} font-medium text-gray-900`}>
                      {formatVND(Number(bg.tong_thanh_toan) || 0)}
                    </td>
                    <td className="table-cell align-top">
                      {bg.hop_dong_id ? (
                        <span className="badge-success">Đã chuyển HĐ</span>
                      ) : (
                        <span className="badge-warning">Chưa chuyển</span>
                      )}
                    </td>
                    <td className="table-cell align-middle">
                      <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                        {isAdmin() && (
                          <button
                            onClick={() => setDeleteTarget(bg)}
                            className={`${LIST_ACTION_BTN} hover:text-red-600`}
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListTableFooter
            total={totalCount}
            unit="báo giá"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Xóa báo giá"
        description={`Bạn có chắc muốn xóa báo giá "${deleteTarget?.so_bao_gia}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
