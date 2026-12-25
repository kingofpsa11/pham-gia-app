import { useState, useEffect, useCallback, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { hopDongApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { useNavigate } from 'react-router-dom';
import {
  formatVND,
  formatDate,
  trangThaiHopDongLabel,
  trangThaiHopDongColor,
} from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import ListTableFooter from '../../components/ui/ListTableFooter';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import { Plus, Trash2, FileText, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_ACTION_BTN,
  LIST_BODY_CLASS,
  LIST_DATE_CELL,
  LIST_DOC_NO_CELL_LINE,
  LIST_MONEY_CELL,
  LIST_COL_ACTION,
  LIST_COL_DATE,
  LIST_COL_DELIVERY,
  LIST_COL_DOC,
  LIST_COL_MONEY,
  LIST_COL_NAME,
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
import type { HopDong, KhachHang } from '../../types';
const LIST_STATE_KEY = 'hop-dong-list-state';

interface HopDongRow extends HopDong {
  khach_hang?: KhachHang;
  tong_gia_tri?: number;
  da_thanh_toan?: number;
  tinh_trang_giao_hang?: string;
}

interface HopDongListState {
  search: string;
  currentPage: number;
  filterKhachHang: string;
  filterTrangThai: string;
  filterDateFrom: string;
  filterDateTo: string;
  scrollY: number;
}

function readListState(): Partial<HopDongListState> {
  try {
    const raw = sessionStorage.getItem(LIST_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Partial<HopDongListState>;
  } catch {
    return {};
  }
}

function writeListState(state: HopDongListState) {
  try {
    sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota / private mode
  }
}

interface RowMenuState {
  id: number | string;
  x: number;
  y: number;
}

const ROW_MENU_WIDTH = 168;
const ROW_MENU_HEIGHT = 44;

function clampMenuPosition(x: number, y: number) {
  const pad = 8;
  const maxX = Math.max(pad, window.innerWidth - ROW_MENU_WIDTH - pad);
  const maxY = Math.max(pad, window.innerHeight - ROW_MENU_HEIGHT - pad);
  return {
    x: Math.min(Math.max(pad, x), maxX),
    y: Math.min(Math.max(pad, y), maxY),
  };
}

function hopDongDetailPath(id: number | string) {
  return `/hop-dong/${id}`;
}

export default function HopDongList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const saved = useRef(readListState()).current;
  const skipPageReset = useRef(true);
  const pendingScrollY = useRef(Number(saved.scrollY) > 0 ? Number(saved.scrollY) : 0);

  const [data, setData] = useState<HopDongRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(String(saved.search ?? ''));
  const [currentPage, setCurrentPage] = useState(
    Number(saved.currentPage) > 0 ? Number(saved.currentPage) : 1,
  );
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });

  const [filterKhachHang, setFilterKhachHang] = useState(String(saved.filterKhachHang ?? ''));
  const [filterTrangThai, setFilterTrangThai] = useState(String(saved.filterTrangThai ?? ''));
  const [filterDateFrom, setFilterDateFrom] = useState(String(saved.filterDateFrom ?? ''));
  const [filterDateTo, setFilterDateTo] = useState(String(saved.filterDateTo ?? ''));
  /** Mặc định: ngày mới → cũ */
  const [sortBy, setSortBy] = useState('ngay_hop_dong');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [deleteTarget, setDeleteTarget] = useState<HopDongRow | null>(null);
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const persist = useCallback(
    (scrollY?: number) => {
      writeListState({
        search,
        currentPage,
        filterKhachHang,
        filterTrangThai,
        filterDateFrom,
        filterDateTo,
        scrollY: typeof scrollY === 'number' ? scrollY : window.scrollY || 0,
      });
    },
    [search, currentPage, filterKhachHang, filterTrangThai, filterDateFrom, filterDateTo],
  );

  const openDetail = useCallback(
    (id: number | string) => {
      persist(window.scrollY || 0);
      navigate(hopDongDetailPath(id));
    },
    [navigate, persist],
  );

  const openDetailInNewTab = useCallback((id: number | string) => {
    const url = `${window.location.origin}${hopDongDetailPath(id)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const handleRowMouseDown = useCallback((e: ReactMouseEvent) => {
    if (e.button === 1) e.preventDefault();
  }, []);

  const handleRowAuxClick = useCallback(
    (e: ReactMouseEvent, id: number | string) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      openDetailInNewTab(id);
    },
    [openDetailInNewTab],
  );

  const handleRowContextMenu = useCallback((e: ReactMouseEvent, id: number | string) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = clampMenuPosition(e.clientX, e.clientY);
    setRowMenu({ id, ...pos });
  }, []);

  const fetchHopDong = useCallback(async () => {
    setLoading(true);
    try {
      const res = await hopDongApi.list({
        search: search.trim() || undefined,
        khach_hang_id: filterKhachHang || undefined,
        trang_thai: filterTrangThai || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        page: currentPage,
        limit: pageSize,
      });

      const hopDongRows: HopDongRow[] = (res.data || []).map((r: any) => ({
        ...r,
        khach_hang: r.khach_hang ?? (r.ten_cong_ty ? { ten_cong_ty: r.ten_cong_ty } : undefined),
        tong_gia_tri: r.tong_gia_tri,
        da_thanh_toan: r.da_thanh_toan,
        tinh_trang_giao_hang: r.tinh_trang_giao_hang || '',
      }));

      setData(hopDongRows);
      setTotalCount(res.total || 0);
    } catch (err) {
      console.error('Loi tai danh sach hop dong:', err);
      addToast('error', 'Không thể tải danh sách hợp đồng');
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    pageSize,
    search,
    filterKhachHang,
    filterTrangThai,
    filterDateFrom,
    filterDateTo,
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
      setSortDir(
        column === 'ngay_hop_dong' || column === 'tong_gia_tri' || column === 'da_thanh_toan'
          ? 'desc'
          : 'asc',
      );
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

  useEffect(() => {
    fetchHopDong();
  }, [fetchHopDong]);

  useEffect(() => {
    persist();
  }, [persist]);

  useEffect(() => {
    if (skipPageReset.current) {
      skipPageReset.current = false;
      return;
    }
    setCurrentPage(1);
  }, [search, filterKhachHang, filterTrangThai, filterDateFrom, filterDateTo]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (loading) return;
    const y = pendingScrollY.current;
    if (!(y > 0)) return;
    pendingScrollY.current = 0;
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
    });
  }, [loading, data]);

  useEffect(() => {
    if (!rowMenu) return;

    function closeMenu() {
      setRowMenu(null);
    }

    function onPointerDown(e: MouseEvent) {
      if (rowMenuRef.current?.contains(e.target as Node)) return;
      closeMenu();
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') closeMenu();
    }

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [rowMenu]);

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await hopDongApi.delete(deleteTarget.id);
      addToast('success', 'Xóa hợp đồng thành công');
      fetchHopDong();
    } catch (err) {
      console.error('Loi xoa hop dong:', err);
      addToast('error', 'Không thể xóa hợp đồng');
    } finally {
      setDeleteTarget(null);
    }
  }

  function clearFilters() {
    setFilterKhachHang('');
    setFilterTrangThai('');
    setFilterDateFrom('');
    setFilterDateTo('');
  }

  const hasFilters = filterKhachHang || filterTrangThai || filterDateFrom || filterDateTo;

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="page-header shrink-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Hợp đồng bán</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách hợp đồng bán</p>
        </div>
        <div className="page-actions">
          <button
            className="btn-primary flex items-center justify-center gap-2 w-full sm:w-auto"
            onClick={() => navigate('/hop-dong/tao-moi')}
          >
            <Plus className="w-4 h-4" />
            Thêm hợp đồng
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:flex-nowrap md:items-end shrink-0">
        <div className="min-w-0 md:flex-[1.4] [&>div]:max-w-none">
          <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo số hợp đồng, dự án..."
          />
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
          <label className="block text-xs font-medium text-gray-500 mb-1">Khách hàng</label>
          <KhachHangFilterField
            value={filterKhachHang}
            onChange={setFilterKhachHang}
            className="min-w-0 w-full"
          />
        </div>
        <div className="min-w-0 md:w-[10.5rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Trạng thái</label>
          <select
            value={filterTrangThai}
            onChange={(e) => setFilterTrangThai(e.target.value)}
            className="select-field"
          >
            <option value="">Tất cả</option>
            <option value="Hieu luc">Hiệu lực</option>
            <option value="Hoan thanh">Hoàn thành</option>
            <option value="Thanh ly">Thanh lý</option>
            <option value="Huy">Hủy</option>
          </select>
        </div>
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="btn-secondary text-sm w-full md:w-auto md:shrink-0"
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
          icon={FileText}
          title="Chưa có hợp đồng"
          description="Bắt đầu tạo hợp đồng để quản lý"
          action={{ label: 'Thêm hợp đồng', onClick: () => navigate('/hop-dong/tao-moi') }}
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div className="mobile-list flex-1 min-h-0 overflow-auto p-3">
            {data.map((hd) => (
              <div
                key={hd.id}
                className="mobile-list-card"
                data-hop-dong-id={hd.id}
                onClick={() => openDetail(hd.id)}
                onMouseDown={handleRowMouseDown}
                onAuxClick={(e) => handleRowAuxClick(e, hd.id)}
                onContextMenu={(e) => handleRowContextMenu(e, hd.id)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{hd.so_hop_dong}</p>
                    <p className="text-sm text-gray-600 truncate mt-0.5">
                      {hd.khach_hang?.ten_cong_ty || '--'}
                    </p>
                    {hd.ten_du_an && (
                      <p className="text-xs text-gray-500 truncate mt-0.5">{hd.ten_du_an}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={trangThaiHopDongColor(hd.trang_thai)}>
                      {trangThaiHopDongLabel(hd.trang_thai)}
                    </span>
                    {isAdmin() && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(hd);
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onAuxClick={(e) => e.stopPropagation()}
                        onContextMenu={(e) => e.stopPropagation()}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Xóa"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                  <span className="text-gray-500">{formatDate(hd.ngay_hop_dong)}</span>
                  <span className="font-semibold text-gray-900">{formatVND(hd.tong_gia_tri)}</span>
                </div>
                {hd.tinh_trang_giao_hang ? (
                  <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                    <span className="text-gray-500">Giao hàng</span>
                    <span className={hd.tinh_trang_giao_hang === 'Giao hết' ? 'badge-success' : 'badge-warning'}>
                      {hd.tinh_trang_giao_hang}
                    </span>
                  </div>
                ) : null}
                <div className="mt-1 flex items-center justify-between gap-2 text-sm">
                  <span className="text-gray-500">Đã thanh toán</span>
                  <span className="font-medium text-gray-900">{formatVND(hd.da_thanh_toan)}</span>
                </div>
              </div>
            ))}
          </div>

          <div ref={tableWrapRef} className={`desktop-only-table ${LIST_TABLE_WRAP}`}>
            <table
              className={`${LIST_TABLE_CLASS} hop-dong-ban-list-table`}
              style={listTableMinStyle(LIST_TABLE_MIN.hopDongBan)}
            >
              <colgroup>
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_DATE} />
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_PROJECT} />
                <col className={LIST_COL_STATUS} />
                <col className={LIST_COL_DELIVERY} />
                <col className={LIST_COL_MONEY} />
                <col className={LIST_COL_MONEY} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader column="so_hop_dong" label="Số HĐ" />
                  <SortHeader column="ngay_hop_dong" label="Ngày" />
                  <SortHeader column="ten_cong_ty" label="Khách hàng" />
                  <SortHeader column="ten_du_an" label="Dự án" />
                  <SortHeader column="trang_thai" label="Trạng thái" />
                  <SortHeader column="tinh_trang_giao_hang" label="Tình trạng giao hàng" />
                  <SortHeader column="da_thanh_toan" label="Đã thanh toán" align="right" />
                  <SortHeader column="tong_gia_tri" label="Tổng giá trị" align="right" />
                  <th className="table-header w-20"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {data.map((hd) => (
                  <tr
                    key={hd.id}
                    data-list-row=""
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    data-hop-dong-id={hd.id}
                    onClick={() => openDetail(hd.id)}
                    onMouseDown={handleRowMouseDown}
                    onAuxClick={(e) => handleRowAuxClick(e, hd.id)}
                    onContextMenu={(e) => handleRowContextMenu(e, hd.id)}
                  >
                    <td className={LIST_DOC_NO_CELL_LINE}>
                      <span className="text-gray-900">{hd.so_hop_dong}</span>
                    </td>
                    <td className={LIST_DATE_CELL}>{formatDate(hd.ngay_hop_dong)}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{hd.khach_hang?.ten_cong_ty || '--'}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{hd.ten_du_an || '--'}</td>
                    <td className="table-cell align-top">
                      <span className={trangThaiHopDongColor(hd.trang_thai)}>
                        {trangThaiHopDongLabel(hd.trang_thai)}
                      </span>
                    </td>
                    <td className="table-cell align-top">
                      {hd.tinh_trang_giao_hang ? (
                        <span className={hd.tinh_trang_giao_hang === 'Giao hết' ? 'badge-success' : 'badge-warning'}>
                          {hd.tinh_trang_giao_hang}
                        </span>
                      ) : null}
                    </td>
                    <td className={LIST_MONEY_CELL}>{formatVND(hd.da_thanh_toan)}</td>
                    <td className={`${LIST_MONEY_CELL} font-semibold text-gray-900`}>
                      {formatVND(hd.tong_gia_tri)}
                    </td>
                    <td className="table-cell align-middle">
                      <div
                        className="flex items-center justify-end gap-0.5"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onAuxClick={(e) => e.stopPropagation()}
                        onContextMenu={(e) => e.stopPropagation()}
                      >
                        {isAdmin() && (
                          <button
                            onClick={() => setDeleteTarget(hd)}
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
            unit="hợp đồng"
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
        title="Xóa hợp đồng"
        description={`Bạn có chắc muốn xóa hợp đồng "${deleteTarget?.so_hop_dong}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />

      {rowMenu &&
        createPortal(
          <div
            ref={rowMenuRef}
            role="menu"
            aria-label="Mở hợp đồng"
            className="fixed z-[80] min-w-[10.5rem] rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
            style={{ left: rowMenu.x, top: rowMenu.y }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button
              type="button"
              role="menuitem"
              className="w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
              onClick={() => {
                openDetailInNewTab(rowMenu.id);
                setRowMenu(null);
              }}
            >
              Mở trang mới
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
