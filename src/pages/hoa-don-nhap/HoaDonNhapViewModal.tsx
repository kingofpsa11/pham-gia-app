import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { hoaDonNhapApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatVND, formatDate, formatNumber } from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import { Package, Pencil, Trash2 } from 'lucide-react';

function calcTienThue(thanhTien: number, thueSuat: number) {
  return thanhTien * (thueSuat / 100);
}

interface HoaDonNhapViewModalProps {
  open: boolean;
  hoaDonNhapId: number | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (id: number) => void;
  onDelete?: (hdn: { id: number; so_hoa_don: string }) => void;
  canDelete?: boolean;
  panelClassName?: string;
}

export default function HoaDonNhapViewModal({
  open,
  hoaDonNhapId,
  onOpenChange,
  onEdit,
  onDelete,
  canDelete = false,
  panelClassName = 'max-w-[96vw] w-[96vw] sm:max-h-[95vh] h-[95dvh] sm:h-[95vh]',
}: HoaDonNhapViewModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [hdn, setHdn] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !(hoaDonNhapId && hoaDonNhapId > 0)) {
      setHdn(null);
      setChiTiet([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    hoaDonNhapApi
      .get(hoaDonNhapId)
      .then(({ data }) => {
        if (cancelled) return;
        if (!data) {
          addToast('error', 'Không tìm thấy hóa đơn nhập');
          onOpenChange(false);
          return;
        }
        setHdn(data);
        setChiTiet(data.chi_tiet || []);
      })
      .catch(() => {
        if (cancelled) return;
        addToast('error', 'Không thể tải hóa đơn nhập');
        onOpenChange(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hoaDonNhapId, addToast, onOpenChange]);

  let truocThue = 0;
  let thue8 = 0;
  let thue10 = 0;
  let thueKhac = 0;
  for (const ct of chiTiet) {
    const tt = Number(ct.thanh_tien) || 0;
    const thue = Number(ct.thue_suat) || 0;
    truocThue += tt;
    const tienThue = calcTienThue(tt, thue);
    if (thue === 8) thue8 += tienThue;
    else if (thue === 10) thue10 += tienThue;
    else thueKhac += tienThue;
  }
  const sauThue = truocThue + thue8 + thue10 + thueKhac;
  const pnhList = (hdn?.phieu_nhap_hang_list || []) as Array<{
    id: number;
    so_phieu: string;
    ngay_nhap?: string;
  }>;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={hdn ? `Hóa đơn nhập ${hdn.so_hoa_don}` : 'Xem hóa đơn nhập'}
      panelClassName={panelClassName}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          {hdn && canDelete && onDelete && (
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onDelete({ id: hdn.id, so_hoa_don: hdn.so_hoa_don });
              }}
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
          {hdn && onEdit && (
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2"
              onClick={() => {
                onOpenChange(false);
                onEdit(hdn.id);
              }}
            >
              <Pencil className="w-4 h-4" />
              Chỉnh sửa
            </button>
          )}
        </>
      }
    >
      {loading || !hdn ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải hóa đơn nhập...</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Số hóa đơn</p>
              <p className="font-semibold text-gray-900">{hdn.so_hoa_don}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày hóa đơn</p>
              <p className="font-semibold text-gray-900">{formatDate(hdn.ngay_nhap)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Nhà cung cấp</p>
              <p className="font-semibold text-gray-900 break-words">
                {hdn.ten_nha_cung_cap || hdn.nha_cung_cap?.ten_nha_cung_cap || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-500">Hợp đồng mua chính</p>
              {hdn.hop_dong_mua_id ? (
                <Link
                  to={`/hop-dong-mua/${hdn.hop_dong_mua_id}`}
                  className="font-semibold text-blue-600 hover:underline"
                  onClick={() => onOpenChange(false)}
                >
                  {hdn.so_hop_dong_mua || `#${hdn.hop_dong_mua_id}`}
                </Link>
              ) : (
                <p className="font-semibold text-gray-900">—</p>
              )}
              {(() => {
                const primary = hdn.so_hop_dong_mua || '';
                const boSung = [
                  ...new Set(
                    chiTiet
                      .map((ct) => ct.so_hop_dong)
                      .filter((s: string | null | undefined) => s && s !== primary),
                  ),
                ] as string[];
                if (!boSung.length) return null;
                return (
                  <p className="mt-1 text-xs text-amber-700 break-words">
                    Bổ sung: {boSung.join(', ')}
                  </p>
                );
              })()}
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Phiếu nhập cùng HĐ mua</p>
              {pnhList.length ? (
                <ul className="mt-0.5 space-y-0.5">
                  {pnhList.map((p) => (
                    <li
                      key={p.id}
                      className="font-semibold text-gray-900 inline-flex items-center gap-1.5"
                    >
                      <Package className="w-4 h-4 text-emerald-600" />
                      {p.so_phieu}
                      {p.ngay_nhap ? (
                        <span className="text-gray-500 font-normal">· {formatDate(p.ngay_nhap)}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="font-semibold text-gray-900">—</p>
              )}
            </div>
            {hdn.ghi_chu && (
              <div className="col-span-2 lg:col-span-3">
                <p className="text-xs font-medium text-gray-500">Ghi chú</p>
                <p className="font-semibold text-gray-900">{hdn.ghi_chu}</p>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                Chi tiết hóa đơn
              </h3>
              <span className="text-xs text-gray-500">{chiTiet.length} dòng</span>
            </div>
            {chiTiet.length === 0 ? (
              <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg p-6 text-center">
                Không có dòng chi tiết
              </p>
            ) : (
              <div className="rounded-lg border border-gray-200 overflow-hidden">
                <table className="w-full text-sm table-fixed">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-header text-xs w-8">#</th>
                      <th className="table-header text-xs w-[8%]">Mã VT</th>
                      <th className="table-header text-xs w-[12%]">Số HĐ</th>
                      <th className="table-header text-xs w-[18%]">Theo HĐ</th>
                      <th className="table-header text-xs w-[22%]">Tên trên hóa đơn</th>
                      <th className="table-header text-xs w-[7%]">ĐVT</th>
                      <th className="table-header text-xs text-right w-[8%]">SL</th>
                      <th className="table-header text-xs text-right w-[10%]">Đơn giá</th>
                      <th className="table-header text-xs text-right w-[10%]">Thành tiền</th>
                      <th className="table-header text-xs text-center w-[7%]">VAT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {chiTiet.map((ct, idx) => {
                      const tt = Number(ct.thanh_tien) || 0;
                      const thue = Number(ct.thue_suat) || 0;
                      return (
                        <tr key={ct.id || idx} className="bg-white align-top">
                          <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                          <td className="table-cell text-xs font-medium whitespace-normal break-words overflow-hidden">
                            {ct.ma_vat_tu || ct.vat_tu?.ma_vat_tu || '—'}
                          </td>
                          <td className="table-cell text-xs text-gray-700 whitespace-nowrap">
                            {ct.so_hop_dong || '—'}
                          </td>
                          <td className="table-cell text-xs text-gray-600 whitespace-normal break-words overflow-hidden">
                            {ct.ten_theo_hop_dong || '—'}
                          </td>
                          <td className="table-cell whitespace-normal break-words overflow-hidden">
                            {ct.ten_tren_hoa_don || ct.vat_tu?.ten_vat_tu || '—'}
                          </td>
                          <td className="table-cell text-xs whitespace-normal break-words overflow-hidden">
                            {ct.don_vi_hien_thi || ct.don_vi || ct.vat_tu?.don_vi_tinh || '—'}
                          </td>
                          <td className="table-cell text-right">
                            {formatNumber(ct.so_luong)}
                          </td>
                          <td className="table-cell text-right">
                            {formatVND(ct.don_gia)}
                          </td>
                          <td className="table-cell text-right font-medium">
                            {formatVND(tt)}
                          </td>
                          <td className="table-cell text-center">{thue}%</td>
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
              <span className="text-gray-600">Tiền hàng (trước thuế)</span>
              <span className="font-medium">{formatVND(truocThue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 8%</span>
              <span className="text-red-600">{formatVND(thue8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-600">Thuế VAT 10%</span>
              <span className="text-red-600">{formatVND(thue10)}</span>
            </div>
            {thueKhac > 0 && (
              <div className="flex justify-between">
                <span className="text-red-600">Thuế khác</span>
                <span className="text-red-600">{formatVND(thueKhac)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-gray-200 pt-2 mt-1">
              <span className="font-bold text-gray-800">Tổng sau thuế</span>
              <span className="text-base font-bold text-blue-700">{formatVND(sauThue)}</span>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
