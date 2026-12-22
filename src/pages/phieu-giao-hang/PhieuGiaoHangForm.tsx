import { useState, useEffect, useCallback, useMemo } from 'react';
import { phieuGiaoHangApi, hopDongApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import {
  formatNumber,
  getTodayInputValue,
  generateSoPhieu,
  toInputDateValue,
} from '../../lib/utils';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import HopDongFilterField from '../../components/shared/HopDongFilterField';
import NumInput from '../../components/ui/NumInput';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { buildDaGiaoMapFromPhieuList } from '../../lib/hopDongGiaoHang';
import { ArrowLeft, Save, PackageCheck, Plus, Trash2, X, AlertTriangle } from 'lucide-react';
import type { HopDongChiTiet, PhieuGiaoHangChiTiet } from '../../types';

export interface PhieuGiaoHangLineItem {
  key: string;
  hop_dong_chi_tiet_id?: number;
  ma_vat_tu?: string;
  /** Tên SP lưu CSDL */
  ten_theo_vat_tu?: string;
  /** Tên SP theo hợp đồng */
  ten_san_pham: string;
  don_vi: string;
  so_luong_hop_dong: number;
  da_giao: number;
  con_lai: number;
  so_luong_giao: number;
  ghi_chu: string;
}

interface InheritCandidate {
  hop_dong_chi_tiet_id: number;
  ma_vat_tu?: string;
  ten_theo_vat_tu?: string;
  ten_san_pham: string;
  don_vi: string;
  so_luong_hop_dong: number;
  da_giao: number;
  con_lai: number;
}

interface PhieuGiaoHangFormProps {
  mode: 'create' | 'edit';
  editId?: number;
  initialKhachHangId?: number | string | null;
  initialHopDongId?: number | string | null;
  onCancel: () => void;
  onSuccess: (id: number) => void;
  onDeleted?: () => void;
}

const AUTO_BOM_NOTE = 'Tự gắn từ tên SP HĐ bán';

interface BomThanhPhanView {
  ten: string;
  ton: number;
  dinh_muc: number;
  vat_tu_id: number;
  ma_vat_tu: string;
  ten_vat_tu: string;
  ghi_chu: string;
}

interface BomHdctView {
  vat_tu_id: number;
  ma_vat_tu: string;
  ten_san_pham: string;
  ten_theo_vat_tu: string;
  thanh_phan: BomThanhPhanView[];
}

function normalizeBomText(value?: string | null) {
  return String(value || '').trim().toLowerCase();
}

function mapBomFromChiTiet(chiTietHD: HopDongChiTiet[]): Record<number, BomHdctView> {
  const bomMap: Record<number, BomHdctView> = {};
  for (const ct of chiTietHD) {
    if (!ct.id) continue;
    bomMap[ct.id] = {
      vat_tu_id: Number(ct.vat_tu_id) || 0,
      ma_vat_tu: String(ct.ma_vat_tu || ''),
      ten_san_pham: ct.ten_san_pham || '',
      ten_theo_vat_tu: ct.ten_theo_vat_tu || '',
      thanh_phan: (ct.thanh_phan || []).map((tp) => ({
        ten: tp.vat_tu?.ten_vat_tu || `VT#${tp.vat_tu_id}`,
        ton: Number(tp.vat_tu?.ton_kho) || 0,
        dinh_muc: Number(tp.so_luong_dinh_muc) || 0,
        vat_tu_id: Number(tp.vat_tu_id) || 0,
        ma_vat_tu: String(tp.vat_tu?.ma_vat_tu || ''),
        ten_vat_tu: String(tp.vat_tu?.ten_vat_tu || ''),
        ghi_chu: String(tp.ghi_chu || ''),
      })),
    };
  }
  return bomMap;
}

/** Dòng tự gắn trùng mã/tên sản phẩm không tính là định mức thật đã lưu. */
function isAutoAttachedBomLine(tp: BomThanhPhanView, product: BomHdctView): boolean {
  if (String(tp.ghi_chu || '').trim() === AUTO_BOM_NOTE) return true;
  if (product.vat_tu_id && tp.vat_tu_id === product.vat_tu_id) return true;
  const ten = normalizeBomText(tp.ten_vat_tu || tp.ten);
  const ma = normalizeBomText(tp.ma_vat_tu);
  const productName = normalizeBomText(product.ten_san_pham);
  const productTenVt = normalizeBomText(product.ten_theo_vat_tu);
  const productMa = normalizeBomText(product.ma_vat_tu);
  if (productName && ten === productName) return true;
  if (productTenVt && ten === productTenVt) return true;
  if (productMa && ma === productMa) return true;
  return false;
}

function hasRealSavedDinhMuc(bom: BomHdctView | undefined): boolean {
  if (!bom) return false;
  return bom.thanh_phan.some(
    (tp) => tp.vat_tu_id > 0 && tp.dinh_muc > 0 && !isAutoAttachedBomLine(tp, bom),
  );
}

function daGiaoMapFromPhieuList(
  phieuList: { id?: number; chi_tiet?: { hop_dong_chi_tiet_id?: number; so_luong_giao?: number }[] }[],
  excludePhieuId?: number,
): Record<number, number> {
  const filtered = excludePhieuId
    ? phieuList.filter((p) => p.id !== excludePhieuId)
    : phieuList;
  return buildDaGiaoMapFromPhieuList(filtered);
}

export default function PhieuGiaoHangForm({
  mode,
  editId,
  initialKhachHangId,
  initialHopDongId,
  onCancel,
  onSuccess,
  onDeleted,
}: PhieuGiaoHangFormProps) {
  const addToast = useToastStore((s) => s.addToast);

  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadingHD, setLoadingHD] = useState(false);

  const [soPhieu, setSoPhieu] = useState('');
  const [ngayGiao, setNgayGiao] = useState(getTodayInputValue());
  const [khachHangId, setKhachHangId] = useState('');
  const [hopDongId, setHopDongId] = useState('');
  const [noiDung, setNoiDung] = useState('');
  const [lineItems, setLineItems] = useState<PhieuGiaoHangLineItem[]>([]);

  const [inheritOpen, setInheritOpen] = useState(false);
  const [inheritCandidates, setInheritCandidates] = useState<InheritCandidate[]>([]);
  const [inheritSelected, setInheritSelected] = useState<Record<number, boolean>>({});
  const [inheritReplace, setInheritReplace] = useState(false);
  const [showBomReminder, setShowBomReminder] = useState(false);
  /** Map hop_dong_chi_tiet_id → BOM đã lưu trên dòng hợp đồng */
  const [bomByHdct, setBomByHdct] = useState<Record<number, BomHdctView>>({});

  const loadEditData = useCallback(async () => {
    if (mode !== 'edit' || !editId) return;
    setLoading(true);
    try {
      const pghRes = await phieuGiaoHangApi.get(editId);
      const pgh = pghRes.data as {
        so_phieu?: string;
        ngay_giao?: string;
        khach_hang_id?: number;
        hop_dong_id?: number;
        noi_dung?: string;
        chi_tiet?: PhieuGiaoHangChiTiet[];
      } | null;
      if (!pgh) {
        addToast('error', 'Không tìm thấy phiếu giao hàng');
        onCancel();
        return;
      }

      setSoPhieu(pgh.so_phieu || '');
      setNgayGiao(toInputDateValue(pgh.ngay_giao) || getTodayInputValue());
      setKhachHangId(pgh.khach_hang_id ? String(pgh.khach_hang_id) : '');
      setHopDongId(pgh.hop_dong_id ? String(pgh.hop_dong_id) : '');
      setNoiDung(pgh.noi_dung || '');

      const chiTiet = pgh.chi_tiet || [];
      if (pgh.hop_dong_id) {
        const [hdRes, pghListRes] = await Promise.all([
          hopDongApi.get(pgh.hop_dong_id),
          phieuGiaoHangApi.byHopDong(pgh.hop_dong_id),
        ]);
        const chiTietHD: HopDongChiTiet[] = (hdRes.data as { chi_tiet?: HopDongChiTiet[] })?.chi_tiet || [];
        setBomByHdct(mapBomFromChiTiet(chiTietHD));
        const daGiaoMap = daGiaoMapFromPhieuList(pghListRes.data || [], editId);

        const rows: PhieuGiaoHangLineItem[] = chiTiet.map((ct) => {
          const ref = ct.hop_dong_chi_tiet_id;
          const hdCt = ref
            ? chiTietHD.find((h) => h.id === ref)
            : undefined;
          const daGiao = ref ? (daGiaoMap[ref] || 0) : 0;
          const slHd = Number(hdCt?.so_luong ?? ct.so_luong_hop_dong) || 0;
          const slGiao = Number(ct.so_luong_giao) || 0;
          return {
            key: crypto.randomUUID(),
            hop_dong_chi_tiet_id: ref || undefined,
            ma_vat_tu:
              (ct as { ma_vat_tu?: string }).ma_vat_tu ||
              (hdCt as { ma_vat_tu?: string } | undefined)?.ma_vat_tu ||
              '',
            ten_theo_vat_tu:
              (ct as { ten_theo_vat_tu?: string }).ten_theo_vat_tu ||
              hdCt?.ten_theo_vat_tu ||
              '',
            ten_san_pham: ct.ten_san_pham || hdCt?.ten_san_pham || '',
            don_vi: ct.don_vi || hdCt?.don_vi || '',
            so_luong_hop_dong: slHd,
            da_giao: daGiao,
            con_lai: Math.max(0, slHd - daGiao - slGiao),
            so_luong_giao: slGiao,
            ghi_chu: ct.ghi_chu || '',
          };
        });
        setLineItems(rows);
      } else {
        setLineItems(
          chiTiet.map((ct) => ({
            key: crypto.randomUUID(),
            hop_dong_chi_tiet_id: ct.hop_dong_chi_tiet_id || undefined,
            ma_vat_tu: (ct as { ma_vat_tu?: string }).ma_vat_tu || '',
            ten_theo_vat_tu: (ct as { ten_theo_vat_tu?: string }).ten_theo_vat_tu || '',
            ten_san_pham: ct.ten_san_pham || '',
            don_vi: ct.don_vi || '',
            so_luong_hop_dong: Number(ct.so_luong_hop_dong) || 0,
            da_giao: 0,
            con_lai: 0,
            so_luong_giao: Number(ct.so_luong_giao) || 0,
            ghi_chu: ct.ghi_chu || '',
          })),
        );
      }
    } catch {
      addToast('error', 'Không thể tải phiếu giao hàng');
      onCancel();
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per editId
  }, [mode, editId, addToast]);

  useEffect(() => {
    if (mode === 'create') {
      (async () => {
        const nam = Number(getTodayInputValue().slice(0, 4)) || new Date().getFullYear();
        let so = generateSoPhieu(nam);
        try {
          const res = await phieuGiaoHangApi.soTiepTheo(nam);
          if (res.data?.so) so = res.data.so;
        } catch { /* fallback */ }
        setSoPhieu(so);
        setNgayGiao(getTodayInputValue());
        if (initialKhachHangId) setKhachHangId(String(initialKhachHangId));
        if (initialHopDongId) {
          const id = String(initialHopDongId);
          setHopDongId(id);
          openInheritPicker(id, true);
        }
      })();
    } else {
      loadEditData();
    }
  }, [mode, loadEditData]);

  async function openInheritPicker(hdId: string, replaceExisting: boolean) {
    if (!hdId) return;
    setLoadingHD(true);
    try {
      const [hdRes, pghRes] = await Promise.all([
        hopDongApi.get(Number(hdId)),
        phieuGiaoHangApi.byHopDong(Number(hdId)),
      ]);
      const chiTietHD: HopDongChiTiet[] = (hdRes.data as { chi_tiet?: HopDongChiTiet[] })?.chi_tiet || [];
      setBomByHdct((prev) => ({ ...prev, ...mapBomFromChiTiet(chiTietHD) }));
      const daGiaoMap = daGiaoMapFromPhieuList(pghRes.data || [], mode === 'edit' ? editId : undefined);

      const existingIds = new Set(
        replaceExisting
          ? []
          : lineItems.map((i) => i.hop_dong_chi_tiet_id).filter(Boolean) as number[],
      );

      const candidates: InheritCandidate[] = chiTietHD
        .filter((ct) => ct.id && !existingIds.has(ct.id))
        .map((ct) => {
          const daGiao = daGiaoMap[ct.id!] || 0;
          const slHd = Number(ct.so_luong) || 0;
          return {
            hop_dong_chi_tiet_id: ct.id!,
            ma_vat_tu: (ct as { ma_vat_tu?: string }).ma_vat_tu || '',
            ten_theo_vat_tu: ct.ten_theo_vat_tu || '',
            ten_san_pham: ct.ten_san_pham,
            don_vi: ct.don_vi,
            so_luong_hop_dong: slHd,
            da_giao: daGiao,
            con_lai: Math.max(0, slHd - daGiao),
          };
        });

      if (candidates.length === 0) {
        addToast('warning', replaceExisting
          ? 'Hợp đồng không có sản phẩm để kế thừa'
          : 'Không còn mục nào trên hợp đồng để kế thừa thêm');
        if (replaceExisting) setLineItems([]);
        return;
      }

      const selected: Record<number, boolean> = {};
      for (const c of candidates) {
        selected[c.hop_dong_chi_tiet_id] = c.con_lai > 0;
      }
      setInheritCandidates(candidates);
      setInheritSelected(selected);
      setInheritReplace(replaceExisting);
      setInheritOpen(true);
    } catch {
      addToast('error', 'Không thể tải chi tiết hợp đồng');
    } finally {
      setLoadingHD(false);
    }
  }

  function handleHopDongChange(id: string) {
    if (!id) {
      setHopDongId('');
      setLineItems([]);
      return;
    }
    if (id === hopDongId && lineItems.length > 0) return;
    setHopDongId(id);
    setLineItems([]);
    openInheritPicker(id, true);
  }

  function confirmInherit() {
    const picked = inheritCandidates.filter((c) => inheritSelected[c.hop_dong_chi_tiet_id]);
    if (picked.length === 0) {
      addToast('warning', 'Vui lòng chọn ít nhất một mục để kế thừa');
      return;
    }

    const newRows: PhieuGiaoHangLineItem[] = picked.map((c) => ({
      key: crypto.randomUUID(),
      hop_dong_chi_tiet_id: c.hop_dong_chi_tiet_id,
      ma_vat_tu: c.ma_vat_tu || '',
      ten_theo_vat_tu: c.ten_theo_vat_tu || '',
      ten_san_pham: c.ten_san_pham,
      don_vi: c.don_vi,
      so_luong_hop_dong: c.so_luong_hop_dong,
      da_giao: c.da_giao,
      con_lai: c.con_lai,
      so_luong_giao: c.con_lai,
      ghi_chu: '',
    }));

    setLineItems((prev) => (inheritReplace ? newRows : [...prev, ...newRows]));
    setInheritOpen(false);
    setInheritCandidates([]);
  }

  function cancelInherit() {
    setInheritOpen(false);
    setInheritCandidates([]);
  }

  function updateLine(key: string, field: keyof PhieuGiaoHangLineItem, value: number | string) {
    setLineItems((prev) => prev.map((item) => {
      if (item.key !== key) return item;
      const updated = { ...item, [field]: value };
      if (field === 'so_luong_giao') {
        updated.con_lai = Math.max(0, item.so_luong_hop_dong - item.da_giao - Number(value));
      }
      return updated;
    }));
  }

  function removeLine(key: string) {
    setLineItems((prev) => prev.filter((i) => i.key !== key));
  }

  function toggleInheritAll(checked: boolean) {
    const next: Record<number, boolean> = {};
    for (const c of inheritCandidates) next[c.hop_dong_chi_tiet_id] = checked;
    setInheritSelected(next);
  }

  async function handleDelete() {
    if (!editId) return;
    setDeleting(true);
    try {
      await phieuGiaoHangApi.delete(editId);
      addToast('success', 'Đã xóa phiếu giao hàng');
      if (onDeleted) onDeleted();
      else onCancel();
    } catch (err: unknown) {
      addToast('error', err instanceof Error ? err.message : 'Không thể xóa phiếu giao hàng');
      setDeleting(false);
      setShowDelete(false);
    }
  }

  function missingSavedDinhMucLines(items: PhieuGiaoHangLineItem[] = lineItems) {
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.hop_dong_chi_tiet_id && item.so_luong_giao > 0)
      .filter(({ item }) => !hasRealSavedDinhMuc(bomByHdct[item.hop_dong_chi_tiet_id!]));
  }

  async function submitSave() {
    const validItems = lineItems.filter((i) => i.hop_dong_chi_tiet_id && i.so_luong_giao > 0);
    if (validItems.length === 0) {
      addToast('warning', 'Vui lòng nhập số lượng giao cho ít nhất một dòng hợp đồng');
      return;
    }

    const payload = {
      so_phieu: soPhieu,
      ngay_giao: ngayGiao,
      khach_hang_id: Number(khachHangId),
      hop_dong_id: Number(hopDongId),
      gia_tri_ghi_no: 0,
      noi_dung: noiDung.trim() || null,
      chi_tiet: validItems.map((i) => ({
        hop_dong_chi_tiet_id: i.hop_dong_chi_tiet_id || null,
        ten_san_pham: i.ten_san_pham.trim(),
        don_vi: i.don_vi.trim(),
        so_luong_giao: i.so_luong_giao,
        don_gia: 0,
        thanh_tien: 0,
        ghi_chu: i.ghi_chu.trim() || '',
      })),
    };

    setSaving(true);
    try {
      if (mode === 'edit' && editId) {
        await phieuGiaoHangApi.update(editId, payload);
        addToast('success', 'Cập nhật phiếu giao hàng thành công');
        onSuccess(editId);
      } else {
        const result = await phieuGiaoHangApi.create(payload);
        const newId = result.data?.id;
        addToast('success', 'Tạo phiếu giao hàng thành công');
        if (newId) onSuccess(newId);
        else onCancel();
      }
    } catch (err) {
      addToast(
        'error',
        err instanceof Error
          ? err.message
          : mode === 'edit'
            ? 'Không thể cập nhật phiếu giao hàng'
            : 'Không thể tạo phiếu giao hàng',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    if (!khachHangId) { addToast('warning', 'Vui lòng chọn khách hàng'); return; }
    if (!ngayGiao) { addToast('warning', 'Vui lòng chọn ngày giao'); return; }
    if (!hopDongId) { addToast('warning', 'Vui lòng chọn hợp đồng'); return; }
    const validItems = lineItems.filter((i) => i.hop_dong_chi_tiet_id && i.so_luong_giao > 0);
    if (validItems.length === 0) {
      addToast('warning', 'Vui lòng nhập số lượng giao cho ít nhất một dòng hợp đồng');
      return;
    }
    if (missingSavedDinhMucLines().length > 0) {
      setShowBomReminder(true);
      return;
    }
    await submitSave();
  }

  const selectedInheritCount = Object.values(inheritSelected).filter(Boolean).length;
  const allInheritSelected =
    inheritCandidates.length > 0 && selectedInheritCount === inheritCandidates.length;

  const missingDinhMucLines = useMemo(
    () =>
      lineItems
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.hop_dong_chi_tiet_id && item.so_luong_giao > 0)
        .filter(({ item }) => !hasRealSavedDinhMuc(bomByHdct[item.hop_dong_chi_tiet_id!])),
    [lineItems, bomByHdct],
  );

  const tonKhoWarnings = useMemo(() => {
    const need = new Map<string, { ten: string; need: number; ton: number }>();
    for (const item of lineItems) {
      if (!item.hop_dong_chi_tiet_id || !(item.so_luong_giao > 0)) continue;
      const bom = bomByHdct[item.hop_dong_chi_tiet_id]?.thanh_phan || [];
      for (const b of bom) {
        if (!(b.dinh_muc > 0)) continue;
        const qty = b.dinh_muc * item.so_luong_giao;
        const prev = need.get(b.ten) || { ten: b.ten, need: 0, ton: b.ton };
        prev.need += qty;
        prev.ton = b.ton;
        need.set(b.ten, prev);
      }
    }
    return [...need.values()].filter((x) => x.need > x.ton + 1e-9);
  }, [lineItems, bomByHdct]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải phiếu giao hàng...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold text-gray-900">
            {mode === 'edit' ? 'Chỉnh sửa phiếu giao hàng' : 'Tạo phiếu giao hàng mới'}
          </h1>
          <p className="text-sm text-gray-500">
            Chọn mục kế thừa từ hợp đồng, tự động tính số lượng còn lại
          </p>
        </div>
      </div>

      {missingDinhMucLines.length > 0 && (
        <div className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-950 flex gap-2">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 text-orange-600 mt-0.5" />
          <div>
            <p className="font-semibold">Dòng giao chưa có định mức đã lưu</p>
            <p className="mt-1 text-xs">
              Các dòng sau chưa có định mức thật đã lưu trên hợp đồng (không tính dòng tự gắn trùng tên hoặc mã sản phẩm):
            </p>
            <ul className="mt-1 list-disc list-inside text-xs space-y-0.5">
              {missingDinhMucLines.map(({ item, index }) => (
                <li key={item.key}>
                  Dòng {index + 1}: «{item.ten_san_pham || item.ten_theo_vat_tu || 'Sản phẩm'}»
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs">
              Cần mở hợp đồng, lưu BOM của từng dòng đó, rồi lưu hợp đồng. Định mức trên form hợp đồng chưa lưu thì kho chưa thấy.
            </p>
            <p className="mt-1 text-xs font-medium">
              Nếu vẫn lưu phiếu giao hàng, tồn vật tư thành phần sẽ không bị trừ cho các dòng này.
            </p>
          </div>
        </div>
      )}

      {tonKhoWarnings.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex gap-2">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-semibold">Cảnh báo thiếu tồn kho (theo BOM × SL giao)</p>
            <ul className="mt-1 list-disc list-inside text-xs space-y-0.5">
              {tonKhoWarnings.map((w) => (
                <li key={w.ten}>
                  «{w.ten}»: cần {formatNumber(w.need)}, còn {formatNumber(w.ton)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-amber-700">
              Vẫn cho phép lưu — tồn kho có thể xuống âm sau khi trừ kho.
            </p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Số phiếu</label>
            <input
              value={soPhieu}
              onChange={(e) => setSoPhieu(e.target.value)}
              className="input-field text-sm w-full font-mono"
              placeholder="01/GH/2026"
              disabled={mode === 'edit'}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Ngày giao <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              value={ngayGiao}
              onChange={(e) => setNgayGiao(e.target.value)}
              className="input-field text-sm w-full"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Khách hàng <span className="text-red-500">*</span>
            </label>
            <KhachHangFilterField
              value={khachHangId}
              onChange={(id) => {
                setKhachHangId(id);
                setHopDongId('');
                setLineItems([]);
              }}
              placeholder="Tìm khách hàng..."
              className="w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Hợp đồng <span className="text-red-500">*</span>
            </label>
            <HopDongFilterField
              value={hopDongId}
              onChange={handleHopDongChange}
              khachHangId={khachHangId}
              chiConHang={mode === 'create'}
              requireKhachHang
              placeholder="Tìm hợp đồng còn hàng cần giao..."
              className="w-full"
            />
            {loadingHD && (
              <p className="mt-1 text-xs text-gray-400 animate-pulse">Đang tải hợp đồng...</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Nội dung</label>
            <input
              type="text"
              value={noiDung}
              onChange={(e) => setNoiDung(e.target.value)}
              className="input-field text-sm w-full"
              placeholder="Ghi chú nội dung giao hàng..."
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 gap-3">
          <h2 className="text-sm font-bold text-gray-800 uppercase tracking-wide">
            Chi tiết sản phẩm giao
          </h2>
          {hopDongId && (
            <button
              type="button"
              onClick={() => openInheritPicker(hopDongId, false)}
              disabled={loadingHD}
              className="btn-secondary text-xs flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Kế thừa thêm từ hợp đồng
            </button>
          )}
        </div>

        {lineItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-gray-400">
            <PackageCheck className="w-10 h-10 mb-3 opacity-30" />
            <p className="text-sm">
              {hopDongId
                ? 'Chưa chọn mục nào — bấm «Kế thừa thêm từ hợp đồng»'
                : 'Chọn hợp đồng để kế thừa sản phẩm'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide w-8">#</th>
                  <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide w-24">Mã VT</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide min-w-[10rem]">Tên SP (CSDL)</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide min-w-[12rem]">Tên SP theo HĐ</th>
                  <th className="px-3 py-2.5 text-center text-xs font-semibold text-gray-500 uppercase tracking-wide w-20">ĐV</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide w-24">SL HĐ</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-orange-500 uppercase tracking-wide w-24">Đã giao</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-green-600 uppercase tracking-wide w-24">Còn lại</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-blue-600 uppercase tracking-wide w-32">SL giao lần này</th>
                  <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Ghi chú</th>
                  <th className="px-2 py-2.5 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {lineItems.map((item, idx) => {
                  const isFromHD = !!item.hop_dong_chi_tiet_id;
                  const remainAfter = item.so_luong_hop_dong - item.da_giao - item.so_luong_giao;
                  const missingDinhMuc =
                    !!item.hop_dong_chi_tiet_id &&
                    item.so_luong_giao > 0 &&
                    !hasRealSavedDinhMuc(bomByHdct[item.hop_dong_chi_tiet_id]);
                  return (
                    <tr
                      key={item.key}
                      className={`hover:bg-blue-50/30 transition-colors group ${missingDinhMuc ? 'bg-orange-50/70' : ''}`}
                    >
                      <td className="px-4 py-2 text-xs text-gray-400">{idx + 1}</td>
                      <td className="px-3 py-2 text-xs font-medium text-slate-600 whitespace-nowrap">
                        {item.ma_vat_tu || '—'}
                      </td>
                      <td className="px-4 py-2">
                        <span className="text-sm text-gray-700">
                          {item.ten_theo_vat_tu || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <span className="text-sm font-medium text-gray-900">{item.ten_san_pham}</span>
                        {missingDinhMuc && (
                          <p className="mt-0.5 text-xs font-medium text-orange-700">
                            Chưa có định mức đã lưu
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className="text-sm text-gray-500">{item.don_vi}</span>
                      </td>
                      <td className="px-3 py-2 text-right text-sm text-gray-500">
                        {isFromHD ? formatNumber(item.so_luong_hop_dong, 2) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isFromHD ? (
                          <span className={`text-sm font-medium ${item.da_giao > 0 ? 'text-orange-500' : 'text-gray-300'}`}>
                            {formatNumber(item.da_giao, 2)}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isFromHD ? (
                          <span className={`text-sm font-semibold ${remainAfter < 0 ? 'text-red-500' : remainAfter === 0 ? 'text-gray-400' : 'text-green-600'}`}>
                            {formatNumber(Math.max(0, item.con_lai), 2)}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <NumInput
                          value={item.so_luong_giao}
                          onChange={(v) => updateLine(item.key, 'so_luong_giao', v)}
                          className={`w-full px-2 py-1 text-sm text-right border rounded focus:outline-none ${
                            isFromHD && item.so_luong_giao > item.so_luong_hop_dong - item.da_giao
                              ? 'border-red-400 bg-red-50 text-red-700'
                              : 'border-blue-300 bg-blue-50 text-blue-800 focus:border-blue-500'
                          }`}
                          min={0}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={item.ghi_chu}
                          onChange={(e) => updateLine(item.key, 'ghi_chu', e.target.value)}
                          className="w-full px-2 py-1 text-sm border border-gray-200 rounded focus:border-blue-400 focus:outline-none"
                          placeholder="Ghi chú..."
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeLine(item.key)}
                          className="p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors opacity-0 group-hover:opacity-100"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pb-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            HỦY
          </button>
          {mode === 'edit' && editId && (
            <button
              type="button"
              onClick={() => setShowDelete(true)}
              className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              XÓA PHIẾU
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white text-sm font-bold rounded-lg hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving
            ? 'Đang lưu...'
            : mode === 'edit'
              ? 'LƯU THAY ĐỔI'
              : 'LƯU PHIẾU GIAO HÀNG'}
        </button>
      </div>

      <Modal
        open={inheritOpen}
        onOpenChange={(open) => { if (!open) cancelInherit(); }}
        title="Chọn mục kế thừa từ hợp đồng"
        panelClassName="max-w-3xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={cancelInherit}>
              Hủy
            </button>
            <button type="button" className="btn-primary" onClick={confirmInherit}>
              Kế thừa ({selectedInheritCount})
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Chọn các dòng sản phẩm trên hợp đồng muốn đưa vào phiếu giao hàng.
          </p>
          <div className="overflow-x-auto rounded-lg border border-gray-200 max-h-[50vh]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50">
                <tr className="border-b border-gray-100">
                  <th className="px-3 py-2 text-left w-10">
                    <input
                      type="checkbox"
                      checked={allInheritSelected}
                      onChange={(e) => toggleInheritAll(e.target.checked)}
                      aria-label="Chọn tất cả"
                    />
                  </th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 w-24">Mã VT</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">Tên SP (CSDL)</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">Tên SP theo HĐ</th>
                  <th className="px-2 py-2 text-center text-xs font-semibold text-gray-500 w-16">ĐV</th>
                  <th className="px-2 py-2 text-right text-xs font-semibold text-gray-500 w-20">SL HĐ</th>
                  <th className="px-2 py-2 text-right text-xs font-semibold text-orange-500 w-20">Đã giao</th>
                  <th className="px-2 py-2 text-right text-xs font-semibold text-green-600 w-20">Còn lại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {inheritCandidates.map((c) => (
                  <tr
                    key={c.hop_dong_chi_tiet_id}
                    className="hover:bg-blue-50/40 cursor-pointer"
                    onClick={() =>
                      setInheritSelected((prev) => ({
                        ...prev,
                        [c.hop_dong_chi_tiet_id]: !prev[c.hop_dong_chi_tiet_id],
                      }))
                    }
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={!!inheritSelected[c.hop_dong_chi_tiet_id]}
                        onChange={(e) =>
                          setInheritSelected((prev) => ({
                            ...prev,
                            [c.hop_dong_chi_tiet_id]: e.target.checked,
                          }))
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {c.ma_vat_tu || '—'}
                    </td>
                    <td className="px-3 py-2 text-gray-700">{c.ten_theo_vat_tu || '—'}</td>
                    <td className="px-3 py-2 font-medium text-gray-900">{c.ten_san_pham}</td>
                    <td className="px-2 py-2 text-center text-gray-500">{c.don_vi}</td>
                    <td className="px-2 py-2 text-right text-gray-500">{formatNumber(c.so_luong_hop_dong, 2)}</td>
                    <td className="px-2 py-2 text-right text-orange-500">{formatNumber(c.da_giao, 2)}</td>
                    <td className="px-2 py-2 text-right font-semibold text-green-600">
                      {formatNumber(c.con_lai, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {mode === 'edit' && editId && (
        <ConfirmDialog
          open={showDelete}
          onOpenChange={setShowDelete}
          title="Xóa phiếu giao hàng"
          description={`Xóa phiếu ${soPhieu || ''}? Số lượng đã giao trên hợp đồng sẽ được tính lại.`}
          onConfirm={handleDelete}
          confirmText={deleting ? 'Đang xóa...' : 'Xóa'}
          variant="danger"
        />
      )}

      <Modal
        open={showBomReminder}
        onOpenChange={setShowBomReminder}
        title="Chưa có định mức đã lưu"
        panelClassName="max-w-lg"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowBomReminder(false)}
            >
              Quay lại
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={saving}
              onClick={() => {
                setShowBomReminder(false);
                void submitSave();
              }}
            >
              Vẫn lưu phiếu giao hàng
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-gray-700">
          <p>
            Trước khi lưu, các dòng giao có số lượng lớn hơn 0 sau đây chưa có định mức thật đã lưu trên hợp đồng:
          </p>
          <ul className="list-disc list-inside space-y-1">
            {missingDinhMucLines.map(({ item, index }) => (
              <li key={item.key}>
                Dòng {index + 1}: «{item.ten_san_pham || item.ten_theo_vat_tu || 'Sản phẩm'}»
              </li>
            ))}
          </ul>
          <p>
            Cần mở hợp đồng, lưu BOM của từng dòng đó, rồi lưu hợp đồng. Chỉ lưu BOM trên cửa sổ hợp đồng mà chưa lưu hợp đồng thì kho chưa thấy định mức.
          </p>
          <p className="font-medium text-orange-800">
            Nếu vẫn lưu phiếu giao hàng, tồn vật tư thành phần sẽ không bị trừ cho các dòng này.
          </p>
        </div>
      </Modal>
    </div>
  );
}
