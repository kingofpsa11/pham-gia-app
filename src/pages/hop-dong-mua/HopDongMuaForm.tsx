import { useState, useEffect, useRef, useCallback } from 'react';
import { hopDongMuaApi, nhaCungCapApi, vatTuApi, phieuNhapHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import {
  formatVND,
  generateSoHopDongMua,
  todayVN,
  isoToVN,
  vnToISO,
  isValidVNDate,
  namTuNgay,
} from '../../lib/utils';
import { Save, Plus, Trash2, Search, X, PackagePlus } from 'lucide-react';
import NumInput from '../../components/ui/NumInput';
import VnDateInput from '../../components/ui/VnDateInput';
import Modal from '../../components/ui/Modal';
import VatTuFilterField from '../../components/shared/VatTuFilterField';
import type { NhaCungCap, VatTu } from '../../types';

// ── Types ────────────────────────────────────────────────────────────────────
interface ChiTietRow {
  tempId: string;
  id?: number;
  /** Tên ghi trên hợp đồng mua */
  ten_san_pham: string;
  /** Tên trên CSDL (danh mục vật tư) — dùng để tìm/chọn VT */
  ten_theo_vat_tu: string;
  /** Tên CSDL của mã đang/đã chọn, giữ lại khi gõ tìm mã mới */
  ten_csdl_goc: string;
  /** Đơn vị CSDL của mã đang/đã chọn */
  don_vi_goc: string;
  ma_vat_tu: string | null;
  vat_tu_id: number | null;
  don_vi: string;
  so_luong: number;
  don_gia: number;
  thue_suat: number;
  thanh_tien: number;
}

/** Thành tiền dòng = trước thuế (SL × đơn giá). Thuế gom ở phần tổng. */
function calcThanhTien(soLuong: number, donGia: number): number {
  return soLuong * donGia;
}

function vatTuPickText(vt: VatTu): string {
  return vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '';
}

function nearlyEqualQty(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) < 1e-6;
}

/** Dòng cũ có số lượng sau sửa lớn hơn số lượng trên hóa đơn nhập. */
function oldLinesQtyOverInvoice(
  payloadLines: Array<{ id?: number; ten_san_pham?: string; so_luong?: number; don_gia?: number; vat_tu_id?: number | null }>,
  savedLines: Array<{ id?: number; so_luong?: number; don_gia?: number }>,
  invoiceLines: Array<{
    hop_dong_mua_chi_tiet_id?: number | null;
    vat_tu_id?: number | null;
    so_luong?: number;
    so_hoa_don?: string;
  }>,
): { priceOrQtyChanged: boolean; items: Array<{ ten: string; soLuongMoi: number; soLuongHoaDon: number; soHoaDon: string }> } {
  const savedById = new Map(
    (savedLines || []).filter((l) => Number(l.id) > 0).map((l) => [Number(l.id), l]),
  );
  let priceOrQtyChanged = false;
  for (const line of payloadLines || []) {
    const id = Number(line.id) || 0;
    const old = savedById.get(id);
    if (!old) continue;
    if (!nearlyEqualQty(Number(line.so_luong), Number(old.so_luong)) || !nearlyEqualQty(Number(line.don_gia), Number(old.don_gia))) {
      priceOrQtyChanged = true;
    }
  }

  const items: Array<{ ten: string; soLuongMoi: number; soLuongHoaDon: number; soHoaDon: string }> = [];
  if (!priceOrQtyChanged) return { priceOrQtyChanged, items };

  for (const inv of invoiceLines || []) {
    const fk = Number(inv.hop_dong_mua_chi_tiet_id) || 0;
    let matched = fk > 0 ? (payloadLines || []).find((l) => Number(l.id) === fk) : undefined;
    if (!matched) {
      const vt = Number(inv.vat_tu_id) || 0;
      const candidates = (payloadLines || []).filter((l) => Number(l.id) > 0 && Number(l.vat_tu_id) === vt);
      if (candidates.length === 1) matched = candidates[0];
    }
    if (!matched) continue;
    const nextQty = Number(matched.so_luong) || 0;
    const invoiceQty = Number(inv.so_luong) || 0;
    if (nextQty - invoiceQty > 1e-6) {
      items.push({
        ten: String(matched.ten_san_pham || 'vật tư cũ'),
        soLuongMoi: nextQty,
        soLuongHoaDon: invoiceQty,
        soHoaDon: String(inv.so_hoa_don || ''),
      });
    }
  }
  return { priceOrQtyChanged, items };
}

function emptyRow(): ChiTietRow {
  return {
    tempId: crypto.randomUUID(),
    ten_san_pham: '',
    ten_theo_vat_tu: '',
    ten_csdl_goc: '',
    don_vi_goc: '',
    ma_vat_tu: null,
    vat_tu_id: null,
    don_vi: '',
    so_luong: 1,
    don_gia: 0,
    thue_suat: 10,
    thanh_tien: 0,
  };
}

