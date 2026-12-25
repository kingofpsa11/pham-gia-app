import { useState, useEffect, useCallback } from 'react';
import { khachHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { useNavigate } from 'react-router-dom';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import ListTableFooter from '../../components/ui/ListTableFooter';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import { Plus, Pencil, Trash2, Users } from 'lucide-react';
import KhachHangEmailFields from '../../components/khach-hang/KhachHangEmailFields';
import { cleanedEmails, emailsForForm } from '../../lib/khachHangEmails';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_ACTION_BTN,
  LIST_BODY_CLASS,
  LIST_DOC_NO_CELL,
  LIST_COL_ACTION,
  LIST_COL_KH_EMAIL,
  LIST_COL_KH_MST,
  LIST_COL_KH_PHONE,
  LIST_COL_NAME,
  LIST_PAGE_SHELL_NESTED,
  LIST_TABLE_CARD,
  LIST_TABLE_CLASS,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  LIST_WRAP_CELL,
  listTableMinStyle,
} from '../../lib/listTable';
import type { KhachHang } from '../../types';

interface FormValues {
  ten_cong_ty: string;
  ma_so_thue: string;
  dia_chi: string;
  dien_thoai: string;
  emails: string[];
  tai_khoan_ngan_hang: string;
  nguoi_dai_dien: string;
  chuc_vu: string;
}

const emptyForm: FormValues = {
  ten_cong_ty: '',
  ma_so_thue: '',
  dia_chi: '',
  dien_thoai: '',
  emails: [''],
  tai_khoan_ngan_hang: '',
  nguoi_dai_dien: '',
  chuc_vu: '',
};

