import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { phuLucHopDongApi, vatTuApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { formatNumber, formatVND, isoToVN, todayVN, vnToISO } from '../../lib/utils';
import VnDateInput from '../../components/ui/VnDateInput';
import NumInput from '../../components/ui/NumInput';
import ChiTietPhuLucBang from '../../components/hop-dong/ChiTietPhuLucBang';
import KeThuaChiTietHopDongModal from '../../components/hop-dong/KeThuaChiTietHopDongModal';
import { dongPhuLucSangChiTietXem, phanBoPhiVanChuyenPhuLuc, tongVcPhanBoPhuLuc } from '../../lib/hopDongPhuLucChiTiet';
import { CopyPlus, Plus, Save } from 'lucide-react';
import type { HopDong, HopDongChiTiet, PhuLucHopDong, PhuLucHopDongChiTiet, VatTu } from '../../types';

type PhuLucEdit = PhuLucHopDong & { chi_tiet?: PhuLucHopDongChiTiet[] };

function lineKey(line: PhuLucHopDongChiTiet) {
  return line.clientKey || (line.id != null ? `id-${line.id}` : '');
}

function lineGiaTri(sl: number, gia: number, thue: number) {
  const base = sl * gia;
  return base + (base * (Number(thue) || 0)) / 100;
}

function emptyNewLine(): PhuLucHopDongChiTiet {
  const key = crypto.randomUUID();
  return {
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
  };
}

function inheritedLineFromContract(ct: HopDongChiTiet): PhuLucHopDongChiTiet {
  const soLuongCu = Number(ct.so_luong) || 0;
  return {
    clientKey: `hdct-${ct.id}`,
    hop_dong_chi_tiet_id: Number(ct.id),
    loai: 'tang',
    ten_san_pham: ct.ten_san_pham,
    vat_tu_id: ct.vat_tu_id ?? null,
    ma_vat_tu: ct.ma_vat_tu || '',
    ten_theo_vat_tu: ct.ten_theo_vat_tu || ct.ten_san_pham,
    don_vi: ct.don_vi || '',
    so_luong_cu: soLuongCu,
    so_luong_thay_doi: 0,
    so_luong_moi: soLuongCu,
    don_gia_von: Number(ct.don_gia_von) || 0,
    gia_ban_thuc_te: Number(ct.gia_ban_thuc_te) || 0,
    thue_suat: Number(ct.thue_suat) || 0,
    chenh_lech_phan_tram: Number(ct.chenh_lech_phan_tram) || 0,
    gia_hop_dong: Number(ct.gia_hop_dong) || 0,
  };
}

function isBlankNewLine(line: PhuLucHopDongChiTiet) {
  return line.loai === 'moi' && !line.id && !line.vat_tu_id && !String(line.ten_san_pham || '').trim();
}

function savedInheritedLines(appendixLines: PhuLucHopDongChiTiet[]): PhuLucHopDongChiTiet[] {
  return appendixLines
    .filter((line) => line.loai !== 'moi')
    .map((line) => ({
      ...line,
      clientKey: line.id != null ? `id-${line.id}` : crypto.randomUUID(),
    }));
}

export default function PhuLucForm({
  mode,
  hopDong,
  chiTiet,
  daGiaoMap,
  phuLuc,
  onCancel,
  onSaved,
}: {
  mode: 'create' | 'edit';
  hopDong: HopDong;
  chiTiet: HopDongChiTiet[];
  daGiaoMap: Record<number, number>;
  phuLuc?: PhuLucEdit | null;
  onCancel?: () => void;
  onSaved?: (saved: PhuLucEdit) => void;
}) {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const appendixLines = phuLuc?.chi_tiet || [];
  const [ngayKy, setNgayKy] = useState(
    mode === 'edit' && phuLuc?.ngay_ky ? isoToVN(String(phuLuc.ngay_ky).slice(0, 10)) : todayVN(),
  );
  const [lyDo, setLyDo] = useState(mode === 'edit' ? phuLuc?.ly_do || '' : '');
  const [phiVanChuyen, setPhiVanChuyen] = useState(
    mode === 'edit' ? Number(phuLuc?.phi_van_chuyen) || 0 : 0,
  );
  const [saving, setSaving] = useState(false);
  const [vatTuList, setVatTuList] = useState<VatTu[]>([]);
  const [showInherit, setShowInherit] = useState(false);
  const [inherited, setInherited] = useState<PhuLucHopDongChiTiet[]>(() =>
    mode === 'edit' ? savedInheritedLines(appendixLines) : [],
  );
  const [news, setNews] = useState<PhuLucHopDongChiTiet[]>(() =>
    mode === 'edit'
      ? appendixLines
          .filter((line) => line.loai === 'moi')
          .map((line) => ({ ...line, clientKey: line.id != null ? `id-${line.id}` : crypto.randomUUID() }))
      : [emptyNewLine()],
  );

  const inheritedIds = useMemo(() => {
    const ids = new Set<number>();
    for (const row of [...inherited, ...news]) {
      const id = Number(row.hop_dong_chi_tiet_id);
      if (id > 0) ids.add(id);
    }
    return ids;
  }, [inherited, news]);

  function inheritSelected(selected: HopDongChiTiet[]) {
    setInherited((rows) => {
      const existing = new Set(rows.map((row) => Number(row.hop_dong_chi_tiet_id)));
      const added = selected
        .filter((ct) => ct.id && !existing.has(Number(ct.id)) && !inheritedIds.has(Number(ct.id)))
        .map(inheritedLineFromContract);
      return [...rows, ...added];
    });
    setNews((rows) => rows.filter((row) => !isBlankNewLine(row)));
  }

  useEffect(() => {
    vatTuApi.list({ limit: 5000 })
      .then(({ data }) => setVatTuList((data as VatTu[]) || []))
      .catch(() => setVatTuList([]));
  }, []);

  function patchLine(key: string, patch: Partial<PhuLucHopDongChiTiet>) {
    if (news.some((row) => lineKey(row) === key)) {
      setNews((rows) => rows.map((row) => {
        if (lineKey(row) !== key) return row;
        const next = { ...row, ...patch };
        next.so_luong_moi = Number(next.so_luong_thay_doi) || 0;
        return next;
      }));
      return;
    }
    setInherited((rows) => rows.map((row) => {
      if (lineKey(row) !== key) return row;
      const delta = patch.so_luong_thay_doi != null ? Number(patch.so_luong_thay_doi) || 0 : Number(row.so_luong_thay_doi) || 0;
      return {
        ...row,
        so_luong_thay_doi: delta,
        so_luong_moi: (Number(row.so_luong_cu) || 0) + delta,
        loai: delta < 0 ? 'giam' : 'tang',
      };
    }));
  }

  function applyVatTuPick(key: string, picked?: VatTu | null) {
    setNews((rows) => rows.map((row) => {
      if (lineKey(row) !== key) return row;
      if (!picked) return { ...row, vat_tu_id: null, ma_vat_tu: '' };
      const ten = picked.ten_vat_tu || picked.ten_theo_hop_dong_mua || '';
      return {
        ...row,
        vat_tu_id: Number(picked.id) || null,
        ma_vat_tu: picked.ma_vat_tu || '',
        ten_theo_vat_tu: ten,
        ten_san_pham: ten,
        don_vi: picked.don_vi_tinh || row.don_vi,
      };
    }));
  }

  const changedInherited = inherited.filter((row) => Number(row.so_luong_thay_doi) !== 0);
  const validNews = news.filter((row) => String(row.ten_san_pham || '').trim() && Number(row.so_luong_thay_doi) > 0);

  const giaTriPhuLuc = useMemo(() => {
    const fromOld = changedInherited.reduce(
      (sum, row) => sum + lineGiaTri(Number(row.so_luong_thay_doi) || 0, Number(row.gia_hop_dong) || 0, Number(row.thue_suat) || 0),
      0,
    );
    const fromNew = validNews.reduce(
      (sum, row) => sum + lineGiaTri(Number(row.so_luong_thay_doi) || 0, Number(row.gia_hop_dong) || 0, Number(row.thue_suat) || 0),
      0,
    );
    return fromOld + fromNew;
  }, [changedInherited, validNews]);

  const giaTriHdTruoc = useMemo(() => {
    if (mode === 'edit' && phuLuc) return Number(phuLuc.gia_tri_hd_truoc) || 0;
    return chiTiet.reduce(
      (sum, ct) => sum + lineGiaTri(Number(ct.so_luong) || 0, Number(ct.gia_hop_dong) || 0, Number(ct.thue_suat) || 0),
      0,
    );
  }, [chiTiet, mode, phuLuc]);

  function cancel() {
    if (onCancel) onCancel();
    else navigate(`/hop-dong/${hopDong.id}`);
  }

  async function handleSave() {
    for (const row of changedInherited) {
      const moi = (Number(row.so_luong_cu) || 0) + (Number(row.so_luong_thay_doi) || 0);
      if (moi < 0) {
        addToast('warning', `"${row.ten_san_pham}": số lượng mới không được âm`);
        return;
      }
      const daGiao = daGiaoMap[Number(row.hop_dong_chi_tiet_id)] || 0;
      if (moi + 1e-9 < daGiao) {
        addToast('warning', `"${row.ten_san_pham}": không giảm dưới số đã giao (${formatNumber(daGiao, 2)})`);
        return;
      }
    }
    if (news.some((row) => String(row.ten_san_pham || '').trim() && !(Number(row.so_luong_thay_doi) > 0))) {
      addToast('warning', 'Hàng mới phải có số lượng lớn hơn 0');
      return;
    }
    if (changedInherited.length === 0 && validNews.length === 0) {
      addToast('warning', 'Nhập số lượng thay đổi hoặc thêm hàng mới');
      return;
    }

    const chi_tiet = [
      ...changedInherited.map((row) => ({
        id: row.id,
        hop_dong_chi_tiet_id: row.hop_dong_chi_tiet_id,
        ten_san_pham: row.ten_san_pham,
        vat_tu_id: row.vat_tu_id,
        ten_theo_vat_tu: row.ten_theo_vat_tu || row.ten_san_pham,
        don_vi: row.don_vi || '',
        so_luong_thay_doi: Number(row.so_luong_thay_doi) || 0,
        don_gia_von: Number(row.don_gia_von) || 0,
        gia_ban_thuc_te: Number(row.gia_ban_thuc_te) || 0,
        thue_suat: Number(row.thue_suat) || 0,
        chenh_lech_phan_tram: Number(row.chenh_lech_phan_tram) || 0,
        gia_hop_dong: Number(row.gia_hop_dong) || 0,
      })),
      ...validNews.map((row) => ({
        id: row.id,
        ten_san_pham: row.ten_san_pham.trim(),
        vat_tu_id: row.vat_tu_id,
        ten_theo_vat_tu: (row.ten_theo_vat_tu || row.ten_san_pham).trim(),
        don_vi: (row.don_vi || '').trim(),
        so_luong_thay_doi: Number(row.so_luong_thay_doi) || 0,
        gia_hop_dong: Number(row.gia_hop_dong) || 0,
        gia_ban_thuc_te: Number(row.gia_ban_thuc_te) || 0,
        don_gia_von: Number(row.don_gia_von) || 0,
        thue_suat: Number(row.thue_suat) || 0,
        chenh_lech_phan_tram: Number(row.chenh_lech_phan_tram) || 0,
      })),
    ];

    setSaving(true);
    try {
      if (mode === 'edit' && phuLuc) {
        const res = await phuLucHopDongApi.update(phuLuc.id, {
          ngay_ky: vnToISO(ngayKy),
          ly_do: lyDo.trim(),
          phi_van_chuyen: phiVanChuyen,
          chi_tiet,
        });
        addToast('success', 'Đã cập nhật phụ lục và dòng hàng trên hợp đồng');
        onSaved?.(res.data);
      } else {
        const res = await phuLucHopDongApi.create(hopDong.id, {
          ngay_ky: vnToISO(ngayKy),
          ly_do: lyDo.trim(),
          phi_van_chuyen: phiVanChuyen,
          chi_tiet,
        });
        addToast('success', `Đã lập PLHĐ ${res.data?.so_phu_luc || ''} và cập nhật khối lượng hợp đồng`);
        navigate(`/hop-dong/${hopDong.id}/phu-luc/${res.data.id}`);
      }
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : mode === 'edit' ? 'Không thể lưu phụ lục' : 'Không thể tạo phụ lục');
    } finally {
      setSaving(false);
    }
  }

  const cheDoVC = Number(hopDong.che_do_van_chuyen) || 0;
  const formLines = [...inherited, ...news];
  const newLineKeys = new Set(news.map((line) => lineKey(line)));
  const allocatedLines = phanBoPhiVanChuyenPhuLuc(formLines, cheDoVC, phiVanChuyen);
  const tongVcPhanBo = tongVcPhanBoPhuLuc(formLines, allocatedLines);

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Thông tin phụ lục</h2>
        </div>
        <div className="card-body flex flex-col gap-4 md:flex-row md:items-end md:gap-4">
          <div className="md:w-44 shrink-0">
            <label className="block text-sm font-medium text-gray-700 mb-1">Ngày ký</label>
            <VnDateInput value={ngayKy} onChange={setNgayKy} />
          </div>
          <div className="flex-1 min-w-0">
            <label className="block text-sm font-medium text-gray-700 mb-1">Căn cứ / lý do điều chỉnh</label>
            <input
              className="input-field w-full"
              value={lyDo}
              onChange={(e) => setLyDo(e.target.value)}
              placeholder="VD: Căn cứ nhu cầu bổ sung thiết bị của bên mua"
            />
          </div>
          <div className="md:w-56 shrink-0">
            <label className="block text-sm font-medium text-gray-700 mb-1">Phí vận chuyển (giá vốn)</label>
            <NumInput
              value={phiVanChuyen}
              onChange={setPhiVanChuyen}
              className="input-field text-sm text-right w-full"
              min={0}
              isInteger
              format="money"
              disabled={cheDoVC === 0}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết điều chỉnh</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {mode === 'create'
              ? 'Chi tiết điều chỉnh có một dòng trống. Kế thừa sản phẩm từ chi tiết hợp đồng, rồi chỉ nhập số lượng tăng hoặc giảm. Số dương = tăng, số âm = giảm.'
              : 'Hiện các dòng đã lưu của phụ lục. Chỉ nhập số lượng tăng hoặc giảm. Số dương = tăng, số âm = giảm.'}
          </p>
        </div>
        <div className="card-body p-0">
          <ChiTietPhuLucBang
            mode="edit"
            rows={formLines.map((line) => dongPhuLucSangChiTietXem(line))}
            cheDoVC={cheDoVC}
            phiVC={phiVanChuyen}
            emptyText="Chưa có dòng điều chỉnh"
            sourceLines={formLines}
            onPatchLine={patchLine}
            onDeleteLine={(key) => setNews((rows) => {
              const next = rows.filter((row) => lineKey(row) !== key);
              if (mode === 'create' && inherited.length === 0 && next.length === 0) return [emptyNewLine()];
              return next;
            })}
            canDeleteLine={(key) => newLineKeys.has(key)}
            onPickVatTu={applyVatTuPick}
            vatTuList={vatTuList}
          />
          <div className="px-4 sm:px-6 py-3 border-t border-gray-100 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary flex items-center gap-1.5 text-sm"
              onClick={() => setShowInherit(true)}
            >
              <CopyPlus className="w-4 h-4" /> Kế thừa từ chi tiết hợp đồng
            </button>
            <button
              type="button"
              className="btn-secondary flex items-center gap-1.5 text-sm"
              onClick={() => setNews((rows) => [...rows, emptyNewLine()])}
            >
              <Plus className="w-4 h-4" /> Thêm dòng
            </button>
          </div>
        </div>
      </div>

      <KeThuaChiTietHopDongModal
        open={showInherit}
        onOpenChange={setShowInherit}
        products={chiTiet}
        alreadyIds={inheritedIds}
        onConfirm={inheritSelected}
      />

      <div className="card">
        <div className="card-body space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">{mode === 'edit' ? 'Giá trị HĐ trước PL' : 'Giá trị hợp đồng hiện tại'}</span>
            <span className="font-semibold">{formatVND(giaTriHdTruoc)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Phí VC phụ lục</span>
            <span className="font-semibold">{formatVND(phiVanChuyen)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">VC đã phân bổ</span>
            <span className="font-semibold text-orange-600">{formatVND(tongVcPhanBo)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Giá trị phụ lục (sau thuế)</span>
            <span className={`font-semibold ${giaTriPhuLuc >= 0 ? 'text-blue-700' : 'text-red-600'}`}>
              {formatVND(giaTriPhuLuc)}
            </span>
          </div>
          <div className="flex justify-between border-t border-gray-200 pt-2">
            <span className="font-semibold text-gray-900">Giá trị HĐ sau phụ lục</span>
            <span className="text-lg font-bold text-primary-600">{formatVND(giaTriHdTruoc + giaTriPhuLuc)}</span>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={cancel} disabled={saving}>
          Hủy
        </button>
        <button type="button" className="btn-primary flex items-center gap-2" onClick={handleSave} disabled={saving}>
          <Save className="w-4 h-4" />
          {saving ? 'Đang lưu...' : mode === 'edit' ? 'Lưu chi tiết' : 'Lập phụ lục và cập nhật HĐ'}
        </button>
      </div>
    </div>
  );
}
