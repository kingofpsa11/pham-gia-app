import { useState, useEffect } from 'react';
import { hopDongApi, phuLucHopDongApi } from '../../lib/api';
import { chiTietHopDongGoc, type PhuLucKemChiTiet } from '../../lib/hopDongPhuLucChiTiet';
import { useToastStore } from '../../store/toast';
import {
  formatDate,
  formatNumber,
  formatPercent,
  formatVND,
  calcThanhTienBan,
  calcVAT,
  trangThaiHopDongLabel,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import { Pencil, Trash2 } from 'lucide-react';

interface HopDongViewModalProps {
  open: boolean;
  hopDongId: number | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (id: number) => void;
  onDelete?: (hd: { id: number; so_hop_dong: string }) => void;
  canDelete?: boolean;
}

export default function HopDongViewModal({
  open,
  hopDongId,
  onOpenChange,
  onEdit,
  onDelete,
  canDelete = false,
}: HopDongViewModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [hd, setHd] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !(hopDongId && hopDongId > 0)) {
      setHd(null);
      setChiTiet([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      hopDongApi.get(hopDongId),
      phuLucHopDongApi.listByHopDong(hopDongId).catch(() => ({ data: [] })),
    ])
      .then(([hdRes, plRes]) => {
        if (cancelled) return;
        const data = hdRes.data;
        if (!data) {
          addToast('error', 'Không tìm thấy hợp đồng bán');
          onOpenChange(false);
          return;
        }
        setHd(data);
        setChiTiet(chiTietHopDongGoc(data.chi_tiet || [], (plRes.data || []) as PhuLucKemChiTiet[]));
      })
      .catch(() => {
        if (cancelled) return;
        addToast('error', 'Không thể tải hợp đồng bán');
        onOpenChange(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hopDongId, addToast, onOpenChange]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={hd ? `Hợp đồng bán ${hd.so_hop_dong}` : 'Xem hợp đồng bán'}
      panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          {hd && canDelete && onDelete && (
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onDelete({ id: hd.id, so_hop_dong: hd.so_hop_dong });
              }}
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
          {hd && onEdit && (
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onEdit(hd.id);
              }}
            >
              <Pencil className="w-4 h-4" />
              Chỉnh sửa
            </button>
          )}
        </>
      }
    >
      {loading || !hd ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải hợp đồng...</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Số hợp đồng</p>
              <p className="font-semibold text-gray-900">{hd.so_hop_dong}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày hợp đồng</p>
              <p className="font-semibold text-gray-900">{formatDate(hd.ngay_hop_dong)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Trạng thái</p>
              <p className="font-semibold text-gray-900">
                {trangThaiHopDongLabel(hd.trang_thai) || hd.trang_thai || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Khách hàng</p>
              <p className="font-semibold text-gray-900 break-words">
                {hd.khach_hang?.ten_cong_ty || hd.ten_cong_ty || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Dự án</p>
              <p className="font-semibold text-gray-900 break-words">{hd.ten_du_an || '—'}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Phí vận chuyển</p>
              <p className="font-semibold text-gray-900">{formatVND(hd.phi_van_chuyen || 0)}</p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                Chi tiết sản phẩm
              </h3>
              <span className="text-xs text-gray-500">{chiTiet.length} dòng</span>
            </div>
            {chiTiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                Không có dòng sản phẩm
              </p>
            ) : (
              <div className="rounded-lg border border-gray-200 overflow-hidden">
                <table className="w-full text-sm table-fixed">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-header text-xs w-8">#</th>
                      <th className="table-header text-xs w-[10%]">Mã VT</th>
                      <th className="table-header text-xs w-[22%]">Tên sản phẩm</th>
                      <th className="table-header text-xs w-[22%]">Tên trên HĐ</th>
                      <th className="table-header text-xs w-[8%]">ĐVT</th>
                      <th className="table-header text-xs text-right w-[8%]">SL</th>
                      <th className="table-header text-xs text-right w-[12%]">Giá HĐ</th>
                      <th className="table-header text-xs text-right w-[12%]">Thành tiền</th>
                      <th className="table-header text-xs text-center w-[7%]">VAT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chiTiet.map((ct, idx) => {
                      const giaHD = Number(ct.gia_hop_dong) || 0;
                      const tt = calcThanhTienBan(Number(ct.so_luong), giaHD);
                      return (
                        <tr key={ct.id || idx} className="bg-white align-top">
                          <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                          <td className="table-cell text-xs font-medium whitespace-nowrap">
                            {ct.ma_vat_tu || '—'}
                          </td>
                          <td className="table-cell whitespace-normal break-words overflow-hidden">
                            {ct.ten_theo_vat_tu || '—'}
                          </td>
                          <td className="table-cell whitespace-normal break-words overflow-hidden">
                            {ct.ten_san_pham || '—'}
                          </td>
                          <td className="table-cell text-xs">{ct.don_vi || '—'}</td>
                          <td className="table-cell text-right font-semibold">
                            {formatNumber(ct.so_luong)}
                          </td>
                          <td className="table-cell text-right whitespace-nowrap">
                            {giaHD > 0 ? formatVND(giaHD) : '—'}
                          </td>
                          <td className="table-cell text-right font-semibold whitespace-nowrap">
                            {tt > 0 ? formatVND(tt) : '—'}
                          </td>
                          <td className="table-cell text-center">
                            {formatPercent(ct.thue_suat ?? 10)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {(() => {
            let tongTruocVAT = 0;
            let vat8 = 0;
            let vat10 = 0;
            for (const ct of chiTiet) {
              const tt = calcThanhTienBan(Number(ct.so_luong), Number(ct.gia_hop_dong) || 0);
              const thue = Number(ct.thue_suat) || 10;
              tongTruocVAT += tt;
              const vat = calcVAT(tt, thue);
              if (thue === 8) vat8 += vat;
              else if (thue === 10) vat10 += vat;
            }
            return (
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
                    {formatVND(tongTruocVAT + vat8 + vat10)}
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </Modal>
  );
}
