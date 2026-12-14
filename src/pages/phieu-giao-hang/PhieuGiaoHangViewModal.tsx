import { useState, useEffect, useMemo } from 'react';
import { phieuGiaoHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import {
  formatDate,
  formatNumber,
  formatPercent,
  formatVND,
  calcThanhTienBan,
  calcVAT,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import { Pencil, Trash2 } from 'lucide-react';

interface PhieuGiaoHangViewModalProps {
  open: boolean;
  phieuGiaoHangId: number | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (id: number) => void;
  onDelete?: (pgh: { id: number; so_phieu: string }) => void;
  canDelete?: boolean;
}

function donGiaChuaVat(ct: any): number {
  return Number(ct.gia_hop_dong) || Number(ct.gia_ban_thuc_te) || 0;
}

export default function PhieuGiaoHangViewModal({
  open,
  phieuGiaoHangId,
  onOpenChange,
  onEdit,
  onDelete,
  canDelete = false,
}: PhieuGiaoHangViewModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [pgh, setPgh] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !(phieuGiaoHangId && phieuGiaoHangId > 0)) {
      setPgh(null);
      setChiTiet([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    phieuGiaoHangApi
      .get(phieuGiaoHangId)
      .then(({ data }) => {
        if (cancelled) return;
        if (!data) {
          addToast('error', 'Không tìm thấy phiếu giao hàng');
          onOpenChange(false);
          return;
        }
        setPgh(data);
        setChiTiet(data.chi_tiet || []);
      })
      .catch(() => {
        if (cancelled) return;
        addToast('error', 'Không thể tải phiếu giao hàng');
        onOpenChange(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, phieuGiaoHangId, addToast, onOpenChange]);

  const totals = useMemo(() => {
    let tongTruocVAT = 0;
    let vat8 = 0;
    let vat10 = 0;
    for (const ct of chiTiet) {
      const gia = donGiaChuaVat(ct);
      const tt = calcThanhTienBan(Number(ct.so_luong_giao), gia);
      const thue = Number(ct.thue_suat) || 10;
      const vat = calcVAT(tt, thue);
      tongTruocVAT += tt;
      if (thue === 8) vat8 += vat;
      else if (thue === 10) vat10 += vat;
    }
    return { tongTruocVAT, vat8, vat10, tongSauThue: tongTruocVAT + vat8 + vat10 };
  }, [chiTiet]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={pgh ? `Phiếu giao ${pgh.so_phieu}` : 'Xem phiếu giao hàng'}
      panelClassName="max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          {pgh && canDelete && onDelete && (
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onDelete({ id: pgh.id, so_phieu: pgh.so_phieu });
              }}
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
          {pgh && onEdit && (
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onEdit(pgh.id);
              }}
            >
              <Pencil className="w-4 h-4" />
              Chỉnh sửa
            </button>
          )}
        </>
      }
    >
      {loading || !pgh ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải phiếu giao...</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Số phiếu</p>
              <p className="font-semibold text-gray-900">{pgh.so_phieu}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày giao</p>
              <p className="font-semibold text-gray-900">{formatDate(pgh.ngay_giao)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Khách hàng</p>
              <p className="font-semibold text-gray-900 break-words">
                {pgh.khach_hang?.ten_cong_ty || pgh.ten_cong_ty || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Hợp đồng bán</p>
              <p className="font-semibold text-gray-900">
                {pgh.hop_dong?.so_hop_dong || pgh.so_hop_dong || '—'}
              </p>
            </div>
            {pgh.noi_dung ? (
              <div className="col-span-2 lg:col-span-3">
                <p className="text-xs font-medium text-gray-500">Nội dung</p>
                <p className="font-semibold text-gray-900 whitespace-normal break-words">
                  {pgh.noi_dung}
                </p>
              </div>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                Chi tiết giao hàng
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
                      <th className="table-header text-xs w-[22%]">Tên SP (CSDL)</th>
                      <th className="table-header text-xs w-[24%]">Tên SP theo HĐ</th>
                      <th className="table-header text-xs w-[8%]">ĐVT</th>
                      <th className="table-header text-xs text-right w-[10%]">SL giao</th>
                      <th className="table-header text-xs text-right w-[14%]">Đơn giá</th>
                      <th className="table-header text-xs text-right w-[14%]">Thành tiền</th>
                      <th className="table-header text-xs text-right w-[8%]">VAT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chiTiet.map((ct, idx) => {
                      const gia = donGiaChuaVat(ct);
                      const tt = calcThanhTienBan(Number(ct.so_luong_giao), gia);
                      return (
                        <tr key={ct.id || idx} className="bg-white align-top">
                          <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                          <td className="table-cell text-xs font-medium whitespace-nowrap">
                            {ct.ma_vat_tu || '—'}
                          </td>
                          <td className="table-cell whitespace-normal break-words overflow-hidden text-gray-700">
                            {ct.ten_theo_vat_tu || '—'}
                          </td>
                          <td className="table-cell whitespace-normal break-words overflow-hidden font-medium">
                            {ct.ten_san_pham || '—'}
                          </td>
                          <td className="table-cell text-xs">{ct.don_vi || '—'}</td>
                          <td className="table-cell text-right font-semibold">
                            {formatNumber(ct.so_luong_giao)}
                          </td>
                          <td className="table-cell text-right whitespace-nowrap">
                            {gia > 0 ? formatVND(gia) : '—'}
                          </td>
                          <td className="table-cell text-right font-semibold whitespace-nowrap">
                            {tt > 0 ? formatVND(tt) : '—'}
                          </td>
                          <td className="table-cell text-right">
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

          <div className="ml-auto w-full max-w-sm rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Tiền hàng (chưa VAT)</span>
              <span className="font-medium text-gray-900">
                {formatVND(chiTiet.length > 0 ? totals.tongTruocVAT : 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 8%</span>
              <span className="text-red-600">{formatVND(totals.vat8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 10%</span>
              <span className="text-red-600">{formatVND(totals.vat10)}</span>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2 mt-1">
              <span className="font-bold text-gray-800">Tổng sau thuế</span>
              <span className="text-base font-bold text-blue-700">
                {formatVND(chiTiet.length > 0 ? totals.tongSauThue : pgh.gia_tri_ghi_no)}
              </span>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
