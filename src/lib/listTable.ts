/** Shared list-table presentation matching Bảng chi tiết / Phiếu nhập hàng. */

export const LIST_PAGE_SIZE_MIN = 8;
export const LIST_PAGE_SIZE_MAX = 80;
export const LIST_ROW_HEIGHT_FALLBACK = 53;

export const LIST_PAGE_SHELL =
  'flex flex-col gap-3 min-h-0 min-w-0 w-full max-w-full h-[calc(100dvh-5.5rem)] lg:h-[calc(100dvh-7rem)] overflow-x-hidden overflow-y-hidden';

export const LIST_PAGE_SHELL_NESTED =
  'flex flex-col gap-3 min-h-0 h-full overflow-hidden';

export const LIST_TABLE_CLASS =
  'w-full max-w-full table-fixed list-table-mua bang-chi-tiet-table [&_.table-header]:px-1 [&_.table-header]:py-1.5 [&_.table-header]:normal-case [&_.table-header]:tracking-normal [&_.table-cell]:px-1 [&_.table-cell]:py-1.5 [&_tr[data-list-row]_td]:overflow-hidden';

/** Vỏ bảng danh sách thường: không cuộn ngang, bảng vừa vùng chứa. */
export const LIST_TABLE_CARD =
  'card overflow-x-hidden overflow-y-hidden flex-1 min-h-0 min-w-0 w-full max-w-full flex flex-col';

export const LIST_TABLE_WRAP =
  'flex-1 min-h-0 min-w-0 w-full max-w-full overflow-x-hidden overflow-y-hidden';

export const LIST_WRAP_CELL = 'table-cell !whitespace-normal break-words align-top';

export const LIST_DOC_NO_CELL =
  'table-cell !whitespace-normal break-words [overflow-wrap:anywhere] !overflow-visible align-top font-medium leading-snug text-[12px] sm:text-[13px]';

/** Số chứng từ: một dòng nếu vừa cột, xuống dòng khi dài hơn min 200px. */
export const LIST_DOC_NO_CELL_LINE =
  'table-cell !whitespace-normal break-words [overflow-wrap:anywhere] !overflow-visible align-top font-medium leading-snug text-[12px] sm:text-[13px]';

export const LIST_DATE_CELL = 'table-cell whitespace-nowrap align-top text-gray-500';

/**
 * Min cột dùng chung, layout 32 inch: 2560×1440, scale 100%, sidebar 256px.
 * Bảng toàn trang 2254px, Danh mục 2220px.
 */
export const LIST_MIN = {
  date: 89,
  customer: 571,
  supplier: 510,
  project: 293,
  status: 116,
  money: 134,
  note: 181,
  /** Hợp đồng mua: ghi chú được xuống dòng, co 46px để tổng min vừa 2254px. */
  noteHdm: 135,
  action: 86,
  doc: 200,
  delivery: 146,
  cnOpen: 130,
  cnClose: 134,
  cnMove: 134,
} as const;

/** Min một dòng của cột riêng, từ recount màn 32 inch. */
export const LIST_UNIQUE = {
  baoGiaStt: 50,
  baoGiaPb: 84,
  baoGiaMau: 68,
  pghNoiDung: 61,
  khPhone: 108,
  khEmail: 231,
  khMst: 96,
  nccExpand: 26,
  nccPhone: 67,
  nccAddress: 48,
  nccHdCount: 73,
  tkExpand: 22,
  tkName: 111,
  tkType: 92,
  tkBank: 117,
  tkScope: 89,
  vtCode: 60,
  vtName: 936,
  vtUnit: 60,
  vtStock: 74,
  tkhoExpand: 22,
  tkhoStt: 32,
  tkhoCode: 64,
  tkhoName: 936,
  tkhoUnit: 60,
  tkhoOpen: 74,
  tkhoIn: 65,
  tkhoOut: 54,
  tkhoMove: 131,
  tkhoClose: 77,
} as const;

