import { useState, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { hopDongApi, phieuGiaoHangApi, dongTienMoiApi, phuLucHopDongApi } from '../../lib/api';
import { apiFetch } from '../../lib/apiFetch';
import { useToastStore } from '../../store/toast';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  formatVND,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  cheDoVanChuyenLabel,
  calcLoiNhuanGop,
  applyVanChuyenToChiTiet,
  giaBanThuanChoLoiNhuan,
  trangThaiHopDongLabel,
  trangThaiHopDongColor,
  toInputDateValue,
  driveFolderUrl,
} from '../../lib/utils';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Modal from '../../components/ui/Modal';
import LoiNhuanGopSummary from '../../components/shared/LoiNhuanGopSummary';
import HopDongForm from './HopDongForm';
import PhieuGiaoHangForm from '../phieu-giao-hang/PhieuGiaoHangForm';
import {
  ArrowLeft,
  Pencil,
  X,
  CreditCard,
  AlertTriangle,
  Package,
  FileText,
  Wallet,
  TrendingUp,
  TrendingDown,
  Banknote,
  FilePlus,
  HardDrive,
  Truck,
  FileSpreadsheet,
  Download,
} from 'lucide-react';
import { giaTriGhiNoPhieu } from '../../lib/phieuGiaoHangTotals';
import type {
  HopDong,
  HopDongChiTiet,
  KhachHang,
  PhieuGiaoHang,
  DongTienMoi,
  PhuLucHopDong,
} from '../../types';

async function handleWordExportResponse(resp: Response, fallbackFileName: string) {
  const contentType = resp.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    const data = await resp.json();
    if (data.savedToDrive) {
      return { savedToDrive: true as const };
    }
    throw new Error(data.message || data.error || 'Xuất file thất bại');
  }

  const driveWarningRaw = resp.headers.get('X-Drive-Warning');
  const driveWarning = driveWarningRaw ? decodeURIComponent(driveWarningRaw) : undefined;
  const blob = await resp.blob();
  const cd = resp.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="([^"]+)"/);
  const fileName = match?.[1] || fallbackFileName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return { savedToDrive: false as const, driveWarning };
}

type TabKey = 'chi-tiet' | 'tai-chinh';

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