interface HopDongMuaFormProps {
  mode: 'create' | 'edit';
  hopDongMuaId?: number;
  initialData?: any;
  onSaved: (savedId: number) => void;
  onCancel: () => void;
}

const inputCls = 'w-full px-1 py-0.5 text-[13px] border border-transparent rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-transparent hover:bg-white hover:border-gray-300 transition-all';

export default function HopDongMuaForm({ mode, hopDongMuaId, initialData, onSaved, onCancel }: HopDongMuaFormProps) {
  const addToast = useToastStore((s) => s.addToast);

  const [soHopDong, setSoHopDong] = useState('');
  const [tenDuAn, setTenDuAn] = useState('');
  const [ngayKy, setNgayKy] = useState(todayVN());
  const [ghiChu, setGhiChu] = useState('');
  const [chiTiet, setChiTiet] = useState<ChiTietRow[]>([emptyRow()]);
  const [saving, setSaving] = useState(false);
  const [vatTuList, setVatTuList] = useState<VatTu[]>([]);
  const [linkedPromptOpen, setLinkedPromptOpen] = useState(false);
  const [linkedPromptText, setLinkedPromptText] = useState('');
  const [linkedPromptNeedInvoiceChoice, setLinkedPromptNeedInvoiceChoice] = useState(false);
  /** Đã có phiếu nhập hoặc hóa đơn nhập: được sửa đơn giá, số lượng, đơn vị. VAT và xóa dòng cũ vẫn khóa. */
  const [khoaDongLienKet, setKhoaDongLienKet] = useState(false);

  function dongCuBiKhoa(row: ChiTietRow): boolean {
    return khoaDongLienKet && Boolean(row.id);
  }
  const pendingPayloadRef = useRef<any>(null);
  /** Chỉ dùng khi tạo mới: lưu HĐ mua xong lập luôn phiếu nhập (tăng tồn). */
  const [taoPhieuNhap, setTaoPhieuNhap] = useState(false);

  // NCC search
  const [nccId, setNccId] = useState('');
  const [nccName, setNccName] = useState('');
  const [nccSearch, setNccSearch] = useState('');
  const [nccResults, setNccResults] = useState<NhaCungCap[]>([]);
  const [nccDropOpen, setNccDropOpen] = useState(false);
  const [nccSearching, setNccSearching] = useState(false);
  const nccDropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Toàn bộ danh mục VT — không lọc tồn kho / không bắt buộc có trên HĐ bán
    vatTuApi
      .list({ limit: 5000 })
      .then((r) => setVatTuList((r.data as VatTu[]) || []))
      .catch(() => setVatTuList([]));
  }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (nccDropRef.current && !nccDropRef.current.contains(e.target as Node)) {
        setNccDropOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const searchNccRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchNCC = useCallback((q: string) => {
    if (searchNccRef.current) clearTimeout(searchNccRef.current);
    if (!q.trim()) { setNccResults([]); return; }
    searchNccRef.current = setTimeout(async () => {
      setNccSearching(true);
      try {
        const res = await nhaCungCapApi.list({ search: q.trim(), limit: 20 });
        setNccResults((res.data as NhaCungCap[]) || []);
      } finally {
        setNccSearching(false);
      }
    }, 250);
  }, []);

  useEffect(() => {
    if (mode === 'create') {
      setSoHopDong(generateSoHopDongMua());
    } else if (initialData) {
      populate(initialData);
      const phieu = initialData.phieu_nhap_lien_quan || [];
      const hoaDon = initialData.hoa_don_lien_quan || [];
      setKhoaDongLienKet(phieu.length > 0 || hoaDon.length > 0);
    }
  }, [mode, initialData]);

  useEffect(() => {
    if (mode !== 'edit' || !hopDongMuaId) return;
    if (initialData?.phieu_nhap_lien_quan || initialData?.hoa_don_lien_quan) return;
    hopDongMuaApi
      .get(hopDongMuaId)
      .then((res) => {
        const phieu = res.data?.phieu_nhap_lien_quan || [];
        const hoaDon = res.data?.hoa_don_lien_quan || [];
        setKhoaDongLienKet(phieu.length > 0 || hoaDon.length > 0);
      })
      .catch(() => {});
  }, [mode, hopDongMuaId, initialData]);

  function populate(data: any) {
    setSoHopDong(data.so_hop_dong || '');
    setTenDuAn(data.ten_du_an || '');
    setNgayKy(isoToVN(data.ngay_ky));
    setGhiChu(data.ghi_chu || '');
    setNccId(String(data.nha_cung_cap_id || ''));
    const name = data.ten_nha_cung_cap || data.nha_cung_cap?.ten_nha_cung_cap || '';
    setNccName(name);
    setNccSearch(name);
    const rows: ChiTietRow[] = (data.chi_tiet || []).map((ct: any) => {
      const tenHd = ct.ten_san_pham || '';
      const tenCsdl =
        ct.vat_tu_ten ||
        ct.ten_vat_tu ||
        ct.ten_theo_vat_tu ||
        (ct.vat_tu_id
          ? vatTuList.find((v) => Number(v.id) === Number(ct.vat_tu_id))?.ten_vat_tu
          : '') ||
        '';
      return {
        tempId: crypto.randomUUID(),
        id: ct.id,
        ten_san_pham: tenHd,
        ten_theo_vat_tu: tenCsdl || tenHd,
        ten_csdl_goc: tenCsdl || tenHd,
        don_vi_goc: ct.vat_tu_don_vi || ct.don_vi || '',
        ma_vat_tu: ct.ma_vat_tu || null,
        vat_tu_id: ct.vat_tu_id ? Number(ct.vat_tu_id) : null,
        don_vi: ct.don_vi || '',
        so_luong: Number(ct.so_luong) || 1,
        don_gia: Number(ct.don_gia) || 0,
        thue_suat: Number(ct.thue_suat ?? 10),
        thanh_tien: calcThanhTien(Number(ct.so_luong) || 1, Number(ct.don_gia) || 0),
      };
    });
    setChiTiet(rows.length > 0 ? rows : [emptyRow()]);
  }

  function applyVatTuPick(tempId: string, vatTuId: string, picked?: VatTu | null) {
    setChiTiet((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (!vatTuId || !picked) {
          // Giữ tên/ĐV CSDL cũ để khi chọn mã mới vẫn biết tên HĐ có đang lấy từ mã cũ hay không
          return { ...row, vat_tu_id: null, ma_vat_tu: null, ten_theo_vat_tu: '' };
        }
        const tenCsdl = vatTuPickText(picked);
        const oldCatalog = (row.ten_csdl_goc || row.ten_theo_vat_tu || '').trim();
        // Mặc định tên trên HĐ = tên CSDL khi trống hoặc vẫn đang khớp tên CSDL của mã cũ
        const syncTenHd =
          !(row.ten_san_pham || '').trim() ||
          row.ten_san_pham.trim() === oldCatalog ||
          row.ten_san_pham.trim() === (row.ten_theo_vat_tu || '').trim();
        const oldUnit = (row.don_vi_goc || '').trim();
        const syncDonVi =
          !(row.don_vi || '').trim() ||
          (oldUnit !== '' && row.don_vi.trim() === oldUnit);
        return {
          ...row,
          vat_tu_id: Number(vatTuId),
          ma_vat_tu: picked.ma_vat_tu || null,
          ten_theo_vat_tu: tenCsdl,
          ten_csdl_goc: tenCsdl,
          ten_san_pham: syncTenHd ? tenCsdl : row.ten_san_pham,
          don_vi: syncDonVi ? picked.don_vi_tinh || row.don_vi : row.don_vi,
          don_vi_goc: picked.don_vi_tinh || row.don_vi_goc || '',
        };
      }),
    );
  }

  function maVatTuOfRow(row: ChiTietRow): string {
    if (row.ma_vat_tu) return row.ma_vat_tu;
    if (!row.vat_tu_id) return '';
    return vatTuList.find((v) => Number(v.id) === Number(row.vat_tu_id))?.ma_vat_tu || '';
  }

  function updateRow(tempId: string, field: keyof ChiTietRow, value: string | number | boolean) {
    setChiTiet((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (dongCuBiKhoa(row) && field === 'thue_suat') {
          return row;
        }
        const updated = { ...row, [field]: value } as ChiTietRow;
        updated.thanh_tien = calcThanhTien(Number(updated.so_luong), Number(updated.don_gia));
        return updated;
      })
    );
  }

  function insertRowAfter(afterTempId: string | null) {
    const newRow = emptyRow();
    setChiTiet((prev) => {
      if (afterTempId === null) return [newRow, ...prev];
      const idx = prev.findIndex((r) => r.tempId === afterTempId);
      const next = [...prev];
      next.splice(idx + 1, 0, newRow);
      return next;
    });
  }

  function removeRow(tempId: string) {
    setChiTiet((prev) => {
      if (prev.length <= 1) return prev;
      const row = prev.find((r) => r.tempId === tempId);
      if (row && dongCuBiKhoa(row)) return prev;
      return prev.filter((r) => r.tempId !== tempId);
    });
  }

  // ── Totals ───────────────────────────────────────────────────────────────
  const tongTruocVAT = chiTiet.reduce((s, r) => s + r.so_luong * r.don_gia, 0);
  const tongVAT = chiTiet.reduce((s, r) => s + r.so_luong * r.don_gia * (r.thue_suat / 100), 0);
  const tongThanhToan = tongTruocVAT + tongVAT;

  const vat8 = chiTiet
    .filter((r) => r.thue_suat === 8)
    .reduce((s, r) => s + r.so_luong * r.don_gia * 0.08, 0);
  const vat10 = chiTiet
    .filter((r) => r.thue_suat === 10)
    .reduce((s, r) => s + r.so_luong * r.don_gia * 0.1, 0);

  function isBlankChiTietRow(r: ChiTietRow): boolean {
    return (
      !(r.ten_san_pham || '').trim() &&
      !(r.ten_theo_vat_tu || '').trim() &&
      !(r.vat_tu_id && r.vat_tu_id > 0) &&
      !(r.don_vi || '').trim() &&
      !(Number(r.don_gia) > 0)
    );
  }

  // ── Save ─────────────────────────────────────────────────────────────────
  async function handleSave() {
    if (!nccId) { addToast('warning', 'Vui lòng chọn nhà cung cấp'); return; }
    if (!soHopDong.trim()) { addToast('warning', 'Vui lòng nhập số hợp đồng'); return; }
    if (!isValidVNDate(ngayKy)) { addToast('warning', 'Ngày ký không hợp lệ (dd/mm/yyyy)'); return; }

    // Tên theo HĐ trống → mặc định = tên CSDL; cập nhật form để người dùng thấy
    const normalized = chiTiet.map((r) => {
      const tenCsdl = (r.ten_theo_vat_tu || '').trim();
      const tenHd = (r.ten_san_pham || '').trim() || tenCsdl;
      return {
        ...r,
        ten_theo_vat_tu: tenCsdl || r.ten_theo_vat_tu,
        ten_san_pham: tenHd,
        thanh_tien: calcThanhTien(Number(r.so_luong), Number(r.don_gia)),
      };
    });
    setChiTiet(normalized);

    const errors: string[] = [];
    normalized.forEach((r, i) => {
      if (isBlankChiTietRow(r)) return;
      const stt = i + 1;
      if (!(r.ten_san_pham || '').trim()) {
        errors.push(`Dòng ${stt}: thiếu tên theo HĐ (và chưa có tên CSDL để điền)`);
      }
      if (!(Number(r.so_luong) > 0)) {
        errors.push(`Dòng ${stt}: số lượng phải lớn hơn 0`);
      }
      if (!(Number(r.don_gia) > 0)) {
        errors.push(`Dòng ${stt}: đơn giá phải lớn hơn 0`);
      }
    });
    if (errors.length) {
      const shown = errors.slice(0, 4).join('. ');
      addToast(
        'warning',
        errors.length > 4
          ? `${shown}. … (+${errors.length - 4} lỗi). Không lưu hợp đồng.`
          : `${shown}. Không lưu hợp đồng.`,
      );
      return;
    }

    const validRows = normalized.filter((r) => !isBlankChiTietRow(r));
    if (validRows.length === 0) {
      addToast('warning', 'Vui lòng thêm ít nhất một sản phẩm');
      return;
    }

    const tongLuu =
      validRows.reduce((s, r) => s + r.so_luong * r.don_gia, 0) +
      validRows.reduce((s, r) => s + r.so_luong * r.don_gia * (r.thue_suat / 100), 0);

    setSaving(true);
    try {
      const payload = {
        so_hop_dong: soHopDong.trim(),
        ten_du_an: tenDuAn.trim() || null,
        ngay_ky: vnToISO(ngayKy),
        nha_cung_cap_id: Number(nccId),
        tong_gia_tri: tongLuu,
        ghi_chu: ghiChu.trim() || null,
        chi_tiet: validRows.map((r) => {
          const tenHd = r.ten_san_pham.trim();
          return {
            // Giữ id dòng cũ để HĐN/PNH không mất liên kết khi sửa HĐ
            id: r.id || undefined,
            ten_san_pham: tenHd,
            // HĐN vẫn dùng cột này — mặc định giống tên theo HĐ
            ten_tren_hoa_don: tenHd || null,
            ten_vat_tu: r.ten_theo_vat_tu.trim() || tenHd || null,
            vat_tu_id: r.vat_tu_id && r.vat_tu_id > 0 ? r.vat_tu_id : null,
            don_vi: r.don_vi.trim(),
            so_luong: r.so_luong,
            don_gia: r.don_gia,
            thue_suat: r.thue_suat,
            thanh_tien: calcThanhTien(r.so_luong, r.don_gia),
          };
        }),
      };

      if (mode === 'edit') {
        const detailRes = await hopDongMuaApi.get(hopDongMuaId!);
        const phieu = (detailRes.data?.phieu_nhap_lien_quan || []) as any[];
        const hoaDon = (detailRes.data?.hoa_don_lien_quan || []) as any[];
        if (phieu.length || hoaDon.length) {
          const parts: string[] = [];
          if (phieu.length) {
            parts.push(
              `phiếu nhập ${phieu.map((p) => p.so_phieu || `#${p.id}`).join(', ')}`,
            );
          }
          if (hoaDon.length) {
            parts.push(
              `hóa đơn nhập ${hoaDon.map((h) => h.so_hoa_don || `#${h.id}`).join(', ')}`,
            );
          }
          pendingPayloadRef.current = payload;
          const over = oldLinesQtyOverInvoice(
            payload.chi_tiet,
            (detailRes.data?.chi_tiet || []) as Array<{ id?: number; so_luong?: number; don_gia?: number }>,
            (detailRes.data?.hoa_don_nhap_dong || []) as Array<{
              hop_dong_mua_chi_tiet_id?: number | null;
              vat_tu_id?: number | null;
              so_luong?: number;
              so_hoa_don?: string;
            }>,
          );
          if (hoaDon.length && over.items.length) {
            const first = over.items[0];
            const invoiceLabel = first.soHoaDon ? `hóa đơn ${first.soHoaDon}` : 'hóa đơn nhập';
            setLinkedPromptNeedInvoiceChoice(true);
            setLinkedPromptText(
              `Số lượng sau khi sửa của «${first.ten}» là ${first.soLuongMoi}, lớn hơn số lượng ${first.soLuongHoaDon} trên ${invoiceLabel}. Hóa đơn sẽ không bị xóa tự động. Chọn giữ hóa đơn hoặc xóa hóa đơn. Phiếu nhập vẫn được cập nhật. Dòng mới chỉ thêm vào phiếu nhập.`,
            );
          } else {
            setLinkedPromptNeedInvoiceChoice(false);
            setLinkedPromptText(
              `Hợp đồng này đang liên kết ${parts.join(' và ')}. Được sửa đơn giá, số lượng và đơn vị. Nếu chỉ đổi mã vật tư, lưu sẽ cập nhật cả phiếu nhập và hóa đơn nhập. Nếu đổi đơn vị, lưu sẽ cập nhật hóa đơn nhập; phiếu nhập không lưu đơn vị. Nếu đổi đơn giá hoặc số lượng, lưu sẽ cập nhật phiếu nhập và xóa hóa đơn nhập. Nếu số lượng sau khi sửa của vật tư cũ lớn hơn trên hóa đơn, lưu sẽ hỏi giữ hay xóa hóa đơn. Dòng mới chỉ thêm vào phiếu nhập. VAT dòng cũ giữ nguyên. Không xóa dòng cũ. Số phiếu và ngày phiếu được giữ nguyên.`,
            );
          }
          setLinkedPromptOpen(true);
          setSaving(false);
          return;
        }
      }

      if (mode === 'create') {
        const result = await hopDongMuaApi.create(payload);
        const hdmId = Number(result.data?.id);
        if (!hdmId) throw new Error('Thiếu id hợp đồng mua');

        if (taoPhieuNhap) {
          try {
            const detailRes = await hopDongMuaApi.get(hdmId);
            const lines = ((detailRes.data?.chi_tiet || []) as any[]).filter(
              (ct) => Number(ct.vat_tu_id) > 0 && Number(ct.so_luong) > 0,
            );
            if (!lines.length) {
              addToast(
                'warning',
                'Đã tạo HĐ mua nhưng không có vật tư để lập phiếu nhập',
              );
            } else {
              const nam = namTuNgay(ngayKy, vnToISO(ngayKy));
              const soRes = await phieuNhapHangApi.soTiepTheo(nam);
              await phieuNhapHangApi.create({
                so_phieu: soRes.data?.so,
                ngay_nhap: vnToISO(ngayKy),
                nha_cung_cap_id: Number(nccId),
                hop_dong_mua_id: hdmId,
                hoa_don_nhap_id: null,
                ghi_chu: `Nhập theo HĐ ${soHopDong.trim()}`,
                chi_tiet: lines.map((ct) => ({
                  vat_tu_id: Number(ct.vat_tu_id),
                  hop_dong_mua_chi_tiet_id: ct.id || null,
                  so_luong: Number(ct.so_luong),
                  don_gia: ct.don_gia != null ? Number(ct.don_gia) : null,
                  ghi_chu: '',
                })),
              });
              addToast('success', 'Đã tạo hợp đồng mua và phiếu nhập hàng');
            }
          } catch (err) {
            addToast(
              'warning',
              err instanceof Error
                ? `Đã tạo HĐ mua nhưng lỗi phiếu nhập: ${err.message}`
                : 'Đã tạo HĐ mua nhưng không tạo được phiếu nhập',
            );
          }
        } else {
          addToast('success', 'Tạo hợp đồng mua thành công');
        }
        onSaved(hdmId);
      } else {
        const result = await hopDongMuaApi.update(hopDongMuaId!, payload);
        addToast('success', thongBaoSauKhiLuu(result));
        onSaved(hopDongMuaId!);
      }
    } catch (err) {
      addToast(
        'error',
        err instanceof Error && err.message
          ? err.message
          : mode === 'create'
            ? 'Không thể tạo hợp đồng mua'
            : 'Không thể cập nhật hợp đồng mua',
      );
    } finally {
      setSaving(false);
    }
  }

  function thongBaoSauKhiLuu(result: {
    cap_nhat_chung_tu?: {
      phieu_nhap?: number;
      hoa_don_nhap?: number;
      so_phieu?: string[];
      so_hoa_don?: string[];
      hoa_don_da_xoa?: string[];
      hoa_don_da_giu?: boolean;
    } | null;
  }) {
    const soPhieu = (result.cap_nhat_chung_tu?.so_phieu || []).filter(Boolean);
    const soHoaDon = (result.cap_nhat_chung_tu?.so_hoa_don || []).filter(Boolean);
    const daXoa = (result.cap_nhat_chung_tu?.hoa_don_da_xoa || []).filter(Boolean);
    const parts: string[] = [];
    if (soPhieu.length) parts.push(`phiếu nhập ${soPhieu.join(', ')}`);
    else if ((result.cap_nhat_chung_tu?.phieu_nhap || 0) > 0) {
      parts.push(`${result.cap_nhat_chung_tu?.phieu_nhap} phiếu nhập`);
    }
    if (soHoaDon.length) parts.push(`hóa đơn nhập ${soHoaDon.join(', ')}`);
    else if ((result.cap_nhat_chung_tu?.hoa_don_nhap || 0) > 0) {
      parts.push(`${result.cap_nhat_chung_tu?.hoa_don_nhap} hóa đơn nhập`);
    }
    if (daXoa.length) {
      const updated = parts.length ? ` Đã cập nhật ${parts.join(' và ')}.` : '';
      return `Đã lưu hợp đồng.${updated} Đã xóa hóa đơn nhập ${daXoa.join(', ')}.`;
    }
    if (result.cap_nhat_chung_tu?.hoa_don_da_giu) {
      const updated = parts.length ? ` Đã cập nhật ${parts.join(' và ')}.` : '';
      return `Đã lưu hợp đồng.${updated} Đã giữ hóa đơn nhập.`;
    }
    if (!parts.length) return 'Đã lưu hợp đồng mua.';
    return `Đã lưu hợp đồng và cập nhật ${parts.join(' và ')}.`;
  }

  async function saveEditedContract(invoiceChoice?: 'giu' | 'xoa') {
    const payload = pendingPayloadRef.current;
    if (!payload || !hopDongMuaId) return;
    setLinkedPromptOpen(false);
    setSaving(true);
    try {
      const result = await hopDongMuaApi.update(hopDongMuaId, {
        ...payload,
        cap_nhat_chung_tu_lien_quan: true,
        ...(invoiceChoice ? { hoa_don_nhap_khi_tang_sl: invoiceChoice } : {}),
      });
      addToast('success', thongBaoSauKhiLuu(result));
      pendingPayloadRef.current = null;
      onSaved(hopDongMuaId);
    } catch (err) {
      addToast(
        'error',
        err instanceof Error && err.message ? err.message : 'Không thể cập nhật hợp đồng mua',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      {/* Header info */}
      <div className="p-4 border-b border-gray-100 space-y-3">
        {mode === 'create' && (
          <label className="flex items-start gap-3 p-3 rounded-lg border border-blue-200 bg-blue-50 cursor-pointer select-none">
            <input
              type="checkbox"
              className="mt-1 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              checked={taoPhieuNhap}
              onChange={(e) => setTaoPhieuNhap(e.target.checked)}
            />
            <span className="min-w-0">
              <span className="font-semibold text-sm text-blue-900 inline-flex items-center gap-1.5">
                <PackagePlus className="w-4 h-4 shrink-0" />
                Đồng thời tạo phiếu nhập hàng
              </span>
              <span className="block text-xs text-blue-800/80 mt-0.5">
                Sau khi lưu HĐ sẽ lập phiếu nhập theo đúng SL dòng hàng và tăng tồn kho.
              </span>
            </span>
          </label>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Số Hợp đồng <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={soHopDong}
              onChange={(e) => setSoHopDong(e.target.value)}
              className="input-field text-sm"
              placeholder="Số HĐ..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Tên dự án</label>
            <input
              type="text"
              value={tenDuAn}
              onChange={(e) => setTenDuAn(e.target.value)}
              className="input-field text-sm"
              placeholder="Tên dự án..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Ngày ký</label>
            <VnDateInput value={ngayKy} onChange={setNgayKy} />
          </div>

          <div className="lg:col-span-2 relative" ref={nccDropRef}>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Nhà cung cấp <span className="text-red-500">*</span></label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={nccSearch}
                onChange={(e) => {
                  const v = e.target.value;
                  setNccSearch(v);
                  if (nccId && v !== nccName) { setNccId(''); setNccName(''); }
                  setNccDropOpen(true);
                  searchNCC(v);
                }}
                onFocus={() => {
                  setNccDropOpen(true);
                  if (!nccId) searchNCC(nccSearch);
                }}
                className="input-field text-sm pl-7 pr-7 w-full"
                placeholder="Tìm nhà cung cấp..."
              />
              {nccSearch && (
                <button
                  type="button"
                  onClick={() => { setNccSearch(''); setNccId(''); setNccName(''); setNccResults([]); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {nccDropOpen && (nccSearching || nccResults.length > 0) && (
              <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto">
                {nccSearching ? (
                  <div className="px-3 py-2 text-xs text-gray-400">Đang tìm...</div>
                ) : (
                  nccResults.map((ncc) => (
                    <button
                      key={ncc.id}
                      type="button"
                      className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors"
                      onClick={() => {
                        setNccId(String(ncc.id));
                        setNccName(ncc.ten_nha_cung_cap);
                        setNccSearch(ncc.ten_nha_cung_cap);
                        setNccDropOpen(false);
                      }}
                    >
                      <span className="font-medium text-gray-900">{ncc.ten_nha_cung_cap}</span>
                    </button>
                  ))
                )}
              </div>
            )}
            {nccId && (
              <div className="mt-1 text-xs text-green-600 font-medium">✓ {nccName}</div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Ghi chú</label>
            <input
              type="text"
              value={ghiChu}
              onChange={(e) => setGhiChu(e.target.value)}
              className="input-field text-sm"
              placeholder="Ghi chú..."
            />
          </div>
        </div>
      </div>

      {/* Chi tiết table */}
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-gray-600 uppercase tracking-widest">Chi tiết sản phẩm hợp đồng</span>
        </div>
        {khoaDongLienKet && (
          <p className="mb-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Hợp đồng đã có phiếu nhập hoặc hóa đơn nhập. Được sửa đơn giá, số lượng và đơn vị. Chỉ đổi mã vật tư thì cập nhật cả phiếu nhập và hóa đơn nhập. Đổi đơn giá hoặc số lượng thì cập nhật phiếu nhập và xóa hóa đơn nhập. Nếu số lượng sau khi sửa của vật tư cũ lớn hơn trên hóa đơn, lưu sẽ hỏi giữ hay xóa hóa đơn. Đổi đơn vị thì cập nhật hóa đơn nhập. Dòng mới chỉ thêm vào phiếu nhập. VAT dòng cũ bị khóa. Không xóa dòng cũ.
          </p>
        )}

        <div className="rounded-lg border border-gray-200 overflow-hidden">
          <table className="chi-tiet-compact">
            <colgroup>
              <col className="w-[2.75rem]" />
              <col className="w-[5%]" />
              <col />
              <col />
              <col className="w-[4%]" />
              <col className="w-[5%]" />
              <col className="w-[9%]" />
              <col className="w-[9%]" />
              <col className="w-[4%]" />
              <col className="w-[2.75rem]" />
            </colgroup>
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-center text-gray-600">STT</th>
                <th className="text-left text-gray-600">Mã</th>
                <th className="text-left text-gray-600">Tên trên CSDL</th>
                <th className="text-left text-gray-600">Tên theo HĐ</th>
                <th className="text-center text-gray-600">ĐV</th>
                <th className="text-right text-gray-600">SL</th>
                <th className="text-right text-gray-600">Đơn giá</th>
                <th className="text-right text-gray-600">Thành tiền</th>
                <th className="text-center text-gray-600">VAT</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {chiTiet.map((row, idx) => (
                <tr key={row.tempId} className="group border-b border-gray-100 hover:bg-blue-50/30 transition-colors">
                  <td className="text-center align-middle">
                    <div className="flex flex-col items-center gap-px">
                      <span className="text-[13px] text-gray-500 font-bold tabular-nums">{idx + 1}</span>
                      <button
                        onClick={() => insertRowAfter(row.tempId)}
                        title="Thêm dòng bên dưới"
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </td>
                  <td className="align-middle font-medium text-slate-600 whitespace-nowrap text-[13px]">
                    {maVatTuOfRow(row) || '—'}
                  </td>
                  <td className="chi-tiet-name">
                    <VatTuFilterField
                      value={row.vat_tu_id ? String(row.vat_tu_id) : ''}
                      onChange={(id, picked) => applyVatTuPick(row.tempId, id, picked)}
                      options={vatTuList}
                      allowFreeText
                      textValue={row.ten_theo_vat_tu}
                      onTextChange={(text) =>
                        setChiTiet((prev) =>
                          prev.map((r) => {
                            if (r.tempId !== row.tempId) return r;
                            // Chỉ cập nhật ô tìm CSDL. Tên theo HĐ đổi khi chọn mã mới, không theo chữ đang gõ.
                            return {
                              ...r,
                              ten_theo_vat_tu: text,
                            };
                          }),
                        )
                      }
                      getPickText={vatTuPickText}
                      placeholder="Tìm tên/mã VT..."
                      hideTonKho
                      className="w-full"
                    />
                  </td>
                  <td className="chi-tiet-name">
                    <textarea
                      value={row.ten_san_pham}
                      rows={Math.min(4, Math.max(1, Math.ceil((row.ten_san_pham || '').length / 28)))}
                      onChange={(e) => updateRow(row.tempId, 'ten_san_pham', e.target.value)}
                      className={`${inputCls} resize-none whitespace-pre-wrap break-words leading-snug`}
                      placeholder="Tên trên HĐ..."
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      value={row.don_vi}
                      onChange={(e) => updateRow(row.tempId, 'don_vi', e.target.value)}
                      className={`${inputCls} text-center`}
                      placeholder="ĐV"
                    />
                  </td>
                  <td className="num-col">
                    <NumInput
                      value={row.so_luong}
                      onChange={(v) => updateRow(row.tempId, 'so_luong', v)}
                      className={`${inputCls} text-right tabular-nums`}
                      min={1}
                      isInteger
                      format="number"
                    />
                  </td>
                  <td className="num-col">
                    <NumInput
                      value={row.don_gia}
                      onChange={(v) => updateRow(row.tempId, 'don_gia', v)}
                      className={`${inputCls} text-right tabular-nums text-blue-700`}
                      min={0}
                      isInteger
                      format="money"
                    />
                  </td>
                  <td className="num-col font-semibold text-gray-800">
                    {row.thanh_tien > 0 ? formatVND(row.thanh_tien) : <span className="text-gray-400">0</span>}
                  </td>
                  <td className="num-col">
                    <select
                      value={row.thue_suat}
                      disabled={dongCuBiKhoa(row)}
                      onChange={(e) => updateRow(row.tempId, 'thue_suat', Number(e.target.value))}
                      className="w-full px-0.5 py-0.5 text-[13px] text-center border border-gray-200 rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-white disabled:text-gray-500 disabled:cursor-not-allowed"
                    >
                      <option value={0}>0%</option>
                      <option value={8}>8%</option>
                      <option value={10}>10%</option>
                    </select>
                  </td>
                  <td className="text-center align-middle">
                    <button
                      onClick={() => removeRow(row.tempId)}
                      disabled={dongCuBiKhoa(row) || chiTiet.length <= 1}
                      className="p-0.5 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-20 disabled:cursor-not-allowed"
                      title={dongCuBiKhoa(row) ? 'Không xóa dòng cũ khi đã có phiếu nhập hoặc hóa đơn nhập' : 'Xóa dòng'}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          onClick={() => insertRowAfter(chiTiet[chiTiet.length - 1]?.tempId ?? null)}
          className="mt-3 w-full py-2 border-2 border-dashed border-gray-300 text-gray-500 rounded-lg text-sm hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50 transition-all font-medium"
        >
          + THÊM SẢN PHẨM
        </button>
      </div>

      {/* Summary */}
      <div className="px-4 pb-4">
        <div className="rounded-xl p-4 bg-white border border-gray-200 max-w-sm ml-auto">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Tiền hàng (chưa VAT):</span>
              <span className="font-medium text-gray-900">{tongTruocVAT > 0 ? formatVND(tongTruocVAT) : '0'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-500">Thuế VAT 8%:</span>
              <span className="text-red-500">{formatVND(vat8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-500">Thuế VAT 10%:</span>
              <span className="text-red-500">{formatVND(vat10)}</span>
            </div>
            <div className="border-t border-gray-200 pt-2 mt-2 flex justify-between items-center">
              <span className="font-bold text-gray-800 uppercase text-xs tracking-wide">Tổng thanh toán:</span>
              <span className="text-lg font-bold text-blue-700">
                {tongThanhToan > 0 ? formatVND(tongThanhToan) : <span className="text-blue-400">0</span>}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-gray-100 bg-gray-50 rounded-b-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <button
          onClick={onCancel}
          className="px-5 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
        >
          {mode === 'create' ? 'QUAY LẠI' : 'HỦY'}
        </button>
        <button
          className="flex items-center justify-center gap-2 px-5 py-2 bg-blue-600 text-white text-sm font-bold rounded-lg hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50 sm:ml-auto"
          onClick={handleSave}
          disabled={saving}
        >
          <Save className="w-4 h-4" />
          {saving
            ? 'Đang lưu...'
            : mode === 'create' && taoPhieuNhap
              ? 'LƯU HĐ + PHIẾU NHẬP'
              : 'LƯU HỢP ĐỒNG'}
        </button>
      </div>

      <Modal
        open={linkedPromptOpen}
        onOpenChange={(open) => {
          setLinkedPromptOpen(open);
          if (!open) {
            pendingPayloadRef.current = null;
            setLinkedPromptNeedInvoiceChoice(false);
          }
        }}
        title={linkedPromptNeedInvoiceChoice ? 'Giữ hay xóa hóa đơn nhập?' : 'Cập nhật phiếu nhập và hóa đơn nhập?'}
        footer={
          <>
            <button
              className="btn-secondary"
              onClick={() => {
                setLinkedPromptOpen(false);
                pendingPayloadRef.current = null;
                setLinkedPromptNeedInvoiceChoice(false);
              }}
            >
              Hủy
            </button>
            {linkedPromptNeedInvoiceChoice ? (
              <>
                <button className="btn-secondary" onClick={() => void saveEditedContract('giu')}>
                  Giữ hóa đơn
                </button>
                <button className="btn-primary" onClick={() => void saveEditedContract('xoa')}>
                  Xóa hóa đơn
                </button>
              </>
            ) : (
              <button className="btn-primary" onClick={() => void saveEditedContract()}>
                Lưu và cập nhật chứng từ
              </button>
            )}
          </>
        }
      >
        <p className="text-sm text-gray-600">{linkedPromptText}</p>
      </Modal>
    </div>
  );
}
