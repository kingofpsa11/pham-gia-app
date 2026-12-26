import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { query, queryOne } from '../db.js';
import {
  calcTongTruocVAT,
  calcTongVAT,
  calcTongThanhToan,
} from './baoGiaCalc.js';
import { loadTemplateBuffer } from './loadTemplate.js';
import { soBangChu } from './soBangChu.js';
import {
  buildHopDongChiTietTableXml,
  buildHopDongPidiChiTietTableXml,
  injectChiTietTable,
} from './hopDongTableXml.js';

/** Ép Times New Roman cho toàn bộ mẫu Word (document + styles). */
function forceTimesNewRoman(zip) {
  const tnrAttrs =
    'w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"';
  for (const name of ['word/document.xml', 'word/styles.xml', 'word/header1.xml', 'word/header2.xml', 'word/footer1.xml', 'word/footer2.xml']) {
    const f = zip.file(name);
    if (!f) continue;
    let xml = f.asText();
    xml = xml.replace(
      /w:ascii="[^"]*"/g,
      'w:ascii="Times New Roman"',
    );
    xml = xml.replace(
      /w:hAnsi="[^"]*"/g,
      'w:hAnsi="Times New Roman"',
    );
    xml = xml.replace(
      /w:cs="[^"]*"/g,
      'w:cs="Times New Roman"',
    );
    xml = xml.replace(
      /w:eastAsia="[^"]*"/g,
      'w:eastAsia="Times New Roman"',
    );
    // docDefaults đôi khi thiếu eastAsia — đảm bảo rFonts đủ thuộc tính khi có ascii
    xml = xml.replace(
      /<w:rFonts([^>]*?)\/>/g,
      (full, attrs) => {
        if (/w:ascii=/.test(attrs) && /w:hAnsi=/.test(attrs)) return full;
        return `<w:rFonts ${tnrAttrs}/>`;
      },
    );
    zip.file(name, xml);
  }
}

const MAU_HOP_DONG_KEY = 'mau_hop_dong';
const MAU_HOP_DONG_PIDI_KEY = 'mau_hop_dong_pidi';

function isPidiCustomer(tenCongTy) {
  const s = String(tenCongTy || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return s.includes('pidi');
}

async function loadHopDongTemplateForCustomer(tenCongTy) {
  if (isPidiCustomer(tenCongTy)) {
    try {
      return await loadTemplateBuffer(MAU_HOP_DONG_PIDI_KEY, {
        fallbackFile: 'mau_hop_dong_pidi.docx',
      });
    } catch (err) {
      console.warn('Mẫu PIDI chưa có, dùng mẫu mặc định:', err.message);
    }
  }
  return loadTemplateBuffer(MAU_HOP_DONG_KEY, { fallbackFile: 'mau_hop_dong.docx' });
}

function fmtDate(d) {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
}

/** "09 tháng 06 năm 2026" — dùng sau chữ "ngày" trong mẫu HĐ */
function fmtDateHopDongLong(d) {
  if (!d) return '';
  const s = String(d).trim();
  let ngay;
  let thang;
  let nam;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    nam = iso[1];
    thang = iso[2];
    ngay = iso[3];
  } else {
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return s;
    ngay = String(dt.getDate()).padStart(2, '0');
    thang = String(dt.getMonth() + 1).padStart(2, '0');
    nam = String(dt.getFullYear());
  }
  return `${ngay} tháng ${thang} năm ${nam}`;
}

function fmtNum(n) {
  return new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0));
}

function parseDateParts(d) {
  const dt = d ? new Date(d) : new Date();
  if (Number.isNaN(dt.getTime())) return { ngay: '', thang: '', nam: '' };
  return {
    ngay: String(dt.getDate()),
    thang: String(dt.getMonth() + 1),
    nam: String(dt.getFullYear()),
  };
}

