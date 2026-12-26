import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { hopDongApi, khachHangApi, baoGiaApi, nhaCungCapApi, vatTuApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { foldSearchText, textMatchesQuery } from '../../lib/searchText';
import { useToastStore } from '../../store/toast';
import {
  formatVND,
  generateSoHopDong,
  applyNextSoHopDong,
  parseSttTuSoHopDong,
  calcGiaBanGoiY,
  calcThanhTienBan,
  calcVAT,
  calcTongTruocVAT,
  calcTongVAT,
  calcTongThanhToan,
  applyVanChuyenToChiTiet,
  giaBanChuaVanChuyenFromBg,
  calcLaiPhanTramTuGiaBan,
  giaBanThuanChoLoiNhuan,
  calcLoiNhuanGop,
  todayVN,
  isoToVN,
  vnToISO,
  isValidVNDate,
  parseTSV,
  isChiTietRowTrong,
  namTuNgay,
  trangThaiHopDongLabel,
  buildTenFolderHopDong,
  driveFolderUrl,
} from '../../lib/utils';
import { Save, ClipboardList, ClipboardPaste, FileSpreadsheet, RefreshCw, Search, X, ExternalLink, Layers, Trash2, Plus } from 'lucide-react';
import ChiTietSttCell from '../../components/shared/ChiTietSttCell';
import ChiTietRowActions from '../../components/shared/ChiTietRowActions';
import LoiNhuanGopSummary from '../../components/shared/LoiNhuanGopSummary';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import HopDongVatTuFilterField from '../../components/hop-dong/HopDongVatTuFilterField';
import NumInput from '../../components/ui/NumInput';
import VnDateInput from '../../components/ui/VnDateInput';
import Modal from '../../components/ui/Modal';
import {
  EntityFormMetaSection,
  EntityFormMetaRow,
  EntityFormField,
} from '../../components/shared/EntityFormMeta';
import type { KhachHang, HopDong, HopDongChiTiet, HopDongChiTietThanhPhan, BaoGia, NhaCungCap, VatTu } from '../../types';
import { reorderChiTietByTempId } from '../../lib/chiTietReorder';

interface ChiTietRow extends HopDongChiTiet {
  tempId: string;
  isNew: boolean;
  deleted?: boolean;
  gia_ban_chua_van_chuyen?: number;
  thanh_phan?: HopDongChiTietThanhPhan[];
  showBom?: boolean;
}

interface HopDongFormProps {
  mode: 'create' | 'edit';
  hopDongId?: number;
  initialData?: HopDong & { chi_tiet?: HopDongChiTiet[] };
  fromBaoGia?: {
    bao_gia_id: number;
    so_bao_gia: string;
    khach_hang_id: number;
    ten_cong_ty: string;
    ten_du_an: string;
    che_do_van_chuyen: number;
    phi_van_chuyen: number;
    chi_tiet: any[];
  };
  onSaved: (savedId: number) => void;
  onCancel: () => void;
}

const toChiTietRow = (ct: HopDongChiTiet): ChiTietRow => {
  const giaChua = Number((ct as ChiTietRow).gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0;
  return {
    ...ct,
    vat_tu_id: ct.vat_tu_id ? Number(ct.vat_tu_id) : null,
    ma_vat_tu: ct.ma_vat_tu || null,
    ten_theo_vat_tu: ct.ten_theo_vat_tu || '',
    gia_ban_chua_van_chuyen: giaChua,
    gia_ban_thuc_te: giaChua,
    tempId: ct.id ? `existing-${ct.id}` : crypto.randomUUID(),
    isNew: !ct.id,
    thanh_phan: (ct.thanh_phan || []).map((tp) => ({
      ...tp,
      vat_tu_id: Number(tp.vat_tu_id),
      so_luong_dinh_muc: Number(tp.so_luong_dinh_muc) || 0,
    })),
    showBom: false,
  };
};

function buildChiTietRowFromBaoGia(ct: any): ChiTietRow {
  const giaChua = giaBanChuaVanChuyenFromBg(ct);
  const giaBanBg = Number(ct.gia_ban_thuc_te) || giaChua;
  const soLuong = Number(ct.so_luong) || 1;
  const gv = Number(ct.don_gia_von) || 0;
  const lai = gv > 0 ? calcLaiPhanTramTuGiaBan(giaBanBg, gv) : Number(ct.lai_suat_phan_tram) || 5;

  return {
    tempId: crypto.randomUUID(),
    isNew: true,
    ten_san_pham: ct.ten_san_pham || '',
    vat_tu_id: ct.vat_tu_id ? Number(ct.vat_tu_id) : null,
    ma_vat_tu: ct.ma_vat_tu || null,
    ten_theo_vat_tu: ct.ten_theo_vat_tu || ct.ten_san_pham || '',
    don_vi: ct.don_vi || '',
    so_luong: soLuong,
    don_gia_von: gv,
    lai_suat_phan_tram: lai,
    gia_ban_chua_van_chuyen: giaChua,
    gia_ban_thuc_te: giaChua,
    thue_suat: Number(ct.thue_suat) || 10,
    chenh_lech_phan_tram: 0,
    gia_hop_dong: giaBanBg,
    nha_cung_cap_id: null,
    thanh_phan: [],
    showBom: false,
  };
}

function roundGia1K(value: number): number {
  return Math.round(value / 1000) * 1000;
}

function giaHopDongFromBanVaChenh(giaBanCoVc: number, chenhPct: number): number {
  return roundGia1K(calcGiaBanGoiY(giaBanCoVc, Number(chenhPct) || 0));
}

function chenhFromGiaHd(giaHD: number, giaBanCoVc: number): number {
  if (giaBanCoVc <= 0) return 0;
  return Math.round(((Number(giaHD) - giaBanCoVc) / giaBanCoVc) * 100 * 100) / 100;
}

function giaHdHienThi(row: ChiTietRow): number {
  return Number(row.gia_hop_dong) || 0;
}

/** Giá HĐ trống hoặc đang bằng giá bán gồm VC → giữ mặc định CL% = 0. */
function giaHdDangMacDinhTheoGiaBan(giaHD: number, giaBanCoVc: number): boolean {
  const hd = Number(giaHD) || 0;
  const ban = Number(giaBanCoVc) || 0;
  if (!(hd > 0)) return true;
  return Math.round(hd) === Math.round(ban);
}

function applyGiaHdMacDinhTuGiaBanCoVc(
  rows: ChiTietRow[],
  cheDo: number,
  phi: number,
  match: (row: ChiTietRow) => boolean,
): ChiTietRow[] {
  const active = rows.filter((r) => !r.deleted);
  return rows.map((row) => {
    if (row.deleted || !match(row)) return row;
    const giaBanCoVc = getGiaBanCoVcForRow(row, active, cheDo, phi);
    return {
      ...row,
      gia_hop_dong: giaBanCoVc,
      chenh_lech_phan_tram: 0,
    };
  });
}

/** Giữ giá HĐ đã nhập; cập nhật CL% theo giá bán hiện tại (SL đổi không kéo giá HĐ). */
function mapRowsKeepGiaHdSyncChenh(
  rows: ChiTietRow[],
  cheDo: number,
  phi: number
): ChiTietRow[] {
  const active = rows.filter((r) => !r.deleted);
  return rows.map((row) => {
    if (row.deleted) return row;
    const giaBanCoVc = getGiaBanCoVcForRow(row, active, cheDo, phi);
    return { ...row, chenh_lech_phan_tram: chenhFromGiaHd(giaHdHienThi(row), giaBanCoVc) };
  });
}

function rowsForVanChuyen(rows: ChiTietRow[]): ChiTietRow[] {
  return rows.map((r) => ({
    ...r,
    gia_ban_chua_van_chuyen: r.gia_ban_chua_van_chuyen ?? r.gia_ban_thuc_te ?? 0,
  }));
}

function getGiaBanCoVcForRow(
  row: ChiTietRow,
  activeRows: ChiTietRow[],
  cheDo: number,
  phi: number
): number {
  const vcRow = applyVanChuyenToChiTiet(rowsForVanChuyen(activeRows), cheDo, phi).find(
    (x) => x.tempId === row.tempId
  );
  return vcRow?.gia_ban_thuc_te ?? (Number(row.gia_ban_chua_van_chuyen) || 0);
}

function getGiaBanChoTinhLai(
  row: ChiTietRow,
  activeRows: ChiTietRow[],
  cheDo: number,
  phi: number
): number {
  if (cheDo === 1) {
    return giaBanThuanChoLoiNhuan(
      {
        gia_ban_chua_van_chuyen: row.gia_ban_chua_van_chuyen,
        gia_ban_thuc_te: row.gia_ban_thuc_te,
      },
      1
    );
  }
  return getGiaBanCoVcForRow(row, activeRows, cheDo, phi);
}

/** Lãi % = (giá bán thuần − giá vốn) / giá vốn; chế độ phân bổ: giá thuần = giá chưa VC. */
function syncLaiTuGiaBan(
  row: ChiTietRow,
  activeRows: ChiTietRow[],
  cheDo: number,
  phi: number
): ChiTietRow {
  const giaBan = getGiaBanChoTinhLai(row, activeRows, cheDo, phi);
  const gv = Number(row.don_gia_von) || 0;
  return {
    ...row,
    lai_suat_phan_tram: gv > 0 ? calcLaiPhanTramTuGiaBan(giaBan, gv) : row.lai_suat_phan_tram ?? 0,
  };
}

const emptyChiTiet = (): ChiTietRow => ({
  tempId: crypto.randomUUID(),
  isNew: true,
  ten_san_pham: '',
  vat_tu_id: null,
  ten_theo_vat_tu: '',
  don_vi: '',
  so_luong: 1,
  don_gia_von: 0,
  lai_suat_phan_tram: 5,
  gia_ban_chua_van_chuyen: 0,
  gia_ban_thuc_te: 0,
  thue_suat: 10,
  chenh_lech_phan_tram: 0,
  gia_hop_dong: 0,
  nha_cung_cap_id: null,
  thanh_phan: [],
  showBom: false,
});

const inputCls = 'w-full px-1 py-0.5 text-[13px] border border-transparent rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-transparent hover:bg-white hover:border-gray-300 transition-all';

/**
 * Ô nhập 1 dòng nhưng tự giãn khi nội dung xuống dòng (giữ \n để xuất Word),
 * cao bằng các ô input khác trong cùng hàng.
 */
function AutoGrowTextarea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // scrollHeight không gồm viền → cộng thêm để cao đúng bằng input (box-sizing: border-box)
    const borders = el.offsetHeight - el.clientHeight;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight + borders}px`;
  }, []);

  useLayoutEffect(() => {
    resize();
  }, [value, resize]);

  useEffect(() => {
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [resize]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="input-field text-sm w-full resize-none overflow-hidden leading-5"
    />
  );
}


function NhaCungCapPicker({
  valueId,
  valueName,
  options,
  onPick,
}: {
  valueId?: number | null;
  valueName?: string | null;
  options: NhaCungCap[];
  onPick: (id: number | null, name: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(valueName || '');
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setQuery(valueName || '');
  }, [valueName, valueId, open]);

  function place() {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setBox({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 240) });
  }

  const matches = useMemo(() => {
    const q = query.trim();
    const selected = foldSearchText(valueName || '');
    const list = !q || foldSearchText(q) === selected
      ? options
      : options.filter((ncc) => textMatchesQuery(ncc.ten_nha_cung_cap || '', q));
    return list.slice(0, 40);
  }, [options, query, valueName]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (inputRef.current?.contains(t) || dropRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onMove() { place(); }
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  return (
    <div className="relative">
      <Search className="absolute left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
      <input
        ref={inputRef}
        type="text"
        value={open ? query : (valueName || '')}
        placeholder="Tìm NCC..."
        onFocus={() => { setQuery(valueName || ''); setOpen(true); place(); }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          place();
          if (!e.target.value.trim()) onPick(null, null);
        }}
        className={`${inputCls} pl-5 pr-5 text-xs ${valueId ? 'bg-white' : ''}`}
      />
      {(open ? query : valueName) && (
        <button
          type="button"
          className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { onPick(null, null); setQuery(''); setOpen(true); place(); inputRef.current?.focus(); }}
        >
          <X className="w-3 h-3" />
        </button>
      )}
      {open && box && createPortal(
        <div
          ref={dropRef}
          className="fixed z-[80] bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto"
          style={{ top: box.top, left: box.left, width: box.width }}
        >
          {matches.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400">Không thấy nhà cung cấp</div>
          ) : matches.map((ncc) => (
            <button
              key={ncc.id}
              type="button"
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 text-gray-800"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(ncc.id, ncc.ten_nha_cung_cap);
                setQuery(ncc.ten_nha_cung_cap);
                setOpen(false);
              }}
            >
              {ncc.ten_nha_cung_cap}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

export default function HopDongForm({ mode, hopDongId, initialData, fromBaoGia, onSaved, onCancel }: HopDongFormProps) {
  const addToast = useToastStore((s) => s.addToast);

  const [khachHangId, setKhachHangId] = useState('');
  const [khachHangName, setKhachHangName] = useState('');
  const [soHopDong, setSoHopDong] = useState('');
  const soHopDongRef = useRef(soHopDong);
  soHopDongRef.current = soHopDong;
  const [ngayHopDong, setNgayHopDong] = useState(todayVN());
  const [tenDuAn, setTenDuAn] = useState('');
  const [cheDoVanChuyen, setCheDoVanChuyen] = useState<number>(0);
  const [phiVanChuyen, setPhiVanChuyen] = useState(0);
  const [moTaNoiDung, setMoTaNoiDung] = useState('');
  const [diaDiemGiaoHang, setDiaDiemGiaoHang] = useState('');
  const [tienDoSanXuat, setTienDoSanXuat] = useState('');
  const [tenFolder, setTenFolder] = useState('');
  const [idFolder, setIdFolder] = useState('');
  const [driveEmail, setDriveEmail] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const folderTouchedRef = useRef(false);
  const [trangThai, setTrangThai] = useState('Hieu luc');
  const [tyLeTamUng, setTyLeTamUng] = useState(30);
  const [giaTriTamUng, setGiaTriTamUng] = useState(0);
  /** Bỏ qua 1 lần tự tính tạm ứng khi vừa load HĐ (giữ giá trị đã lưu). */
  const skipTamUngRecalcRef = useRef(false);
  /** Bỏ qua 1 lần tính lại giá HĐ khi load form (giữ đơn giá đã lưu). */
  const skipGiaHdFromVcRef = useRef(false);
  /** Chế độ/phí VC lần trước — dùng để cộng/trừ VC vào giá HĐ khi đổi. */
  const prevVcRef = useRef<{ cheDo: number; phi: number; ready: boolean }>({
    cheDo: 0,
    phi: 0,
    ready: false,
  });

  // KH search dropdown
  const [khSearch, setKhSearch] = useState('');
  const [khResults, setKhResults] = useState<KhachHang[]>([]);
  const [khDropOpen, setKhDropOpen] = useState(false);
  const [khSearching, setKhSearching] = useState(false);
  const khDropRef = useRef<HTMLDivElement>(null);

  const [chiTiet, setChiTiet] = useState<ChiTietRow[]>([emptyChiTiet()]);
  const [saving, setSaving] = useState(false);
  const [showExcelPaste, setShowExcelPaste] = useState(false);
  const [excelText, setExcelText] = useState('');
  const excelTextareaRef = useRef<HTMLTextAreaElement>(null);
  const phiVCNum = Number(phiVanChuyen) || 0;
  const [dragTempId, setDragTempId] = useState<string | null>(null);
  const [dragOverTempId, setDragOverTempId] = useState<string | null>(null);
  const [nhaCungCapList, setNhaCungCapList] = useState<NhaCungCap[]>([]);
  const [vatTuList, setVatTuList] = useState<VatTu[]>([]);
  /** VT còn tồn hoặc còn SL HĐ mua chưa xuất HĐ — chọn BOM */
  /** Modal BOM theo dòng sản phẩm — chỉnh trên bản nháp, Lưu mới ghi vào HĐ */
  const [bomModalTempId, setBomModalTempId] = useState<string | null>(null);
  const [bomDraft, setBomDraft] = useState<HopDongChiTietThanhPhan[]>([]);

  // Inherit from bao gia modal
  const [showInheritModal, setShowInheritModal] = useState(false);
  const [inheritKhachHangFilter, setInheritKhachHangFilter] = useState('');
  const [inheritBaoGiaList, setInheritBaoGiaList] = useState<(BaoGia & { ten_cong_ty?: string })[]>([]);
  const [inheritLoading, setInheritLoading] = useState(false);

  useEffect(() => {
    nhaCungCapApi.list({ limit: 1000 })
      .then(({ data }) => {
        const list = ((data as NhaCungCap[]) || []).slice().sort((a, b) =>
          (a.ten_nha_cung_cap || '').localeCompare(b.ten_nha_cung_cap || '', 'vi'),
        );
        setNhaCungCapList(list);
      })
      .catch(() => setNhaCungCapList([]));
    vatTuApi.list({ limit: 5000 })
      .then(({ data }) => setVatTuList((data as VatTu[]) || []))
      .catch(() => setVatTuList([]));
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (khDropRef.current && !khDropRef.current.contains(e.target as Node)) {
        setKhDropOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Debounced KH search
  const searchKhRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchKhachHang = useCallback((q: string) => {
    if (searchKhRef.current) clearTimeout(searchKhRef.current);
    if (!q.trim()) { setKhResults([]); return; }
    searchKhRef.current = setTimeout(async () => {
      setKhSearching(true);
      try {
        const res = await khachHangApi.list({ search: q.trim(), limit: 20 });
        setKhResults((res.data as KhachHang[]) || []);
      } catch (err) {
        console.error('Loi tim khach hang:', err);
        setKhResults([]);
        addToast(
          'error',
          err instanceof Error ? err.message : 'Không thể tìm khách hàng. Kiểm tra kết nối API / SSH tunnel.'
        );
      } finally {
        setKhSearching(false);
      }
    }, 250);
  }, [addToast]);

  useEffect(() => {
    if (mode === 'create' && fromBaoGia) {
      setKhachHangId(String(fromBaoGia.khach_hang_id));
      setKhachHangName(fromBaoGia.ten_cong_ty);
      setKhSearch(fromBaoGia.ten_cong_ty);
      setTenDuAn(fromBaoGia.ten_du_an);
      skipGiaHdFromVcRef.current = true;
      setCheDoVanChuyen(fromBaoGia.che_do_van_chuyen);
      setPhiVanChuyen(Number(fromBaoGia.phi_van_chuyen) || 0);
      const rows: ChiTietRow[] = (fromBaoGia.chi_tiet || []).map(buildChiTietRowFromBaoGia);
      setChiTiet(rows.length > 0 ? rows : [emptyChiTiet()]);
    } else if (initialData) {
      populateFromData(initialData);
    }
  }, [mode, initialData, fromBaoGia]);

  useEffect(() => {
    if (mode !== 'create' || !isValidVNDate(ngayHopDong)) return;
    const nam = namTuNgay(ngayHopDong);
    const current = soHopDongRef.current.trim();
    // Vẫn tự lấy STT tiếp theo khi đã sửa đuôi (PIDI, dự án...); chỉ bỏ qua nếu không có số đầu.
    const stillAuto = !current || parseSttTuSoHopDong(current) != null;
    if (!stillAuto) return;
    let cancelled = false;
    hopDongApi.soTiepTheo(nam)
      .then((res) => {
        if (cancelled) return;
        const nextSo = res.data?.so || generateSoHopDong(nam);
        setSoHopDong(applyNextSoHopDong(current, nextSo, nam));
      })
      .catch(() => {
        if (!cancelled) {
          setSoHopDong(applyNextSoHopDong(current, generateSoHopDong(nam), nam));
        }
      });
    return () => { cancelled = true; };
  }, [mode, ngayHopDong]);

  const tenFolderGoiY = useMemo(
    () => buildTenFolderHopDong(soHopDong, khachHangName, tenDuAn),
    [soHopDong, khachHangName, tenDuAn]
  );

  useEffect(() => {
    if (folderTouchedRef.current || idFolder) return;
    if (tenFolderGoiY) setTenFolder(tenFolderGoiY);
  }, [tenFolderGoiY, idFolder]);

  useEffect(() => {
    apiFetch('/api/google-drive/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.connected && data.google_email) setDriveEmail(data.google_email);
      })
      .catch(() => {});
  }, []);

  // Load bao gia when filter changes
  useEffect(() => {
    if (!showInheritModal) return;
    setInheritLoading(true);
    baoGiaApi.list({
      khach_hang_id: inheritKhachHangFilter || undefined,
      limit: 50,
    }).then((res) => {
      setInheritBaoGiaList((res.data as any[]) || []);
    }).catch(() => {
      addToast('error', 'Không thể tải danh sách báo giá');
    }).finally(() => {
      setInheritLoading(false);
    });
  }, [showInheritModal, inheritKhachHangFilter]);

  function populateFromData(hd: HopDong & { chi_tiet?: HopDongChiTiet[] }) {
    setKhachHangId(String(hd.khach_hang_id));
    setKhachHangName((hd as any).ten_cong_ty || (hd as any).khach_hang?.ten_cong_ty || '');
    setKhSearch((hd as any).ten_cong_ty || (hd as any).khach_hang?.ten_cong_ty || '');
    setSoHopDong(hd.so_hop_dong || '');
    setNgayHopDong(isoToVN(hd.ngay_hop_dong as string));
    setTenDuAn(hd.ten_du_an || '');
    const cheDo = hd.che_do_van_chuyen ?? 0;
    const phi = Number(hd.phi_van_chuyen) || 0;
    setCheDoVanChuyen(cheDo);
    setPhiVanChuyen(phi);
    setMoTaNoiDung(hd.mo_ta_noi_dung || '');
    setDiaDiemGiaoHang(hd.dia_diem_giao_hang || '');
    setTienDoSanXuat(hd.tien_do_san_xuat || '');
    setTenFolder((hd as any).ten_folder_du_an || '');
    setIdFolder((hd as any).id_folder_du_an || '');
    folderTouchedRef.current = Boolean((hd as any).ten_folder_du_an);
    setTrangThai(hd.trang_thai || 'Hieu luc');
    const tyLe = hd.ty_le_tam_ung != null ? Number(hd.ty_le_tam_ung) : 30;
    setTyLeTamUng(Number.isFinite(tyLe) ? tyLe : 30);
    setGiaTriTamUng(Number(hd.gia_tri_tam_ung) || 0);
    skipTamUngRecalcRef.current = true;
    skipGiaHdFromVcRef.current = true;
    const baseRows = ((hd.chi_tiet as HopDongChiTiet[]) || []).map(toChiTietRow);
    const rowsSynced = baseRows.map((row) => syncLaiTuGiaBan(row, baseRows, cheDo, phi));
    const rows = rowsSynced.map((r) => {
      const giaBanCoVc = getGiaBanCoVcForRow(r, baseRows, cheDo, phi);
      const savedGiaHd = Number(r.gia_hop_dong) || 0;
      // Form sửa: thiếu giá HĐ thì mặc định = giá bán gồm VC, CL% = 0. Giá đã lưu giữ nguyên.
      const giaHD = savedGiaHd > 0
        ? savedGiaHd
        : (giaBanCoVc || giaHopDongFromBanVaChenh(giaBanCoVc, Number(r.chenh_lech_phan_tram) || 0));
      const chenh = savedGiaHd > 0
        ? (giaBanCoVc > 0
          ? Math.round(((giaHD - giaBanCoVc) / giaBanCoVc) * 100 * 100) / 100
          : Number(r.chenh_lech_phan_tram) || 0)
        : 0;
      return { ...r, chenh_lech_phan_tram: chenh, gia_hop_dong: giaHD };
    });
    setChiTiet(rows.length > 0 ? rows : [emptyChiTiet()]);
  }

  async function inheritFromBaoGia(bg: BaoGia & { ten_cong_ty?: string }) {
    try {
      const res = await baoGiaApi.get(bg.id);
      const bgFull = res.data as any;
      const rows: ChiTietRow[] = (bgFull.chi_tiet || []).map(buildChiTietRowFromBaoGia);

      if (rows.length > 0) {
        setChiTiet((prev) => {
          const hadItems = prev.some((r) => !r.deleted && !isChiTietRowTrong(r.ten_san_pham));
          // Giữ dòng hiện có, bỏ dòng trống; thêm sản phẩm từ báo giá (không thay mới)
          const kept = prev.filter((r) => r.deleted || !isChiTietRowTrong(r.ten_san_pham));
          const merged = [...kept, ...rows];
          const cheDo = hadItems ? cheDoVanChuyen : (bgFull.che_do_van_chuyen ?? cheDoVanChuyen);
          const phi = hadItems ? phiVCNum : (Number(bgFull.phi_van_chuyen) || phiVCNum);
          const synced = mapRowsKeepGiaHdSyncChenh(merged, cheDo, phi);
          if (mode !== 'edit') return synced;
          const newIds = new Set(rows.map((r) => r.tempId));
          return applyGiaHdMacDinhTuGiaBanCoVc(synced, cheDo, phi, (r) => newIds.has(r.tempId));
        });
        // Chỉ điền KH / dự án nếu đang trống
        if (!khachHangId && bgFull.khach_hang_id) {
          setKhachHangId(String(bgFull.khach_hang_id));
          const khName = bgFull.ten_cong_ty || bg.ten_cong_ty || '';
          setKhachHangName(khName);
          setKhSearch(khName);
        }
        if (!tenDuAn && bgFull.ten_du_an) setTenDuAn(bgFull.ten_du_an);
        // Chỉ áp dụng VC từ báo giá khi HĐ chưa có dòng sản phẩm
        const hadItems = chiTiet.some((r) => !r.deleted && !isChiTietRowTrong(r.ten_san_pham));
        if (!hadItems) {
          skipGiaHdFromVcRef.current = true;
          setCheDoVanChuyen(bgFull.che_do_van_chuyen ?? 0);
          setPhiVanChuyen(Number(bgFull.phi_van_chuyen) || 0);
        }
        addToast('success', `Đã thêm ${rows.length} sản phẩm từ báo giá ${bg.so_bao_gia}`);
      } else {
        addToast('warning', 'Báo giá này không có sản phẩm');
      }
    } catch {
      addToast('error', 'Không thể tải báo giá');
    }
    setShowInheritModal(false);
  }

  function insertRowBefore(beforeTempId: string) {
    const newRow = emptyChiTiet();
    setChiTiet((prev) => {
      const idx = prev.findIndex((r) => r.tempId === beforeTempId);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx, 0, newRow);
      // Thêm dòng trống: giữ nguyên giá HĐ các dòng còn lại
      return mapRowsKeepGiaHdSyncChenh(next, cheDoVanChuyen, phiVCNum);
    });
  }

  function insertRowAfter(afterTempId: string | null) {
    const newRow = emptyChiTiet();
    setChiTiet((prev) => {
      let next: ChiTietRow[];
      if (afterTempId === null) next = [newRow, ...prev];
      else {
        const idx = prev.findIndex((r) => r.tempId === afterTempId);
        if (idx < 0) next = [...prev, newRow];
        else {
          next = [...prev];
          next.splice(idx + 1, 0, newRow);
        }
      }
      // Thêm dòng trống: giữ nguyên giá HĐ các dòng còn lại
      return mapRowsKeepGiaHdSyncChenh(next, cheDoVanChuyen, phiVCNum);
    });
  }

  function handlePasteFromExcel() {
    if (!excelText.trim()) {
      addToast('warning', 'Vui lòng dán dữ liệu từ Excel vào ô trên');
      return;
    }
    const records = parseTSV(excelText.trim()).filter((cols) => cols.some((c) => c.trim()));
    const rows: ChiTietRow[] = [];
    for (const cols of records) {
      const tenSanPham = cols[0]?.trim().replace(/\n/g, ' ').replace(/\s+/g, ' ') || '';
      if (!tenSanPham) continue;
      const donVi = (cols[2] || '').trim();
      const soLuongRaw = (cols[3] || '1').trim().replace(/[^0-9.,]/g, '').replace(/\./g, '').replace(',', '.');
      const donGiaVonRaw = (cols[4] || '0').trim().replace(/[^0-9.,]/g, '').replace(/\./g, '').replace(',', '.');
      const soLuong = parseFloat(soLuongRaw) || 1;
      const donGiaVon = parseFloat(donGiaVonRaw) || 0;
      const laiSuat = 5;
      const giaBan = roundGia1K(calcGiaBanGoiY(donGiaVon, laiSuat));
      rows.push({
        tempId: crypto.randomUUID(),
        isNew: true,
        ten_san_pham: tenSanPham,
        vat_tu_id: null,
        ten_theo_vat_tu: '',
        don_vi: donVi,
        so_luong: soLuong,
        don_gia_von: donGiaVon,
        lai_suat_phan_tram: laiSuat,
        gia_ban_chua_van_chuyen: giaBan,
        gia_ban_thuc_te: giaBan,
        thue_suat: 10,
        chenh_lech_phan_tram: 0,
        gia_hop_dong: giaBan,
        nha_cung_cap_id: null,
        thanh_phan: [],
        showBom: false,
      });
    }
    if (rows.length === 0) {
      addToast('warning', 'Không tìm thấy dữ liệu hợp lệ');
      return;
    }
    setChiTiet((prev) => {
      const kept = prev.filter((r) => r.deleted || !isChiTietRowTrong(r.ten_san_pham));
      const merged = [...kept, ...rows];
      const active = merged.filter((r) => !r.deleted);
      const withLai = merged.map((row) =>
        row.deleted ? row : syncLaiTuGiaBan(row, active, cheDoVanChuyen, phiVCNum)
      );
      // Giữ nguyên giá HĐ các dòng cũ; dòng mới đã có gia_hop_dong = giá bán
      const synced = mapRowsKeepGiaHdSyncChenh(withLai, cheDoVanChuyen, phiVCNum);
      if (mode !== 'edit') return synced;
      const newIds = new Set(rows.map((r) => r.tempId));
      return applyGiaHdMacDinhTuGiaBanCoVc(synced, cheDoVanChuyen, phiVCNum, (r) => newIds.has(r.tempId));
    });
    setShowExcelPaste(false);
    setExcelText('');
    addToast('success', `Đã thêm ${rows.length} dòng từ Excel`);
  }

  function removeChiTietRow(tempId: string) {
    setChiTiet((prev) => {
      const row = prev.find((r) => r.tempId === tempId);
      let next = prev;
      if (row && !row.isNew) {
        next = prev.map((r) => (r.tempId === tempId ? { ...r, deleted: true } : r));
      } else if (prev.filter((r) => !r.deleted).length <= 1) {
        return prev;
      } else {
        next = prev.filter((r) => r.tempId !== tempId);
      }
      // Xóa dòng: không phân bổ lại VC vào giá HĐ — giữ nguyên đơn giá đã nhập
      return mapRowsKeepGiaHdSyncChenh(next, cheDoVanChuyen, phiVCNum);
    });
  }

  function moveChiTietRow(tempId: string, direction: -1 | 1) {
    setChiTiet((prev) => {
      const activeIds = prev.filter((r) => !r.deleted).map((r) => r.tempId);
      const activeIdx = activeIds.indexOf(tempId);
      const swapIdx = activeIdx + direction;
      if (activeIdx < 0 || swapIdx < 0 || swapIdx >= activeIds.length) return prev;
      const next = reorderChiTietByTempId(prev, tempId, activeIds[swapIdx]);
      return mapRowsKeepGiaHdSyncChenh(next, cheDoVanChuyen, phiVCNum);
    });
  }

  function handleChiTietDragStart(tempId: string, e: DragEvent) {
    setDragTempId(tempId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', tempId);
  }

  function handleChiTietDragOver(tempId: string, e: DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTempId !== tempId) setDragOverTempId(tempId);
  }

  function handleChiTietDrop(tempId: string, e: DragEvent) {
    e.preventDefault();
    const fromId = e.dataTransfer.getData('text/plain') || dragTempId;
    if (fromId) {
      setChiTiet((prev) =>
        mapRowsKeepGiaHdSyncChenh(
          reorderChiTietByTempId(prev, fromId, tempId),
          cheDoVanChuyen,
          phiVCNum,
        ),
      );
    }
    setDragTempId(null);
    setDragOverTempId(null);
  }

  function handleChiTietDragEnd() {
    setDragTempId(null);
    setDragOverTempId(null);
  }

  function openBomModal(tempId: string) {
    const row = chiTiet.find((r) => r.tempId === tempId && !r.deleted);
    const autoNote = 'Tự gắn từ tên SP HĐ bán';
    const productVtId = Number(row?.vat_tu_id) || 0;
    const productName = (row?.ten_san_pham || '').trim().toLowerCase();
    const productMa = (row?.ma_vat_tu || maVatTuOfRow(row || {}) || '').trim().toLowerCase();

    // Bỏ dòng tự gắn (cùng mã/tên SP) — form mở trống trừ BOM đã nhập tay
    const lines = (row?.thanh_phan || [])
      .map((tp) => {
        const note = String(tp.ghi_chu || '').trim();
        return {
          vat_tu_id: Number(tp.vat_tu_id) || 0,
          so_luong_dinh_muc: Number(tp.so_luong_dinh_muc) || 0,
          ghi_chu: !note || note === autoNote ? '' : note,
        };
      })
      .filter((tp) => {
        if (!tp.vat_tu_id) return false;
        if (productVtId && tp.vat_tu_id === productVtId) return false;
        const vt = vatTuList.find((v) => Number(v.id) === tp.vat_tu_id);
        if (!vt) return true;
        const ten = (vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '').trim().toLowerCase();
        const ma = (vt.ma_vat_tu || '').trim().toLowerCase();
        if (productName && ten === productName) return false;
        if (productMa && ma === productMa) return false;
        return true;
      });

    setBomDraft(
      lines.length > 0
        ? lines
        : [{ vat_tu_id: 0, so_luong_dinh_muc: 1, ghi_chu: '' }],
    );
    setBomModalTempId(tempId);
  }

  function closeBomModal() {
    setBomModalTempId(null);
    setBomDraft([]);
  }

  function addBomDraftLine() {
    setBomDraft((prev) => [
      ...prev,
      { vat_tu_id: 0, so_luong_dinh_muc: 1, ghi_chu: '' },
    ]);
  }

  function updateBomDraft(
    idx: number,
    field: 'vat_tu_id' | 'so_luong_dinh_muc' | 'ghi_chu',
    value: string | number,
  ) {
    setBomDraft((prev) =>
      prev.map((tp, i) => {
        if (i !== idx) return tp;
        const cur = { ...tp };
        if (field === 'vat_tu_id') cur.vat_tu_id = Number(value) || 0;
        else if (field === 'so_luong_dinh_muc') cur.so_luong_dinh_muc = Number(value) || 0;
        else cur.ghi_chu = String(value);
        return cur;
      }),
    );
  }

  function removeBomDraftLine(idx: number) {
    setBomDraft((prev) => prev.filter((_, i) => i !== idx));
  }

  function clearBomDraft() {
    setBomDraft([{ vat_tu_id: 0, so_luong_dinh_muc: 1, ghi_chu: '' }]);
  }

  function saveBomModal() {
    if (!bomModalTempId) return;
    const incomplete = bomDraft.some(
      (tp) => Number(tp.vat_tu_id) > 0 && !(Number(tp.so_luong_dinh_muc) > 0),
    );
    if (incomplete) {
      addToast('warning', 'Mỗi vật tư đã chọn cần định mức > 0');
      return;
    }
    const cleaned = bomDraft
      .filter((tp) => Number(tp.vat_tu_id) > 0 && Number(tp.so_luong_dinh_muc) > 0)
      .map((tp) => ({
        vat_tu_id: Number(tp.vat_tu_id),
        so_luong_dinh_muc: Number(tp.so_luong_dinh_muc),
        ghi_chu: String(tp.ghi_chu || '').trim(),
      }));
    setChiTiet((prev) =>
      prev.map((r) =>
        r.tempId === bomModalTempId ? { ...r, thanh_phan: cleaned } : r,
      ),
    );
    addToast(
      'success',
      cleaned.length
        ? `Đã lưu BOM (${cleaned.length} vật tư) — nhớ Lưu hợp đồng để ghi DB`
        : 'Đã xóa BOM của sản phẩm — nhớ Lưu hợp đồng để ghi DB',
    );
    closeBomModal();
  }

  function hopDongVatTuPickText(vt: VatTu) {
    return vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '';
  }

  // BOM chỉ 1 thành phần nhưng khác mã vật tư của dòng → xuất kho sẽ trừ nhầm mã
  function bomLechMaDong(row: ChiTietRow) {
    const dong = Number(row.vat_tu_id) || 0;
    const tp = row.thanh_phan || [];
    return dong > 0 && tp.length === 1 && Number(tp[0].vat_tu_id) > 0 && Number(tp[0].vat_tu_id) !== dong;
  }

  function maVatTuOfRow(row: { vat_tu_id?: number | null; ma_vat_tu?: string | null }) {
    if (row.ma_vat_tu) return row.ma_vat_tu;
    if (!row.vat_tu_id) return '';
    return vatTuList.find((v) => Number(v.id) === Number(row.vat_tu_id))?.ma_vat_tu || '';
  }

  function applyVatTuPick(tempId: string, picked?: VatTu | null) {
    setChiTiet((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (!picked) {
          return { ...row, vat_tu_id: null, ma_vat_tu: null, ten_theo_vat_tu: '' };
        }
        const tenVt = hopDongVatTuPickText(picked);
        const tenHdTrong = !(row.ten_san_pham || '').trim();
        const oldVtId = Number(row.vat_tu_id) || 0;
        const newVtId = Number(picked.id) || 0;
        // BOM chỉ 1 thành phần đang trỏ đúng mã cũ của dòng → đổi theo mã mới,
        // tránh xuất kho trừ nhầm vật tư cũ.
        const thanhPhan = row.thanh_phan || [];
        const syncThanhPhan =
          oldVtId && newVtId && thanhPhan.length === 1 && Number(thanhPhan[0].vat_tu_id) === oldVtId
            ? thanhPhan.map((tp) => ({ ...tp, vat_tu_id: newVtId }))
            : row.thanh_phan;
        return {
          ...row,
          thanh_phan: syncThanhPhan,
          vat_tu_id: Number(picked.id) || null,
          ma_vat_tu: picked.ma_vat_tu || null,
          ten_theo_vat_tu: tenVt,
          // Tên trên HĐ còn trống → điền giống tên sản phẩm vừa chọn
          ten_san_pham: tenHdTrong ? tenVt : row.ten_san_pham,
          don_vi: (row.don_vi || '').trim() ? row.don_vi : picked.don_vi_tinh || '',
        };
      }),
    );
  }

  function updateChiTiet(
    tempId: string,
    field: keyof ChiTietRow,
    value: string | number
  ) {
    setChiTiet((prev) => {
      const active = prev.filter((r) => !r.deleted);
      const next = prev.map((row) => {
        if (row.tempId !== tempId) return row;

        let updated: ChiTietRow = { ...row, [field]: value };

        if (field === 'don_gia_von') {
          updated.don_gia_von = Number(value) || 0;
        }
        if (field === 'nha_cung_cap_id') {
          const n = Number(value);
          updated.nha_cung_cap_id = n > 0 ? n : null;
          updated.ten_nha_cung_cap = nhaCungCapList.find((ncc) => ncc.id === n)?.ten_nha_cung_cap || null;
        }

        if (field === 'lai_suat_phan_tram') {
          updated.lai_suat_phan_tram = Number(value) || 0;
          const giaMoi = roundGia1K(
            calcGiaBanGoiY(Number(updated.don_gia_von) || 0, Number(updated.lai_suat_phan_tram) || 0)
          );
          updated.gia_ban_chua_van_chuyen = giaMoi;
          updated.gia_ban_thuc_te = giaMoi;
        }

        if (field === 'gia_ban_thuc_te' || field === 'gia_ban_chua_van_chuyen') {
          const giaChua = roundGia1K(Number(value));
          updated.gia_ban_chua_van_chuyen = giaChua;
          updated.gia_ban_thuc_te = giaChua;
          const activeWith = active.map((r) => (r.tempId === tempId ? updated : r));
          updated = syncLaiTuGiaBan(updated, activeWith, cheDoVanChuyen, phiVCNum);
        }

        if (field === 'chenh_lech_phan_tram') {
          const chenh = Number(value) || 0;
          updated.chenh_lech_phan_tram = chenh;
          const activeWith = active.map((r) => (r.tempId === tempId ? updated : r));
          const giaBanCoVc = getGiaBanCoVcForRow(updated, activeWith, cheDoVanChuyen, phiVCNum);
          updated.gia_hop_dong = giaHopDongFromBanVaChenh(giaBanCoVc, chenh);
        }

        if (field === 'so_luong') {
          updated.so_luong = Number(value) || 1;
        }

        if (field === 'gia_hop_dong') {
          updated.gia_hop_dong = Number(value) || 0;
        }

        if (
          mode === 'edit' &&
          field !== 'gia_hop_dong' &&
          field !== 'chenh_lech_phan_tram'
        ) {
          const prevGiaBan = getGiaBanCoVcForRow(row, active, cheDoVanChuyen, phiVCNum);
          const prevGiaHd = Number(row.gia_hop_dong) || 0;
          if (giaHdDangMacDinhTheoGiaBan(prevGiaHd, prevGiaBan)) {
            const activeWith = active.map((r) => (r.tempId === tempId ? updated : r));
            const nextGiaBan = getGiaBanCoVcForRow(updated, activeWith, cheDoVanChuyen, phiVCNum);
            updated.gia_hop_dong = nextGiaBan;
            updated.chenh_lech_phan_tram = 0;
          }
        }

        return updated;
      });

      // Form tạo: giá HĐ chỉ đổi khi sửa CL% hoặc nút Phân bổ lại VC.
      // Form sửa: nếu giá HĐ đang mặc định (= giá bán gồm VC) thì cập nhật theo ở trên.
      const synced = mapRowsKeepGiaHdSyncChenh(next, cheDoVanChuyen, phiVCNum);

      const activeKept = synced.filter((r) => !r.deleted);
      // Giữ lãi / CL người dùng vừa nhập — không ghi đè bằng syncLai.
      if (field === 'lai_suat_phan_tram' || field === 'chenh_lech_phan_tram') return synced;
      return synced.map((row) => (
        row.deleted ? row : syncLaiTuGiaBan(row, activeKept, cheDoVanChuyen, phiVCNum)
      ));
    });
  }

  /**
   * Phân bổ lại phí VC vào giá HĐ theo tỷ lệ hiện tại (sau thêm/bớt SP).
   * Đặt giá HĐ = giá bán gồm VC; CL% = 0.
   */
  function handlePhanBoLaiVanChuyen() {
    if (Number(cheDoVanChuyen) !== 1 || !(phiVCNum > 0)) {
      addToast('warning', 'Chỉ dùng khi chế độ VC là «Phân bổ vào giá bán» và có phí vận chuyển');
      return;
    }
    setChiTiet((prev) => {
      const active = prev.filter((r) => !r.deleted);
      if (!active.length) return prev;
      const withVc = applyVanChuyenToChiTiet(rowsForVanChuyen(active), cheDoVanChuyen, phiVCNum);
      const banMap = new Map(withVc.map((r) => [r.tempId, Number(r.gia_ban_thuc_te) || 0]));
      const next = prev.map((row) => {
        if (row.deleted) return row;
        const giaBanCoVc = banMap.get(row.tempId) ?? (Number(row.gia_ban_chua_van_chuyen) || 0);
        return {
          ...row,
          gia_hop_dong: giaBanCoVc,
          chenh_lech_phan_tram: 0,
        };
      });
      return next.map((row) => (
        row.deleted ? row : syncLaiTuGiaBan(row, active, cheDoVanChuyen, phiVCNum)
      ));
    });
    addToast('success', 'Đã phân bổ lại chi phí vận chuyển vào giá hợp đồng');
  }

  function handleCheDoVanChuyenChange(next: number) {
    setCheDoVanChuyen(next);
    if (next === 0) setPhiVanChuyen(0);
    // Không tự chỉnh giá HĐ — chỉ cập nhật CL% qua useEffect
  }

  function handlePhiVanChuyenChange(nextPhi: number) {
    setPhiVanChuyen(nextPhi);
    // Không tự chỉnh giá HĐ — chỉ cập nhật CL% qua useEffect
  }

  // Load form / kế thừa: chỉ sync lãi + CL%, không đụng giá HĐ (handler đã xử lý khi user đổi VC).
  useEffect(() => {
    const skip = skipGiaHdFromVcRef.current;
    if (skip) skipGiaHdFromVcRef.current = false;

    const prevVc = { ...prevVcRef.current };

    setChiTiet((prev) => {
      const active = prev.filter((r) => !r.deleted);
      if (active.length === 0) return prev;
      const withLai = prev.map((row) => {
        if (row.deleted) return row;
        const activeWith = active.map((r) => (r.tempId === row.tempId ? row : r));
        let next = syncLaiTuGiaBan(row, activeWith, cheDoVanChuyen, phiVCNum);
        if (mode === 'edit' && prevVc.ready && !skip) {
          const oldGiaBan = getGiaBanCoVcForRow(row, active, prevVc.cheDo, prevVc.phi);
          const giaHD = Number(row.gia_hop_dong) || 0;
          if (giaHdDangMacDinhTheoGiaBan(giaHD, oldGiaBan)) {
            const newGiaBan = getGiaBanCoVcForRow(next, active, cheDoVanChuyen, phiVCNum);
            next = { ...next, gia_hop_dong: newGiaBan, chenh_lech_phan_tram: 0 };
          }
        }
        return next;
      });
      return mapRowsKeepGiaHdSyncChenh(withLai, cheDoVanChuyen, phiVCNum);
    });

    prevVcRef.current = { cheDo: cheDoVanChuyen, phi: phiVCNum, ready: true };
  }, [cheDoVanChuyen, phiVCNum, mode]);

  const activeChiTiet = useMemo(() => chiTiet.filter((r) => !r.deleted), [chiTiet]);

  const withVCItems = useMemo(
    () =>
      applyVanChuyenToChiTiet(
        activeChiTiet.map((r) => ({
          ...r,
          gia_ban_chua_van_chuyen: r.gia_ban_chua_van_chuyen ?? r.gia_ban_thuc_te ?? 0,
        })),
        cheDoVanChuyen,
        phiVCNum
      ),
    [activeChiTiet, cheDoVanChuyen, phiVCNum]
  );

  const profitRows = withVCItems.map((r) => ({
    so_luong: r.so_luong,
    gia_ban_thuc_te: giaBanThuanChoLoiNhuan(r, cheDoVanChuyen),
    don_gia_von: r.don_gia_von,
  }));

  const calcItemsHD = activeChiTiet.map((r) => ({
    so_luong: r.so_luong,
    gia_ban_thuc_te: giaHdHienThi(r),
    thue_suat: r.thue_suat,
  }));

  const tongTruocVAT = calcTongTruocVAT(calcItemsHD);
  const tongVAT = calcTongVAT(calcItemsHD);
  const tongThanhToan = calcTongThanhToan(tongTruocVAT, tongVAT, 0);

  // Create: tự tính tạm ứng theo tỷ lệ khi tổng TT đổi.
  // Edit: giữ giá trị đã lưu; chỉ tính lại khi đổi tỷ lệ (handleTyLeTamUngChange).
  useEffect(() => {
    if (mode === 'edit') {
      skipTamUngRecalcRef.current = false;
      return;
    }
    if (skipTamUngRecalcRef.current) {
      skipTamUngRecalcRef.current = false;
      return;
    }
    setGiaTriTamUng(Math.round((tongThanhToan * tyLeTamUng) / 100));
  }, [tongThanhToan, mode]); // eslint-disable-line react-hooks/exhaustive-deps -- % đổi qua handler

  function handleTyLeTamUngChange(val: number) {
    const next = Number.isFinite(val) ? val : 0;
    setTyLeTamUng(next);
    setGiaTriTamUng(Math.round((tongThanhToan * next) / 100));
  }

  function handleGiaTriTamUngChange(val: number) {
    const next = Number.isFinite(val) ? Math.round(val) : 0;
    setGiaTriTamUng(next);
  }

  const tongGiaVonThuan = activeChiTiet.reduce(
    (s, r) => s + Number(r.so_luong) * Number(r.don_gia_von),
    0
  );
  const loiNhuanGop = calcLoiNhuanGop(profitRows, cheDoVanChuyen, phiVCNum);
  const tyLeLoiNhuan =
    tongTruocVAT > 0 ? Math.round((loiNhuanGop / tongTruocVAT) * 100) : 0;

  const vat8 = activeChiTiet.reduce((s, r, i) => {
    if (r.thue_suat !== 8) return s;
    const item = calcItemsHD[i];
    return s + calcVAT(calcThanhTienBan(item.so_luong, item.gia_ban_thuc_te), 8);
  }, 0);
  const vat10 = activeChiTiet.reduce((s, r, i) => {
    if (r.thue_suat !== 10) return s;
    const item = calcItemsHD[i];
    return s + calcVAT(calcThanhTienBan(item.so_luong, item.gia_ban_thuc_te), 10);
  }, 0);

  async function handleTaoFolder() {
    if (mode !== 'edit' || !hopDongId) {
      addToast('warning', 'Folder sẽ được tạo tự động khi bạn lưu hợp đồng.');
      return;
    }
    setCreatingFolder(true);
    try {
      const result = await hopDongApi.taoFolder(hopDongId, {
        ten_folder_du_an: tenFolder.trim() || undefined,
      });
      const folderId = result.data?.id_folder_du_an || result.drive?.id_folder || '';
      if (result.data?.ten_folder_du_an || result.drive?.ten_folder) {
        setTenFolder(result.data?.ten_folder_du_an || result.drive?.ten_folder || tenFolder);
      }
      if (folderId) setIdFolder(folderId);
      if (result.drive?.google_email) setDriveEmail(result.drive.google_email);
      if (result.drive_warning && !result.drive?.id_folder) {
        addToast('error', result.drive_warning);
        return;
      }
      addToast(
        'success',
        `Đã tạo thư mục Drive: ${result.drive?.ten_folder || result.data?.ten_folder_du_an} (BV, Đầu ra, Đầu vào)`,
      );
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Không tạo được thư mục Drive');
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleSave() {
    if (!khachHangId) { addToast('warning', 'Vui lòng chọn khách hàng'); return; }
    if (!soHopDong.trim()) { addToast('warning', 'Vui lòng nhập số hợp đồng'); return; }
    if (!isValidVNDate(ngayHopDong)) { addToast('warning', 'Ngày hợp đồng không hợp lệ (dd/mm/yyyy)'); return; }
    const validChiTiet = activeChiTiet.filter((r) => (r.ten_san_pham || '').trim());
    if (validChiTiet.length === 0) { addToast('warning', 'Vui lòng thêm ít nhất một sản phẩm'); return; }

    const withVCForSave = applyVanChuyenToChiTiet(
      validChiTiet.map((r) => ({
        ...r,
        gia_ban_chua_van_chuyen: r.gia_ban_chua_van_chuyen ?? r.gia_ban_thuc_te ?? 0,
      })),
      cheDoVanChuyen,
      phiVCNum
    );

    const ngayISO = vnToISO(ngayHopDong);
    const nam = namTuNgay(ngayHopDong, ngayISO);
    try {
      const dup = await hopDongApi.checkSoTrung({
        so_hop_dong: soHopDong.trim(),
        nam,
        ngay_hop_dong: ngayISO,
        exclude_id: mode === 'edit' && hopDongId ? hopDongId : undefined,
      });
      if (dup.exists) {
        addToast('error', `Số hợp đồng "${soHopDong.trim()}" đã tồn tại trong năm ${nam}. Vui lòng nhập số khác.`);
        return;
      }
    } catch (err) {
      console.error('Kiem tra so hop dong:', err);
      addToast('error', err instanceof Error ? err.message : 'Không thể kiểm tra số hợp đồng');
      return;
    }

    setSaving(true);
    try {
    const payload = {
        so_hop_dong: soHopDong.trim(),
        ngay_hop_dong: ngayISO,
        khach_hang_id: Number(khachHangId),
        ten_du_an: tenDuAn.trim() || null,
        trang_thai: mode === 'create' ? 'Hieu luc' : trangThai,
        che_do_van_chuyen: cheDoVanChuyen,
        phi_van_chuyen: phiVCNum,
        mo_ta_noi_dung: moTaNoiDung.trim() || null,
        dia_diem_giao_hang: diaDiemGiaoHang.trim() || null,
        tien_do_san_xuat: tienDoSanXuat.trim() || null,
        ty_le_tam_ung: tyLeTamUng,
        gia_tri_tam_ung: giaTriTamUng,
        ten_folder_du_an: tenFolder.trim() || null,
        id_folder_du_an: idFolder || null,
        ...(mode === 'create' && fromBaoGia?.bao_gia_id
          ? { bao_gia_id: Number(fromBaoGia.bao_gia_id) }
          : {}),
        chi_tiet: validChiTiet.map((r) => {
          const vcRow = withVCForSave.find((x) => x.tempId === r.tempId);
          const giaChua = Number(vcRow?.gia_ban_chua_van_chuyen ?? r.gia_ban_chua_van_chuyen ?? r.gia_ban_thuc_te) || 0;
          const giaHd = giaHdHienThi(r);
          const giaBanHienThi = Number(vcRow?.gia_ban_thuc_te) || giaChua;
          return {
            id: r.id || undefined,
            ten_san_pham: (r.ten_san_pham || '').trim(),
            vat_tu_id: Number(r.vat_tu_id) > 0 ? Number(r.vat_tu_id) : null,
            ten_theo_vat_tu: String(r.ten_theo_vat_tu || '').trim() || null,
            don_vi: (r.don_vi || '').trim(),
            so_luong: r.so_luong,
            don_gia_von: r.don_gia_von,
            lai_suat_phan_tram: Number(r.don_gia_von) > 0
              ? calcLaiPhanTramTuGiaBan(giaChua, Number(r.don_gia_von) || 0)
              : 0,
            gia_ban_thuc_te: giaChua,
            thue_suat: r.thue_suat,
            chenh_lech_phan_tram: chenhFromGiaHd(giaHd, giaBanHienThi),
            gia_hop_dong: giaHd,
            nha_cung_cap_id: Number(r.nha_cung_cap_id) > 0 ? Number(r.nha_cung_cap_id) : null,
            thanh_phan: (r.thanh_phan || [])
              .filter((tp) => Number(tp.vat_tu_id) > 0 && Number(tp.so_luong_dinh_muc) > 0)
              .map((tp) => ({
                vat_tu_id: Number(tp.vat_tu_id),
                so_luong_dinh_muc: Number(tp.so_luong_dinh_muc),
                ghi_chu: tp.ghi_chu || '',
              })),
          };
        }),
      };

      if (mode === 'create') {
        const result = await hopDongApi.create(payload);
        if (result.data?.ten_folder_du_an) setTenFolder(result.data.ten_folder_du_an);
        if (result.data?.id_folder_du_an) setIdFolder(result.data.id_folder_du_an);
      if (result.drive?.google_email) setDriveEmail(result.drive.google_email);
        if (result.drive_warning) {
          addToast('warning', result.drive_warning);
        } else if (result.drive?.ten_folder) {
          addToast('success', `Đã tạo thư mục Drive: ${result.drive.ten_folder}`);
        }
        addToast('success', 'Tạo hợp đồng thành công');
        onSaved(result.data.id);
      } else {
        const result = await hopDongApi.update(hopDongId!, payload);
        if (result.data?.ten_folder_du_an) setTenFolder(result.data.ten_folder_du_an);
        if (result.data?.id_folder_du_an) setIdFolder(result.data.id_folder_du_an);
      if (result.drive?.google_email) setDriveEmail(result.drive.google_email);
        if (result.drive_warning) {
          addToast('warning', result.drive_warning);
        } else if (result.drive?.created && result.drive?.ten_folder) {
          addToast('success', `Đã tạo thư mục Drive: ${result.drive.ten_folder}`);
        }
        addToast('success', 'Cập nhật hợp đồng thành công');
        onSaved(hopDongId!);
      }
    } catch (err) {
      console.error('Loi luu hop dong:', err);
      const msg = err instanceof Error ? err.message : '';
      addToast(
        'error',
        msg || (mode === 'create' ? 'Không thể tạo hợp đồng' : 'Không thể cập nhật hợp đồng')
      );
    } finally {
      setSaving(false);
    }
  }

  const bomModalRow = bomModalTempId
    ? chiTiet.find((r) => r.tempId === bomModalTempId && !r.deleted) || null
    : null;
  const bomModalValidCount = bomDraft.filter((tp) => Number(tp.vat_tu_id) > 0).length;

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <EntityFormMetaSection dense>
        <EntityFormMetaRow align="start" dense className="3xl:grid-cols-[repeat(16,minmax(0,1fr))]">
          <EntityFormField label="Số hợp đồng" required className="sm:col-span-1 lg:col-span-2 3xl:col-span-3">
            <input
              type="text"
              value={soHopDong}
              onChange={(e) => setSoHopDong(e.target.value)}
              className="input-field text-sm"
              placeholder="23/HĐMB/2026/PG-"
            />
          </EntityFormField>

          <EntityFormField label="Ngày ký" className="sm:col-span-1 lg:col-span-2 3xl:col-span-2">
            <VnDateInput value={ngayHopDong} onChange={setNgayHopDong} />
          </EntityFormField>

          {mode === 'edit' && (
            <EntityFormField label="Trạng thái" className="sm:col-span-1 lg:col-span-2 3xl:col-span-2">
              <select
                value={trangThai}
                onChange={(e) => setTrangThai(e.target.value)}
                className="input-field text-sm w-full"
              >
                <option value="Hieu luc">{trangThaiHopDongLabel('Hieu luc')}</option>
                <option value="Hoan thanh">{trangThaiHopDongLabel('Hoan thanh')}</option>
                <option value="Thanh ly">{trangThaiHopDongLabel('Thanh ly')}</option>
                <option value="Huy">{trangThaiHopDongLabel('Huy')}</option>
              </select>
            </EntityFormField>
          )}

          <EntityFormField
            label="Khách hàng"
            required
            className={`sm:col-span-2 relative ${mode === 'edit' ? 'lg:col-span-3 3xl:col-span-5' : 'lg:col-span-4 3xl:col-span-6'}`}
          >
            <div className="relative" ref={khDropRef}>
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={khSearch}
                onChange={(e) => {
                  const v = e.target.value;
                  setKhSearch(v);
                  if (khachHangId && v !== khachHangName) {
                    setKhachHangId('');
                    setKhachHangName('');
                  }
                  setKhDropOpen(true);
                  searchKhachHang(v);
                }}
                onFocus={() => {
                  setKhDropOpen(true);
                  if (!khachHangId) searchKhachHang(khSearch);
                }}
                className={`input-field text-sm pl-7 pr-7 w-full ${khachHangId ? 'border-green-400 ring-1 ring-green-400/30' : ''}`}
                placeholder="Tìm khách hàng..."
              />
              {khSearch && (
                <button
                  type="button"
                  onClick={() => { setKhSearch(''); setKhachHangId(''); setKhachHangName(''); setKhResults([]); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              {khDropOpen && (khSearching || khResults.length > 0) && (
                <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto">
                  {khSearching ? (
                    <div className="px-3 py-2 text-xs text-gray-400">Đang tìm...</div>
                  ) : (
                    khResults.map((kh) => (
                      <button
                        key={kh.id}
                        type="button"
                        className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors"
                        onClick={() => {
                          setKhachHangId(String(kh.id));
                          setKhachHangName(kh.ten_cong_ty);
                          setKhSearch(kh.ten_cong_ty);
                          setKhDropOpen(false);
                        }}
                      >
                        <span className="font-medium text-gray-900">{kh.ten_cong_ty}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </EntityFormField>

          <EntityFormField
            label="Tên dự án"
            className={`sm:col-span-2 ${mode === 'edit' ? 'lg:col-span-3 3xl:col-span-4' : 'lg:col-span-4 3xl:col-span-5'}`}
          >
            <input
              type="text"
              value={tenDuAn}
              onChange={(e) => setTenDuAn(e.target.value)}
              className="input-field text-sm"
              placeholder="Tên dự án..."
            />
          </EntityFormField>
        </EntityFormMetaRow>

        <EntityFormMetaRow align="start" dense className="3xl:grid-cols-[repeat(16,minmax(0,1fr))]">
          <EntityFormField label="Mô tả nội dung" className="sm:col-span-2 lg:col-span-3 3xl:col-span-2">
            <input
              type="text"
              value={moTaNoiDung}
              onChange={(e) => setMoTaNoiDung(e.target.value)}
              className="input-field text-sm"
              placeholder="Mô tả ngắn..."
            />
          </EntityFormField>

          <EntityFormField label="Thư mục Drive" className="sm:col-span-2 lg:col-span-4 3xl:col-span-5 min-w-0">
            <div className="flex gap-2">
              <input
                type="text"
                value={tenFolder}
                onChange={(e) => {
                  folderTouchedRef.current = true;
                  setTenFolder(e.target.value);
                }}
                className="input-field text-sm flex-1 min-w-0"
                placeholder={tenFolderGoiY || 'Tên folder...'}
              />
              {idFolder && !creatingFolder ? (
                <a
                  href={driveFolderUrl(idFolder, driveEmail)}
                  target="_blank"
                  rel="noreferrer"
                  className="h-10 shrink-0 px-3 border border-gray-200 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-50 inline-flex items-center gap-1"
                  title={driveEmail ? `Mở bằng tài khoản ${driveEmail}` : 'Mở trên Google Drive'}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở
                </a>
              ) : null}
              <button
                type="button"
                onClick={handleTaoFolder}
                disabled={creatingFolder}
                className="h-10 shrink-0 px-4 bg-primary-600 text-white rounded-lg text-xs font-semibold hover:bg-primary-700 transition-colors disabled:opacity-60"
              >
                {creatingFolder ? 'Đang tạo...' : idFolder ? 'Tạo lại' : 'Tạo'}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-400">
              {namTuNgay(ngayHopDong)} / Hợp đồng / {tenFolder.trim() || tenFolderGoiY || '...'} / BV · Đầu ra · Đầu vào
              {driveEmail ? ` · Drive: ${driveEmail}` : ''}
            </p>
          </EntityFormField>

          <EntityFormField label="Chế độ vận chuyển" className="sm:col-span-1 lg:col-span-2 3xl:col-span-2">
            <select
              value={cheDoVanChuyen}
              onChange={(e) => handleCheDoVanChuyenChange(Number(e.target.value))}
              className="select-field text-sm w-full"
            >
              <option value={0}>Không vận chuyển</option>
              <option value={1}>Phân bổ vào giá bán</option>
              <option value={2}>Hỗ trợ</option>
            </select>
          </EntityFormField>

          <EntityFormField label="Phí vận chuyển (giá vốn)" className="sm:col-span-1 lg:col-span-3 3xl:col-span-2">
            <NumInput
              value={phiVanChuyen}
              onChange={handlePhiVanChuyenChange}
              className="input-field text-sm text-right w-full"
              min={0}
              isInteger
              format="money"
              disabled={cheDoVanChuyen === 0}
            />
          </EntityFormField>

          <EntityFormField label="Địa điểm giao hàng" className="sm:col-span-1 lg:col-span-6 3xl:col-span-3">
            <AutoGrowTextarea
              value={diaDiemGiaoHang}
              onChange={setDiaDiemGiaoHang}
              placeholder="VD: Kho Bên A - KĐT Cam Ranh, Khánh Hòa"
            />
          </EntityFormField>

          <EntityFormField label="Tiến độ sản xuất" className="sm:col-span-1 lg:col-span-6 3xl:col-span-2">
            <AutoGrowTextarea
              value={tienDoSanXuat}
              onChange={setTienDoSanXuat}
              placeholder="VD: 20 ngày sau khi nhận tạm ứng"
            />
          </EntityFormField>
        </EntityFormMetaRow>
      </EntityFormMetaSection>

      {/* Chi tiet table */}
      <div className="p-4">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div>
            <span className="text-xs font-bold text-gray-600 uppercase tracking-widest">
              Chi tiết sản phẩm hợp đồng
            </span>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Chọn <strong>tên sản phẩm</strong> từ danh mục; nếu{' '}
              <strong>tên trên hợp đồng</strong> đang trống sẽ tự điền giống tên sản phẩm.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePhanBoLaiVanChuyen}
              disabled={Number(cheDoVanChuyen) !== 1 || !(phiVCNum > 0) || activeChiTiet.length === 0}
              title={
                Number(cheDoVanChuyen) !== 1 || !(phiVCNum > 0)
                  ? 'Chỉ dùng khi VC phân bổ vào giá bán và có phí VC'
                  : 'Gán lại giá HĐ = giá bán gồm VC theo tỷ lệ phân bổ hiện tại'
              }
              className="flex items-center gap-2 px-3 py-2 bg-orange-600 text-white rounded-lg text-xs font-bold hover:bg-orange-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              PHÂN BỔ LẠI VC
            </button>
            <button
              type="button"
              onClick={() => setShowExcelPaste(true)}
              className="flex items-center gap-2 px-3 py-2 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 transition-colors shadow-sm"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              DÁN TỪ EXCEL
            </button>
            <button
              type="button"
              onClick={() => setShowInheritModal(true)}
              className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              KẾ THỪA BÁO GIÁ
            </button>
          </div>
        </div>

        {showExcelPaste && (
          <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-lg">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <ClipboardPaste className="w-4 h-4 text-green-700 shrink-0" />
              <span className="text-sm font-semibold text-green-800">Dán dữ liệu từ Excel</span>
              <span className="text-xs text-green-600">
                — Cột 1: Tên SP · Cột 3: Đơn vị · Cột 4: SL · Cột 5: Giá vốn · Xóa dòng trống rồi thêm vào cuối
              </span>
            </div>
            <textarea
              ref={excelTextareaRef}
              value={excelText}
              onChange={(e) => setExcelText(e.target.value)}
              className="w-full h-32 px-3 py-2 text-sm border border-green-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 font-mono resize-none"
              placeholder="Ctrl+C từ Excel rồi Ctrl+V vào đây..."
              autoFocus
            />
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={handlePasteFromExcel}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-semibold hover:bg-green-700 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Nhập dữ liệu
              </button>
              <button
                type="button"
                onClick={() => { setShowExcelPaste(false); setExcelText(''); }}
                className="px-4 py-2 bg-white text-gray-600 border border-gray-300 rounded-lg text-sm hover:bg-gray-50 transition-colors"
              >
                Hủy
              </button>
            </div>
          </div>
        )}

        <div className={`rounded-lg border border-gray-200 ${mode === 'edit' ? 'overflow-x-auto' : 'overflow-hidden'}`}>
          <table className="chi-tiet-compact">
            <colgroup>
              <col className="w-[3.25rem]" />
              <col className={mode === 'edit' ? 'w-[3rem]' : 'w-[4%]'} />
              <col className={mode === 'edit' ? 'w-[14%]' : undefined} />
              <col className={mode === 'edit' ? 'w-[12%]' : undefined} />
              <col className={mode === 'edit' ? 'w-[2.4rem]' : 'w-[3%]'} />
              <col className={mode === 'edit' ? 'w-[2.6rem]' : 'w-[3.5%]'} />
              <col className={mode === 'edit' ? 'w-[5.2rem]' : 'w-[6%]'} />
              <col className={mode === 'edit' ? 'w-[3.25rem]' : 'w-[3.5%]'} />
              <col className={mode === 'edit' ? 'w-[5.2rem]' : 'w-[6%]'} />
              {mode !== 'edit' && <col className="w-[5%]" />}
              <col className={mode === 'edit' ? 'w-[5.85rem]' : 'w-[6%]'} />
              <col className={mode === 'edit' ? 'w-[3.15rem]' : 'w-[3.5%]'} />
              <col className={mode === 'edit' ? 'w-[5.2rem]' : 'w-[6%]'} />
              <col className={mode === 'edit' ? 'w-[5.85rem]' : 'w-[6.5%]'} />
              <col className={mode === 'edit' ? 'w-[3.1rem]' : 'w-[3.5%]'} />
              <col className={mode === 'edit' ? 'w-[4.25rem]' : 'w-[3.5rem]'} />
            </colgroup>
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-center text-slate-600">STT</th>
                <th className="text-left text-gray-600">Mã</th>
                <th className="text-left text-gray-600">Tên SP (CSDL)</th>
                <th className="text-left text-gray-600">Tên trên HĐ</th>
                <th className="text-center text-gray-600">ĐV</th>
                <th className="text-right text-gray-600">SL</th>
                <th className="text-right text-gray-600">Giá vốn</th>
                <th className="text-right text-green-700">Lãi%</th>
                <th className="text-right text-gray-600">GB chưa VC</th>
                {mode !== 'edit' && <th className="text-right text-orange-600">VC PB</th>}
                <th className="text-right text-blue-700">GB gồm VC</th>
                <th className="text-right text-gray-600">CL%</th>
                <th className="text-right text-blue-700">Giá HĐ</th>
                <th className="text-right text-gray-600">Thành tiền</th>
                <th className="text-right text-gray-600">VAT</th>
                <th className={mode === 'edit' ? 'text-center text-gray-600' : ''}>
                  {mode === 'edit' ? 'Xóa' : ''}
                </th>
              </tr>
            </thead>
            <tbody>
              {activeChiTiet.map((row, idx) => {
                const vcRow = withVCItems.find((x) => x.tempId === row.tempId);
                const giaChua = Number(row.gia_ban_chua_van_chuyen ?? row.gia_ban_thuc_te) || 0;
                const vcPhanBo = Number(vcRow?.chi_phi_van_chuyen_phan_bo) || 0;
                const giaBanCoVc = vcRow?.gia_ban_thuc_te ?? giaChua;
                const giaHD = giaHdHienThi(row);
                const thanhTien = calcThanhTienBan(row.so_luong, giaHD);
                return [
                  <tr
                    key={row.tempId}
                    onDragOver={(e) => handleChiTietDragOver(row.tempId, e)}
                    onDrop={(e) => handleChiTietDrop(row.tempId, e)}
                    className={`group border-b border-gray-100 hover:bg-blue-50/30 transition-colors ${
                      dragTempId === row.tempId ? 'opacity-50 bg-blue-50' : ''
                    } ${
                      dragOverTempId === row.tempId && dragTempId !== row.tempId
                        ? 'border-t-2 border-t-blue-500'
                        : ''
                    }`}
                  >
                    <ChiTietSttCell
                      index={idx + 1}
                      onInsertBefore={() => insertRowBefore(row.tempId)}
                      onInsertAfter={() => insertRowAfter(row.tempId)}
                      dragHandleProps={{
                        draggable: true,
                        onDragStart: (e) => handleChiTietDragStart(row.tempId, e),
                        onDragEnd: handleChiTietDragEnd,
                      }}
                    />
                    <td className="align-middle font-medium text-slate-600 whitespace-nowrap text-[13px]">
                      {maVatTuOfRow(row) || '—'}
                    </td>
                    <td className="chi-tiet-name">
                      <HopDongVatTuFilterField
                        value={row.vat_tu_id ? String(row.vat_tu_id) : ''}
                        onChange={(_id, picked) => applyVatTuPick(row.tempId, picked)}
                        options={vatTuList}
                        allowFreeText
                        textValue={row.ten_theo_vat_tu || ''}
                        onTextChange={(text) =>
                          setChiTiet((prev) =>
                            prev.map((r) =>
                              r.tempId === row.tempId ? { ...r, ten_theo_vat_tu: text } : r,
                            ),
                          )
                        }
                        getPickText={hopDongVatTuPickText}
                        placeholder="Tìm tên/mã VT..."
                        hideTonKho
                        className="w-full"
                      />
                    </td>
                    <td className="chi-tiet-name">
                      <textarea
                        value={row.ten_san_pham}
                        rows={Math.min(4, Math.max(1, Math.ceil((row.ten_san_pham || '').length / 28)))}
                        onChange={(e) => updateChiTiet(row.tempId, 'ten_san_pham', e.target.value)}
                        className={`${inputCls} resize-none whitespace-pre-wrap break-words leading-snug`}
                        placeholder="Tên trên HĐ..."
                      />
                    </td>
                    <td>
                      <input type="text" value={row.don_vi}
                        onChange={(e) => updateChiTiet(row.tempId, 'don_vi', e.target.value)}
                        className={`${inputCls} text-center`} placeholder="ĐV" />
                    </td>
                    <td className="num-col">
                      <NumInput value={row.so_luong} onChange={(v) => updateChiTiet(row.tempId, 'so_luong', v)}
                        className={`${inputCls} text-right tabular-nums`} min={1} isInteger format="number" />
                    </td>
                    <td className="num-col">
                      <NumInput value={row.don_gia_von} onChange={(v) => updateChiTiet(row.tempId, 'don_gia_von', v)}
                        className={`${inputCls} text-right tabular-nums text-blue-700`} min={0} isInteger format="money" />
                    </td>
                    <td className="num-col">
                      <NumInput
                        value={row.lai_suat_phan_tram ?? 0}
                        onChange={(v) => updateChiTiet(row.tempId, 'lai_suat_phan_tram', v)}
                        className={`${inputCls} text-right tabular-nums text-green-700 font-medium`}
                        min={0}
                        format="number"
                      />
                    </td>
                    <td className="num-col">
                      <NumInput
                        value={giaChua}
                        onChange={(v) => updateChiTiet(row.tempId, 'gia_ban_chua_van_chuyen', v)}
                        className={`${inputCls} text-right tabular-nums text-gray-700`}
                        min={0}
                        isInteger
                        format="money"
                      />
                    </td>
                    {mode !== 'edit' && (
                      <td className="num-col text-orange-600">
                        {cheDoVanChuyen === 1 && vcPhanBo > 0 ? formatVND(vcPhanBo) : '—'}
                      </td>
                    )}
                    <td className="num-col font-semibold text-blue-700">
                      {giaBanCoVc > 0 ? formatVND(giaBanCoVc) : <span className="text-gray-400">0</span>}
                    </td>
                    <td className="num-col">
                      <NumInput
                        value={chenhFromGiaHd(giaHD, giaBanCoVc)}
                        onChange={(v) => updateChiTiet(row.tempId, 'chenh_lech_phan_tram', v)}
                        className={`${inputCls} text-right tabular-nums text-orange-600 font-medium`}
                        min={-9999}
                        step={0.01}
                        format="number"
                      />
                    </td>
                    <td className="num-col">
                      <NumInput value={giaHD} onChange={(v) => updateChiTiet(row.tempId, 'gia_hop_dong', v)}
                        className={`${inputCls} text-right tabular-nums text-blue-700 font-semibold`} min={0} isInteger format="money" />
                    </td>
                    <td className="num-col font-semibold text-gray-800">
                      {thanhTien > 0 ? formatVND(thanhTien) : <span className="text-gray-400">0</span>}
                    </td>
                    <td className="num-col">
                      <select value={row.thue_suat}
                        onChange={(e) => updateChiTiet(row.tempId, 'thue_suat', Number(e.target.value))}
                        className="w-full px-0.5 py-0.5 text-[13px] text-right tabular-nums border border-gray-200 rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-white">
                        <option value={0}>0%</option>
                        <option value={8}>8%</option>
                        <option value={10}>10%</option>
                      </select>
                    </td>
                    <td className="text-center align-middle">
                      <div className="flex items-center justify-center gap-px">
                        <button
                          type="button"
                          title={
                            bomLechMaDong(row)
                              ? 'Cảnh báo: BOM đang trỏ vật tư khác mã của dòng — kiểm tra lại'
                              : 'Thành phần vật tư (BOM)'
                          }
                          onClick={() => openBomModal(row.tempId)}
                          className={`p-0.5 rounded transition-colors ${
                            bomLechMaDong(row)
                              ? 'text-red-600 bg-red-50 hover:bg-red-100'
                              : (row.thanh_phan || []).some((tp) => Number(tp.vat_tu_id) > 0)
                                ? 'text-amber-600 bg-amber-50 hover:bg-amber-100'
                                : 'text-gray-300 hover:text-amber-600 hover:bg-amber-50'
                          }`}
                        >
                          <Layers className="w-3 h-3" />
                        </button>
                        {mode === 'edit' ? (
                          <button
                            type="button"
                            onClick={() => removeChiTietRow(row.tempId)}
                            disabled={activeChiTiet.length <= 1}
                            className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-20 disabled:cursor-not-allowed"
                            title="Xóa dòng"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <ChiTietRowActions
                            canMoveUp={idx > 0}
                            canMoveDown={idx < activeChiTiet.length - 1}
                            canRemove={activeChiTiet.length > 1}
                            onMoveUp={() => moveChiTietRow(row.tempId, -1)}
                            onMoveDown={() => moveChiTietRow(row.tempId, 1)}
                            onRemove={() => removeChiTietRow(row.tempId)}
                          />
                        )}
                      </div>
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>

        <button
          onClick={() => insertRowAfter(activeChiTiet[activeChiTiet.length - 1]?.tempId ?? null)}
          className="mt-3 w-full py-2 border-2 border-dashed border-gray-300 text-gray-500 rounded-lg text-sm hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50 transition-all font-medium"
        >
          + THÊM SẢN PHẨM
        </button>
      </div>

      {/* Summary */}
      <div className="px-4 pb-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <LoiNhuanGopSummary
          tongGiaVonChuaVc={tongGiaVonThuan}
          phiVanChuyen={phiVCNum}
          giaBanChuaThue={tongTruocVAT}
          loiNhuan={loiNhuanGop}
          tyLeLai={tyLeLoiNhuan}
        />

        <div className="rounded-xl p-4 bg-white border border-gray-200">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Tiền hàng (Chưa VAT):</span>
              <span className="font-medium text-gray-900">{tongTruocVAT > 0 ? formatVND(tongTruocVAT) : '0'}</span>
            </div>
            {vat8 > 0 && (
              <div className="flex justify-between">
                <span className="text-red-500">Thuế VAT 8%:</span>
                <span className="text-red-500">{formatVND(vat8)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-red-500">Thuế VAT 10%:</span>
              <span className="text-red-500">{vat10 > 0 ? formatVND(vat10) : '0'}</span>
            </div>
            <div className="border-t border-gray-200 pt-2 mt-2 flex justify-between items-center">
              <span className="font-bold text-gray-800 uppercase text-xs tracking-wide">Tổng thanh toán:</span>
              <span className="text-lg font-bold text-blue-700">
                {tongThanhToan > 0 ? formatVND(tongThanhToan) : <span className="text-blue-400">0</span>}
              </span>
            </div>
            <div className="border-t border-dashed border-gray-200 pt-3 mt-3 space-y-2">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Tạm ứng</p>
              <p className="text-[11px] text-gray-400">Mặc định 30% tổng thanh toán (đã gồm thuế). Đổi tỷ lệ sẽ tính lại số tiền; sửa số tiền thì lưu đúng giá trị đó.</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Tỷ lệ tạm ứng (%)</label>
                  <NumInput
                    value={tyLeTamUng}
                    onChange={handleTyLeTamUngChange}
                    className="input-field text-sm text-right w-full"
                    min={0}
                    step={0.01}
                    format="number"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Giá trị tạm ứng</label>
                  <NumInput
                    value={giaTriTamUng}
                    onChange={handleGiaTriTamUngChange}
                    className="input-field text-sm text-right w-full"
                    min={0}
                    isInteger
                    format="money"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div className="px-4 py-3 border-t border-gray-100 bg-gray-50 rounded-b-xl flex items-center justify-between">
        <button onClick={onCancel}
          className="px-5 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors">
          {mode === 'create' ? 'QUAY LẠI' : 'HỦY'}
        </button>
        <button
          className="flex items-center gap-2 px-5 py-2 bg-blue-600 text-white text-sm font-bold rounded-lg hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
          onClick={handleSave}
          disabled={saving}
        >
          <Save className="w-4 h-4" />
          {saving ? 'Đang lưu...' : 'LƯU HỢP ĐỒNG'}
        </button>
      </div>

      <Modal
        open={!!bomModalRow}
        onOpenChange={(open) => {
          if (!open) closeBomModal();
        }}
        title={
          bomModalRow
            ? `BOM — ${bomModalRow.ten_san_pham?.trim() || 'Sản phẩm'}`
            : 'Thành phần vật tư (BOM)'
        }
        panelClassName="max-w-4xl w-[96vw]"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeBomModal}>
              Hủy
            </button>
            <button
              type="button"
              className="btn-danger inline-flex items-center gap-1.5"
              onClick={clearBomDraft}
              disabled={bomDraft.length === 0}
              title="Xóa hết dòng BOM trong modal"
            >
              <Trash2 className="w-4 h-4" />
              Xóa BOM
            </button>
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-1.5"
              onClick={saveBomModal}
            >
              <Save className="w-4 h-4" />
              Lưu BOM
            </button>
          </>
        }
      >
        {bomModalRow ? (
          <div className="space-y-3">
            <p className="text-xs text-gray-500">
              Định mức × 1 sản phẩm · Sửa / xóa dòng rồi bấm <strong>Lưu BOM</strong>. Tìm theo
              mã/tên trong toàn bộ danh mục vật tư.
              {bomModalValidCount > 0 ? ` Đang chọn ${bomModalValidCount} vật tư.` : ''}
            </p>
            <div className="space-y-2">
              <div className="grid grid-cols-12 gap-2 text-[11px] font-semibold text-gray-500 uppercase px-1">
                <div className="col-span-2">Mã vật tư</div>
                <div className="col-span-5">Tên vật tư</div>
                <div className="col-span-2 text-right">Định mức</div>
                <div className="col-span-2">Ghi chú</div>
                <div className="col-span-1 text-center">Xóa</div>
              </div>
              {bomDraft.map((tp, tpIdx) => {
                return (
                  <div
                    key={`bom-draft-${tpIdx}`}
                    className="grid grid-cols-12 gap-2 items-start"
                  >
                    <div className="col-span-2 min-w-0">
                      <HopDongVatTuFilterField
                        value={tp.vat_tu_id ? String(tp.vat_tu_id) : ''}
                        onChange={(id) => updateBomDraft(tpIdx, 'vat_tu_id', id)}
                        options={vatTuList}
                        getPickText={(vt) => vt.ma_vat_tu || ''}
                        placeholder="Gõ mã VT..."
                        className="w-full"
                        hideTonKho
                      />
                    </div>
                    <div className="col-span-5 min-w-0">
                      <HopDongVatTuFilterField
                        value={tp.vat_tu_id ? String(tp.vat_tu_id) : ''}
                        onChange={(id) => updateBomDraft(tpIdx, 'vat_tu_id', id)}
                        options={vatTuList}
                        getPickText={hopDongVatTuPickText}
                        placeholder="Gõ tên hoặc mã (không cần tồn kho)..."
                        className="w-full"
                        hideTonKho
                      />
                    </div>
                    <div className="col-span-2">
                      <NumInput
                        value={tp.so_luong_dinh_muc}
                        onChange={(v) => updateBomDraft(tpIdx, 'so_luong_dinh_muc', v)}
                        className="w-full px-2 py-1.5 text-sm text-right border border-gray-200 rounded"
                        min={0}
                        format="number"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        className="w-full px-2 py-1.5 text-sm border border-gray-200 rounded"
                        placeholder="Ghi chú"
                        value={tp.ghi_chu || ''}
                        onChange={(e) => updateBomDraft(tpIdx, 'ghi_chu', e.target.value)}
                      />
                    </div>
                    <div className="col-span-1 flex justify-center pt-1">
                      <button
                        type="button"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        onClick={() => removeBomDraftLine(tpIdx)}
                        title="Xóa dòng"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                className="w-full mt-1 py-2 text-sm font-medium text-blue-600 border border-dashed border-blue-300 rounded-lg hover:bg-blue-50 transition-colors inline-flex items-center justify-center gap-1.5"
                onClick={addBomDraftLine}
              >
                <Plus className="w-4 h-4" />
                Thêm dòng
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Inherit from BaoGia Modal */}
      {showInheritModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-900">Kế thừa từ Báo giá</h3>
                <p className="text-xs text-gray-500 mt-0.5">Thêm sản phẩm từ báo giá vào hợp đồng (giữ nguyên các dòng hiện có)</p>
              </div>
              <button
                onClick={() => setShowInheritModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-gray-100">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Lọc theo khách hàng</label>
              <KhachHangFilterField
                value={inheritKhachHangFilter}
                onChange={setInheritKhachHangFilter}
                placeholder="Tìm khách hàng..."
                className="w-full"
              />
            </div>

            <div className="flex-1 overflow-y-auto">
              {inheritLoading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-6 h-6 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
                </div>
              ) : inheritBaoGiaList.length === 0 ? (
                <div className="text-center py-12 text-sm text-gray-400">Không có báo giá nào</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-gray-50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-bold text-gray-600">Số báo giá</th>
                      <th className="px-4 py-2.5 text-left text-xs font-bold text-gray-600">Ngày</th>
                      <th className="px-4 py-2.5 text-left text-xs font-bold text-gray-600">Khách hàng</th>
                      <th className="px-4 py-2.5 text-left text-xs font-bold text-gray-600">Dự án</th>
                      <th className="w-24"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {inheritBaoGiaList.map((bg) => (
                      <tr key={bg.id} className="hover:bg-blue-50 transition-colors">
                        <td className="px-4 py-2.5 font-medium text-gray-900">{bg.so_bao_gia}</td>
                        <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">
                          {bg.ngay_bao_gia ? bg.ngay_bao_gia.slice(0, 10).split('-').reverse().join('/') : '--'}
                        </td>
                        <td className="px-4 py-2.5 text-gray-700">
                          {(bg as any).ten_cong_ty || (bg.khach_hang as any)?.ten_cong_ty || '--'}
                        </td>
                        <td className="px-4 py-2.5 text-gray-500">{bg.ten_du_an || '--'}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            onClick={() => inheritFromBaoGia(bg)}
                            className="px-3 py-1 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-700 transition-colors"
                          >
                            Chọn
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
