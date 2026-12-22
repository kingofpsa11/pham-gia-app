import { useState, useEffect, useCallback } from 'react';
import { phieuGiaoHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useNavigate } from 'react-router-dom';
import { formatVND, formatDate } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import HopDongFilterField from '../../components/shared/HopDongFilterField';
import Pagination from '../../components/ui/Pagination';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import PhieuGiaoHangForm from './PhieuGiaoHangForm';
import HopDongViewModal from '../hop-dong/HopDongViewModal';
import { Plus, Trash2, Truck } from 'lucide-react';
import type { PhieuGiaoHang, KhachHang, HopDong } from '../../types';

const PAGE_SIZE = 10;

interface PhieuGiaoHangRow extends PhieuGiaoHang {
  khach_hang?: KhachHang;
  hop_dong?: HopDong;
  ten_du_an?: string;
}

function tenDuAnCuaPhieu(pgh: PhieuGiaoHangRow): string {
  return String(pgh.hop_dong?.ten_du_an || pgh.ten_du_an || '').trim();
}

export default function PhieuGiaoHangList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);

  const [data, setData] = useState<PhieuGiaoHangRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [filterKhachHang, setFilterKhachHang] = useState('');
  const [filterHopDong, setFilterHopDong] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PhieuGiaoHangRow | null>(null);
  const [viewHdOpen, setViewHdOpen] = useState(false);
  const [viewHdId, setViewHdId] = useState<number | null>(null);

  function openHopDongModal(hopDongId: number | undefined) {
    const id = Number(hopDongId);
    if (!id) return;
    setViewHdId(id);
    setViewHdOpen(true);
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  const fetchPhieuGiaoHang = useCallback(async () => {
    setLoading(true);
    try {
      const res = await phieuGiaoHangApi.list({
        search: search.trim() || undefined,
        khach_hang_id: filterKhachHang || undefined,
        hop_dong_id: filterHopDong || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        page: currentPage,
        limit: PAGE_SIZE,
      });
      setData(
        (res.data || []).map((r: any) => ({
          ...r,
          khach_hang: r.khach_hang ?? (r.ten_cong_ty ? { ten_cong_ty: r.ten_cong_ty } : undefined),
          hop_dong: r.hop_dong ?? (r.so_hop_dong
            ? { id: r.hop_dong_id, so_hop_dong: r.so_hop_dong, ten_du_an: r.ten_du_an }
            : undefined),
          ten_du_an: r.ten_du_an ?? r.hop_dong?.ten_du_an,
        }))
      );
      setTotalCount(res.total || 0);
    } catch {
      addToast('error', 'Không thể tải danh sách phiếu giao hàng');
    } finally {
      setLoading(false);
    }
  }, [currentPage, search, filterKhachHang, filterHopDong, filterDateFrom, filterDateTo, addToast]);

  useEffect(() => { fetchPhieuGiaoHang(); }, [fetchPhieuGiaoHang]);
  useEffect(() => { setCurrentPage(1); }, [search, filterKhachHang, filterHopDong, filterDateFrom, filterDateTo]);

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await phieuGiaoHangApi.delete(deleteTarget.id);
      addToast('success', 'Xóa phiếu giao hàng thành công');
      fetchPhieuGiaoHang();
    } catch {
      addToast('error', 'Không thể xóa phiếu giao hàng');
    } finally {
      setDeleteTarget(null);
    }
  }

  if (showForm) {
    return (
      <PhieuGiaoHangForm
        mode="create"
        onCancel={() => setShowForm(false)}
        onSuccess={(id) => {
          setShowForm(false);
          navigate(`/phieu-giao-hang/${id}`);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Phiếu giao hàng</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách phiếu giao hàng</p>
        </div>
        <div className="page-actions">
          <button
            className="btn-primary flex items-center justify-center gap-2 w-full sm:w-auto"
            onClick={() => setShowForm(true)}
          >
            <Plus className="w-4 h-4" /> Thêm phiếu giao hàng
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:flex-nowrap md:items-end">
        <div className="min-w-0 md:flex-[1.3]">
          <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm theo số phiếu, nội dung..." />
        </div>
        <div className="min-w-0 md:flex-1">
          <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
          <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="input-field" />
        </div>
        <div className="min-w-0 md:flex-1">
          <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
          <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="input-field" />
        </div>
        <div className="min-w-0 md:flex-[1.3]">
          <label className="block text-xs font-medium text-gray-500 mb-1">Khách hàng</label>
          <KhachHangFilterField
            value={filterKhachHang}
            onChange={(id) => {
              setFilterKhachHang(id);
              setFilterHopDong('');
            }}
            placeholder="Tìm khách hàng..."
            className="min-w-0 w-full"
          />
        </div>
        <div className="min-w-0 md:flex-[1.3]">
          <label className="block text-xs font-medium text-gray-500 mb-1">Hợp đồng</label>
          <HopDongFilterField
            value={filterHopDong}
            onChange={setFilterHopDong}
            khachHangId={filterKhachHang}
            placeholder="Tìm số hợp đồng, dự án..."
            className="min-w-0 w-full"
          />
        </div>
        {(filterKhachHang || filterHopDong || filterDateFrom || filterDateTo) && (
          <button
            onClick={() => {
              setFilterKhachHang('');
              setFilterHopDong('');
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
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
              <p className="text-sm text-gray-500">Đang tải...</p>
            </div>
          ) : (
            <>
              <div className="mobile-list">
                {data.map((pgh) => (
                  <div
                    key={pgh.id}
                    className="mobile-list-card"
                    onClick={() => navigate(`/phieu-giao-hang/${pgh.id}`)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 truncate">{pgh.so_phieu}</p>
                        <p className="text-sm text-gray-600 truncate mt-0.5">
                          {pgh.khach_hang?.ten_cong_ty || '--'}
                        </p>
                        {pgh.hop_dong && (
                          <button
                            type="button"
                            className="text-xs text-primary-600 mt-0.5 truncate text-left hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              openHopDongModal(pgh.hop_dong_id || pgh.hop_dong?.id);
                            }}
                          >
                            HĐ: {pgh.hop_dong.so_hop_dong}
                          </button>
                        )}
                        {tenDuAnCuaPhieu(pgh) ? (
                          <p className="text-xs text-gray-500 truncate mt-0.5">{tenDuAnCuaPhieu(pgh)}</p>
                        ) : null}
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(pgh);
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                        title="Xóa"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                      <span className="text-gray-500">{formatDate(pgh.ngay_giao)}</span>
                      <span className="font-semibold text-gray-900">{formatVND(pgh.gia_tri_ghi_no)}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="desktop-only-table">
                <div className="table-scroll">
                  <table className="w-full list-table-mua">
                    <thead>
                      <tr>
                        <th className="table-header">Số phiếu</th>
                        <th className="table-header">Ngày giao</th>
                        <th className="table-header">Khách hàng</th>
                        <th className="table-header">Hợp đồng</th>
                        <th className="table-header">Tên dự án</th>
                        <th className="table-header text-right">Giá trị ghi nợ</th>
                        <th className="table-header">Nội dung</th>
                        <th className="table-header w-20"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {data.map((pgh) => (
                        <tr
                          key={pgh.id}
                          className="hover:bg-gray-50 transition-colors cursor-pointer"
                          onClick={() => navigate(`/phieu-giao-hang/${pgh.id}`)}
                        >
                          <td className="table-cell">
                            <span className="font-medium text-gray-900">{pgh.so_phieu}</span>
                          </td>
                          <td className="table-cell text-gray-500">{formatDate(pgh.ngay_giao)}</td>
                          <td className="table-cell text-gray-700">{pgh.khach_hang?.ten_cong_ty || '--'}</td>
                          <td className="table-cell text-gray-700">
                            {pgh.hop_dong ? (
                              <button
                                type="button"
                                className="text-primary-600 hover:text-primary-700 font-medium hover:underline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openHopDongModal(pgh.hop_dong_id || pgh.hop_dong?.id);
                                }}
                              >
                                {pgh.hop_dong.so_hop_dong}
                              </button>
                            ) : (
                              '--'
                            )}
                          </td>
                          <td className="table-cell text-gray-700 max-w-[14rem] truncate" title={tenDuAnCuaPhieu(pgh) || undefined}>
                            {tenDuAnCuaPhieu(pgh)}
                          </td>
                          <td className="table-cell text-right font-semibold text-gray-900">
                            {formatVND(pgh.gia_tri_ghi_no)}
                          </td>
                          <td className="table-cell text-gray-700 max-w-xs truncate">{pgh.noi_dung || '--'}</td>
                          <td className="table-cell">
                            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => setDeleteTarget(pgh)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                title="Xóa"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
          {totalPages > 1 && (
            <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
          )}
        </div>
      ) : (
        <EmptyState icon={Truck} title="Chưa có phiếu giao hàng" description="Bắt đầu tạo phiếu giao hàng để quản lý"
          action={{ label: 'Thêm phiếu giao hàng', onClick: () => setShowForm(true) }} />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Xóa phiếu giao hàng"
        description={`Bạn có chắc muốn xóa phiếu giao hàng "${deleteTarget?.so_phieu}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />

      <HopDongViewModal
        open={viewHdOpen}
        hopDongId={viewHdId}
        onOpenChange={(open) => {
          setViewHdOpen(open);
          if (!open) setViewHdId(null);
        }}
      />
    </div>
  );
}
