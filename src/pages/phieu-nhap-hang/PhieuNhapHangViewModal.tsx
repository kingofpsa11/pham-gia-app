import { useState, useEffect } from 'react';
import { phieuNhapHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatDate, formatNumber } from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import { Pencil, Trash2 } from 'lucide-react';

interface PhieuNhapHangViewModalProps {
  open: boolean;
  phieuNhapHangId: number | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (id: number) => void;
  onDelete?: (pnh: { id: number; so_phieu: string }) => void;
  canDelete?: boolean;
}

export default function PhieuNhapHangViewModal({
  open,
  phieuNhapHangId,
  onOpenChange,
  onEdit,
  onDelete,
  canDelete = false,
}: PhieuNhapHangViewModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [pnh, setPnh] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !(phieuNhapHangId && phieuNhapHangId > 0)) {
      setPnh(null);
      setChiTiet([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    phieuNhapHangApi
      .get(phieuNhapHangId)
      .then(({ data }) => {
        if (cancelled) return;
        if (!data) {
          addToast('error', 'Không tìm thấy phiếu nhập hàng');
          onOpenChange(false);
          return;
        }
        setPnh(data);
        setChiTiet(data.chi_tiet || []);
      })
      .catch(() => {
        if (cancelled) return;
        addToast('error', 'Không thể tải phiếu nhập hàng');
        onOpenChange(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, phieuNhapHangId, addToast, onOpenChange]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={pnh ? `Phiếu nhập ${pnh.so_phieu}` : 'Xem phiếu nhập hàng'}
      panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          {pnh && canDelete && onDelete && (
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onDelete({ id: pnh.id, so_phieu: pnh.so_phieu });
              }}
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
          {pnh && onEdit && (
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onEdit(pnh.id);
              }}
            >
              <Pencil className="w-4 h-4" />
              Chỉnh sửa
            </button>
          )}
        </>
      }
    >
      {loading || !pnh ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải phiếu nhập...</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Số phiếu</p>
              <p className="font-semibold text-gray-900">{pnh.so_phieu}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày nhập</p>
              <p className="font-semibold text-gray-900">{formatDate(pnh.ngay_nhap)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Nhà cung cấp</p>
              <p className="font-semibold text-gray-900 break-words">
                {pnh.ten_nha_cung_cap || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Hợp đồng mua</p>
              <p className="font-semibold text-gray-900">{pnh.so_hop_dong_mua || '—'}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Hóa đơn nhập</p>
              <p className="font-semibold text-gray-900">{pnh.so_hoa_don || '—'}</p>
            </div>
            {pnh.ghi_chu ? (
              <div className="col-span-2 lg:col-span-3">
                <p className="text-xs font-medium text-gray-500">Ghi chú</p>
                <p className="font-semibold text-gray-900 whitespace-normal break-words">
                  {pnh.ghi_chu}
                </p>
              </div>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                Chi tiết phiếu nhập
              </h3>
              <span className="text-xs text-gray-500">{chiTiet.length} dòng</span>
            </div>
            {chiTiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                Không có dòng vật tư
              </p>
            ) : (
              <div className="rounded-lg border border-gray-200 overflow-hidden">
                <table className="w-full text-sm table-fixed">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-header text-xs w-8">#</th>
                      <th className="table-header text-xs w-[14%]">Mã VT</th>
                      <th className="table-header text-xs w-[42%]">Tên vật tư</th>
                      <th className="table-header text-xs w-[12%]">ĐVT</th>
                      <th className="table-header text-xs text-right w-[14%]">Số lượng</th>
                      <th className="table-header text-xs w-[16%]">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chiTiet.map((ct, idx) => (
                      <tr key={ct.id || idx} className="bg-white align-top">
                        <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                        <td className="table-cell text-xs font-medium whitespace-normal break-words overflow-hidden">
                          {ct.ma_vat_tu || ct.vat_tu?.ma_vat_tu || '—'}
                        </td>
                        <td className="table-cell whitespace-normal break-words overflow-hidden">
                          {ct.ten_vat_tu || ct.vat_tu?.ten_vat_tu || '—'}
                        </td>
                        <td className="table-cell text-xs">
                          {ct.don_vi_tinh || ct.vat_tu?.don_vi_tinh || '—'}
                        </td>
                        <td className="table-cell text-right font-semibold">
                          {formatNumber(ct.so_luong)}
                        </td>
                        <td className="table-cell text-xs text-gray-500 whitespace-normal break-words overflow-hidden">
                          {ct.ghi_chu || '—'}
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
    </Modal>
  );
}
