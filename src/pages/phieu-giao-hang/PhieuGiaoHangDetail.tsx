import { useState, useEffect, useMemo } from 'react';
import { phieuGiaoHangApi, dongTienMoiApi, tepDinhKemApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { useToastStore } from '../../store/toast';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatVND,
  calcThanhTienBan,
  calcVAT,
  calcTongTruocVAT,
  calcTongVAT,
  calcTongThanhToan,
} from '../../lib/utils';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import PhieuGiaoHangForm from './PhieuGiaoHangForm';
import {
  ArrowLeft,
  Pencil,
  Paperclip,
  Truck,
  CreditCard,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import type {
  PhieuGiaoHang,
  PhieuGiaoHangChiTiet,
  KhachHang,
  HopDong,
  DongTienMoi,
  TepDinhKem,
} from '../../types';

function isDongTienThu(dt: DongTienMoi): boolean {
  if (dt.loai_giao_dich === 'thu') return true;
  if (dt.loai_giao_dich === 'chuyen_khoan_noi_bo' && dt.chieu_tien === 'thu') return true;
  return false;
}

function isDongTienChi(dt: DongTienMoi): boolean {
  if (dt.loai_giao_dich === 'chi') return true;
  if (dt.loai_giao_dich === 'chuyen_khoan_noi_bo' && dt.chieu_tien === 'chi') return true;
  return false;
}

interface PhieuGiaoHangFull extends PhieuGiaoHang {
  khach_hang?: KhachHang;
  hop_dong?: HopDong;
  chi_tiet?: PhieuGiaoHangChiTiet[];
}

function donGiaChuaVat(ct: PhieuGiaoHangChiTiet): number {
  return Number(ct.gia_hop_dong) || Number(ct.gia_ban_thuc_te) || 0;
}

function normalizePhieuGiaoHang(raw: Record<string, unknown>): PhieuGiaoHangFull {
  const r = raw as PhieuGiaoHangFull & { ten_cong_ty?: string; so_hop_dong?: string; ten_du_an?: string };
  return {
    ...r,
    khach_hang: r.khach_hang ?? (r.ten_cong_ty ? { ten_cong_ty: r.ten_cong_ty } as KhachHang : undefined),
    hop_dong: r.hop_dong ?? (r.hop_dong_id && r.so_hop_dong
      ? { id: r.hop_dong_id, so_hop_dong: r.so_hop_dong, ten_du_an: r.ten_du_an } as HopDong
      : r.hop_dong_id
        ? { id: r.hop_dong_id, so_hop_dong: '', ten_du_an: r.ten_du_an } as HopDong
        : undefined),
  };
}

export default function PhieuGiaoHangDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);

  const [phieuGiao, setPhieuGiao] = useState<PhieuGiaoHangFull | null>(null);
  const [chiTiet, setChiTiet] = useState<PhieuGiaoHangChiTiet[]>([]);
  const [dongTienList, setDongTienList] = useState<DongTienMoi[]>([]);
  const [fileList, setFileList] = useState<TepDinhKem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [bbbgOpen, setBbbgOpen] = useState(false);
  const [exportingBbbg, setExportingBbbg] = useState(false);
  const [bbbgForm, setBbbgForm] = useState({
    so_bbbg: '',
    nguoi_giao: 'Phạm Mạnh Hà',
    chuc_vu_giao: '',
    nguoi_nhan: '',
    chuc_vu_nhan: '',
  });

  useEffect(() => {
    if (id) fetchPhieuGiao();
  }, [id]);

  async function fetchPhieuGiao() {
    setLoading(true);
    try {
      const pghId = Number(id);
      const [pghRes, fileRes] = await Promise.all([
        phieuGiaoHangApi.get(pghId),
        tepDinhKemApi.list('phieu_giao_hang', pghId),
      ]);

      const pghData = pghRes.data;
      if (!pghData) {
        addToast('error', 'Không tìm thấy phiếu giao hàng');
        navigate('/phieu-giao-hang');
        return;
      }

      const pgh = normalizePhieuGiaoHang(pghData as Record<string, unknown>);
      setPhieuGiao(pgh);
      setChiTiet(pgh.chi_tiet || (pghData as { chi_tiet?: PhieuGiaoHangChiTiet[] }).chi_tiet || []);

      if (pgh.hop_dong_id) {
        const dtRes = await dongTienMoiApi.list({ hop_dong_id: String(pgh.hop_dong_id), limit: 9999 });
        setDongTienList((dtRes.data as DongTienMoi[]) || []);
      } else {
        setDongTienList([]);
      }

      setFileList((fileRes.data as TepDinhKem[]) || []);
    } catch {
      addToast('error', 'Không thể tải thông tin phiếu giao hàng');
    } finally {
      setLoading(false);
    }
  }

  function openBbbgModal() {
    if (!phieuGiao) return;
    const year = phieuGiao.ngay_giao
      ? new Date(phieuGiao.ngay_giao).getFullYear()
      : new Date().getFullYear();
    const soPhieu = String(phieuGiao.so_phieu || '').trim();
    // so_phieu đã dạng 49/GH/2026 — không nối thêm năm
    const soBbbg = soPhieu
      ? (/\d{4}\s*$/.test(soPhieu) ? soPhieu : `${soPhieu}/${year}`)
      : ` /${year}`;
    setBbbgForm({
      so_bbbg: soBbbg,
      nguoi_giao: 'Phạm Mạnh Hà',
      chuc_vu_giao: '',
      nguoi_nhan: '',
      chuc_vu_nhan: '',
    });
    setBbbgOpen(true);
  }

  async function handleExportBbbg() {
    if (!phieuGiao) return;
    setExportingBbbg(true);
    try {
      const resp = await apiFetch('/api/xuat-bbbg-excel', {
        method: 'POST',
        body: JSON.stringify({
          phieu_giao_hang_id: phieuGiao.id,
          so_bbbg: bbbgForm.so_bbbg.trim() || undefined,
          nguoi_giao: bbbgForm.nguoi_giao.trim() || undefined,
          chuc_vu_giao: bbbgForm.chuc_vu_giao.trim() || undefined,
          nguoi_nhan: bbbgForm.nguoi_nhan.trim(),
          chuc_vu_nhan: bbbgForm.chuc_vu_nhan.trim(),
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
        throw new Error(err.message || err.error || 'Xuất BBBG thất bại');
      }

      const contentType = resp.headers.get('Content-Type') || '';
      if (contentType.includes('application/json')) {
        const data = await resp.json();
        if (data.savedToDrive) {
          addToast('success', 'Đã lưu biên bản bàn giao vào Drive / Đầu ra');
          setBbbgOpen(false);
          return;
        }
        throw new Error(data.message || data.error || 'Xuất BBBG thất bại');
      }

      const driveWarningRaw = resp.headers.get('X-Drive-Warning');
      const driveWarning = driveWarningRaw ? decodeURIComponent(driveWarningRaw) : '';
      const blob = await resp.blob();
      const cd = resp.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="([^"]+)"/);
      const fileName = match?.[1] || `BBBG_${phieuGiao.so_phieu || phieuGiao.id}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      addToast('success', 'Xuất biên bản bàn giao thành công');
      if (driveWarning) addToast('error', driveWarning);
      setBbbgOpen(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Không thể xuất biên bản bàn giao';
      addToast('error', message);
    } finally {
      setExportingBbbg(false);
    }
  }

  async function handleDelete() {
    if (!phieuGiao) return;
    setDeleting(true);
    try {
      await phieuGiaoHangApi.delete(phieuGiao.id);
      addToast('success', 'Đã xóa phiếu giao hàng');
      navigate('/phieu-giao-hang');
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phiếu giao hàng');
      setDeleting(false);
      setShowDelete(false);
    }
  }

  function formatFileSize(bytes?: number | null): string {
    if (!bytes) return '--';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  const calcItems = useMemo(
    () =>
      chiTiet.map((ct) => ({
        so_luong: Number(ct.so_luong_giao) || 0,
        gia_ban_thuc_te: donGiaChuaVat(ct),
        thue_suat: Number(ct.thue_suat) || 10,
      })),
    [chiTiet],
  );

  const tongTruocVAT = useMemo(() => calcTongTruocVAT(calcItems), [calcItems]);
  const tongVAT = useMemo(() => calcTongVAT(calcItems), [calcItems]);
  const tongSauThue = useMemo(() => calcTongThanhToan(tongTruocVAT, tongVAT, 0), [tongTruocVAT, tongVAT]);

  const vat8 = useMemo(
    () =>
      chiTiet
        .filter((r) => Number(r.thue_suat) === 8)
        .reduce(
          (s, r) => s + calcVAT(calcThanhTienBan(Number(r.so_luong_giao), donGiaChuaVat(r)), 8),
          0,
        ),
    [chiTiet],
  );

  const vat10 = useMemo(
    () =>
      chiTiet
        .filter((r) => Number(r.thue_suat) === 10)
        .reduce(
          (s, r) => s + calcVAT(calcThanhTienBan(Number(r.so_luong_giao), donGiaChuaVat(r)), 10),
          0,
        ),
    [chiTiet],
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải thông tin phiếu giao hàng...</p>
        </div>
      </div>
    );
  }

  if (!phieuGiao) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-sm text-gray-500">Không tìm thấy phiếu giao hàng</p>
        <button onClick={() => navigate('/phieu-giao-hang')} className="btn-secondary">
          Quay lại danh sách
        </button>
      </div>
    );
  }

  if (editing) {
    return (
      <PhieuGiaoHangForm
        mode="edit"
        editId={phieuGiao.id}
        onCancel={() => setEditing(false)}
        onDeleted={() => navigate('/phieu-giao-hang')}
        onSuccess={() => {
          setEditing(false);
          fetchPhieuGiao();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <button onClick={() => navigate('/phieu-giao-hang')}
          className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors" title="Quay lại">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 truncate">{phieuGiao.so_phieu}</h1>
          <p className="mt-0.5 text-sm text-gray-500 truncate">{phieuGiao.khach_hang?.ten_cong_ty || ''}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={openBbbgModal}
            disabled={chiTiet.length === 0}
            title={chiTiet.length === 0 ? 'Chưa có dòng hàng để xuất BBBG' : 'Xuất biên bản bàn giao Excel'}
            className="btn-secondary flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4" /> Xuất BBBG
          </button>
          <button onClick={() => setEditing(true)} className="btn-primary flex items-center gap-2">
            <Pencil className="w-4 h-4" /> Chỉnh sửa
          </button>
          <button
            onClick={() => setShowDelete(true)}
            className="btn-secondary text-red-600 hover:bg-red-50 flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" /> Xóa
          </button>
        </div>
      </div>

      {/* Thong tin phieu */}
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary-600" /> Thông tin phiếu giao hàng
          </h2>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            <div><p className="text-xs font-medium text-gray-500">Số phiếu</p><p className="text-sm font-semibold text-gray-900">{phieuGiao.so_phieu}</p></div>
            <div><p className="text-xs font-medium text-gray-500">Ngày giao</p><p className="text-sm font-semibold text-gray-900">{formatDate(phieuGiao.ngay_giao)}</p></div>
            <div><p className="text-xs font-medium text-gray-500">Khách hàng</p><p className="text-sm font-semibold text-gray-900">{phieuGiao.khach_hang?.ten_cong_ty || '--'}</p></div>
            <div>
              <p className="text-xs font-medium text-gray-500">Hợp đồng</p>
              {phieuGiao.hop_dong ? (
                <Link to={`/hop-dong/${phieuGiao.hop_dong_id}`}
                  className="text-sm font-semibold text-primary-600 hover:text-primary-700">
                  {phieuGiao.hop_dong.so_hop_dong}{phieuGiao.hop_dong.ten_du_an ? ` - ${phieuGiao.hop_dong.ten_du_an}` : ''}
                </Link>
              ) : <p className="text-sm font-semibold text-gray-900">--</p>}
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Giá trị ghi nợ (sau thuế)</p>
              <p className="text-sm font-semibold text-gray-900">
                {formatVND(chiTiet.length > 0 ? tongSauThue : phieuGiao.gia_tri_ghi_no)}
              </p>
            </div>
            <div><p className="text-xs font-medium text-gray-500">Nội dung</p><p className="text-sm font-semibold text-gray-900">{phieuGiao.noi_dung || '--'}</p></div>
            <div><p className="text-xs font-medium text-gray-500">Người tạo</p><p className="text-sm font-semibold text-gray-900">{phieuGiao.nguoi_tao || '--'}</p></div>
            <div><p className="text-xs font-medium text-gray-500">Tạo lúc</p><p className="text-sm font-semibold text-gray-900">{formatDate(phieuGiao.tao_luc) || '--'}</p></div>
          </div>
        </div>
      </div>

      {!phieuGiao.hop_dong_id && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Phiếu giao hàng chưa liên kết hợp đồng. Vui lòng chỉnh sửa và chọn hợp đồng để hiển thị giá và thuế VAT.
        </div>
      )}

      {/* Chi tiet san pham */}
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết sản phẩm giao hàng</h2>
        </div>
        <div className="card-body p-0">
          {chiTiet.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa có sản phẩm nào</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="table-header w-24">Mã VT</th>
                    <th className="table-header w-52 max-w-xs">Tên SP (CSDL)</th>
                    <th className="table-header w-64 max-w-xs">Tên SP theo HĐ</th>
                    <th className="table-header w-16">Đơn vị</th>
                    <th className="table-header w-20 text-right">SL giao</th>
                    <th className="table-header w-32 text-right">Giá bán chưa VAT</th>
                    <th className="table-header w-32 text-right">Thành tiền chưa VAT</th>
                    <th className="table-header w-16 text-right">VAT</th>
                    <th className="table-header">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {chiTiet.map((ct) => {
                    const giaChuaVat = donGiaChuaVat(ct);
                    const thanhTien = calcThanhTienBan(Number(ct.so_luong_giao), giaChuaVat);
                    return (
                      <tr key={ct.id} className="hover:bg-gray-50 transition-colors">
                        <td className="table-cell text-slate-600 whitespace-nowrap">
                          {(ct as { ma_vat_tu?: string }).ma_vat_tu || '—'}
                        </td>
                        <td className="table-cell text-gray-700 break-words whitespace-normal">
                          {(ct as { ten_theo_vat_tu?: string }).ten_theo_vat_tu || '—'}
                        </td>
                        <td className="table-cell font-medium text-gray-900 break-words whitespace-normal">
                          {ct.ten_san_pham || '—'}
                        </td>
                        <td className="table-cell text-gray-500">{ct.don_vi}</td>
                        <td className="table-cell text-right">{formatNumber(ct.so_luong_giao)}</td>
                        <td className="table-cell text-right whitespace-nowrap text-gray-700">
                          {giaChuaVat > 0 ? formatVND(giaChuaVat) : '—'}
                        </td>
                        <td className="table-cell text-right font-semibold text-gray-900 whitespace-nowrap">
                          {thanhTien > 0 ? formatVND(thanhTien) : '—'}
                        </td>
                        <td className="table-cell text-right">{formatPercent(ct.thue_suat)}</td>
                        <td className="table-cell text-gray-500">{ct.ghi_chu || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {chiTiet.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white overflow-hidden max-w-lg ml-auto">
          <div className="divide-y divide-gray-100">
            <div className="flex items-center justify-between px-5 py-3 text-sm">
              <span className="text-gray-500">Tiền hàng (chưa VAT)</span>
              <span className="font-semibold text-gray-900">{formatVND(tongTruocVAT)}</span>
            </div>
            <div className="flex items-center justify-between px-5 py-3 text-sm">
              <span className="text-red-500">Thuế VAT 8%</span>
              <span className="font-semibold text-red-500">{formatVND(vat8)}</span>
            </div>
            <div className="flex items-center justify-between px-5 py-3 text-sm">
              <span className="text-red-500">Thuế VAT 10%</span>
              <span className="font-semibold text-red-500">{formatVND(vat10)}</span>
            </div>
            <div className="flex items-center justify-between px-5 py-4 bg-blue-50">
              <span className="text-sm font-bold text-gray-900 uppercase tracking-wide">Tổng giá trị sau thuế</span>
              <span className="text-xl font-bold text-blue-600">{formatVND(tongSauThue)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Dong tien */}
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-primary-600" /> Dòng tiền liên quan
          </h2>
        </div>
        <div className="card-body p-0">
          {!phieuGiao.hop_dong_id ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa liên kết hợp đồng — không hiển thị dòng tiền</p>
          ) : dongTienList.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa có dòng tiền nào gắn hợp đồng này</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="table-header">Ngày GD</th>
                    <th className="table-header">Mô tả giao dịch</th>
                    <th className="table-header">Hạng mục</th>
                    <th className="table-header text-right">Thu</th>
                    <th className="table-header text-right">Chi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {dongTienList.map((dt) => {
                    const thu = isDongTienThu(dt) ? Number(dt.so_tien) || 0 : 0;
                    const chi = isDongTienChi(dt) ? Number(dt.so_tien) || 0 : 0;
                    return (
                      <tr key={dt.id} className="hover:bg-gray-50 transition-colors">
                        <td className="table-cell text-gray-500 whitespace-nowrap">{formatDateTime(dt.ngay_giao_dich)}</td>
                        <td className="table-cell text-gray-700">{dt.mo_ta_giao_dich || '--'}</td>
                        <td className="table-cell text-gray-500">{dt.ten_hang_muc || '--'}</td>
                        <td className="table-cell text-right font-semibold text-green-600">
                          {thu > 0 ? formatVND(thu) : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="table-cell text-right font-semibold text-red-600">
                          {chi > 0 ? formatVND(chi) : <span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* File dinh kem */}
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <Paperclip className="w-5 h-5 text-primary-600" /> File đính kèm
          </h2>
        </div>
        <div className="card-body p-0">
          {fileList.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa có file đính kèm nào</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {fileList.map((file) => (
                <div key={file.id} className="flex items-center justify-between px-6 py-3 hover:bg-gray-50 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Paperclip className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{file.ten_file}</p>
                      <p className="text-xs text-gray-500">{formatFileSize(file.file_size)}</p>
                    </div>
                  </div>
                  <div className="ml-4 flex items-center gap-2">
                    {file.drive_url && (
                      <a href={file.drive_url} target="_blank" rel="noopener noreferrer"
                        className="text-xs text-primary-600 hover:text-primary-700 font-medium">Mở</a>
                    )}
                    <span className="text-xs text-gray-400 whitespace-nowrap">{formatDate(file.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* BBBG Modal */}
      <Modal
        open={bbbgOpen}
        onOpenChange={(o) => { if (!exportingBbbg) setBbbgOpen(o); }}
        title="Xuất biên bản bàn giao"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              disabled={exportingBbbg}
              onClick={() => setBbbgOpen(false)}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn-primary flex items-center gap-2"
              disabled={exportingBbbg}
              onClick={handleExportBbbg}
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exportingBbbg ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Điền thông tin người giao / nhận rồi xuất file Excel theo mẫu BBBG.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Số BBBG</label>
              <input
                className="input-field w-full"
                value={bbbgForm.so_bbbg}
                onChange={(e) => setBbbgForm((f) => ({ ...f, so_bbbg: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Người giao hàng</label>
              <input
                className="input-field w-full"
                value={bbbgForm.nguoi_giao}
                onChange={(e) => setBbbgForm((f) => ({ ...f, nguoi_giao: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Chức vụ bên giao</label>
              <input
                className="input-field w-full"
                value={bbbgForm.chuc_vu_giao}
                onChange={(e) => setBbbgForm((f) => ({ ...f, chuc_vu_giao: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Người nhận hàng</label>
              <input
                className="input-field w-full"
                value={bbbgForm.nguoi_nhan}
                onChange={(e) => setBbbgForm((f) => ({ ...f, nguoi_nhan: e.target.value }))}
                placeholder="Để trống — khách tự điền"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Chức vụ bên nhận</label>
              <input
                className="input-field w-full"
                value={bbbgForm.chuc_vu_nhan}
                onChange={(e) => setBbbgForm((f) => ({ ...f, chuc_vu_nhan: e.target.value }))}
                placeholder="Để trống — khách tự điền"
              />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={showDelete}
        onOpenChange={setShowDelete}
        title="Xóa phiếu giao hàng"
        description={`Xóa phiếu ${phieuGiao.so_phieu}? Số lượng đã giao trên hợp đồng sẽ được tính lại.`}
        onConfirm={handleDelete}
        confirmText={deleting ? 'Đang xóa...' : 'Xóa'}
        variant="danger"
      />
    </div>
  );
}
