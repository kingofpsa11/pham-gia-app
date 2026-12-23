import { applyVanChuyenToChiTiet } from './utils';
import type { HopDongChiTiet, PhuLucHopDong, PhuLucHopDongChiTiet } from '../types';

export type PhuLucKemChiTiet = PhuLucHopDong & { chi_tiet?: PhuLucHopDongChiTiet[] };

export type ChiTietHopDongXem = HopDongChiTiet & {
  gia_ban_chua_van_chuyen?: number;
  chi_phi_van_chuyen_phan_bo?: number;
  ghi_chu_dong?: string;
  dong_key?: string;
  hop_dong_chi_tiet_id?: number | null;
  /** Số lượng sau phụ lục. Dùng để phân bổ phí VC của phụ lục. */
  so_luong_moi?: number;
};

function so(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

function sapXepPhuLuc(phuLucs: PhuLucKemChiTiet[]): PhuLucKemChiTiet[] {
  return [...phuLucs].sort((a, b) => Number(a.id) - Number(b.id));
}

/** Dòng hợp đồng được thêm mới bởi phụ lục (dữ liệu cũ đã gộp vào chi tiết HĐ). */
export function idsDongMoiTuPhuLuc(phuLucs: PhuLucKemChiTiet[]): Set<number> {
  const ids = new Set<number>();
  for (const pl of phuLucs) {
    for (const line of pl.chi_tiet || []) {
      if (line.loai === 'moi' && Number(line.hop_dong_chi_tiet_id) > 0) {
        ids.add(Number(line.hop_dong_chi_tiet_id));
      }
    }
  }
  return ids;
}

function soLuongGocCuaDong(
  chiTietId: number,
  soLuongHienTai: number,
  phuLucs: PhuLucKemChiTiet[],
): number {
  for (const pl of sapXepPhuLuc(phuLucs)) {
    for (const line of pl.chi_tiet || []) {
      if (Number(line.hop_dong_chi_tiet_id) !== chiTietId) continue;
      if (line.loai === 'moi') continue;
      return so(line.so_luong_cu);
    }
  }
  return soLuongHienTai;
}

/**
 * Chi tiết hợp đồng gốc: giữ dòng gốc, bỏ dòng phụ lục đã gộp,
 * và hiện số lượng trước khi có phụ lục.
 */
export function chiTietHopDongGoc(
  chiTiet: HopDongChiTiet[],
  phuLucs: PhuLucKemChiTiet[],
): HopDongChiTiet[] {
  const moiIds = idsDongMoiTuPhuLuc(phuLucs);
  return (chiTiet || [])
    .filter((ct) => !moiIds.has(Number(ct.id)))
    .map((ct) => ({
      ...ct,
      so_luong: soLuongGocCuaDong(Number(ct.id), so(ct.so_luong), phuLucs),
    }));
}

const LOAI_LABEL: Record<string, string> = {
  tang: 'Tăng',
  giam: 'Giảm',
  moi: 'Hàng mới',
};

export function ghiChuDongPhuLuc(line: PhuLucHopDongChiTiet): string {
  const loai = LOAI_LABEL[line.loai] || line.loai || '';
  const delta = so(line.so_luong_thay_doi);
  const deltaText = delta !== 0 ? ` ${delta > 0 ? '+' : ''}${delta}` : '';
  return `${loai}${deltaText}`.trim();
}

/** Đưa một dòng phụ lục về cùng dạng xem với dòng chi tiết hợp đồng. */
export function dongPhuLucSangChiTietXem(line: PhuLucHopDongChiTiet): ChiTietHopDongXem {
  const giaBan = so(line.gia_ban_thuc_te);
  return {
    id: line.id,
    hop_dong_chi_tiet_id: line.hop_dong_chi_tiet_id ?? null,
    dong_key: line.clientKey || (line.id != null ? `id-${line.id}` : undefined),
    ten_san_pham: line.ten_san_pham,
    vat_tu_id: line.vat_tu_id ?? null,
    ma_vat_tu: line.ma_vat_tu ?? null,
    ten_theo_vat_tu: line.ten_theo_vat_tu || line.ten_san_pham || null,
    don_vi: line.don_vi || '',
    so_luong: so(line.so_luong_thay_doi),
    so_luong_moi: so(line.so_luong_moi),
    don_gia_von: so(line.don_gia_von),
    lai_suat_phan_tram: 0,
    gia_ban_thuc_te: giaBan,
    gia_ban_chua_van_chuyen: giaBan,
    thue_suat: so(line.thue_suat),
    chenh_lech_phan_tram: so(line.chenh_lech_phan_tram),
    gia_hop_dong: so(line.gia_hop_dong),
    ghi_chu_dong: ghiChuDongPhuLuc(line),
  };
}

/**
 * Phân bổ phí VC của một phụ lục vào đúng các dòng của phụ lục đó.
 * Trọng số dùng số lượng sau phụ lục, cùng công thức với hợp đồng bán.
 * Dòng có số lượng sau phụ lục <= 0 không tham gia phân bổ.
 */
export function phanBoPhiVanChuyenPhuLuc<
  T extends {
    so_luong_moi?: number | string;
    gia_ban_chua_van_chuyen?: number | string;
    gia_ban_thuc_te?: number | string;
  },
>(lines: T[], cheDoVanChuyen: number, phiVanChuyen: number | string) {
  return applyVanChuyenToChiTiet(
    lines.map((line) => {
      const slMoi = so(line.so_luong_moi);
      const giaChua = so(line.gia_ban_chua_van_chuyen) || so(line.gia_ban_thuc_te);
      return {
        ...line,
        so_luong: slMoi > 0 ? slMoi : 0,
        gia_ban_chua_van_chuyen: giaChua,
        gia_ban_thuc_te: giaChua,
      };
    }),
    cheDoVanChuyen,
    phiVanChuyen,
  );
}

export function tongVcPhanBoPhuLuc(
  lines: { so_luong_moi?: number | string }[],
  allocated: { chi_phi_van_chuyen_phan_bo?: number | string }[],
): number {
  return lines.reduce((sum, line, idx) => {
    const slMoi = so(line.so_luong_moi);
    if (!(slMoi > 0)) return sum;
    return sum + slMoi * so(allocated[idx]?.chi_phi_van_chuyen_phan_bo);
  }, 0);
}

export function tenPhuLuc(pl: Pick<PhuLucHopDong, 'so_phu_luc' | 'tieu_de'>): string {
  const so = String(pl.so_phu_luc || '').trim();
  const tieuDe = String(pl.tieu_de || '').trim();
  return tieuDe ? `PLHĐ ${so} — ${tieuDe}` : `PLHĐ ${so}`;
}

export function chiTietPhuLucTheoPhuLuc(phuLucs: PhuLucKemChiTiet[]): {
  phuLuc: PhuLucKemChiTiet;
  ten: string;
  rows: ChiTietHopDongXem[];
}[] {
  return sapXepPhuLuc(phuLucs).map((pl) => ({
    phuLuc: pl,
    ten: tenPhuLuc(pl),
    rows: (pl.chi_tiet || []).map((line) => dongPhuLucSangChiTietXem(line)),
  }));
}