function exportHopDongDongTienExcel(
  rows: DongTienMoi[],
  opts: { sheetName: string; filePrefix: string; tongLabel: string; soHopDong?: string },
) {
  const headers = ['Ngày GD', 'Mô tả', 'Nhà cung cấp', 'Hạng mục', 'Tài khoản', 'Số tiền'];
  const data = rows.map((dt) => [
    formatDateTime(dt.ngay_giao_dich),
    dt.mo_ta_giao_dich || '',
    dt.ten_nha_cung_cap || '',
    dt.ten_hang_muc || '',
    dt.ten_tai_khoan || '',
    Number(dt.so_tien) || 0,
  ]);
  const tong = rows.reduce((s, d) => s + (Number(d.so_tien) || 0), 0);
  data.push(['', '', '', '', opts.tongLabel, tong]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  ws['!cols'] = [
    { wch: 18 },
    { wch: 45 },
    { wch: 28 },
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, opts.sheetName.slice(0, 31));
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const hd = (opts.soHopDong || 'hop-dong')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'hop-dong';
  XLSX.writeFile(wb, `${opts.filePrefix}-${hd}-${stamp}.xlsx`);
}

interface HopDongFull extends HopDong {
  khach_hang?: KhachHang;
  chi_tiet?: HopDongChiTiet[];
}

export default function HopDongDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);

  const [hopDong, setHopDong] = useState<HopDongFull | null>(null);
  const [driveEmail, setDriveEmail] = useState('');
  const [chiTiet, setChiTiet] = useState<HopDongChiTiet[]>([]);
  const [phieuGiaoList, setPhieuGiaoList] = useState<PhieuGiaoHang[]>([]);
  const [dongTienList, setDongTienList] = useState<DongTienMoi[]>([]);
  const [phuLucList, setPhuLucList] = useState<PhuLucHopDong[]>([]);
  const [congNo, setCongNo] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [creatingPgh, setCreatingPgh] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('chi-tiet');
  const [chiPhiNccId, setChiPhiNccId] = useState('');
  const [pghHover, setPghHover] = useState<{
    pgh: PhieuGiaoHang;
    top: number;
    left: number;
  } | null>(null);
  const pghHoverRef = useRef(pghHover);
  pghHoverRef.current = pghHover;
  const pghPopupRef = useRef<HTMLDivElement>(null);
  const pghRowElRef = useRef<HTMLElement | null>(null);

  function calcPghPopupPos(el: HTMLElement) {
    // Neo theo ô số phiếu (td đầu) — modal hiện bên phải số phiếu
    const soPhieuCell =
      el.tagName === 'TD' ? el : (el.querySelector('td') as HTMLElement | null) || el;
    const rect = soPhieuCell.getBoundingClientRect();
    const popupW = Math.min(720, window.innerWidth - 24);
    const gap = 8;
    let left = rect.right + gap;
    if (left + popupW > window.innerWidth - 12) {
      left = rect.left - popupW - gap;
    }
    left = Math.max(12, Math.min(left, window.innerWidth - popupW - 12));
    return {
      top: Math.max(8, Math.min(rect.top, window.innerHeight - 160)),
      left,
    };
  }

  useEffect(() => {
    if (!pghHover) return;
    function onDocPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (pghPopupRef.current?.contains(target)) return;
      if (pghRowElRef.current?.contains(target)) return;
      const row = (e.target as HTMLElement | null)?.closest?.('tr[data-pgh-row]');
      if (row) return;
      setPghHover(null);
      pghRowElRef.current = null;
    }
    function syncPos() {
      const el = pghRowElRef.current;
      if (!el || !document.body.contains(el)) return;
      const pos = calcPghPopupPos(el);
      setPghHover((cur) => (cur ? { ...cur, ...pos } : null));
    }
    document.addEventListener('mousedown', onDocPointerDown);
    window.addEventListener('scroll', syncPos, true);
    window.addEventListener('resize', syncPos);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      window.removeEventListener('scroll', syncPos, true);
      window.removeEventListener('resize', syncPos);
    };
  }, [pghHover]);

  // Status change dialogs
  const [showThanhLy, setShowThanhLy] = useState(false);
  const [showHuy, setShowHuy] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [deNghiOpen, setDeNghiOpen] = useState(false);
  const [deNghiLoai, setDeNghiLoai] = useState<'tam_ung' | 'thanh_toan'>('tam_ung');
  const [exportingDeNghi, setExportingDeNghi] = useState(false);
  const [exportingHopDong, setExportingHopDong] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [deNghiForm, setDeNghiForm] = useState({
    so_van_ban: '',
    ngay_van_ban: '',
    so_tien: 0,
    ngay_ban_giao: '',
    nguoi_ky: 'Phạm Mạnh Hà',
  });

  useEffect(() => {
    if (id) fetchHopDong();
  }, [id]);

  useEffect(() => {
    apiFetch('/api/google-drive/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.connected && data.google_email) setDriveEmail(data.google_email);
      })
      .catch(() => {});
  }, []);

  async function fetchHopDong() {
    setLoading(true);
    try {
      const hdId = Number(id);

      const hdRes = await hopDongApi.get(hdId);
      const hdData = hdRes.data;
      if (!hdData) {
        addToast('error', 'Không tìm thấy hợp đồng');
        navigate('/hop-dong');
        return;
      }

      const hd = hdData as HopDongFull & { ten_cong_ty?: string };
      setHopDong({
        ...hd,
        khach_hang: hd.khach_hang ?? (hd.ten_cong_ty ? { ten_cong_ty: hd.ten_cong_ty } as KhachHang : undefined),
      });
      setChiTiet(hd.chi_tiet || []);

      let pghRows: PhieuGiaoHang[] = [];
      let dtRows: DongTienMoi[] = [];
      let plRows: PhuLucHopDong[] = [];

      try {
        const pghRes = await phieuGiaoHangApi.byHopDong(hdId);
        pghRows = (pghRes.data as PhieuGiaoHang[]) || [];
      } catch (e) {
        console.error('Loi tai phieu giao hang:', e);
      }

      try {
        const dtRes = await dongTienMoiApi.list({ hop_dong_id: String(hdId), limit: 9999 });
        dtRows = (dtRes.data as DongTienMoi[]) || [];
      } catch (e) {
        console.error('Loi tai dong tien:', e);
      }

      try {
        const plRes = await phuLucHopDongApi.listByHopDong(hdId);
        plRows = (plRes.data as PhuLucHopDong[]) || [];
      } catch (e) {
        console.error('Loi tai phu luc:', e);
      }

      setPhieuGiaoList(pghRows);
      setDongTienList(dtRows);
      setPhuLucList(plRows);

      const tongGhiNo = pghRows.reduce((sum, pgh) => sum + giaTriGhiNoPhieu(pgh), 0);
      const tongDaThu = dtRows
        .filter(isDongTienThu)
        .reduce((sum, dt) => sum + (Number(dt.so_tien) || 0), 0);
      setCongNo(tongGhiNo - tongDaThu);
    } catch (err) {
      console.error('Loi tai hop dong:', err);
      addToast('error', 'Không thể tải thông tin hợp đồng');
    } finally {
      setLoading(false);
    }
  }

  async function handleChangeStatus(newStatus: string) {
    if (!hopDong) return;
    setChangingStatus(true);
    try {
      await hopDongApi.updateStatus(hopDong.id, newStatus);

      addToast('success', `Đổi trạng thái hợp đồng thành ${trangThaiHopDongLabel(newStatus)}`);
      setShowThanhLy(false);
      setShowHuy(false);
      fetchHopDong();
    } catch (err) {
      console.error('Loi doi trang thai:', err);
      addToast('error', 'Không thể đổi trạng thái hợp đồng');
    } finally {
      setChangingStatus(false);
    }
  }

  function openDeNghiModal(loai: 'tam_ung' | 'thanh_toan') {
    if (!hopDong) return;
    const tongTruoc = chiTiet.reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0), 0);
    const v8 = chiTiet
      .filter((ct) => Number(ct.thue_suat) === 8)
      .reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0) * 0.08, 0);
    const v10 = chiTiet
      .filter((ct) => Number(ct.thue_suat) === 10)
      .reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0) * 0.1, 0);
    const tongTT = tongTruoc + v8 + v10;
    const tamUng = Number(hopDong.gia_tri_tam_ung) || 0;
    const conLai = Math.max(0, tongTT - tamUng);
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = String(today.getFullYear());
    const latestGiao = phieuGiaoList
      .map((p) => p.ngay_giao)
      .filter(Boolean)
      .sort()
      .reverse()[0];

    setDeNghiLoai(loai);
    setDeNghiForm({
      so_van_ban: `${dd}${mm}/${yyyy}/PG`,
      ngay_van_ban: toInputDateValue(today.toISOString()),
      so_tien: loai === 'tam_ung' ? tamUng : conLai,
      ngay_ban_giao: toInputDateValue(latestGiao || ''),
      nguoi_ky: 'Phạm Mạnh Hà',
    });
    setDeNghiOpen(true);
  }

  async function handleExportDeNghi() {
    if (!hopDong) return;
    setExportingDeNghi(true);
    try {
      const resp = await apiFetch('/api/xuat-de-nghi-word', {
        method: 'POST',
        body: JSON.stringify({
          hop_dong_id: hopDong.id,
          loai: deNghiLoai,
          so_van_ban: deNghiForm.so_van_ban.trim() || undefined,
          ngay_van_ban: deNghiForm.ngay_van_ban || undefined,
          so_tien: deNghiForm.so_tien,
          ngay_ban_giao: deNghiForm.ngay_ban_giao || undefined,
          nguoi_ky: deNghiForm.nguoi_ky.trim() || undefined,
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
        throw new Error(err.message || err.error || 'Xuất đề nghị thất bại');
      }
      const result = await handleWordExportResponse(
        resp,
        `De_nghi_${hopDong.so_hop_dong || hopDong.id}.docx`,
      );
      if (result.savedToDrive) {
        addToast(
          'success',
          deNghiLoai === 'tam_ung'
            ? 'Đã lưu đề nghị tạm ứng vào Drive / Đầu ra'
            : 'Đã lưu đề nghị thanh toán vào Drive / Đầu ra',
        );
      } else {
        addToast(
          'success',
          deNghiLoai === 'tam_ung' ? 'Xuất đề nghị tạm ứng thành công' : 'Xuất đề nghị thanh toán thành công',
        );
        if (result.driveWarning) addToast('error', result.driveWarning);
      }
      setDeNghiOpen(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Không thể xuất đề nghị';
      addToast('error', message);
    } finally {
      setExportingDeNghi(false);
    }
  }

  async function handleExportHopDongWord() {
    if (!hopDong) return;
    setExportingHopDong(true);
    try {
      const resp = await apiFetch('/api/xuat-hop-dong-word', {
        method: 'POST',
        body: JSON.stringify({ hop_dong_id: hopDong.id }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
        throw new Error(err.message || err.error || 'Xuất hợp đồng thất bại');
      }
      const result = await handleWordExportResponse(
        resp,
        `${hopDong.so_hop_dong || hopDong.id}.docx`,
      );
      if (result.savedToDrive) {
        addToast('success', 'Đã lưu hợp đồng Word vào Drive / Đầu ra');
      } else {
        addToast('success', 'Xuất hợp đồng Word thành công');
        if (result.driveWarning) addToast('error', result.driveWarning);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Không thể xuất hợp đồng Word';
      addToast('error', message);
    } finally {
      setExportingHopDong(false);
    }
  }

  async function handleExportHopDongExcel() {
    if (!hopDong) return;
    setExportingExcel(true);
    try {
      const resp = await apiFetch('/api/xuat-hop-dong-excel', {
        method: 'POST',
        body: JSON.stringify({ hop_dong_id: hopDong.id }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
        throw new Error(err.message || err.error || 'Xuất Excel thất bại');
      }
      const result = await handleWordExportResponse(
        resp,
        `Chi_tiet_HD_${hopDong.so_hop_dong || hopDong.id}.xlsx`,
      );
      if (result.savedToDrive) {
        addToast('success', 'Đã lưu Excel chi tiết HĐ vào Drive / Đầu ra');
      } else {
        addToast('success', 'Xuất Excel chi tiết hợp đồng thành công');
        if (result.driveWarning) addToast('error', result.driveWarning);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Không thể xuất Excel';
      addToast('error', message);
    } finally {
      setExportingExcel(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải thông tin hợp đồng...</p>
        </div>
      </div>
    );
  }

  if (!hopDong) return null;

  // Calculate summary from chi tiet
  const tongTruocVAT = chiTiet.reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0), 0);
  const vat8 = chiTiet
    .filter((ct) => Number(ct.thue_suat) === 8)
    .reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0) * 0.08, 0);
  const vat10 = chiTiet
    .filter((ct) => Number(ct.thue_suat) === 10)
    .reduce((sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.gia_hop_dong || 0) * 0.1, 0);
  const tongVAT = vat8 + vat10;
  const cheDoVC = Number(hopDong.che_do_van_chuyen ?? 0);
  const phiVC = Number(hopDong.phi_van_chuyen || 0);
  // Mode 0 = không VC, 1 = phân bổ vào đơn giá, 2 = hỗ trợ — không cộng phí VC riêng vào tổng.
  const tongThanhToan = tongTruocVAT + tongVAT;
  const tongGiaVonThuan = chiTiet.reduce(
    (sum, ct) => sum + Number(ct.so_luong || 0) * Number(ct.don_gia_von || 0),
    0
  );
  const withVCChiTiet = applyVanChuyenToChiTiet(
    chiTiet.map((ct) => ({
      ...ct,
      gia_ban_chua_van_chuyen:
        Number((ct as { gia_ban_chua_van_chuyen?: number }).gia_ban_chua_van_chuyen) ||
        Number(ct.gia_ban_thuc_te) ||
        0,
    })),
    cheDoVC,
    phiVC
  );
  const profitRows = withVCChiTiet.map((ct) => ({
    so_luong: ct.so_luong,
    gia_ban_thuc_te: giaBanThuanChoLoiNhuan(ct, cheDoVC),
    don_gia_von: ct.don_gia_von,
  }));
  const loiNhuanGop = calcLoiNhuanGop(profitRows, cheDoVC, phiVC);
  const tyLeLoiNhuan =
    tongTruocVAT > 0 ? Math.round((loiNhuanGop / tongTruocVAT) * 100) : 0;

  const thuDongTien = dongTienList.filter(isDongTienThu);
  const chiDongTien = dongTienList.filter(isDongTienChi);
  const chiPhiNccOptions = Array.from(
    new Map(
      chiDongTien
        .filter((dt) => dt.nha_cung_cap_id)
        .map((dt) => [String(dt.nha_cung_cap_id), dt.ten_nha_cung_cap || `NCC #${dt.nha_cung_cap_id}`]),
    ).entries(),
  );
  const chiPhiHienThi = chiPhiNccId
    ? chiDongTien.filter((dt) => String(dt.nha_cung_cap_id || '') === chiPhiNccId)
    : chiDongTien;
  const tongThuThucTe = thuDongTien.reduce((s, dt) => s + (Number(dt.so_tien) || 0), 0);
  const tongChiPhi = chiDongTien.reduce((s, dt) => s + (Number(dt.so_tien) || 0), 0);
  const tongChiPhiHienThi = chiPhiHienThi.reduce((s, dt) => s + (Number(dt.so_tien) || 0), 0);
  const loiThucTe = tongThuThucTe - tongChiPhi;
  const tongGhiNoPGH = phieuGiaoList.reduce((s, pgh) => s + giaTriGhiNoPhieu(pgh), 0);

  const canChangeStatus = hopDong.trang_thai === 'Hieu luc';

  async function openPghHover(pgh: PhieuGiaoHang, el: HTMLElement) {
    pghRowElRef.current = el;
    const pos = calcPghPopupPos(el);
    const cached = phieuGiaoList.find((p) => p.id === pgh.id);
    const base = cached && (cached.chi_tiet || []).length > 0 ? cached : pgh;
    setPghHover({ pgh: base, ...pos });
    if ((base.chi_tiet || []).length > 0) return;
    try {
      const res = await phieuGiaoHangApi.get(pgh.id);
      const full = res.data as PhieuGiaoHang;
      if (!full) return;
      setPhieuGiaoList((prev) => prev.map((p) => (p.id === pgh.id ? { ...p, ...full } : p)));
      setPghHover((cur) => {
        if (!cur || cur.pgh.id !== pgh.id) return cur;
        return { ...cur, pgh: { ...pgh, ...full }, ...calcPghPopupPos(el) };
      });
    } catch (err) {
      console.error('Loi tai chi tiet PGH:', err);
    }
  }

  function renderPhieuGiaoHangCard() {
    return (
      <div className="card">
        <div className="card-header flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <Package className="w-5 h-5 text-primary-600" />
            Phiếu giao hàng
            {phieuGiaoList.length > 0 && (
              <span className="text-sm font-normal text-gray-500">({phieuGiaoList.length})</span>
            )}
          </h2>
          <button
            type="button"
            onClick={() => setCreatingPgh(true)}
            className="btn-secondary text-sm flex items-center gap-1.5"
          >
            <Truck className="w-4 h-4" />
            Tạo phiếu
          </button>
        </div>
        <div className="card-body p-0">
          {phieuGiaoList.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">Chưa có phiếu giao hàng nào</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="table-header">Số phiếu</th>
                    <th className="table-header">Ngày giao</th>
                    <th className="table-header">Nội dung</th>
                    <th className="table-header text-right">Ghi nợ (sau VAT)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {phieuGiaoList.map((pgh) => (
                    <tr
                      key={pgh.id}
                      data-pgh-row={pgh.id}
                      className={`transition-colors cursor-pointer ${
                        pghHover?.pgh.id === pgh.id
                          ? 'bg-primary-50 ring-1 ring-inset ring-primary-200'
                          : 'hover:bg-primary-50/60'
                      }`}
                      onClick={() => navigate(`/phieu-giao-hang/${pgh.id}`)}
                      onMouseEnter={(e) => {
                        const soPhieuTd = e.currentTarget.querySelector('td');
                        void openPghHover(
                          pgh,
                          (soPhieuTd as HTMLElement) || e.currentTarget,
                        );
                      }}
                    >
                      <td className="table-cell font-medium text-primary-700 underline-offset-2 hover:underline">
                        {pgh.so_phieu}
                      </td>
                      <td className="table-cell text-gray-500">{formatDate(pgh.ngay_giao)}</td>
                      <td className="table-cell text-gray-700">{pgh.noi_dung || '--'}</td>
                      <td className="table-cell text-right font-semibold text-gray-900">
                        {formatVND(giaTriGhiNoPhieu(pgh))}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-primary-50">
                    <td colSpan={3} className="table-cell text-right font-semibold text-gray-700">
                      Tổng giá trị hàng đã giao
                    </td>
                    <td className="table-cell text-right font-bold text-primary-700">
                      {formatVND(tongGhiNoPGH)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isEditing && hopDong) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <button
            onClick={() => setIsEditing(false)}
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors"
            title="Quay lại"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Chỉnh sửa hợp đồng</h1>
            <p className="mt-0.5 text-sm text-gray-500">{hopDong.so_hop_dong}</p>
          </div>
          <button
            onClick={() => setIsEditing(false)}
            className="ml-auto p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <HopDongForm
          mode="edit"
          hopDongId={hopDong.id}
          initialData={{ ...hopDong, chi_tiet: chiTiet }}
          onSaved={() => { setIsEditing(false); fetchHopDong(); }}
          onCancel={() => setIsEditing(false)}
        />
      </div>
    );
  }

  if (creatingPgh) {
    return (
      <PhieuGiaoHangForm
        mode="create"
        initialKhachHangId={hopDong.khach_hang_id}
        initialHopDongId={hopDong.id}
        onCancel={() => setCreatingPgh(false)}
        onSuccess={() => {
          setCreatingPgh(false);
          fetchHopDong();
        }}
      />
    );
  }

  const khachHangTen =
    hopDong.khach_hang?.ten_cong_ty || (hopDong as HopDongFull & { ten_cong_ty?: string }).ten_cong_ty || '';

  const hopDongInfoFields: { label: string; value: ReactNode }[] = [
    { label: 'Số hợp đồng', value: hopDong.so_hop_dong || '--' },
    { label: 'Khách hàng', value: khachHangTen || '--' },
    { label: 'Dự án', value: hopDong.ten_du_an || '--' },
    { label: 'Ngày hợp đồng', value: formatDate(hopDong.ngay_hop_dong) || '--' },
    {
      label: 'Báo giá nguồn',
      value: hopDong.bao_gia_id ? (
        <Link to={`/bao-gia/${hopDong.bao_gia_id}`} className="text-primary-600 hover:underline">
          {hopDong.bao_gia?.so_bao_gia || `BG #${hopDong.bao_gia_id}`}
        </Link>
      ) : (
        '--'
      ),
    },
    {
      label: 'Trạng thái',
      value: (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${trangThaiHopDongColor(hopDong.trang_thai)}`}>
          {trangThaiHopDongLabel(hopDong.trang_thai)}
        </span>
      ),
    },
    { label: 'Chế độ VC', value: cheDoVanChuyenLabel(hopDong.che_do_van_chuyen) },
    { label: 'Phí VC', value: formatVND(hopDong.phi_van_chuyen) },
    {
      label: 'Thư mục Drive',
      value: hopDong.id_folder_du_an ? (
        <a
          href={driveFolderUrl(hopDong.id_folder_du_an, driveEmail)}
          target="_blank"
          rel="noreferrer"
          className="text-blue-700 hover:underline inline-flex items-start gap-1 text-right"
        >
          <HardDrive className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="break-words">{hopDong.ten_folder_du_an || 'Mở folder'}</span>
        </a>
      ) : (
        <span className="text-gray-400">Chưa tạo</span>
      ),
    },
    {
      label: 'Tỷ lệ tạm ứng',
      value: hopDong.ty_le_tam_ung != null ? `${Number(hopDong.ty_le_tam_ung)}%` : '30%',
    },
    { label: 'Giá trị tạm ứng', value: formatVND(hopDong.gia_tri_tam_ung || 0) },
    { label: 'Mô tả', value: hopDong.mo_ta_noi_dung || '--' },
  ];

  return (
    <div className="mobile-compact">
      <div className="space-y-3">
        <div className="flex items-start gap-2 min-w-0">
          <button
            onClick={() => navigate('/hop-dong')}
            className="p-1.5 -ml-1 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors shrink-0"
            title="Quay lại"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">
              {hopDong.so_hop_dong || `Hợp đồng #${hopDong.id}`}
            </h1>
            <p className="mt-0.5 text-sm text-gray-500 break-words">
              {[khachHangTen, hopDong.ten_du_an].filter(Boolean).join(' — ') || 'Chưa có thông tin khách hàng / dự án'}
            </p>
          </div>
        </div>

        <div className="page-actions">
          <button
            onClick={() => setIsEditing(true)}
            className="btn-primary flex items-center gap-2"
          >
            <Pencil className="w-4 h-4" />
            Chỉnh sửa
          </button>
          <button
            onClick={() => setCreatingPgh(true)}
            className="btn-secondary flex items-center gap-2"
            title="Tạo phiếu giao hàng cho hợp đồng này"
          >
            <Truck className="w-4 h-4" />
            Phiếu GH
          </button>
          <button
            onClick={() => navigate(`/hop-dong/${hopDong.id}/phu-luc/tao-moi`)}
            className="btn-secondary flex items-center gap-2"
            title="Lập phụ lục tăng/giảm khối lượng"
          >
            <FilePlus className="w-4 h-4" />
            Phụ lục
          </button>
          <button
            onClick={() => openDeNghiModal('tam_ung')}
            className="btn-secondary flex items-center gap-2"
            title="Xuất đề nghị tạm ứng Word"
          >
            <Banknote className="w-4 h-4" />
            Tạm ứng
          </button>
          <button
            onClick={() => openDeNghiModal('thanh_toan')}
            className="btn-secondary flex items-center gap-2"
            title="Xuất đề nghị thanh toán Word"
          >
            <Wallet className="w-4 h-4" />
            Thanh toán
          </button>
          <button
            onClick={handleExportHopDongWord}
            disabled={exportingHopDong}
            className="btn-secondary flex items-center gap-2"
            title="Xuất hợp đồng Word theo mẫu"
          >
            <FileText className="w-4 h-4" />
            {exportingHopDong ? 'Đang xuất...' : 'Xuất Word'}
          </button>
          {canChangeStatus && (
            <>
              <button
                onClick={() => setShowThanhLy(true)}
                className="btn-secondary flex items-center gap-2"
              >
                Thanh lý
              </button>
              <button
                onClick={() => setShowHuy(true)}
                className="btn-secondary text-red-600 hover:bg-red-50 flex items-center gap-2"
              >
                Hủy
              </button>
            </>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 bg-gray-50 overflow-hidden">
          <div className="sm:hidden divide-y divide-gray-100 px-3">
            {hopDongInfoFields.map((field) => (
              <div key={field.label} className="flex items-start justify-between gap-3 py-2 text-sm">
                <span className="text-gray-500 shrink-0">{field.label}</span>
                <span className="font-semibold text-gray-900 text-right min-w-0 break-words">
                  {field.value}
                </span>
              </div>
            ))}
          </div>
          <div className="hidden sm:grid grid-cols-2 lg:grid-cols-4 gap-4 px-4 py-4">
            {hopDongInfoFields.map((field) => (
              <div key={field.label} className="min-w-0">
                <p className="text-xs font-medium text-gray-500">{field.label}</p>
                <div className="text-sm font-semibold text-gray-900 mt-0.5 break-words">{field.value}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="border-b border-gray-200">
        <nav className="flex gap-0 overflow-x-auto" aria-label="Tabs">
          <button
            type="button"
            onClick={() => setActiveTab('chi-tiet')}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'chi-tiet'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <FileText className="w-4 h-4" />
            Nội dung hợp đồng
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tai-chinh')}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
              activeTab === 'tai-chinh'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            <Wallet className="w-4 h-4" />
            Dòng tiền & công nợ
          </button>
        </nav>
      </div>

      {activeTab === 'chi-tiet' && (
      <>
      {/* Chi tiet hop dong */}
      <div className="card">
        <div className="card-header flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">Chi tiết hợp đồng</h2>
          <button
            type="button"
            onClick={handleExportHopDongExcel}
            disabled={exportingExcel || chiTiet.length === 0}
            className="btn-secondary flex items-center gap-2 text-sm"
            title="Xuất Excel bảng chi tiết hợp đồng"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exportingExcel ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>
        <div className="card-body p-0">
          {chiTiet.length === 0 ? (
            <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">Chưa có sản phẩm nào</p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-gray-100">
                {withVCChiTiet.map((ct, idx) => {
                  const sl = Number(ct.so_luong || 0);
                  const giaHD = Number(ct.gia_hop_dong || 0);
                  const thanhTien = sl * giaHD;
                  const giaBan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
                  const giaVon = Number(ct.don_gia_von || 0);
                  const laiThucTe = sl * (giaBan - giaVon);
                  return (
                    <div key={ct.id || idx} className="px-3 py-2.5 space-y-1.5">
                      <p className="text-sm font-semibold text-gray-900 break-words leading-snug">
                        {idx + 1}. {ct.ten_san_pham}
                      </p>
                      <div className="space-y-1 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 shrink-0">SL / ĐV</span>
                          <span className="font-medium text-gray-800 text-right">
                            {formatNumber(ct.so_luong)} {ct.don_vi}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 shrink-0">Giá HĐ</span>
                          <span className="font-medium text-blue-700 text-right">{formatVND(giaHD)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 shrink-0">Thành tiền</span>
                          <span className="font-semibold text-gray-900 text-right">{formatVND(thanhTien)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 shrink-0">Lãi thực tế</span>
                          <span className={`font-semibold text-right ${laiThucTe >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {formatVND(laiThucTe)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block">
                <div className="table-scroll border-0 rounded-none">
                  <p className="table-scroll-hint px-3">Vuốt ngang để xem thêm cột</p>
                  <table className="table-fixed text-sm w-[123.25rem]">
                    <thead>
                      <tr>
                        <th className="table-header w-[6rem]">Mã VT</th>
                        <th className="table-header w-[16rem]">Tên sản phẩm</th>
                        <th className="table-header w-[16rem]">Tên sản phẩm trên hợp đồng</th>
                        <th className="table-header w-[3.5rem]">Đơn vị</th>
                        <th className="table-header text-right w-[4.5rem]">Số lượng</th>
                        <th className="table-header text-right w-[10rem]">Đơn giá vốn</th>
                        <th className="table-header text-right w-[10rem]">Giá bán (chưa VC)</th>
                        <th className="table-header text-right w-[8rem]">VC phân bổ</th>
                        <th className="table-header text-right w-[10rem]">Giá bán (gồm VC)</th>
                        <th className="table-header text-right w-[4.5rem]">Lãi (%)</th>
                        <th className="table-header text-right w-[5rem]">Chênh lệch (%)</th>
                        <th className="table-header text-right w-[10rem]">Giá hợp đồng</th>
                        <th className="table-header text-right w-[11.5rem]">Thành tiền</th>
                        <th className="table-header text-right w-[4.25rem]">VAT</th>
                        <th className="table-header text-right w-[11.25rem]">Lãi thực tế</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {withVCChiTiet.map((ct) => {
                        const sl = Number(ct.so_luong || 0);
                        const giaHD = Number(ct.gia_hop_dong || 0);
                        const giaChua =
                          Number((ct as { gia_ban_chua_van_chuyen?: number }).gia_ban_chua_van_chuyen) ||
                          Number(ct.gia_ban_thuc_te) ||
                          0;
                        const vcPhanBo = Number(ct.chi_phi_van_chuyen_phan_bo) || 0;
                        const giaBanCoVc = Number(ct.gia_ban_thuc_te) || giaChua;
                        const giaBan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
                        const giaVon = Number(ct.don_gia_von || 0);
                        const thanhTien = sl * giaHD;
                        const laiDonGia = giaBan - giaVon;
                        const laiThucTe = sl * laiDonGia;
                        const laiPct = giaVon > 0 ? Math.round((laiDonGia / giaVon) * 100 * 10) / 10 : 0;
                        return (
                          <tr key={ct.id} className="hover:bg-gray-50 transition-colors">
                            <td className="table-cell text-slate-600 !px-2 whitespace-nowrap">
                              {(ct as { ma_vat_tu?: string }).ma_vat_tu || '—'}
                            </td>
                            <td className="table-cell text-gray-700 !whitespace-normal break-words align-top !px-2">
                              {(ct as { ten_theo_vat_tu?: string }).ten_theo_vat_tu || '—'}
                            </td>
                            <td className="table-cell font-medium text-gray-900 !whitespace-normal break-words align-top !px-2">
                              {ct.ten_san_pham || '—'}
                            </td>
                            <td className="table-cell text-gray-500 text-center !px-1">{ct.don_vi}</td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatNumber(ct.so_luong)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatVND(ct.don_gia_von)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatVND(giaChua)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap text-orange-600 !px-2">
                              {cheDoVC === 1 && vcPhanBo > 0 ? formatVND(vcPhanBo) : '—'}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap font-semibold text-blue-700 !px-2">
                              {formatVND(giaBanCoVc)}
                            </td>
                            <td
                              className={`table-cell text-right tabular-nums whitespace-nowrap font-medium !px-2 ${
                                laiPct >= 0 ? 'text-green-600' : 'text-red-500'
                              }`}
                            >
                              {laiPct}%
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatPercent(ct.chenh_lech_phan_tram)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatVND(ct.gia_hop_dong)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap font-semibold text-gray-900 !px-2">
                              {formatVND(thanhTien)}
                            </td>
                            <td className="table-cell text-right tabular-nums whitespace-nowrap !px-2">
                              {formatPercent(ct.thue_suat)}
                            </td>
                            <td
                              className={`table-cell text-right tabular-nums whitespace-nowrap font-semibold !px-2 ${
                                laiThucTe >= 0 ? 'text-green-600' : 'text-red-600'
                              }`}
                            >
                              {formatVND(laiThucTe)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Summary — ngay sau chi tiết hợp đồng */}
      <div className="card">
        <div className="card-header">
          <h2 className="text-lg font-semibold text-gray-900">Tổng cộng</h2>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <LoiNhuanGopSummary
              tongGiaVonChuaVc={tongGiaVonThuan}
              phiVanChuyen={phiVC}
              giaBanChuaThue={tongTruocVAT}
              loiNhuan={loiNhuanGop}
              tyLeLai={tyLeLoiNhuan}
            />

            {/* Tổng thanh toán */}
            <div className="rounded-xl p-4 bg-white border border-gray-200">
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">Tiền hàng (chưa VAT)</span>
                  <span className="font-semibold text-gray-900">{formatVND(tongTruocVAT)}</span>
                </div>
                {vat8 > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-red-500">Thuế VAT 8%</span>
                    <span className="font-semibold text-red-500">{formatVND(vat8)}</span>
                  </div>
                )}
                {vat10 > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-red-500">Thuế VAT 10%</span>
                    <span className="font-semibold text-red-500">{formatVND(vat10)}</span>
                  </div>
                )}
                <div className="border-t border-gray-200 pt-2 mt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-semibold text-gray-900">Tổng thanh toán</span>
                    <span className="text-lg font-bold text-primary-600">{formatVND(tongThanhToan)}</span>
                  </div>
                </div>
                <div className="border-t border-dashed border-gray-200 pt-2 mt-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Tỷ lệ tạm ứng</span>
                    <span className="font-semibold text-gray-900">
                      {hopDong.ty_le_tam_ung != null ? `${Number(hopDong.ty_le_tam_ung)}%` : '30%'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500">Giá trị tạm ứng</span>
                    <span className="font-semibold text-amber-700">{formatVND(hopDong.gia_tri_tam_ung || 0)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Phu luc hop dong — trước phiếu giao hàng */}
      <div className="card">
        <div className="card-header flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <FilePlus className="w-5 h-5 text-primary-600" />
            Phụ lục hợp đồng
          </h2>
          <button
            type="button"
            className="btn-secondary text-sm"
            onClick={() => navigate(`/hop-dong/${hopDong.id}/phu-luc/tao-moi`)}
          >
            Lập phụ lục
          </button>
        </div>
        <div className="card-body p-0">
          {phuLucList.length === 0 ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              Chưa có phụ lục. Dùng phụ lục để tăng/giảm khối lượng hàng mà không sửa trực tiếp hợp đồng gốc.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="table-header">Số PL</th>
                    <th className="table-header">Ngày ký</th>
                    <th className="table-header text-right">Giá trị PL</th>
                    <th className="table-header text-right">Giá trị HĐ sau PL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {phuLucList.map((pl) => (
                    <tr key={pl.id} className="hover:bg-gray-50">
                      <td className="table-cell">
                        <Link
                          to={`/hop-dong/${hopDong.id}/phu-luc/${pl.id}`}
                          className="font-semibold text-primary-600 hover:underline"
                        >
                          PLHĐ {pl.so_phu_luc}
                        </Link>
                      </td>
                      <td className="table-cell text-gray-500">{formatDate(pl.ngay_ky) || '—'}</td>
                      <td className={`table-cell text-right font-medium ${Number(pl.gia_tri_phu_luc) < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {formatVND(pl.gia_tri_phu_luc)}
                      </td>
                      <td className="table-cell text-right font-semibold">{formatVND(pl.gia_tri_hd_sau)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {renderPhieuGiaoHangCard()}
      </>
      )}

      {activeTab === 'tai-chinh' && (
      <div className="space-y-6">
        {/* Tổng quan tài chính */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Đã thu (dòng tiền)</p>
            <p className="text-xl font-bold text-green-600">{formatVND(tongThuThucTe)}</p>
            <p className="text-xs text-gray-400 mt-1">{thuDongTien.length} giao dịch thu</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Chi phí thực tế</p>
            <p className="text-xl font-bold text-red-600">{formatVND(tongChiPhi)}</p>
            <p className="text-xs text-gray-400 mt-1">{chiDongTien.length} giao dịch chi</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Lãi thực tế</p>
            <p className={`text-xl font-bold flex items-center gap-1.5 ${loiThucTe >= 0 ? 'text-green-700' : 'text-red-600'}`}>
              {loiThucTe >= 0 ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
              {formatVND(loiThucTe)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              = Thu − Chi (Kế hoạch: {formatVND(loiNhuanGop)})
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Ghi nợ PGH (sau VAT)</p>
            <p className="text-xl font-bold text-gray-900">{formatVND(tongGhiNoPGH)}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Công nợ còn lại</p>
            <p className={`text-xl font-bold ${congNo > 0 ? 'text-amber-600' : 'text-green-600'}`}>
              {formatVND(congNo)}
            </p>
            <p className="text-xs text-gray-400 mt-1">Ghi nợ PGH − Đã thu</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 mb-1">Giá trị hợp đồng</p>
            <p className="text-xl font-bold text-primary-600">{formatVND(tongThanhToan)}</p>
          </div>
        </div>

        {renderPhieuGiaoHangCard()}

        <div className="card">
          <div className="card-header flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-green-600" />
              Dòng tiền thu
            </h2>
            {thuDongTien.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  exportHopDongDongTienExcel(thuDongTien, {
                    sheetName: 'Dong tien thu',
                    filePrefix: 'hd-dong-tien-thu',
                    tongLabel: 'Tổng thu',
                    soHopDong: hopDong.so_hop_dong,
                  });
                  addToast('success', `Đã xuất ${thuDongTien.length} dòng tiền thu ra Excel`);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel
              </button>
            )}
          </div>
          <div className="card-body p-0">
            {thuDongTien.length === 0 ? (
              <p className="px-6 py-4 text-sm text-gray-500">Chưa có dòng tiền thu nào gắn hợp đồng này</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Ngày GD</th>
                      <th className="table-header">Mô tả</th>
                      <th className="table-header">Nhà cung cấp</th>
                      <th className="table-header">Hạng mục</th>
                      <th className="table-header">Tài khoản</th>
                      <th className="table-header text-right">Số tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {thuDongTien.map((dt) => (
                      <tr key={dt.id} className="hover:bg-gray-50 transition-colors">
                        <td className="table-cell text-gray-500 whitespace-nowrap">{formatDateTime(dt.ngay_giao_dich)}</td>
                        <td className="table-cell text-gray-700">{dt.mo_ta_giao_dich || '--'}</td>
                        <td className="table-cell text-gray-700">{dt.ten_nha_cung_cap || '--'}</td>
                        <td className="table-cell text-gray-500">{dt.ten_hang_muc || '--'}</td>
                        <td className="table-cell text-gray-700">{dt.ten_tai_khoan || '--'}</td>
                        <td className="table-cell text-right font-semibold text-green-600 whitespace-nowrap">
                          {formatVND(dt.so_tien)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-green-50">
                      <td colSpan={5} className="table-cell text-right font-semibold text-gray-700">Tổng thu</td>
                      <td className="table-cell text-right font-bold text-green-700">{formatVND(tongThuThucTe)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-red-500" />
              Chi phí
            </h2>
            {chiDongTien.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm text-gray-600">
                  <span>Nhà cung cấp</span>
                  <select
                    value={chiPhiNccId}
                    onChange={(e) => setChiPhiNccId(e.target.value)}
                    className="select-field min-w-[220px]"
                  >
                    <option value="">Tất cả</option>
                    {chiPhiNccOptions.map(([id, name]) => (
                      <option key={id} value={id}>{name}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={chiPhiHienThi.length === 0}
                  onClick={() => {
                    const nccName = chiPhiNccOptions.find(([id]) => id === chiPhiNccId)?.[1];
                    exportHopDongDongTienExcel(chiPhiHienThi, {
                      sheetName: 'Chi phi',
                      filePrefix: chiPhiNccId ? 'hd-chi-phi-loc' : 'hd-chi-phi',
                      tongLabel: chiPhiNccId ? 'Tổng chi phí đã lọc' : 'Tổng chi phí',
                      soHopDong: hopDong.so_hop_dong,
                    });
                    addToast(
                      'success',
                      `Đã xuất ${chiPhiHienThi.length} dòng chi phí${nccName ? ` (${nccName})` : ''} ra Excel`,
                    );
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Xuất Excel
                </button>
              </div>
            )}
          </div>
          <div className="card-body p-0">
            {chiDongTien.length === 0 ? (
              <p className="px-6 py-4 text-sm text-gray-500">Chưa có chi phí nào gắn hợp đồng này</p>
            ) : chiPhiHienThi.length === 0 ? (
              <p className="px-6 py-4 text-sm text-gray-500">Không có chi phí của nhà cung cấp đã chọn</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Ngày GD</th>
                      <th className="table-header">Mô tả</th>
                      <th className="table-header">Nhà cung cấp</th>
                      <th className="table-header">Hạng mục</th>
                      <th className="table-header">Tài khoản</th>
                      <th className="table-header text-right">Số tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {chiPhiHienThi.map((dt) => (
                      <tr key={dt.id} className="hover:bg-gray-50 transition-colors">
                        <td className="table-cell text-gray-500 whitespace-nowrap">{formatDateTime(dt.ngay_giao_dich)}</td>
                        <td className="table-cell text-gray-700">{dt.mo_ta_giao_dich || '--'}</td>
                        <td className="table-cell text-gray-700">{dt.ten_nha_cung_cap || '--'}</td>
                        <td className="table-cell text-gray-500">{dt.ten_hang_muc || '--'}</td>
                        <td className="table-cell text-gray-700">{dt.ten_tai_khoan || '--'}</td>
                        <td className="table-cell text-right font-semibold text-red-600 whitespace-nowrap">
                          {formatVND(dt.so_tien)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-red-50">
                      <td colSpan={5} className="table-cell text-right font-semibold text-gray-700">
                        {chiPhiNccId ? 'Tổng chi phí đã lọc' : 'Tổng chi phí'}
                      </td>
                      <td className="table-cell text-right font-bold text-red-700">{formatVND(tongChiPhiHienThi)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="card border-amber-200">
          <div className="card-header">
            <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Công nợ & lãi thực tế
            </h2>
          </div>
          <div className="card-body space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600">Ghi nợ PGH (sau VAT)</span>
              <span className="font-semibold text-gray-900">{formatVND(tongGhiNoPGH)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600">Đã thu (dòng tiền)</span>
              <span className="font-semibold text-green-600">− {formatVND(tongThuThucTe)}</span>
            </div>
            <div className="border-t border-gray-200 pt-3 flex items-center justify-between">
              <span className="font-semibold text-gray-800">Công nợ còn lại</span>
              <span className={`text-xl font-bold ${congNo > 0 ? 'text-amber-600' : 'text-green-600'}`}>
                {formatVND(congNo)}
              </span>
            </div>
            <div className="border-t border-gray-200 pt-3 flex items-center justify-between">
              <div>
                <p className="font-semibold text-gray-800">Lãi thực tế</p>
                <p className="text-xs text-gray-500">Tổng thu − Tổng chi phí (từ dòng tiền Excel)</p>
              </div>
              <span className={`text-xl font-bold ${loiThucTe >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                {formatVND(loiThucTe)}
              </span>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Thanh ly Confirm Dialog */}
      <ConfirmDialog
        open={showThanhLy}
        onOpenChange={setShowThanhLy}
        title="Thanh lý hợp đồng"
        description={`Bạn có chắc muốn thanh lý hợp đồng "${hopDong.so_hop_dong}"? Hợp đồng sẽ chuyển sang trạng thái "Thanh lý".`}
        onConfirm={() => handleChangeStatus('Thanh ly')}
        confirmText={changingStatus ? 'Đang xử lý...' : 'Thanh lý'}
        cancelText="Hủy"
        variant="danger"
      />

      {/* Huy Confirm Dialog */}
      <ConfirmDialog
        open={showHuy}
        onOpenChange={setShowHuy}
        title="Hủy hợp đồng"
        description={`Bạn có chắc muốn hủy hợp đồng "${hopDong.so_hop_dong}"? Hành động này không thể hoàn tác.`}
        onConfirm={() => handleChangeStatus('Huy')}
        confirmText={changingStatus ? 'Đang xử lý...' : 'Hủy hợp đồng'}
        cancelText="Hủy"
        variant="danger"
      />

      <Modal
        open={deNghiOpen}
        onOpenChange={(o) => { if (!exportingDeNghi) setDeNghiOpen(o); }}
        title={deNghiLoai === 'tam_ung' ? 'Xuất đề nghị tạm ứng' : 'Xuất đề nghị thanh toán'}
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              disabled={exportingDeNghi}
              onClick={() => setDeNghiOpen(false)}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn-primary flex items-center gap-2"
              disabled={exportingDeNghi}
              onClick={handleExportDeNghi}
            >
              <FileText className="w-4 h-4" />
              {exportingDeNghi ? 'Đang xuất...' : 'Xuất Word'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            {deNghiLoai === 'tam_ung'
              ? 'Số tiền mặc định lấy từ giá trị tạm ứng trên hợp đồng. Có thể chỉnh trước khi xuất.'
              : 'Số tiền mặc định = tổng thanh toán − tạm ứng. Có thể chỉnh ngày bàn giao dự kiến.'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Số văn bản</label>
              <input
                className="input-field w-full"
                value={deNghiForm.so_van_ban}
                onChange={(e) => setDeNghiForm((f) => ({ ...f, so_van_ban: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Ngày văn bản</label>
              <input
                type="date"
                className="input-field w-full"
                value={deNghiForm.ngay_van_ban}
                onChange={(e) => setDeNghiForm((f) => ({ ...f, ngay_van_ban: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Số tiền đề nghị (VNĐ)</label>
              <input
                type="number"
                className="input-field w-full"
                value={deNghiForm.so_tien}
                onChange={(e) => setDeNghiForm((f) => ({ ...f, so_tien: Number(e.target.value) || 0 }))}
              />
              <p className="text-xs text-gray-500 mt-1">{formatVND(deNghiForm.so_tien)}</p>
            </div>
            {deNghiLoai === 'thanh_toan' && (
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Ngày bàn giao dự kiến</label>
                <input
                  type="date"
                  className="input-field w-full"
                  value={deNghiForm.ngay_ban_giao}
                  onChange={(e) => setDeNghiForm((f) => ({ ...f, ngay_ban_giao: e.target.value }))}
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Người ký</label>
              <input
                className="input-field w-full"
                value={deNghiForm.nguoi_ky}
                onChange={(e) => setDeNghiForm((f) => ({ ...f, nguoi_ky: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </Modal>

      {pghHover && createPortal(
        <div
          ref={pghPopupRef}
          className="fixed z-[90] w-[720px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-gray-200 bg-white shadow-xl"
          style={{ top: pghHover.top, left: pghHover.left }}
        >
          <div className="px-3 py-2.5 border-b border-gray-100 bg-gray-50 rounded-t-xl space-y-1 relative">
            <button
              type="button"
              onClick={() => {
                setPghHover(null);
                pghRowElRef.current = null;
              }}
              className="absolute top-2 right-2 p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-200 transition-colors"
              title="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
            <p className="text-sm font-semibold text-gray-900 pr-7">{pghHover.pgh.so_phieu}</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-gray-600 pr-2">
              <p><span className="text-gray-400">Ngày giao:</span> {formatDate(pghHover.pgh.ngay_giao)}</p>
              {pghHover.pgh.khach_hang?.ten_cong_ty && (
                <p className="truncate" title={pghHover.pgh.khach_hang.ten_cong_ty}>
                  <span className="text-gray-400">KH:</span> {pghHover.pgh.khach_hang.ten_cong_ty}
                </p>
              )}
              {pghHover.pgh.nguoi_tao && (
                <p><span className="text-gray-400">Người tạo:</span> {pghHover.pgh.nguoi_tao}</p>
              )}
              {pghHover.pgh.tao_luc && (
                <p><span className="text-gray-400">Tạo lúc:</span> {formatDateTime(pghHover.pgh.tao_luc)}</p>
              )}
            </div>
            {pghHover.pgh.noi_dung && (
              <p className="text-xs text-gray-700 break-words pr-2">
                <span className="text-gray-400">Nội dung:</span> {pghHover.pgh.noi_dung}
              </p>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto">
            {(pghHover.pgh.chi_tiet || []).length === 0 ? (
              <p className="px-3 py-3 text-xs text-gray-400 italic">Không có chi tiết sản phẩm</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-white sticky top-0">
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500 w-7">#</th>
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500 whitespace-nowrap">Mã VT</th>
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500">Tên SP (CSDL)</th>
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500">Tên SP theo HĐ</th>
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500 whitespace-nowrap">ĐV</th>
                    <th className="px-2 py-1.5 text-right font-medium text-gray-500 whitespace-nowrap">SL HĐ</th>
                    <th className="px-2 py-1.5 text-right font-medium text-gray-500 whitespace-nowrap">SL giao</th>
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {(pghHover.pgh.chi_tiet || []).map((ct, idx) => (
                    <tr key={ct.id || idx}>
                      <td className="px-2 py-1.5 text-gray-400 align-top">{idx + 1}</td>
                      <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap align-top">
                        {ct.ma_vat_tu || '—'}
                      </td>
                      <td className="px-2 py-1.5 text-gray-700 break-words align-top">
                        {ct.ten_theo_vat_tu || '—'}
                      </td>
                      <td className="px-2 py-1.5 text-gray-900 font-medium break-words align-top">
                        {ct.ten_san_pham || '—'}
                      </td>
                      <td className="px-2 py-1.5 text-gray-500 whitespace-nowrap align-top">{ct.don_vi || '—'}</td>
                      <td className="px-2 py-1.5 text-right text-gray-600 whitespace-nowrap align-top">
                        {ct.so_luong_hop_dong != null ? formatNumber(ct.so_luong_hop_dong) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-medium text-gray-800 whitespace-nowrap align-top">
                        {formatNumber(ct.so_luong_giao)}
                      </td>
                      <td className="px-2 py-1.5 text-gray-500 break-words align-top">{ct.ghi_chu || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="px-3 py-2 border-t border-gray-100 bg-primary-50 rounded-b-xl flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-gray-600">
              {(pghHover.pgh.chi_tiet || []).length} dòng · Ghi nợ (sau VAT)
            </span>
            <span className="text-sm font-bold text-primary-700 whitespace-nowrap">
              {formatVND(giaTriGhiNoPhieu(pghHover.pgh))}
            </span>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