export default function KhachHangList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<KhachHang[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<KhachHang | null>(null);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const fetchKhachHang = useCallback(async () => {
    setLoading(true);
    try {
      const result = await khachHangApi.list({
        search: search.trim() || undefined,
        page: currentPage,
        limit: pageSize,
      });
      setData((result.data as KhachHang[]) || []);
      setTotalCount(result.total || 0);
    } catch (err) {
      console.error('Lỗi tải danh sách khách hàng:', err);
      addToast('error', 'Không thể tải danh sách khách hàng');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, search, addToast]);

  useEffect(() => {
    fetchKhachHang();
  }, [fetchKhachHang]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  function openAddModal() {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  }

  async function openEditModal(kh: KhachHang) {
    setEditingId(kh.id);
    let source = kh;
    try {
      const result = await khachHangApi.get(kh.id);
      if (result.data) source = result.data as KhachHang;
    } catch (err) {
      console.error('Lỗi tải email khách hàng:', err);
    }
    setForm({
      ten_cong_ty: source.ten_cong_ty || '',
      ma_so_thue: source.ma_so_thue || '',
      dia_chi: source.dia_chi || '',
      dien_thoai: source.dien_thoai || '',
      emails: emailsForForm(source),
      tai_khoan_ngan_hang: source.tai_khoan_ngan_hang || '',
      nguoi_dai_dien: source.nguoi_dai_dien || '',
      chuc_vu: source.chuc_vu || '',
    });
    setModalOpen(true);
  }

  async function handleSave() {
    if (!form.ten_cong_ty.trim()) {
      addToast('warning', 'Vui lòng nhập tên khách hàng');
      return;
    }

    setSaving(true);
    try {
      const maSoThue = form.ma_so_thue.trim();
      if (maSoThue) {
        const dup = await khachHangApi.checkMstTrung({
          ma_so_thue: maSoThue,
          exclude_id: editingId ?? undefined,
        });
        if (dup.exists) {
          const ten = dup.data?.ten_cong_ty || '';
          addToast(
            'error',
            ten
              ? `Mã số thuế "${maSoThue}" đã tồn tại (khách hàng: ${ten}).`
              : `Mã số thuế "${maSoThue}" đã tồn tại.`,
          );
          return;
        }
      }

      const emails = cleanedEmails(form.emails);
      const payload = {
        ten_cong_ty: form.ten_cong_ty.trim(),
        ma_so_thue: maSoThue || null,
        dia_chi: form.dia_chi.trim() || null,
        dien_thoai: form.dien_thoai.trim() || null,
        email: emails[0] || null,
        emails,
        tai_khoan_ngan_hang: form.tai_khoan_ngan_hang.trim() || null,
        nguoi_dai_dien: form.nguoi_dai_dien.trim() || null,
        chuc_vu: form.chuc_vu.trim() || null,
      };

      if (editingId) {
        await khachHangApi.update(editingId, payload);
        addToast('success', 'Cập nhật khách hàng thành công');
      } else {
        await khachHangApi.create(payload);
        addToast('success', 'Thêm khách hàng thành công');
      }

      setModalOpen(false);
      fetchKhachHang();
    } catch (err) {
      console.error('Lỗi lưu khách hàng:', err);
      addToast('error', err instanceof Error ? err.message : 'Không thể lưu khách hàng');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await khachHangApi.delete(deleteTarget.id);
      addToast('success', 'Xóa khách hàng thành công');
      fetchKhachHang();
    } catch (err) {
      console.error('Lỗi xóa khách hàng:', err);
      addToast('error', 'Không thể xóa khách hàng');
    } finally {
      setDeleteTarget(null);
    }
  }

  return (
    <div className={LIST_PAGE_SHELL_NESTED}>
      <div className="flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Khách hàng</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách khách hàng</p>
        </div>
        <button className="btn-primary flex items-center gap-2" onClick={openAddModal}>
          <Plus className="w-4 h-4" />
          Thêm khách hàng
        </button>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo tên, công ty, mã số thuế, điện thoại..."
        />
      </div>

      {loading && data.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Chưa có khách hàng"
          description="Bắt đầu thêm khách hàng để quản lý thông tin"
          action={{ label: 'Thêm khách hàng', onClick: openAddModal }}
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div ref={tableWrapRef} className={LIST_TABLE_WRAP}>
            <table className={LIST_TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.khachHang)}>
              <colgroup>
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_KH_PHONE} />
                <col className={LIST_COL_KH_EMAIL} />
                <col className={LIST_COL_KH_MST} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr>
                  <th className="table-header">Tên công ty</th>
                  <th className="table-header">Điện thoại</th>
                  <th className="table-header">Email</th>
                  <th className="table-header">Mã số thuế</th>
                  <th className="table-header w-20"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {data.map((kh) => (
                  <tr
                    key={kh.id}
                    data-list-row=""
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => navigate(`/danh-muc/khach-hang/${kh.id}`)}
                  >
                    <td className={LIST_DOC_NO_CELL}>
                      <span className="text-gray-900">{kh.ten_cong_ty}</span>
                    </td>
                    <td className={LIST_WRAP_CELL}>{kh.dien_thoai || '--'}</td>
                    <td className={LIST_WRAP_CELL}>{kh.email || '--'}</td>
                    <td className={LIST_WRAP_CELL}>{kh.ma_so_thue || '--'}</td>
                    <td className="table-cell align-middle">
                      <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => openEditModal(kh)}
                          className={`${LIST_ACTION_BTN} hover:text-primary-600`}
                          title="Sửa"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin() && (
                          <button
                            onClick={() => setDeleteTarget(kh)}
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
            unit="khách hàng"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Sửa khách hàng' : 'Thêm khách hàng'}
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
              Tên công ty <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.ten_cong_ty}
              onChange={(e) => setForm((f) => ({ ...f, ten_cong_ty: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập tên công ty"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mã số thuế</label>
            <input
              type="text"
              value={form.ma_so_thue}
              onChange={(e) => setForm((f) => ({ ...f, ma_so_thue: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập mã số thuế"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Địa chỉ</label>
            <input
              type="text"
              value={form.dia_chi}
              onChange={(e) => setForm((f) => ({ ...f, dia_chi: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập địa chỉ"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Điện thoại</label>
            <input
              type="text"
              value={form.dien_thoai}
              onChange={(e) => setForm((f) => ({ ...f, dien_thoai: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập số điện thoại"
            />
          </div>

          <KhachHangEmailFields
            emails={form.emails}
            onChange={(emails) => setForm((f) => ({ ...f, emails }))}
          />

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Tài khoản ngân hàng</label>
            <input
              type="text"
              value={form.tai_khoan_ngan_hang}
              onChange={(e) => setForm((f) => ({ ...f, tai_khoan_ngan_hang: e.target.value }))}
              className="input-field w-full"
              placeholder="Nhập tài khoản ngân hàng"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Người đại diện</label>
              <input
                type="text"
                value={form.nguoi_dai_dien}
                onChange={(e) => setForm((f) => ({ ...f, nguoi_dai_dien: e.target.value }))}
                className="input-field w-full"
                placeholder="Nhập tên người đại diện"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Chức vụ</label>
              <input
                type="text"
                value={form.chuc_vu}
                onChange={(e) => setForm((f) => ({ ...f, chuc_vu: e.target.value }))}
                className="input-field w-full"
                placeholder="Nhập chức vụ"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Xóa khách hàng"
        description={`Bạn có chắc muốn xóa khách hàng "${deleteTarget?.ten_cong_ty}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
