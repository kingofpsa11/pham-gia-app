import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { hopDongApi, phuLucHopDongApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { useToastStore } from '../../store/toast';
import {
  applyVanChuyenToChiTiet,
  calcGiaBanGoiY,
  formatDate,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
  isoToVN,
  todayVN,
  vnToISO,
} from '../../lib/utils';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import NumInput from '../../components/ui/NumInput';
import VnDateInput from '../../components/ui/VnDateInput';
import ChiTietHopDongXemTable from '../../components/hop-dong/ChiTietHopDongXemTable';
import { dongPhuLucSangChiTietXem } from '../../lib/hopDongPhuLucChiTiet';
import { ArrowLeft, FileText, Pencil, Trash2, X } from 'lucide-react';
import type { PhuLucHopDong, PhuLucHopDongChiTiet } from '../../types';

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
    setDraftLines((pl.chi_tiet || []).map((ct) => ({ ...ct })));
    setEditing(true);
  }

  function patchLine(id: number | undefined, patch: Partial<PhuLucHopDongChiTiet>) {
    setDraftLines((rows) => rows.map((r) => {
      if (r.id !== id) return r;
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

  async function handleSaveEdit() {
    if (!pl) return;
    if (draftLines.some((r) => !String(r.ten_san_pham || '').trim())) {
      addToast('warning', 'Tên sản phẩm không được để trống');
      return;
    }
    setSaving(true);
    try {
      const res = await phuLucHopDongApi.update(pl.id, {
        ngay_ky: vnToISO(draftNgayKy),
        ly_do: draftLyDo.trim(),
        chi_tiet: draftLines.map((r) => ({
          id: r.id,
          ten_san_pham: r.ten_san_pham.trim(),
          don_vi: r.don_vi || '',
          don_gia_von: Number(r.don_gia_von) || 0,
          gia_ban_thuc_te: Number(r.gia_ban_thuc_te) || 0,
          thue_suat: Number(r.thue_suat) || 0,
          chenh_lech_phan_tram: Number(r.chenh_lech_phan_tram) || 0,
          gia_hop_dong: Number(r.gia_hop_dong) || 0,
        })),
      });
      setPl(res.data);
      setEditing(false);
      addToast('success', 'Đã cập nhật nội dung phụ lục và dòng hàng trên hợp đồng');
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
  const loaiLabel: Record<string, string> = { tang: 'Tăng', giam: 'Giảm', moi: 'Hàng mới' };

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
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết điều chỉnh</h2>
        </div>
        <div className="card-body p-0">
          {chiTiet.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa có sản phẩm nào</p>
          ) : !editing ? (
            <ChiTietHopDongXemTable
              rows={chiTiet.map(dongPhuLucSangChiTietXem)}
              cheDoVC={cheDoVC}
              phiVC={phiVC}
              emptyText="Chưa có sản phẩm nào"
            />
          ) : (
            <div className="overflow-x-auto px-2 pb-2">
              <table className="chi-tiet-compact chi-tiet-spaced !text-[13px] [&_th]:!text-[13px] [&_th]:!leading-tight [&_th]:!px-0.5 [&_th]:!normal-case [&_th]:!tracking-normal [&_td]:!text-[13px] [&_td]:!px-0.5 w-full min-w-[960px]">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200">
                    <th className="text-left text-gray-600">Mã VT</th>
                    <th className="text-left text-gray-600">Tên sản phẩm</th>
                    <th className="text-left text-gray-600">Tên sản phẩm trên hợp đồng</th>
                    <th className="text-center text-gray-600">Đơn vị</th>
                    <th className="text-right text-gray-600">Số lượng</th>
                    <th className="text-right text-gray-600">Đơn giá vốn</th>
                    <th className="text-right text-gray-600">Giá bán (chưa VC)</th>
                    <th className="text-right text-gray-600">Giá bán (gồm VC)</th>
                    <th className="text-right text-gray-600">Lãi (%)</th>
                    <th className="text-right text-gray-600">Chênh lệch (%)</th>
                    <th className="text-right text-gray-600">Giá hợp đồng</th>
                    <th className="text-right text-gray-600">Thành tiền</th>
                    <th className="text-right text-gray-600">VAT</th>
                  </tr>
                </thead>
                <tbody>
                  {applyVanChuyenToChiTiet(
                    chiTiet.map((ct) => ({
                      ...dongPhuLucSangChiTietXem(ct),
                      gia_ban_thuc_te: Number(ct.gia_ban_thuc_te) || 0,
                      gia_ban_chua_van_chuyen:
                        Number(ct.gia_ban_thuc_te) || Number(ct.gia_ban_thuc_te) || 0,
                    })),
                    cheDoVC,
                    phiVC,
                  ).map((ctRow) => {
                    const ct = chiTiet.find((r) => r.id === ctRow.id)!;
                    const sl = Number(ct.so_luong_thay_doi || 0);
                    const delta = sl;
                    const giaHD = Number(ct.gia_hop_dong || 0);
                    const giaBan = Number(ct.gia_ban_thuc_te || 0);
                    const giaVon = Number(ct.don_gia_von || 0);
                    const giaChua =
                      Number(ctRow.gia_ban_chua_van_chuyen) ||
                      Number(ctRow.gia_ban_thuc_te) ||
                      giaBan;
                    const giaBanCoVc = Number(ctRow.gia_ban_thuc_te) || giaChua;
                    const thanhTien = sl * giaHD;
                    const giaBanThuan = giaBanThuanChoLoiNhuan(ctRow, cheDoVC);
                    const laiDonGia = giaBanThuan - giaVon;
                    const laiPct = giaVon > 0 ? Math.round((laiDonGia / giaVon) * 100 * 10) / 10 : 0;
                    return (
                      <tr key={ct.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                        <td className="chi-tiet-name align-middle font-medium text-slate-600">
                          {ct.ma_vat_tu || '—'}
                        </td>
                        <td className="chi-tiet-name text-gray-700">{ct.ten_theo_vat_tu || '—'}</td>
                        <td className="chi-tiet-name font-medium text-gray-900">
                          <input
                            className="input-field w-full min-w-[140px]"
                            value={ct.ten_san_pham}
                            onChange={(e) => patchLine(ct.id, { ten_san_pham: e.target.value })}
                          />
                          <div
                            className={`text-[12px] font-semibold mt-0.5 leading-snug ${
                              ct.loai === 'giam'
                                ? 'text-red-600'
                                : ct.loai === 'moi'
                                  ? 'text-blue-700'
                                  : 'text-green-700'
                            }`}
                          >
                            {loaiLabel[ct.loai] || ct.loai}
                            {delta !== 0 ? ` ${delta > 0 ? '+' : ''}${formatNumber(delta)}` : ''}
                          </div>
                        </td>
                        <td className="text-center text-gray-500">
                          <input
                            className="input-field w-16 text-center"
                            value={ct.don_vi || ''}
                            onChange={(e) => patchLine(ct.id, { don_vi: e.target.value })}
                          />
                        </td>
                        <td className="num-col">{formatNumber(sl)}</td>
                        <td className="num-col">
                          <NumInput
                            value={giaVon}
                            onChange={(v) => patchLine(ct.id, { don_gia_von: v })}
                            format="money"
                            className="input-field w-24 text-right"
                          />
                        </td>
                        <td className="num-col">{formatVND(giaChua)}</td>
                        <td className="num-col">
                          <NumInput
                            value={giaBanCoVc}
                            onChange={(v) => patchLine(ct.id, { gia_ban_thuc_te: v })}
                            format="money"
                            className="input-field w-24 text-right font-semibold text-blue-700"
                          />
                        </td>
                        <td
                          className={`num-col font-medium ${
                            laiPct >= 0 ? 'text-green-600' : 'text-red-500'
                          }`}
                        >
                          {laiPct}%
                        </td>
                        <td className="num-col">
                          <NumInput
                            value={Number(ct.chenh_lech_phan_tram) || 0}
                            onChange={(v) => patchLine(ct.id, { chenh_lech_phan_tram: v })}
                            className="input-field w-16 text-right"
                          />
                        </td>
                        <td className="num-col">
                          <NumInput
                            value={giaHD}
                            onChange={(v) => patchLine(ct.id, { gia_hop_dong: v })}
                            format="money"
                            className="input-field w-24 text-right"
                          />
                        </td>
                        <td className="num-col font-semibold text-gray-900">{formatVND(thanhTien)}</td>
                        <td className="num-col">
                          <select
                            value={Number(ct.thue_suat) || 0}
                            onChange={(e) => patchLine(ct.id, { thue_suat: Number(e.target.value) })}
                            className="w-full px-1 py-1 text-xs text-center border border-gray-200 rounded bg-white"
                          >
                            <option value={0}>0%</option>
                            <option value={8}>8%</option>
                            <option value={10}>10%</option>
                          </select>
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
        description={`Xóa PLHĐ ${pl.so_phu_luc} và hoàn tác khối lượng về trước khi lập phụ lục? Chỉ xóa được phụ lục mới nhất.`}
        onConfirm={handleDelete}
        confirmText={deleting ? 'Đang xóa...' : 'Xóa và hoàn tác'}
        variant="danger"
      />
    </div>
  );
}
