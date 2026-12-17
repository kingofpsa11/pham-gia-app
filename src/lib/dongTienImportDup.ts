/** Chặn giao dịch trùng khi nhập Excel dòng tiền — khớp field nghiệp vụ, không dùng id DB. */

export type ImportDupReason = 'he_thong' | 'trong_lo';

export interface ImportDupRowLike {
  stt: number;
  ngay_gd: string;
  ngay_gt: string;
  dien_giai: string;
  ghi_no: number;
  ghi_co: number;
  so_du: number;
  tk_doi_ung: string;
  chu_tk: string;
  ma_giao_dich_ngan_hang: string;
  khach_hang_id: string;
  don_vi_san_xuat: string;
  nha_cung_cap_id: string;
  hop_dong_id: string;
  hang_muc_thu_chi_id: string;
  ghi_chu: string;
}

export interface ImportDupRecordLike {
  ngay_giao_dich?: string | null;
  ngay_hach_toan?: string | null;
  loai_giao_dich?: string | null;
  chieu_tien?: string | null;
  tai_khoan_tien_id?: number | null;
  tai_khoan_nhan_id?: number | null;
  so_tien?: number | null;
  mo_ta_giao_dich?: string | null;
  so_tai_khoan_doi_ung?: string | null;
  ten_tai_khoan_doi_ung?: string | null;
  so_du_sau_giao_dich?: number | null;
  ma_giao_dich_ngan_hang?: string | null;
  khach_hang_id?: number | null;
  don_vi_san_xuat?: string | null;
  nha_cung_cap_id?: number | null;
  hop_dong_id?: number | null;
  hang_muc_thu_chi_id?: number | null;
  ghi_chu?: string | null;
}

export interface ImportDuplicateInfo {
  stt: number;
  ma_giao_dich_ngan_hang: string;
  ngay_gd: string;
  dien_giai: string;
  so_tien: number;
  ghi_chu: string;
  hang_muc_thu_chi_id: string;
  reason: ImportDupReason;
  /** Câu ngắn tiếng Việt mô tả giao dịch trùng */
  ten_trung: string;
}

function pad2(n: string | number): string {
  return String(n).padStart(2, '0');
}

export function normalizeImportText(s: string | null | undefined): string {
  return String(s || '').trim().replace(/\s+/g, ' ');
}

export function normalizeImportMoney(n: number | string | null | undefined): string {
  return String(Math.round(Number(n) || 0));
}

export function normalizeMaGiaoDichNganHang(s: string | null | undefined): string {
  return String(s || '').trim().toUpperCase();
}