function sumPx(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Cột ngày: đủ `dd/mm/yyyy` và tiêu đề một dòng, kể cả icon sắp xếp. */
export const LIST_COL_DATE = 'w-[89px]';

/**
 * Cột tên dài: không khóa width px. Bảng `table-fixed` + `w-full` giao phần dư
 * cho các cột này; min được giữ bằng `min-width` của bảng.
 */
export const LIST_COL_NAME = 'list-col-grow';

export const LIST_COL_DOC = 'w-[200px]';
export const LIST_COL_PROJECT = 'w-[293px]';
export const LIST_COL_STATUS = 'w-[116px]';
export const LIST_COL_MONEY = 'w-[134px]';
export const LIST_COL_NOTE = 'w-[181px]';
export const LIST_COL_NOTE_HDM = 'w-[135px]';
export const LIST_COL_ACTION = 'w-[86px]';
export const LIST_COL_DELIVERY = 'w-[146px]';
export const LIST_COL_CN_OPEN = 'w-[130px]';
export const LIST_COL_CN_CLOSE = 'w-[134px]';
export const LIST_COL_CN_MOVE = 'w-[134px]';

export const LIST_COL_BG_STT = 'w-[50px]';
export const LIST_COL_BG_PB = 'w-[84px]';
export const LIST_COL_BG_MAU = 'w-[68px]';
export const LIST_COL_PGH_NOI_DUNG = 'w-[61px]';
export const LIST_COL_KH_PHONE = 'w-[108px]';
export const LIST_COL_KH_EMAIL = 'w-[231px]';
export const LIST_COL_KH_MST = 'w-[96px]';
export const LIST_COL_NCC_EXPAND = 'w-[26px]';
export const LIST_COL_NCC_PHONE = 'w-[67px]';
export const LIST_COL_NCC_ADDRESS = 'w-[48px]';
export const LIST_COL_NCC_HD_COUNT = 'w-[73px]';
export const LIST_COL_TK_EXPAND = 'w-[22px]';
export const LIST_COL_TK_TYPE = 'w-[92px]';
export const LIST_COL_TK_BANK = 'w-[117px]';
export const LIST_COL_TK_SCOPE = 'w-[89px]';
export const LIST_COL_VT_CODE = 'w-[60px]';
export const LIST_COL_VT_UNIT = 'w-[60px]';
export const LIST_COL_VT_STOCK = 'w-[74px]';
export const LIST_COL_TKHO_EXPAND = 'w-[22px]';
export const LIST_COL_TKHO_STT = 'w-[32px]';
export const LIST_COL_TKHO_CODE = 'w-[64px]';
export const LIST_COL_TKHO_UNIT = 'w-[60px]';
export const LIST_COL_TKHO_OPEN = 'w-[74px]';
export const LIST_COL_TKHO_IN = 'w-[65px]';
export const LIST_COL_TKHO_OUT = 'w-[54px]';
export const LIST_COL_TKHO_MOVE = 'w-[131px]';
export const LIST_COL_TKHO_CLOSE = 'w-[77px]';

/** Giữ alias cũ; mọi số chứng từ danh sách thường dùng min dùng chung 200px. */
export const LIST_COL_DOC_BG = LIST_COL_DOC;
export const LIST_COL_DOC_HD = LIST_COL_DOC;
export const LIST_COL_DOC_PGH = LIST_COL_DOC;
export const LIST_COL_DOC_HDM = LIST_COL_DOC;
export const LIST_COL_DOC_PNH = LIST_COL_DOC;
export const LIST_COL_DOC_HDN = LIST_COL_DOC;
export const LIST_COL_DOC_HDN_MULTI = LIST_COL_DOC;
export const LIST_COL_DOC_PNH_MULTI = LIST_COL_DOC;
export const LIST_COL_DOC_HDM_MULTI = LIST_COL_DOC;
export const LIST_COL_NAME_WIDE = LIST_COL_NAME;

export const LIST_TABLE_MIN = {
  baoGia: sumPx([
    LIST_UNIQUE.baoGiaStt,
    LIST_MIN.doc,
    LIST_MIN.date,
    LIST_MIN.customer,
    LIST_MIN.project,
    LIST_UNIQUE.baoGiaPb,
    LIST_UNIQUE.baoGiaMau,
    LIST_MIN.money,
    LIST_MIN.status,
    LIST_MIN.action,
  ]),
  hopDongBan: sumPx([
    LIST_MIN.doc,
    LIST_MIN.date,
    LIST_MIN.customer,
    LIST_MIN.project,
    LIST_MIN.status,
    LIST_MIN.delivery,
    LIST_MIN.money,
    LIST_MIN.money,
    LIST_MIN.action,
  ]),
  hopDongMua: sumPx([
    LIST_MIN.doc,
    LIST_MIN.project,
    LIST_MIN.date,
    LIST_MIN.supplier,
    LIST_MIN.status,
    LIST_MIN.doc,
    LIST_MIN.doc,
    LIST_MIN.money,
    LIST_MIN.noteHdm,
    LIST_MIN.action,
  ]),
  phieuGiaoHang: sumPx([
    LIST_MIN.doc,
    LIST_MIN.date,
    LIST_MIN.customer,
    LIST_MIN.doc,
    LIST_MIN.project,
    LIST_MIN.money,
    LIST_UNIQUE.pghNoiDung,
    LIST_MIN.action,
  ]),
  phieuNhapHang: sumPx([
    LIST_MIN.doc,
    LIST_MIN.date,
    LIST_MIN.supplier,
    LIST_MIN.doc,
    LIST_MIN.doc,
    LIST_MIN.action,
  ]),
  hoaDonNhap: sumPx([
    LIST_MIN.doc,
    LIST_MIN.date,
    LIST_MIN.supplier,
    LIST_MIN.doc,
    LIST_MIN.project,
    LIST_MIN.money,
    LIST_MIN.note,
    LIST_MIN.action,
  ]),
  khachHang: sumPx([
    LIST_MIN.customer,
    LIST_UNIQUE.khPhone,
    LIST_UNIQUE.khEmail,
    LIST_UNIQUE.khMst,
    LIST_MIN.action,
  ]),
  nhaCungCap: sumPx([
    LIST_UNIQUE.nccExpand,
    LIST_MIN.supplier,
    LIST_UNIQUE.nccPhone,
    LIST_UNIQUE.nccAddress,
    LIST_UNIQUE.nccHdCount,
    LIST_MIN.money,
    LIST_MIN.money,
    LIST_MIN.action,
  ]),
  taiKhoan: sumPx([
    LIST_UNIQUE.tkExpand,
    LIST_UNIQUE.tkName,
    LIST_UNIQUE.tkType,
    LIST_UNIQUE.tkBank,
    LIST_UNIQUE.tkScope,
    LIST_MIN.money,
    LIST_MIN.money,
    LIST_MIN.action,
  ]),
  congNo: sumPx([
    LIST_MIN.customer,
    LIST_MIN.cnOpen,
    LIST_MIN.cnMove,
    LIST_MIN.cnMove,
    LIST_MIN.cnClose,
  ]),
  vatTu: sumPx([
    LIST_UNIQUE.vtCode,
    LIST_UNIQUE.vtName,
    LIST_UNIQUE.vtUnit,
    LIST_UNIQUE.vtStock,
    LIST_MIN.action,
  ]),
  tonKho: sumPx([
    LIST_UNIQUE.tkhoExpand,
    LIST_UNIQUE.tkhoStt,
    LIST_UNIQUE.tkhoCode,
    LIST_UNIQUE.tkhoName,
    LIST_UNIQUE.tkhoUnit,
    LIST_UNIQUE.tkhoOpen,
    LIST_UNIQUE.tkhoIn,
    LIST_UNIQUE.tkhoOut,
    LIST_UNIQUE.tkhoMove,
    LIST_UNIQUE.tkhoClose,
  ]),
} as const;

export function listTableMinStyle(_minPx: number): { width: string; maxWidth: string; minWidth: number } {
  return { width: '100%', maxWidth: '100%', minWidth: 0 };
}

export const LIST_MONEY_CELL =
  'table-cell whitespace-nowrap align-top text-right tabular-nums';

export const LIST_BODY_CLASS =
  'divide-y divide-gray-200 [&>tr[data-list-row]]:min-h-[53px]';

/** Hàng được cao hơn 53px khi ghi chú hoặc số chứng từ xuống dòng. */
export const LIST_BODY_CLASS_WRAP =
  'divide-y divide-gray-200 [&>tr[data-list-row]]:min-h-[53px]';

export const LIST_ACTION_BTN =
  'p-0.5 rounded text-gray-400 hover:bg-gray-50 transition-colors';

export function estimateListPageSize(): number {
  if (typeof window === 'undefined') return 20;
  const usable = window.innerHeight - 280;
  return Math.max(
    LIST_PAGE_SIZE_MIN,
    Math.min(
      LIST_PAGE_SIZE_MAX,
      Math.floor(usable / LIST_ROW_HEIGHT_FALLBACK) || LIST_PAGE_SIZE_MIN,
    ),
  );
}
