/** Shared list-table presentation matching Bảng chi tiết / Phiếu nhập hàng. */

export const LIST_PAGE_SIZE_MIN = 8;
export const LIST_PAGE_SIZE_MAX = 80;
export const LIST_ROW_HEIGHT_FALLBACK = 53;

export const LIST_PAGE_SHELL =
  'flex flex-col gap-3 min-h-0 h-[calc(100dvh-5.5rem)] lg:h-[calc(100dvh-7rem)] overflow-hidden';

export const LIST_PAGE_SHELL_NESTED =
  'flex flex-col gap-3 min-h-0 h-full overflow-hidden';

export const LIST_TABLE_CLASS =
  'w-full table-fixed list-table-mua bang-chi-tiet-table [&_.table-header]:px-1 [&_.table-header]:py-1.5 [&_.table-header]:normal-case [&_.table-header]:tracking-normal [&_.table-cell]:px-1 [&_.table-cell]:py-1.5 [&_tr[data-list-row]_td]:overflow-hidden';

export const LIST_WRAP_CELL = 'table-cell !whitespace-normal break-words align-top';

export const LIST_DOC_NO_CELL =
  'table-cell !whitespace-normal break-words align-top font-medium leading-snug text-[12px] sm:text-[13px]';

/** Số chứng từ trên một dòng. */
export const LIST_DOC_NO_CELL_LINE =
  'table-cell whitespace-nowrap align-top font-medium leading-snug text-[12px] sm:text-[13px]';

export const LIST_DATE_CELL = 'table-cell whitespace-nowrap align-top text-gray-500';

/** Cột ngày: đủ `dd/mm/yyyy` và tiêu đề một dòng, kể cả icon sắp xếp. */
export const LIST_COL_DATE = 'w-[5.75rem]';

/** Cột tên không đặt width: bảng table-fixed giao phần rộng còn lại cho cột này. */
export const LIST_COL_NAME = '';

/** Số HĐ bán dài nhất: `2208-2510/HĐKT/2024/HĐ-PG` = 195px + đệm 8px. */
export const LIST_COL_DOC_HD = 'w-[12.75rem]';

export const LIST_MONEY_CELL =
  'table-cell whitespace-nowrap align-top text-right tabular-nums';

export const LIST_BODY_CLASS =
  'divide-y divide-gray-200 [&>tr[data-list-row]]:min-h-[53px] [&>tr[data-list-row]]:h-[53px]';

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
