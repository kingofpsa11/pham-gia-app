/** Parse hóa đơn điện tử XML (chuẩn Tổng cục Thuế / HĐĐT) → dữ liệu form HĐN */

export interface ParsedHoaDonXmlLine {
  stt: number;
  ten: string;
  don_vi: string;
  so_luong: number;
  don_gia: number;
  thanh_tien: number;
  thue_suat: number;
}

export interface ParsedHoaDonXml {
  so_hoa_don: string;
  ky_hieu: string;
  so: string;
  ngay_lap: string;
  nha_cung_cap_ten: string;
  nha_cung_cap_mst: string;
  nha_cung_cap_dia_chi: string;
  nha_cung_cap_dien_thoai: string;
  nguoi_mua_ten: string;
  nguoi_mua_mst: string;
  tong_truoc_thue: number;
  tong_thue: number;
  tong_thanh_toan: number;
  chi_tiet: ParsedHoaDonXmlLine[];
}

function textOf(parent: Element | Document | null | undefined, tag: string): string {
  if (!parent) return '';
  const el = parent.getElementsByTagName(tag)[0];
  return (el?.textContent || '').trim();
}

function numOf(parent: Element | Document | null | undefined, tag: string): number {
  const raw = textOf(parent, tag).replace(/,/g, '');
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
}

function parseThueSuat(raw: string): number {
  const m = String(raw || '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return 10;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? n : 10;
}

/** Chuẩn hóa tên để khớp NCC (bỏ dấu, hoa, gọn khoảng trắng) */
export function foldNccName(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function matchNhaCungCapByTen<T extends { id: number; ten_nha_cung_cap: string }>(
  list: T[],
  tenXml: string,
): T | null {
  const target = foldNccName(tenXml);
  if (!target) return null;

  const exact = list.find((n) => foldNccName(n.ten_nha_cung_cap) === target);
  if (exact) return exact;

  const contains = list.filter((n) => {
    const f = foldNccName(n.ten_nha_cung_cap);
    return f.includes(target) || target.includes(f);
  });
  if (contains.length === 1) return contains[0];
  if (contains.length > 1) {
    contains.sort(
      (a, b) =>
        Math.abs(foldNccName(a.ten_nha_cung_cap).length - target.length) -
        Math.abs(foldNccName(b.ten_nha_cung_cap).length - target.length),
    );
    return contains[0];
  }
  return null;
}

function asElements(parent: Element, tag: string): Element[] {
  return Array.from(parent.getElementsByTagName(tag));
}

/**
 * Đọc XML HĐĐT Việt Nam (DLHDon / TTChung / NDHDon).
 * Ném Error nếu không phải hóa đơn hợp lệ.
 */
export function parseHoaDonDienTuXml(xmlText: string): ParsedHoaDonXml {
  const text = String(xmlText || '').trim();
  if (!text) throw new Error('File XML trống');

  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) throw new Error('File XML không hợp lệ');

  const root = doc.getElementsByTagName('HDon')[0] || doc.documentElement;
  const ttChung =
    root.getElementsByTagName('TTChung')[0] || doc.getElementsByTagName('TTChung')[0];
  const nd =
    root.getElementsByTagName('NDHDon')[0] || doc.getElementsByTagName('NDHDon')[0];

  if (!ttChung || !nd) {
    throw new Error('Không nhận diện được hóa đơn điện tử (thiếu TTChung/NDHDon)');
  }

  const kyHieu = textOf(ttChung, 'KHHDon');
  const so = textOf(ttChung, 'SHDon');
  if (!kyHieu && !so) throw new Error('Thiếu ký hiệu / số hóa đơn trong XML');

  const ngayLapRaw = textOf(ttChung, 'NLap');
  const ngayLap = ngayLapRaw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ngayLap)) {
    throw new Error(`Ngày lập không hợp lệ: ${ngayLapRaw || '(trống)'}`);
  }

  const nBan = nd.getElementsByTagName('NBan')[0];
  const nMua = nd.getElementsByTagName('NMua')[0];
  const tToan = nd.getElementsByTagName('TToan')[0];

  const ds = nd.getElementsByTagName('DSHHDVu')[0] || nd;
  const linesRaw = asElements(ds, 'HHDVu');
  const chi_tiet: ParsedHoaDonXmlLine[] = [];

  for (const row of linesRaw) {
    // TChat: 1 hàng hóa/DV; bỏ dòng ghi chú / khuyến mại không có SL-ĐG nếu cần
    const tChat = textOf(row, 'TChat') || '1';
    const ten = textOf(row, 'THHDVu');
    const soLuong = numOf(row, 'SLuong');
    const donGia = numOf(row, 'DGia');
    let thanhTien = numOf(row, 'ThTien');
    if (!thanhTien && soLuong && donGia) thanhTien = soLuong * donGia;

    if (tChat !== '1' && tChat !== '') continue;
    if (!ten && !thanhTien) continue;

    chi_tiet.push({
      stt: Number(textOf(row, 'STT')) || chi_tiet.length + 1,
      ten,
      don_vi: textOf(row, 'DVTinh'),
      so_luong: soLuong,
      don_gia: donGia,
      thanh_tien: thanhTien,
      thue_suat: parseThueSuat(textOf(row, 'TSuat')),
    });
  }

  if (chi_tiet.length === 0) {
    throw new Error('Hóa đơn không có dòng hàng hóa/dịch vụ');
  }

  // Số hóa đơn trên form = SHDon (không ghép ký hiệu)
  const soHoaDon = so || kyHieu;

  return {
    so_hoa_don: soHoaDon,
    ky_hieu: kyHieu,
    so,
    ngay_lap: ngayLap,
    nha_cung_cap_ten: textOf(nBan, 'Ten'),
    nha_cung_cap_mst: textOf(nBan, 'MST'),
    nha_cung_cap_dia_chi: textOf(nBan, 'DChi'),
    nha_cung_cap_dien_thoai: textOf(nBan, 'SDThoai'),
    nguoi_mua_ten: textOf(nMua, 'Ten'),
    nguoi_mua_mst: textOf(nMua, 'MST'),
    tong_truoc_thue: numOf(tToan, 'TgTCThue'),
    tong_thue: numOf(tToan, 'TgTThue'),
    tong_thanh_toan: numOf(tToan, 'TgTTTBSo'),
    chi_tiet,
  };
}