/** Chuẩn hóa ngày/giờ về `yyyy-mm-dd HH:mm` để so khớp (bỏ giây, chấp nhận dd/mm và ISO). */
export function normalizeImportDateTime(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';

  const dmy = s.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (dmy) {
    const date = `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
    if (dmy[4] != null) return `${date} ${pad2(dmy[4])}:${dmy[5]}`;
    return `${date} 00:00`;
  }

  const iso = s.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (iso) {
    const date = `${iso[1]}-${iso[2]}-${iso[3]}`;
    if (iso[4] != null) return `${date} ${iso[4]}:${iso[5]}`;
    return `${date} 00:00`;
  }

  return normalizeImportText(s);
}

export function normalizeImportDateOnly(raw: string | null | undefined): string {
  const full = normalizeImportDateTime(raw);
  return full ? full.slice(0, 10) : '';
}

function bankGhiNoCoFromRecord(d: ImportDupRecordLike): { ghi_no: number; ghi_co: number } {
  const tien = Number(d.so_tien) || 0;
  if (d.loai_giao_dich === 'thu') return { ghi_no: 0, ghi_co: tien };
  if (d.loai_giao_dich === 'chi') return { ghi_no: tien, ghi_co: 0 };
  if (d.loai_giao_dich === 'chuyen_khoan_noi_bo') {
    if (d.chieu_tien === 'thu') return { ghi_no: 0, ghi_co: tien };
    if (d.chieu_tien === 'chi') return { ghi_no: tien, ghi_co: 0 };
  }
  return { ghi_no: 0, ghi_co: 0 };
}

export function importRowSoTien(row: Pick<ImportDupRowLike, 'ghi_co' | 'ghi_no'>): number {
  return row.ghi_co > 0 ? row.ghi_co : row.ghi_no;
}

/** Khóa trùng theo các field form nhập Excel ghi xuống (không dùng id). */
export function buildBusinessImportDupKey(parts: {
  tai_khoan_tien_id: string | number | null | undefined;
  loai_giao_dich: string;
  chieu_tien: string;
  ngay_giao_dich: string;
  ngay_hach_toan: string;
  so_tien: number | string;
  mo_ta_giao_dich: string;
  so_tai_khoan_doi_ung: string;
  ten_tai_khoan_doi_ung: string;
  so_du_sau_giao_dich: number | string | null | undefined;
  ma_giao_dich_ngan_hang: string;
  khach_hang_id: string | number | null | undefined;
  don_vi_san_xuat: string;
  nha_cung_cap_id: string | number | null | undefined;
  hop_dong_id: string | number | null | undefined;
  hang_muc_thu_chi_id: string | number | null | undefined;
  ghi_chu: string;
  tai_khoan_nhan_id: string | number | null | undefined;
}): string {
  return [
    String(parts.tai_khoan_tien_id || ''),
    normalizeImportText(parts.loai_giao_dich),
    normalizeImportText(parts.chieu_tien),
    normalizeImportDateTime(parts.ngay_giao_dich),
    normalizeImportDateOnly(parts.ngay_hach_toan),
    normalizeImportMoney(parts.so_tien),
    normalizeImportText(parts.mo_ta_giao_dich),
    normalizeImportText(parts.so_tai_khoan_doi_ung),
    normalizeImportText(parts.ten_tai_khoan_doi_ung),
    normalizeImportMoney(parts.so_du_sau_giao_dich),
    normalizeMaGiaoDichNganHang(parts.ma_giao_dich_ngan_hang),
    String(parts.khach_hang_id || ''),
    normalizeImportText(parts.don_vi_san_xuat),
    String(parts.nha_cung_cap_id || ''),
    String(parts.hop_dong_id || ''),
    String(parts.hang_muc_thu_chi_id || ''),
    normalizeImportText(parts.ghi_chu),
    String(parts.tai_khoan_nhan_id || ''),
  ].join('|');
}

export function importRowBusinessDupKey(
  row: ImportDupRowLike,
  opts: {
    taiKhoanTienId: string | number;
    loaiGiaoDich: string;
    chieuTien?: string | null;
    taiKhoanNhanId?: string | number | null;
  },
): string {
  return buildBusinessImportDupKey({
    tai_khoan_tien_id: opts.taiKhoanTienId,
    loai_giao_dich: opts.loaiGiaoDich,
    chieu_tien: opts.chieuTien || '',
    ngay_giao_dich: row.ngay_gd,
    ngay_hach_toan: row.ngay_gt,
    so_tien: importRowSoTien(row),
    mo_ta_giao_dich: row.dien_giai,
    so_tai_khoan_doi_ung: row.tk_doi_ung,
    ten_tai_khoan_doi_ung: row.chu_tk,
    so_du_sau_giao_dich: row.so_du > 0 ? row.so_du : 0,
    ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang,
    khach_hang_id: row.khach_hang_id,
    don_vi_san_xuat: row.don_vi_san_xuat,
    nha_cung_cap_id: row.nha_cung_cap_id,
    hop_dong_id: row.hop_dong_id,
    hang_muc_thu_chi_id: row.hang_muc_thu_chi_id,
    ghi_chu: row.ghi_chu,
    tai_khoan_nhan_id: opts.taiKhoanNhanId || '',
  });
}

export function existingRecordBusinessDupKey(d: ImportDupRecordLike): string {
  const { ghi_no, ghi_co } = bankGhiNoCoFromRecord(d);
  const soTien = ghi_co > 0 ? ghi_co : ghi_no;
  return buildBusinessImportDupKey({
    tai_khoan_tien_id: d.tai_khoan_tien_id,
    loai_giao_dich: d.loai_giao_dich || '',
    chieu_tien: d.chieu_tien || '',
    ngay_giao_dich: d.ngay_giao_dich || '',
    ngay_hach_toan: d.ngay_hach_toan || '',
    so_tien: soTien || Number(d.so_tien) || 0,
    mo_ta_giao_dich: d.mo_ta_giao_dich || '',
    so_tai_khoan_doi_ung: d.so_tai_khoan_doi_ung || '',
    ten_tai_khoan_doi_ung: d.ten_tai_khoan_doi_ung || '',
    so_du_sau_giao_dich: d.so_du_sau_giao_dich ?? 0,
    ma_giao_dich_ngan_hang: d.ma_giao_dich_ngan_hang || '',
    khach_hang_id: d.khach_hang_id,
    don_vi_san_xuat: d.don_vi_san_xuat || '',
    nha_cung_cap_id: d.nha_cung_cap_id,
    hop_dong_id: d.hop_dong_id,
    hang_muc_thu_chi_id: d.hang_muc_thu_chi_id,
    ghi_chu: d.ghi_chu || '',
    tai_khoan_nhan_id: d.tai_khoan_nhan_id,
  });
}

export function describeImportDuplicate(parts: {
  stt: number;
  ngay_gd: string;
  dien_giai: string;
  ghi_chu?: string;
  so_tien: number;
  reason: ImportDupReason;
}): string {
  const when = normalizeImportText(parts.ngay_gd) || 'không rõ ngày';
  const note = normalizeImportText(parts.ghi_chu || '') || normalizeImportText(parts.dien_giai) || 'không có mô tả';
  const money = normalizeImportMoney(parts.so_tien);
  const where = parts.reason === 'he_thong' ? 'đã có trong hệ thống' : 'trùng dòng khác trong lần lưu này';
  return `Dòng ${parts.stt}: ${when} · ${note} · ${money} ₫ (${where})`;
}

export function findImportDuplicates(
  validRows: ImportDupRowLike[],
  existingKeys: Set<string>,
  resolveKey: (row: ImportDupRowLike) => string,
): ImportDuplicateInfo[] {
  const dupes: ImportDuplicateInfo[] = [];
  const batchKeys = new Set<string>();

  for (const row of validRows) {
    const key = resolveKey(row);
    const soTien = importRowSoTien(row);
    let reason: ImportDupReason | null = null;
    if (existingKeys.has(key)) reason = 'he_thong';
    else if (batchKeys.has(key)) reason = 'trong_lo';
    else batchKeys.add(key);

    if (!reason) continue;

    const info: ImportDuplicateInfo = {
      stt: row.stt,
      ma_giao_dich_ngan_hang: row.ma_giao_dich_ngan_hang,
      ngay_gd: row.ngay_gd,
      dien_giai: row.dien_giai,
      so_tien: soTien,
      ghi_chu: row.ghi_chu,
      hang_muc_thu_chi_id: row.hang_muc_thu_chi_id,
      reason,
      ten_trung: '',
    };
    info.ten_trung = describeImportDuplicate(info);
    dupes.push(info);
  }
  return dupes;
}