export async function generateHopDongDocx(hopDongId) {
  const hd = await queryOne(
    `SELECT hd.*, kh.ten_cong_ty, kh.ma_so_thue, kh.dia_chi, kh.dien_thoai, kh.email,
            kh.nguoi_dai_dien, kh.chuc_vu, kh.tai_khoan_ngan_hang
     FROM hop_dong hd
     LEFT JOIN khach_hang kh ON hd.khach_hang_id = kh.id
     WHERE hd.id = ?`,
    [hopDongId],
  );
  if (!hd) throw new Error(`Không tìm thấy hợp đồng id=${hopDongId}`);

  const templateBuffer = await loadHopDongTemplateForCustomer(hd.ten_cong_ty);

  const items = await query(
    'SELECT * FROM hop_dong_chi_tiet WHERE hop_dong_id = ? ORDER BY id',
    [hopDongId],
  );

  const calcItems = items.map((r) => ({
    so_luong: r.so_luong,
    gia_ban_thuc_te: Number(r.gia_hop_dong) || 0,
    thue_suat: r.thue_suat,
  }));

  const tongTruocVAT = calcTongTruocVAT(calcItems);
  const tongVAT = calcTongVAT(calcItems);
  const vat10 = items
    .filter((i) => Number(i.thue_suat) === 10)
    .reduce((s, i) => s + Number(i.so_luong) * (Number(i.gia_hop_dong) || 0) * 0.1, 0);
  const vat8 = items
    .filter((i) => Number(i.thue_suat) === 8)
    .reduce((s, i) => s + Number(i.so_luong) * (Number(i.gia_hop_dong) || 0) * 0.08, 0);
  const tongThanhToan = calcTongThanhToan(tongTruocVAT, tongVAT, 0);
  const dateParts = parseDateParts(hd.ngay_hop_dong);

  const chiTiet = items.map((item, idx) => {
    const sl = Number(item.so_luong) || 0;
    const gia = Number(item.gia_hop_dong) || 0;
    return {
      stt: String(idx + 1),
      ten_san_pham: item.ten_san_pham || '',
      don_vi: item.don_vi || '',
      so_luong: fmtNum(sl),
      don_gia: fmtNum(gia),
      gia_hop_dong: fmtNum(gia),
      thanh_tien: fmtNum(sl * gia),
      thue_suat: item.thue_suat != null ? String(item.thue_suat) : '',
    };
  });

  const tongBangChu = soBangChu(tongThanhToan);
  const tyLeTamUng = hd.ty_le_tam_ung != null ? Number(hd.ty_le_tam_ung) : 30;
  const tyLeSafe = Number.isFinite(tyLeTamUng) ? tyLeTamUng : 30;
  let giaTriTamUng = Number(hd.gia_tri_tam_ung) || 0;
  if (!giaTriTamUng && tongThanhToan > 0 && tyLeSafe > 0) {
    giaTriTamUng = Math.round((tongThanhToan * tyLeSafe) / 100);
  }
  const giaTriConLai = Math.max(0, tongThanhToan - giaTriTamUng);
  const tamUngBangChu = soBangChu(giaTriTamUng);
  const usePidi = isPidiCustomer(hd.ten_cong_ty);
  const tableXml = usePidi
    ? buildHopDongPidiChiTietTableXml(items)
    : buildHopDongChiTietTableXml(items);

  const data = {
    // Mẫu Word Phạm Gia (UPPERCASE)
    SO_HD: hd.so_hop_dong || '',
    NGAY_KY: fmtDateHopDongLong(hd.ngay_hop_dong),
    TEN_DU_AN: hd.ten_du_an || '',
    TEN_CONG_TY: hd.ten_cong_ty || '',
    DIA_CHI: hd.dia_chi || '',
    DIEN_THOAI: hd.dien_thoai || '',
    MST: hd.ma_so_thue || '',
    STK: hd.tai_khoan_ngan_hang || '',
    NGUOI_DAI_DIEN: hd.nguoi_dai_dien || '',
    CHUC_VU: hd.chuc_vu || '',
    DIA_DIEM_GIAO_HANG: hd.dia_diem_giao_hang || '',
    TIEN_DO_SAN_XUAT: hd.tien_do_san_xuat || '',
    TONG_BANG_CHU: tongBangChu,
    TONG_THANH_TOAN: fmtNum(tongThanhToan),
    GIA_TRI_TAM_UNG: fmtNum(giaTriTamUng),
    GIA_TRI_TAM_UNG_BANG_CHU: tamUngBangChu,
    TY_LE_TAM_UNG: String(tyLeSafe),
    GIA_TRI_CON_LAI: fmtNum(giaTriConLai),
    // Lowercase (mẫu generic)
    so_hop_dong: hd.so_hop_dong || '',
    ngay_hop_dong: fmtDateHopDongLong(hd.ngay_hop_dong),
    ngay: dateParts.ngay,
    thang: dateParts.thang,
    nam: dateParts.nam,
    ten_du_an: hd.ten_du_an || '',
    mo_ta_noi_dung: hd.mo_ta_noi_dung || '',
    ten_cong_ty: hd.ten_cong_ty || '',
    ma_so_thue: hd.ma_so_thue || '',
    dia_chi: hd.dia_chi || '',
    dien_thoai: hd.dien_thoai || '',
    email: hd.email || '',
    nguoi_dai_dien: hd.nguoi_dai_dien || '',
    chuc_vu: hd.chuc_vu || '',
    tai_khoan_ngan_hang: hd.tai_khoan_ngan_hang || '',
    dia_diem_giao_hang: hd.dia_diem_giao_hang || '',
    tien_do_san_xuat: hd.tien_do_san_xuat || '',
    tong_truoc_vat: fmtNum(tongTruocVAT),
    vat_10: fmtNum(vat10),
    vat_8: fmtNum(vat8),
    phi_van_chuyen: fmtNum(0),
    tong_thanh_toan: fmtNum(tongThanhToan),
    tong_bang_chu: tongBangChu,
    gia_tri_tam_ung: fmtNum(giaTriTamUng),
    gia_tri_tam_ung_bang_chu: tamUngBangChu,
    ty_le_tam_ung: String(tyLeSafe),
    gia_tri_con_lai: fmtNum(giaTriConLai),
    chi_tiet: chiTiet,
  };

  const zip = new PizZip(templateBuffer);
  if (usePidi) forceTimesNewRoman(zip);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Mẫu Word thiếu word/document.xml');
  const patchedXml = injectChiTietTable(docFile.asText(), tableXml);
  zip.file('word/document.xml', patchedXml);

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' },
  });

  try {
    doc.render(data);
  } catch (err) {
    const props = err.properties?.errors?.map((e) => e.properties?.explanation || e.message).join('; ');
    throw new Error(props || err.message || 'Lỗi điền dữ liệu vào mẫu Word');
  }

  const buffer = doc.getZip().generate({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });

  // Giữ tiếng Việt (HĐMB...); chỉ bỏ ký tự cấm trên Windows/file system
  const safeSo = String(hd.so_hop_dong || `HD${hopDongId}`)
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '') || `HD${hopDongId}`;
  const fileName = `${safeSo}.docx`;
  return { buffer, fileName };
}
