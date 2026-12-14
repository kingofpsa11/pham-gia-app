import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { hoaDonNhapApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { formatVND, formatDate, formatNumber } from '../../lib/utils';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { ArrowLeft, Pencil, Trash2, Package } from 'lucide-react';

function calcTienThue(thanhTien: number, thueSuat: number) {
  return thanhTien * (thueSuat / 100);
}

export default function HoaDonNhapDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [hdn, setHdn] = useState<any | null>(null);
  const [chiTiet, setChiTiet] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (id) void fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function fetchData() {
    setLoading(true);
    try {
      const { data } = await hoaDonNhapApi.get(Number(id));
      if (!data) {
        addToast('error', 'Không tìm thấy hóa đơn nhập');
        navigate('/hoa-don-nhap');
        return;
      }
      setHdn(data);
      setChiTiet(data.chi_tiet || []);
    } catch {
      addToast('error', 'Không thể tải hóa đơn nhập');
      navigate('/hoa-don-nhap');
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!hdn) return;
    setDeleting(true);
    try {
      await hoaDonNhapApi.delete(hdn.id);
      addToast('success', 'Xóa hóa đơn nhập thành công');
      navigate('/hoa-don-nhap');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa hóa đơn nhập');
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải hóa đơn nhập...</p>
        </div>
      </div>
    );
  }

  if (!hdn) return null;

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
  const pnhList = (hdn.phieu_nhap_hang_list || []) as Array<{
    id: number;
    so_phieu: string;
    ngay_nhap?: string;
  }>;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4 flex-wrap">
        <button
          type="button"
          onClick={() => navigate('/hoa-don-nhap')}
          className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors"
          title="Quay lại"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 truncate">HĐN {hdn.so_hoa_don}</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {hdn.ten_nha_cung_cap || hdn.nha_cung_cap?.ten_nha_cung_cap || '—'}
            {hdn.ngay_nhap ? ` · ${formatDate(hdn.ngay_nhap)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/hoa-don-nhap?sua=${hdn.id}`)}
            className="btn-primary flex items-center gap-2"
          >
            <Pencil className="w-4 h-4" />
            Chỉnh sửa
          </button>
          {isAdmin() && (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="px-4 py-2 text-sm font-semibold text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors inline-flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Xóa
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Thông tin hóa đơn nhập</h2>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            <div>
              <p className="text-xs font-medium text-gray-500">Số hóa đơn</p>
              <p className="text-sm font-semibold text-gray-900">{hdn.so_hoa_don}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ngày hóa đơn</p>
              <p className="text-sm font-semibold text-gray-900">{formatDate(hdn.ngay_nhap)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Nhà cung cấp</p>
              <p className="text-sm font-semibold text-gray-900">
                {hdn.ten_nha_cung_cap || hdn.nha_cung_cap?.ten_nha_cung_cap || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Hợp đồng mua chính</p>
              {hdn.hop_dong_mua_id ? (
                <Link
                  to={`/hop-dong-mua/${hdn.hop_dong_mua_id}`}
                  className="text-sm font-semibold text-blue-600 hover:underline"
                >
                  {hdn.so_hop_dong_mua || `#${hdn.hop_dong_mua_id}`}
                </Link>
              ) : (
                <p className="text-sm font-semibold text-gray-900">—</p>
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
                  <p className="mt-1 text-xs text-amber-700">Bổ sung: {boSung.join(', ')}</p>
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
                      className="text-sm font-semibold text-gray-900 inline-flex items-center gap-1.5"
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
                <p className="text-sm font-semibold text-gray-900">—</p>
              )}
            </div>
            {hdn.ghi_chu && (
              <div className="sm:col-span-2 lg:col-span-3">
                <p className="text-xs font-medium text-gray-500">Ghi chú</p>
                <p className="text-sm font-semibold text-gray-900">{hdn.ghi_chu}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết hóa đơn</h2>
          <span className="text-sm text-gray-500">{chiTiet.length} dòng</span>
        </div>
        <div className="card-body p-0 overflow-x-auto">
          {chiTiet.length === 0 ? (
            <p className="p-6 text-sm text-gray-500 text-center">Không có dòng chi tiết</p>
          ) : (
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="table-header text-xs w-8">#</th>
                  <th className="table-header text-xs">Mã VT</th>
                  <th className="table-header text-xs">Số HĐ</th>
                  <th className="table-header text-xs">Theo HĐ</th>
                  <th className="table-header text-xs">Tên trên hóa đơn</th>
                  <th className="table-header text-xs">ĐVT</th>
                  <th className="table-header text-xs text-right">SL</th>
                  <th className="table-header text-xs text-right">Đơn giá</th>
                  <th className="table-header text-xs text-right">Thành tiền</th>
                  <th className="table-header text-xs text-center">VAT</th>
                  <th className="table-header text-xs text-right">Tiền thuế</th>
                  <th className="table-header text-xs text-right">Sau thuế</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {chiTiet.map((ct, idx) => {
                  const tt = Number(ct.thanh_tien) || 0;
                  const thue = Number(ct.thue_suat) || 0;
                  const tienThue = calcTienThue(tt, thue);
                  return (
                    <tr key={ct.id || idx} className="hover:bg-gray-50">
                      <td className="table-cell text-xs text-gray-400">{idx + 1}</td>
                      <td className="table-cell text-xs font-medium text-gray-800">
                        {ct.ma_vat_tu || ct.vat_tu?.ma_vat_tu || '—'}
                      </td>
                      <td className="table-cell text-xs text-gray-700 whitespace-nowrap">
                        {ct.so_hop_dong || '—'}
                      </td>
                      <td className="table-cell text-xs text-gray-600">
                        {ct.ten_theo_hop_dong || '—'}
                      </td>
                      <td className="table-cell text-sm">
                        {ct.ten_tren_hoa_don || ct.vat_tu?.ten_vat_tu || '—'}
                      </td>
                      <td className="table-cell text-xs">
                        {ct.don_vi_hien_thi || ct.don_vi || ct.vat_tu?.don_vi_tinh || '—'}
                      </td>
                      <td className="table-cell text-right">{formatNumber(ct.so_luong)}</td>
                      <td className="table-cell text-right">{formatVND(ct.don_gia)}</td>
                      <td className="table-cell text-right font-medium">{formatVND(tt)}</td>
                      <td className="table-cell text-center">{thue}%</td>
                      <td className="table-cell text-right text-red-600">{formatVND(tienThue)}</td>
                      <td className="table-cell text-right font-semibold">
                        {formatVND(tt + tienThue)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="ml-auto w-full max-w-sm rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-1.5 text-sm">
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

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={(open) => {
          if (!open) setShowDeleteConfirm(false);
        }}
        title="Xóa hóa đơn nhập"
        description={`Xóa hóa đơn «${hdn.so_hoa_don}»? (Không ảnh hưởng tồn kho — tồn do phiếu nhập.)`}
        onConfirm={handleDelete}
        confirmText={deleting ? 'Đang xóa...' : 'Xóa'}
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
