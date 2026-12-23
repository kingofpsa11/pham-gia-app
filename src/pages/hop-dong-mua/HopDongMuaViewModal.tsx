import { useState, useEffect } from 'react';
import { hopDongMuaApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatDate, formatNumber, formatPercent } from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import { Pencil, Trash2 } from 'lucide-react';

interface HopDongMuaViewModalProps {
  open: boolean;
  hopDongMuaId: number | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (id: number) => void;
  onDelete?: (hdm: { id: number; so_hop_dong: string }) => void;
  canDelete?: boolean;
  panelClassName?: string;
}

export default function HopDongMuaViewModal({
  open,
  hopDongMuaId,
  onOpenChange,
  onEdit,
  onDelete,
  canDelete = false,
  panelClassName = 'max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]',
}: HopDongMuaViewModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [hdm, setHdm] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !(hopDongMuaId && hopDongMuaId > 0)) {
      setHdm(null);
      setChiTiet([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    hopDongMuaApi
      .get(hopDongMuaId)
      .then(({ data }) => {
        if (cancelled) return;
        if (!data) {
          addToast('error', 'Không tìm thấy hợp đồng mua');
          onOpenChange(false);
          return;
        }
        setHdm(data);
        setChiTiet(data.chi_tiet || []);
      })
      .catch(() => {
        if (cancelled) return;
        addToast('error', 'Không thể tải hợp đồng mua');
        onOpenChange(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hopDongMuaId, addToast, onOpenChange]);

  const tongTruocVAT = chiTiet.reduce(
    (s, ct) => s + (Number(ct.so_luong) || 0) * (Number(ct.don_gia) || 0),
    0,
  );
  const vat8 = chiTiet
    .filter((ct) => Number(ct.thue_suat) === 8)
    .reduce((s, ct) => s + (Number(ct.so_luong) || 0) * (Number(ct.don_gia) || 0) * 0.08, 0);
  const vat10 = chiTiet
    .filter((ct) => Number(ct.thue_suat) === 10)
    .reduce((s, ct) => s + (Number(ct.so_luong) || 0) * (Number(ct.don_gia) || 0) * 0.1, 0);
  const tongVAT = vat8 + vat10;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={hdm ? `Hợp đồng mua ${hdm.so_hop_dong}` : 'Xem hợp đồng mua'}
      panelClassName={panelClassName}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          {hdm && canDelete && onDelete && (
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onDelete({ id: hdm.id, so_hop_dong: hdm.so_hop_dong });
              }}
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
          {hdm && onEdit && (
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onEdit(hdm.id);
              }}
            >
              <Pencil className="w-4 h-4" />
              Chỉnh sửa
            </button>
          )}
        </>
      }
    >
      {loading || !hdm ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải hợp đồng mua...</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Số hợp đồng</p>
              <p className="font-semibold text-gray-900">{hdm.so_hop_dong}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Tên dự án</p>
              <p className="font-semibold text-gray-900 break-words">{hdm.ten_du_an || '—'}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày ký</p>
              <p className="font-semibold text-gray-900">{formatDate(hdm.ngay_ky)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Nhà cung cấp</p>
              <p className="font-semibold text-gray-900 break-words">
                {hdm.ten_nha_cung_cap || '—'}
              </p>
            </div>
            {hdm.ghi_chu ? (
              <div className="col-span-2 lg:col-span-3">
                <p className="text-xs font-medium text-gray-500">Ghi chú</p>
                <p className="font-semibold text-gray-900 whitespace-normal break-words">
                  {hdm.ghi_chu}
                </p>
              </div>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                Chi tiết hợp đồng
              </h3>
              <span className="text-xs text-gray-500">{chiTiet.length} dòng</span>
            </div>
            {chiTiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                Chưa có sản phẩm
              </p>
            ) : (
              <div className="rounded-lg border border-gray-200 overflow-hidden">
                <table className="chi-tiet-compact chi-tiet-spaced">
                  <colgroup>
                    <col className="w-[5%]" />
                    <col />
                    <col />
                    <col className="w-[4%]" />
                    <col className="w-[5%]" />
                    <col className="w-[5%]" />
                    <col className="w-[5%]" />
                    <col className="w-[10%]" />
                    <col className="w-[11%]" />
                    <col className="w-[4%]" />
                  </colgroup>
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="text-left text-gray-600">Mã</th>
                      <th className="text-left text-gray-600">Tên trên CSDL</th>
                      <th className="text-left text-gray-600">Tên theo HĐ</th>
                      <th className="text-center text-gray-600">ĐV</th>
                      <th className="text-right text-gray-600">SL</th>
                      <th className="text-right text-gray-600">Đã nhập</th>
                      <th className="text-right text-gray-600">Còn</th>
                      <th className="text-right text-gray-600">Đơn giá</th>
                      <th className="text-right text-gray-600">Thành tiền</th>
                      <th className="text-center text-gray-600">VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chiTiet.map((ct) => (
                      <tr key={ct.id} className="border-b border-gray-100 bg-white">
                        <td className="align-middle font-medium text-slate-600 whitespace-nowrap">
                          {ct.ma_vat_tu || '—'}
                        </td>
                        <td className="chi-tiet-name text-gray-700">
                          {ct.vat_tu_ten || ct.ten_vat_tu || '—'}
                        </td>
                        <td className="chi-tiet-name font-medium text-gray-900">
                          {ct.ten_san_pham || '—'}
                        </td>
                        <td className="text-center text-gray-500">{ct.don_vi || '—'}</td>
                        <td className="num-col">{formatNumber(ct.so_luong)}</td>
                        <td className="num-col text-emerald-700">
                          {formatNumber(ct.so_luong_da_nhap || 0)}
                        </td>
                        <td className="num-col text-amber-700">
                          {formatNumber(ct.so_luong_con_lai ?? ct.so_luong)}
                        </td>
                        <td className="num-col">{formatVND(ct.don_gia)}</td>
                        <td className="num-col font-semibold">
                          {formatVND((Number(ct.so_luong) || 0) * (Number(ct.don_gia) || 0))}
                        </td>
                        <td className="num-col text-center">{formatPercent(ct.thue_suat)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="ml-auto w-full max-w-sm rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Tiền hàng (chưa VAT)</span>
              <span className="font-medium text-gray-900">{formatVND(tongTruocVAT)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 8%</span>
              <span className="text-red-600">{formatVND(vat8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 10%</span>
              <span className="text-red-600">{formatVND(vat10)}</span>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2 mt-1">
              <span className="font-bold text-gray-800">Tổng thanh toán</span>
              <span className="text-base font-bold text-blue-700">
                {formatVND(tongTruocVAT + tongVAT)}
              </span>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
