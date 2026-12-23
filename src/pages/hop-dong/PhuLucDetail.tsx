import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { hopDongApi, phieuGiaoHangApi, phuLucHopDongApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { useToastStore } from '../../store/toast';
import { formatDate, formatVND } from '../../lib/utils';
import { buildDaGiaoMapFromPhieuList } from '../../lib/hopDongGiaoHang';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import ChiTietPhuLucBang from '../../components/hop-dong/ChiTietPhuLucBang';
import { dongPhuLucSangChiTietXem } from '../../lib/hopDongPhuLucChiTiet';
import PhuLucForm from './PhuLucForm';
import { ArrowLeft, FileText, Pencil, Trash2 } from 'lucide-react';
import type { HopDong, HopDongChiTiet, PhieuGiaoHang, PhuLucHopDong, PhuLucHopDongChiTiet } from '../../types';

type PhuLucEdit = PhuLucHopDong & { chi_tiet?: PhuLucHopDongChiTiet[] };

export default function PhuLucDetail() {
  const { id, plId } = useParams<{ id: string; plId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const openedEditFromQuery = useRef(false);
  const addToast = useToastStore((s) => s.addToast);
  const [pl, setPl] = useState<PhuLucEdit | null>(null);
  const [hopDong, setHopDong] = useState<HopDong | null>(null);
  const [chiTiet, setChiTiet] = useState<HopDongChiTiet[]>([]);
  const [daGiaoMap, setDaGiaoMap] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cheDoVC, setCheDoVC] = useState(0);
  const [phiVC, setPhiVC] = useState(0);

  async function loadAppendix(appendixId: number) {
    const res = await phuLucHopDongApi.get(appendixId);
    if (!res.data) return null;
    setPl(res.data);
    const hdId = Number(res.data.hop_dong_id || id);
    const [hdRes, pghRes] = await Promise.all([
      hopDongApi.get(hdId),
      phieuGiaoHangApi.byHopDong(hdId),
    ]);
    if (hdRes.data) {
      setHopDong(hdRes.data as HopDong);
      setChiTiet((hdRes.data.chi_tiet || []) as HopDongChiTiet[]);
      setCheDoVC(Number(hdRes.data.che_do_van_chuyen ?? 0));
      setPhiVC(Number(hdRes.data.phi_van_chuyen || 0));
    }
    setDaGiaoMap(buildDaGiaoMapFromPhieuList((pghRes.data || []) as PhieuGiaoHang[]));
    return res.data as PhuLucEdit;
  }

  useEffect(() => {
    if (!plId) return;
    (async () => {
      setLoading(true);
      try {
        const loaded = await loadAppendix(Number(plId));
        if (!loaded) {
          addToast('error', 'Không tìm thấy phụ lục');
          navigate(`/hop-dong/${id}`);
        }
      } catch {
        addToast('error', 'Không thể tải phụ lục');
      } finally {
        setLoading(false);
      }
    })();
  }, [plId, id]);

  useEffect(() => {
    if (openedEditFromQuery.current || loading || !pl || !hopDong) return;
    if (searchParams.get('sua') !== '1') return;
    openedEditFromQuery.current = true;
    setEditing(true);
    setSearchParams({}, { replace: true });
  }, [loading, pl, hopDong, searchParams, setSearchParams]);

  async function handleExport() {
    if (!pl) return;
    setExporting(true);
    try {
      const resp = await apiFetch('/api/xuat-phu-luc-word', {
        method: 'POST',
        body: JSON.stringify({ phu_luc_id: pl.id }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
        throw new Error(err.message || err.error || 'Xuất Word thất bại');
      }
      const contentType = resp.headers.get('Content-Type') || '';
      if (contentType.includes('application/json')) {
        const data = await resp.json();
        if (data.savedToDrive) {
          addToast('success', 'Đã lưu phụ lục Word vào Drive / Đầu ra');
          return;
        }
        throw new Error(data.message || data.error || 'Xuất Word thất bại');
      }
      const driveWarningRaw = resp.headers.get('X-Drive-Warning');
      const driveWarning = driveWarningRaw ? decodeURIComponent(driveWarningRaw) : '';
      const blob = await resp.blob();
      const cd = resp.headers.get('Content-Disposition') || '';
      const utf8Name = cd.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      let fileName = `PLHD_${pl.so_phu_luc}.docx`;
      if (utf8Name) {
        try { fileName = decodeURIComponent(utf8Name); } catch { /* giữ tên mặc định */ }
      } else {
        const match = cd.match(/filename="([^"]+)"/);
        if (match?.[1]) fileName = match[1];
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      addToast('success', 'Xuất phụ lục Word thành công');
      if (driveWarning) addToast('error', driveWarning);
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xuất Word');
    } finally {
      setExporting(false);
    }
  }

  async function handleDelete() {
    if (!pl) return;
    setDeleting(true);
    try {
      await phuLucHopDongApi.delete(pl.id);
      addToast('success', 'Đã xóa phụ lục và hoàn tác khối lượng hợp đồng');
      navigate(`/hop-dong/${pl.hop_dong_id}`);
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phụ lục');
    } finally {
      setDeleting(false);
      setShowDelete(false);
    }
  }

  if (loading || !pl) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
      </div>
    );
  }

  const chiTietPl = pl.chi_tiet || [];

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <button
          onClick={() => navigate(`/hop-dong/${pl.hop_dong_id}`)}
          className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">Phụ lục hợp đồng {pl.so_phu_luc}</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            <Link to={`/hop-dong/${pl.hop_dong_id}`} className="text-primary-600 hover:underline">
              {pl.so_hop_dong}
            </Link>
            {pl.ten_cong_ty ? ` — ${pl.ten_cong_ty}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {!editing ? (
            <button className="btn-secondary flex items-center gap-2" onClick={() => setEditing(true)} disabled={!hopDong}>
              <Pencil className="w-4 h-4" />
              Sửa chi tiết
            </button>
          ) : null}
          <button className="btn-secondary flex items-center gap-2" onClick={handleExport} disabled={exporting}>
            <FileText className="w-4 h-4" />
            {exporting ? 'Đang xuất...' : 'Xuất Word'}
          </button>
          <button
            className="btn-secondary text-red-600 hover:bg-red-50 flex items-center gap-2"
            onClick={() => setShowDelete(true)}
          >
            <Trash2 className="w-4 h-4" />
            Xóa / hoàn tác
          </button>
        </div>
      </div>

      {editing && hopDong ? (
        <PhuLucForm
          mode="edit"
          hopDong={hopDong}
          chiTiet={chiTiet}
          daGiaoMap={daGiaoMap}
          phuLuc={pl}
          onCancel={() => setEditing(false)}
          onSaved={async () => {
            try {
              await loadAppendix(pl.id);
            } catch {
              addToast('error', 'Đã lưu nhưng không tải lại được phụ lục');
            }
            setEditing(false);
          }}
        />
      ) : (
        <>
          <div className="card">
            <div className="card-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-gray-500">Số phụ lục</p>
                <p className="text-sm font-semibold">{pl.so_phu_luc}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Ngày ký</p>
                <p className="text-sm font-semibold">{formatDate(pl.ngay_ky) || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Giá trị PL (sau thuế)</p>
                <p className={`text-sm font-semibold ${Number(pl.gia_tri_phu_luc) >= 0 ? 'text-blue-700' : 'text-red-600'}`}>
                  {formatVND(pl.gia_tri_phu_luc)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Giá trị HĐ sau PL</p>
                <p className="text-sm font-semibold text-primary-600">{formatVND(pl.gia_tri_hd_sau)}</p>
              </div>
              {pl.ly_do ? (
                <div className="sm:col-span-2 lg:col-span-4">
                  <p className="text-xs text-gray-500 mb-1">Lý do</p>
                  <p className="text-sm text-gray-800">{pl.ly_do}</p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="text-lg font-semibold text-gray-900">Chi tiết điều chỉnh</h2>
            </div>
            <div className="card-body p-0">
              <ChiTietPhuLucBang
                mode="view"
                rows={chiTietPl.map((line) => dongPhuLucSangChiTietXem({
                  ...line,
                  clientKey: line.clientKey || (line.id != null ? `id-${line.id}` : undefined),
                }))}
                cheDoVC={cheDoVC}
                phiVC={phiVC}
                emptyText="Chưa có sản phẩm nào"
                sourceLines={chiTietPl}
                vcLines={chiTiet}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-body space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Giá trị HĐ trước PL</span>
                <span className="font-semibold">{formatVND(pl.gia_tri_hd_truoc)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Giá trị phụ lục</span>
                <span className="font-semibold">{formatVND(pl.gia_tri_phu_luc)}</span>
              </div>
              <div className="flex justify-between border-t pt-2">
                <span className="font-semibold">Giá trị HĐ + PL</span>
                <span className="text-lg font-bold text-primary-600">{formatVND(pl.gia_tri_hd_sau)}</span>
              </div>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={showDelete}
        onOpenChange={setShowDelete}
        title="Xóa phụ lục"
        description={`Xóa PLHĐ ${pl.so_phu_luc} và hoàn tác khối lượng của phụ lục này trên hợp đồng? Dữ liệu hợp đồng khác không bị xóa. Nếu dòng đã có phiếu giao hàng, hệ thống sẽ từ chối và không xóa tồn kho đã ghi.`}
        onConfirm={handleDelete}
        confirmText={deleting ? 'Đang xóa...' : 'Xóa và hoàn tác'}
        variant="danger"
      />
    </div>
  );
}
