import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { hopDongApi, phuLucHopDongApi, vatTuApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { useToastStore } from '../../store/toast';
import { calcGiaBanGoiY, formatDate, formatVND, isoToVN, todayVN, vnToISO } from '../../lib/utils';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import VnDateInput from '../../components/ui/VnDateInput';
import ChiTietPhuLucBang from '../../components/hop-dong/ChiTietPhuLucBang';
import { dongPhuLucSangChiTietXem } from '../../lib/hopDongPhuLucChiTiet';
import { ArrowLeft, FileText, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { PhuLucHopDong, PhuLucHopDongChiTiet, VatTu } from '../../types';

function roundGia1K(value: number): number {
  return Math.round(value / 1000) * 1000;
}

function giaHopDongFromBanVaChenh(giaBan: number, chenhPct: number): number {
  return roundGia1K(calcGiaBanGoiY(giaBan, Number(chenhPct) || 0));
}

function chenhFromGiaHd(giaHD: number, giaBan: number): number {
  if (giaBan <= 0) return 0;
  return Math.round(((Number(giaHD) - giaBan) / giaBan) * 100 * 100) / 100;
}

export default function PhuLucDetail() {
  const { id, plId } = useParams<{ id: string; plId: string }>();
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const [pl, setPl] = useState<(PhuLucHopDong & { chi_tiet?: PhuLucHopDongChiTiet[] }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftNgayKy, setDraftNgayKy] = useState('');
  const [draftLyDo, setDraftLyDo] = useState('');
  const [draftLines, setDraftLines] = useState<PhuLucHopDongChiTiet[]>([]);
  const [cheDoVC, setCheDoVC] = useState(0);
  const [phiVC, setPhiVC] = useState(0);
  const [vatTuList, setVatTuList] = useState<VatTu[]>([]);
  const [deleteLineKey, setDeleteLineKey] = useState<string | null>(null);
  useEffect(() => {
    if (!plId) return;
    (async () => {
      setLoading(true);
      try {
        const res = await phuLucHopDongApi.get(Number(plId));
        if (!res.data) {
          addToast('error', 'Không tìm thấy phụ lục');
          navigate(`/hop-dong/${id}`);
          return;
        }
        setPl(res.data);
        try {
          const hdRes = await hopDongApi.get(Number(res.data.hop_dong_id || id));
          setCheDoVC(Number(hdRes.data?.che_do_van_chuyen ?? 0));
          setPhiVC(Number(hdRes.data?.phi_van_chuyen || 0));
        } catch {
          setCheDoVC(0);
          setPhiVC(0);
        }
      } catch {
        addToast('error', 'Không thể tải phụ lục');
      } finally {
        setLoading(false);
      }
    })();
  }, [plId, id]);

  useEffect(() => {
    vatTuApi.list({ limit: 5000 })
      .then(({ data }) => setVatTuList((data as VatTu[]) || []))
      .catch(() => setVatTuList([]));
  }, []);

  function lineKey(line: PhuLucHopDongChiTiet) {
    return line.clientKey || (line.id != null ? `id-${line.id}` : '');
  }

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

  function startEdit() {
    if (!pl) return;
    setDraftNgayKy(pl.ngay_ky ? isoToVN(String(pl.ngay_ky).slice(0, 10)) : todayVN());
    setDraftLyDo(pl.ly_do || '');
    setDraftLines((pl.chi_tiet || []).map((ct) => ({ ...ct, clientKey: ct.id != null ? `id-${ct.id}` : crypto.randomUUID() })));
    setEditing(true);
  }

  function patchLine(key: string, patch: Partial<PhuLucHopDongChiTiet>) {
    setDraftLines((rows) => rows.map((r) => {
      if (lineKey(r) !== key) return r;
      const next = { ...r, ...patch };
      const giaBan = Number(next.gia_ban_thuc_te) || 0;
      if ('gia_hop_dong' in patch && !('chenh_lech_phan_tram' in patch) && !('gia_ban_thuc_te' in patch)) {
        next.chenh_lech_phan_tram = chenhFromGiaHd(Number(next.gia_hop_dong) || 0, giaBan);
      } else if ('chenh_lech_phan_tram' in patch || 'gia_ban_thuc_te' in patch) {
        next.gia_hop_dong = giaHopDongFromBanVaChenh(giaBan, Number(next.chenh_lech_phan_tram) || 0);
      }
      return next;
    }));
  }

  function addDraftLine() {
    const key = crypto.randomUUID();
    setDraftLines((rows) => [
      ...rows,
      {
        clientKey: key,
        loai: 'moi',
        ten_san_pham: '',
        vat_tu_id: null,
        ma_vat_tu: '',
        ten_theo_vat_tu: '',
        don_vi: '',
        so_luong_cu: 0,
        so_luong_thay_doi: 1,
        so_luong_moi: 1,
        don_gia_von: 0,
        gia_ban_thuc_te: 0,
        thue_suat: 10,
        chenh_lech_phan_tram: 0,
        gia_hop_dong: 0,
      },
    ]);
  }

  function pickVatTu(key: string, picked?: VatTu | null) {
    setDraftLines((rows) => rows.map((r) => {
      if (lineKey(r) !== key) return r;
      if (!picked) return { ...r, vat_tu_id: null, ma_vat_tu: '' };
      const ten = picked.ten_vat_tu || picked.ten_theo_hop_dong_mua || '';
      return {
        ...r,
        vat_tu_id: Number(picked.id) || null,
        ma_vat_tu: picked.ma_vat_tu || '',
        ten_theo_vat_tu: ten,
        ten_san_pham: r.ten_san_pham.trim() ? r.ten_san_pham : ten,
        don_vi: picked.don_vi_tinh || r.don_vi,
      };
    }));
  }

  async function handleSaveEdit() {
    if (!pl) return;
    if (draftLines.some((r) => !String(r.ten_san_pham || '').trim())) {
      addToast('warning', 'Tên sản phẩm không được để trống');
      return;
    }
    if (draftLines.some((r) => !Number(r.so_luong_thay_doi))) {
      addToast('warning', 'Số lượng thay đổi của mỗi dòng phải khác 0');
      return;
    }
    setSaving(true);
    try {
      const res = await phuLucHopDongApi.update(pl.id, {
        ngay_ky: vnToISO(draftNgayKy),
        ly_do: draftLyDo.trim(),
        chi_tiet: draftLines.map((r) => ({
          id: r.id,
          hop_dong_chi_tiet_id: r.hop_dong_chi_tiet_id,
          ten_san_pham: r.ten_san_pham.trim(),
          vat_tu_id: r.vat_tu_id,
          ten_theo_vat_tu: r.ten_theo_vat_tu || r.ten_san_pham.trim(),
          don_vi: r.don_vi || '',
          so_luong_thay_doi: Number(r.so_luong_thay_doi) || 0,
          don_gia_von: Number(r.don_gia_von) || 0,
          gia_ban_thuc_te: Number(r.gia_ban_thuc_te) || 0,
          thue_suat: Number(r.thue_suat) || 0,
          chenh_lech_phan_tram: Number(r.chenh_lech_phan_tram) || 0,
          gia_hop_dong: Number(r.gia_hop_dong) || 0,
        })),
      });
      setPl(res.data);
      setEditing(false);
      addToast('success', 'Đã cập nhật phụ lục và dòng hàng trên hợp đồng');
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : 'Không thể lưu phụ lục');
    } finally {
      setSaving(false);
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

  const chiTiet = editing ? draftLines : (pl.chi_tiet || []);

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
          {editing ? (
            <>
              <button className="btn-primary flex items-center gap-2" onClick={handleSaveEdit} disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu chi tiết'}
              </button>
              <button className="btn-secondary flex items-center gap-2" onClick={() => setEditing(false)} disabled={saving}>
                <X className="w-4 h-4" />
                Hủy
              </button>
            </>
          ) : (
            <button className="btn-secondary flex items-center gap-2" onClick={startEdit}>
              <Pencil className="w-4 h-4" />
              Sửa chi tiết
            </button>
          )}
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

      <div className="card">
        <div className="card-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-gray-500">Số phụ lục</p>
            <p className="text-sm font-semibold">{pl.so_phu_luc}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Ngày ký</p>
            {editing ? (
              <VnDateInput value={draftNgayKy} onChange={setDraftNgayKy} />
            ) : (
              <p className="text-sm font-semibold">{formatDate(pl.ngay_ky) || '—'}</p>
            )}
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
          {(editing || pl.ly_do) && (
            <div className="sm:col-span-2 lg:col-span-4">
              <p className="text-xs text-gray-500 mb-1">Lý do</p>
              {editing ? (
                <input className="input-field w-full" value={draftLyDo} onChange={(e) => setDraftLyDo(e.target.value)} />
              ) : (
                <p className="text-sm text-gray-800">{pl.ly_do}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết điều chỉnh</h2>
          {editing ? (
            <button type="button" className="btn-secondary flex items-center gap-1.5 text-sm" onClick={addDraftLine}>
              <Plus className="w-4 h-4" />
              Thêm hàng mới
            </button>
          ) : null}
        </div>
        <div className="card-body p-0">
          <ChiTietPhuLucBang
            mode={editing ? 'edit' : 'view'}
            rows={chiTiet.map((line) => dongPhuLucSangChiTietXem({
              ...line,
              clientKey: line.clientKey || (line.id != null ? `id-${line.id}` : undefined),
            }))}
            cheDoVC={cheDoVC}
            phiVC={phiVC}
            emptyText="Chưa có sản phẩm nào"
            sourceLines={editing ? draftLines : (pl.chi_tiet || [])}
            onPatchLine={editing ? patchLine : undefined}
            onDeleteLine={(key) => setDeleteLineKey(key)}
            onPickVatTu={editing ? pickVatTu : undefined}
            vatTuList={vatTuList}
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

      <ConfirmDialog
        open={showDelete}
        onOpenChange={setShowDelete}
        title="Xóa phụ lục"
        description={`Xóa PLHĐ ${pl.so_phu_luc} và hoàn tác khối lượng của phụ lục này trên hợp đồng? Dữ liệu hợp đồng khác không bị xóa. Nếu dòng đã có phiếu giao hàng, hệ thống sẽ từ chối và không xóa tồn kho đã ghi.`}
        onConfirm={handleDelete}
        confirmText={deleting ? 'Đang xóa...' : 'Xóa và hoàn tác'}
        variant="danger"
      />
      <ConfirmDialog
        open={Boolean(deleteLineKey)}
        onOpenChange={(open) => { if (!open) setDeleteLineKey(null); }}
        title="Xóa dòng phụ lục"
        description="Xóa dòng này khỏi phụ lục và hoàn tác khối lượng tương ứng trên hợp đồng? Các dòng hợp đồng khác giữ nguyên. Nếu dòng đã giao hàng, hệ thống sẽ từ chối."
        onConfirm={() => {
          if (!deleteLineKey || !pl) return;
          if (editing) {
            setDraftLines((rows) => rows.filter((r) => lineKey(r) !== deleteLineKey));
            setDeleteLineKey(null);
            return;
          }
          const nextLines = (pl.chi_tiet || []).filter((r) => lineKey(r) !== deleteLineKey);
          setSaving(true);
          phuLucHopDongApi.update(pl.id, {
            chi_tiet: nextLines.map((r) => ({
              id: r.id,
              hop_dong_chi_tiet_id: r.hop_dong_chi_tiet_id,
              ten_san_pham: r.ten_san_pham,
              vat_tu_id: r.vat_tu_id,
              ten_theo_vat_tu: r.ten_theo_vat_tu || r.ten_san_pham,
              don_vi: r.don_vi || '',
              so_luong_thay_doi: Number(r.so_luong_thay_doi) || 0,
              don_gia_von: Number(r.don_gia_von) || 0,
              gia_ban_thuc_te: Number(r.gia_ban_thuc_te) || 0,
              thue_suat: Number(r.thue_suat) || 0,
              chenh_lech_phan_tram: Number(r.chenh_lech_phan_tram) || 0,
              gia_hop_dong: Number(r.gia_hop_dong) || 0,
            })),
          }).then((res) => {
            setPl(res.data);
            addToast('success', 'Đã xóa dòng phụ lục và hoàn tác khối lượng trên hợp đồng');
          }).catch((err: unknown) => {
            addToast('error', err instanceof Error ? err.message : 'Không thể xóa dòng phụ lục');
          }).finally(() => {
            setSaving(false);
            setDeleteLineKey(null);
          });
        }}
        confirmText="Xóa dòng"
        variant="danger"
      />
    </div>
  );
}
