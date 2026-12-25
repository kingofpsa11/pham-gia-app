import { useState, useEffect, useCallback } from 'react';
import { vatTuApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import ListTableFooter from '../../components/ui/ListTableFooter';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import VatTuFilterField from '../../components/shared/VatTuFilterField';
import {
  Package,
  Plus,
  Pencil,
  Trash2,
  Merge,
  X,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { formatNumber } from '../../lib/utils';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_ACTION_BTN,
  LIST_BODY_CLASS,
  LIST_DOC_NO_CELL,
  LIST_MONEY_CELL,
  LIST_COL_ACTION,
  LIST_COL_NAME,
  LIST_COL_VT_CODE,
  LIST_COL_VT_STOCK,
  LIST_COL_VT_UNIT,
  LIST_PAGE_SHELL,
  LIST_TABLE_CARD,
  LIST_TABLE_CLASS,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  LIST_WRAP_CELL,
  listTableMinStyle,
} from '../../lib/listTable';
import type { VatTu } from '../../types';

interface FormValues {
  ma_vat_tu: string;
  ten_vat_tu: string;
  don_vi_tinh: string;
  ton_kho: number;
}

const emptyForm: FormValues = {
  ma_vat_tu: '',
  ten_vat_tu: '',
  don_vi_tinh: '',
  ton_kho: 0,
};

function tenVatTuDisplay(vt: VatTu) {
  return vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '—';
}

export default function VatTuList() {
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<VatTu[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });
  const [sortBy, setSortBy] = useState('ten_vat_tu');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<VatTu | null>(null);

  const [summary, setSummary] = useState({
    tongSoVatTu: 0,
    soVatTuConTonKho: 0,
    soVatTuHetHang: 0,
  });

  const [mergeOpen, setMergeOpen] = useState(false);
  const [allVatTu, setAllVatTu] = useState<VatTu[]>([]);
  const [mergeItems, setMergeItems] = useState<VatTu[]>([]);
  const [mergePickId, setMergePickId] = useState('');
  const [keepId, setKeepId] = useState<number | null>(null);
  const [mergeMa, setMergeMa] = useState('');
  const [mergeTen, setMergeTen] = useState('');
  const [mergeDvt, setMergeDvt] = useState('');
  const [merging, setMerging] = useState(false);
  const [syncingHdBan, setSyncingHdBan] = useState(false);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const fetchVatTu = useCallback(async () => {
    setLoading(true);
    try {
      const { data: rows, total } = await vatTuApi.list({
        search: search.trim() || undefined,
        page: currentPage,
        limit: pageSize,
        sort_by: sortBy,
        sort_dir: sortDir,
      });

      setData((rows as VatTu[]) || []);
      setTotalCount(total || 0);
    } catch (err) {
      console.error('Lỗi tải danh sách vật tư:', err);
      addToast('error', 'Không thể tải danh sách vật tư');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, search, sortBy, sortDir, addToast]);

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'ton_kho' ? 'desc' : 'asc');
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
      <th className={`table-header ${align === 'right' ? 'text-right' : ''}`}>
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

  const fetchSummary = useCallback(async () => {
    try {
      const { data: all } = await vatTuApi.list({ limit: 99999 });

      const tongSo = all.length;
      const soConTon = all.filter((v) => (v.ton_kho || 0) > 0).length;
      const soHetHang = all.filter((v) => (v.ton_kho || 0) === 0).length;

      setSummary({
        tongSoVatTu: tongSo,
        soVatTuConTonKho: soConTon,
        soVatTuHetHang: soHetHang,
      });
      setAllVatTu((all as VatTu[]) || []);
    } catch (err) {
      console.error('Lỗi tải thống kê vật tư:', err);
    }
  }, []);

  useEffect(() => {
    fetchVatTu();
  }, [fetchVatTu]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, sortBy, sortDir]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  async function openAddModal() {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
    try {
      const res = await vatTuApi.maTiepTheo();
      const ma = res.data?.ma_vat_tu || '';
      if (ma) setForm((f) => ({ ...f, ma_vat_tu: f.ma_vat_tu || ma }));
    } catch {
      /* cho nhập tay nếu API lỗi */
    }
  }

  function openEditModal(vt: VatTu) {
    setEditingId(vt.id);
    setForm({
      ma_vat_tu: vt.ma_vat_tu || '',
      ten_vat_tu: vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '',
      don_vi_tinh: vt.don_vi_tinh || '',
      ton_kho: vt.ton_kho ?? 0,
    });
    setModalOpen(true);
  }

  async function openMergeModal() {
    try {
      const { data: all } = await vatTuApi.list({ limit: 99999 });
      setAllVatTu((all as VatTu[]) || []);
    } catch {
      /* dùng list sẵn có */
    }
    setMergeItems([]);
    setMergePickId('');
    setKeepId(null);
    setMergeMa('');
    setMergeTen('');
    setMergeDvt('');
    setMergeOpen(true);
  }

  function fillMergeTarget(vt: VatTu) {
    setKeepId(vt.id);
    setMergeMa(vt.ma_vat_tu || '');
    setMergeTen(vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '');
    setMergeDvt(vt.don_vi_tinh || '');
  }

  function addMergeItem(vt: VatTu) {
    if (mergeItems.some((x) => x.id === vt.id)) return;
    const next = [...mergeItems, vt];
    setMergeItems(next);
    if (!keepId) fillMergeTarget(vt);
  }

  function removeMergeItem(id: number) {
    const next = mergeItems.filter((x) => x.id !== id);
    setMergeItems(next);
    if (keepId === id) {
      const first = next[0];
      if (first) fillMergeTarget(first);
      else {
        setKeepId(null);
        setMergeMa('');
        setMergeTen('');
        setMergeDvt('');
      }
    }
  }

  function selectKeep(vt: VatTu) {
    fillMergeTarget(vt);
  }

  async function handleMerge() {
    if (mergeItems.length < 2) {
      addToast('warning', 'Chọn ít nhất 2 mã vật tư để gộp');
      return;
    }
    if (!keepId) {
      addToast('warning', 'Chọn mã đích giữ lại');
      return;
    }
    if (!mergeMa.trim()) {
      addToast('warning', 'Nhập mã vật tư đích');
      return;
    }
    if (!mergeTen.trim()) {
      addToast('warning', 'Nhập tên vật tư đích');
      return;
    }

    setMerging(true);
    try {
      const res = await vatTuApi.gopMa({
        source_ids: mergeItems.map((v) => v.id),
        keep_id: keepId,
        ma_vat_tu: mergeMa.trim(),
        ten_vat_tu: mergeTen.trim(),
        ten_theo_hop_dong_mua: mergeTen.trim(),
        don_vi_tinh: mergeDvt.trim(),
      });
      addToast(
        'success',
        `Đã gộp ${res.merged_count + 1} mã → «${res.data?.ma_vat_tu || mergeMa}» (tồn ${formatNumber(res.data?.ton_kho ?? 0)})`,
      );
      setMergeOpen(false);
      fetchVatTu();
      fetchSummary();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể gộp mã vật tư');
    } finally {
      setMerging(false);
    }
  }

  async function handleSave() {
    if (!form.ten_vat_tu.trim()) {
      addToast('warning', 'Vui lòng nhập tên vật tư');
      return;
    }
    if (!form.don_vi_tinh.trim()) {
      addToast('warning', 'Vui lòng nhập đơn vị tính');
      return;
    }
    if (editingId && !form.ma_vat_tu.trim()) {
      addToast('warning', 'Thiếu mã vật tư');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await vatTuApi.update(editingId, {
          ma_vat_tu: form.ma_vat_tu.trim(),
          ten_vat_tu: form.ten_vat_tu.trim(),
          ten_theo_hop_dong_mua: form.ten_vat_tu.trim(),
          don_vi_tinh: form.don_vi_tinh.trim(),
        });
        addToast('success', 'Cập nhật vật tư thành công');
      } else {
        // Mã do server tự sinh — không gửi từ client
        await vatTuApi.create({
          ten_vat_tu: form.ten_vat_tu.trim(),
          ten_theo_hop_dong_mua: form.ten_vat_tu.trim(),
          don_vi_tinh: form.don_vi_tinh.trim(),
          ton_kho: 0,
        });
        addToast('success', 'Thêm vật tư thành công');
      }

      setModalOpen(false);
      fetchVatTu();
      fetchSummary();
    } catch (err) {
      console.error('Lỗi lưu vật tư:', err);
      addToast('error', err instanceof Error ? err.message : 'Không thể lưu vật tư');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await vatTuApi.delete(deleteTarget.id);
      addToast('success', 'Xóa vật tư thành công');
      fetchVatTu();
      fetchSummary();
    } catch (err) {
      console.error('Lỗi xóa vật tư:', err);
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa vật tư');
    } finally {
      setDeleteTarget(null);
    }
  }

  async function handleSyncTuHopDongBan() {
    if (syncingHdBan) return;
    setSyncingHdBan(true);
    try {
      const res = await vatTuApi.dongBoTuHopDongBan();
      addToast(
        'success',
        `Đồng bộ từ HĐ bán: ${res.updated} cập nhật · ${res.created} tạo mới · ${res.skipped} giữ nguyên · gắn mã ${res.linked ?? 0} dòng HĐ (thiếu ${res.unmatched ?? 0})`,
      );
      fetchVatTu();
      fetchSummary();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể đồng bộ từ HĐ bán');
    } finally {
      setSyncingHdBan(false);
    }
  }

  const mergeTon = mergeItems.reduce((s, v) => s + (Number(v.ton_kho) || 0), 0);

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Vật tư</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách vật tư và tồn kho</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn-secondary flex items-center gap-2"
            onClick={handleSyncTuHopDongBan}
            disabled={syncingHdBan}
            title="Tạo / khớp mã vật tư từ tên sản phẩm trên hợp đồng bán"
          >
            <RefreshCw className={`w-4 h-4 ${syncingHdBan ? 'animate-spin' : ''}`} />
            {syncingHdBan ? 'Đang đồng bộ...' : 'Đồng bộ từ HĐ bán'}
          </button>
          <button className="btn-secondary flex items-center gap-2" onClick={openMergeModal}>
            <Merge className="w-4 h-4" />
            Gộp mã vật tư
          </button>
          <button className="btn-primary flex items-center gap-2" onClick={openAddModal}>
            <Plus className="w-4 h-4" />
            Thêm vật tư
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 shrink-0">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
              <Package className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Tổng số vật tư</p>
              <p className="text-xl font-semibold text-gray-900">{formatNumber(summary.tongSoVatTu)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
              <Package className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Còn tồn kho</p>
              <p className="text-xl font-semibold text-green-600">{formatNumber(summary.soVatTuConTonKho)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-50 flex items-center justify-center">
              <Package className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Hết hàng</p>
              <p className="text-xl font-semibold text-red-600">{formatNumber(summary.soVatTuHetHang)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo mã vật tư, tên vật tư..."
        />
      </div>

      {loading && data.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Chưa có vật tư"
          description="Bắt đầu thêm vật tư để quản lý tồn kho"
          action={{ label: 'Thêm vật tư', onClick: openAddModal }}
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div ref={tableWrapRef} className={LIST_TABLE_WRAP}>
            <table className={LIST_TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.vatTu)}>
              <colgroup>
                <col className={LIST_COL_VT_CODE} />
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_VT_UNIT} />
                <col className={LIST_COL_VT_STOCK} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader column="ma_vat_tu" label="Mã" />
                  <SortHeader column="ten_vat_tu" label="Tên vật tư" />
                  <SortHeader column="don_vi_tinh" label="ĐVT" />
                  <SortHeader column="ton_kho" label="Tồn kho" align="right" />
                  <th className="table-header w-28"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {data.map((vt) => (
                  <tr key={vt.id} data-list-row="" className="hover:bg-gray-50 transition-colors">
                    <td className={LIST_DOC_NO_CELL}>
                      <span className="text-gray-900">{vt.ma_vat_tu}</span>
                    </td>
                    <td className={LIST_WRAP_CELL}>{tenVatTuDisplay(vt)}</td>
                    <td className="table-cell align-top">{vt.don_vi_tinh || '—'}</td>
                    <td className={LIST_MONEY_CELL}>
                      <span
                        className={
                          vt.ton_kho > 0
                            ? 'text-green-600 font-semibold'
                            : 'text-red-600 font-semibold'
                        }
                      >
                        {formatNumber(vt.ton_kho ?? 0)}
                      </span>
                    </td>
                    <td className="table-cell align-middle">
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          onClick={() => openEditModal(vt)}
                          className={`${LIST_ACTION_BTN} hover:text-primary-600`}
                          title="Sửa"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin() && (
                          <button
                            onClick={() => setDeleteTarget(vt)}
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
            unit="vật tư"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Sửa vật tư' : 'Thêm vật tư'}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Hủy
            </button>
            <button className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Mã vật tư
            </label>
            <input
              type="text"
              value={form.ma_vat_tu}
              className="input-field w-full bg-gray-50 text-gray-700"
              placeholder={editingId ? 'Mã vật tư' : 'Đang lấy mã tự động...'}
              disabled
              readOnly
            />
            {!editingId && (
              <p className="mt-1 text-xs text-gray-400">
                Mã tự sinh (VT0001, VT0002, …) — không chỉnh sửa được
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tên vật tư <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.ten_vat_tu}
              onChange={(e) => setForm((f) => ({ ...f, ten_vat_tu: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập tên vật tư"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Đơn vị tính <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.don_vi_tinh}
              onChange={(e) => setForm((f) => ({ ...f, don_vi_tinh: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập đơn vị tính (bắt buộc)"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Tồn kho</label>
            <input
              type="number"
              value={editingId ? form.ton_kho : 0}
              className="input-field w-full bg-gray-50"
              disabled
              readOnly
            />
            {editingId && (
              <p className="mt-1 text-xs text-gray-400">
                Tồn kho được quản lý từ phiếu nhập / phiếu giao hàng
              </p>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        title="Gộp nhiều mã vật tư thành 1 mã"
        panelClassName="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setMergeOpen(false)} disabled={merging}>
              Hủy
            </button>
            <button className="btn-primary" onClick={handleMerge} disabled={merging}>
              {merging ? 'Đang gộp...' : 'Gộp mã'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Chọn các mã cần gộp → chọn <strong>mã đích</strong> giữ lại. Hệ thống chuyển chứng từ /
            sổ kho sang mã đích và cộng tồn. Tên trên từng hóa đơn / hợp đồng{' '}
            <strong>không đổi</strong>.
          </p>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Thêm mã vào danh sách gộp
            </label>
            <VatTuFilterField
              value={mergePickId}
              options={allVatTu}
              showMaInLabel
              hideTonKho
              multiSelect
              selectedIds={mergeItems.map((v) => v.id)}
              placeholder="Tìm và tick nhiều mã / tên vật tư..."
              onChange={() => setMergePickId('')}
              onToggle={(vt, selected) => {
                if (selected) addMergeItem(vt);
                else removeMergeItem(vt.id);
              }}
            />
            <p className="mt-1 text-xs text-gray-500">
              Tick nhiều dòng trong danh sách — bấm «Xong» khi chọn xong.
            </p>
          </div>

          {mergeItems.length === 0 ? (
            <p className="text-sm text-gray-400 border border-dashed border-gray-200 rounded-lg p-4 text-center">
              Chưa chọn mã nào
            </p>
          ) : (
            <div className="rounded-lg border border-gray-200 overflow-hidden">
              <table className="w-full text-sm table-fixed">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="table-header text-xs w-14">Đích</th>
                    <th className="table-header text-xs w-24">Mã</th>
                    <th className="table-header text-xs">Tên</th>
                    <th className="table-header text-xs text-right w-20">Tồn</th>
                    <th className="table-header text-xs w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {mergeItems.map((vt) => (
                    <tr key={vt.id} className={keepId === vt.id ? 'bg-emerald-50' : 'bg-white'}>
                      <td className="table-cell text-center align-top">
                        <input
                          type="radio"
                          name="keep_vat_tu"
                          checked={keepId === vt.id}
                          onChange={() => selectKeep(vt)}
                          title="Giữ mã này làm đích"
                        />
                      </td>
                      <td className="table-cell font-medium align-top whitespace-nowrap">
                        {vt.ma_vat_tu}
                      </td>
                      <td className="table-cell align-top break-words whitespace-normal">
                        {tenVatTuDisplay(vt)}
                      </td>
                      <td className="table-cell text-right align-top">
                        {formatNumber(vt.ton_kho ?? 0)}
                      </td>
                      <td className="table-cell text-center align-top">
                        <button
                          type="button"
                          className="p-1 text-gray-300 hover:text-red-500"
                          onClick={() => removeMergeItem(vt.id)}
                          title="Bỏ khỏi danh sách"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="px-3 py-2 bg-gray-50 text-sm flex justify-between border-t border-gray-200">
                <span className="text-gray-600">{mergeItems.length} mã đã chọn</span>
                <span className="font-semibold text-gray-900">
                  Tổng tồn sau gộp: {formatNumber(mergeTon)}
                </span>
              </div>
            </div>
          )}

          {keepId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-emerald-200 bg-emerald-50/60">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Mã đích <span className="text-red-500">*</span>
                </label>
                <input
                  className="input-field text-sm w-full"
                  value={mergeMa}
                  onChange={(e) => setMergeMa(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Đơn vị tính</label>
                <input
                  className="input-field text-sm w-full"
                  value={mergeDvt}
                  onChange={(e) => setMergeDvt(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Tên vật tư <span className="text-red-500">*</span>
                </label>
                <input
                  className="input-field text-sm w-full"
                  value={mergeTen}
                  onChange={(e) => setMergeTen(e.target.value)}
                  placeholder="Tên vật tư sau khi gộp..."
                />
              </div>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Xóa vật tư"
        description={`Bạn có chắc muốn xóa vật tư «${deleteTarget?.ma_vat_tu} — ${deleteTarget ? tenVatTuDisplay(deleteTarget) : ''}»? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
