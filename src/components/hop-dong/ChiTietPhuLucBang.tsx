import { Fragment, type ReactNode } from 'react';
import { Search, Trash2 } from 'lucide-react';
import {
  applyVanChuyenToChiTiet,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
} from '../../lib/utils';
import type { ChiTietHopDongXem } from '../../lib/hopDongPhuLucChiTiet';
import type { HopDongChiTiet, PhuLucHopDongChiTiet, VatTu } from '../../types';
import NumInput from '../ui/NumInput';
import HopDongVatTuFilterField from '../hop-dong/HopDongVatTuFilterField';

const inputCls =
  'w-full px-1 py-0.5 text-[13px] border border-transparent rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-transparent hover:bg-white hover:border-gray-300 transition-all';

const LOAI_LABEL: Record<string, string> = {
  tang: 'Tăng',
  giam: 'Giảm',
  moi: 'Hàng mới',
};

const LOAI_CLASS: Record<string, string> = {
  giam: 'text-red-600',
  moi: 'text-blue-700',
  tang: 'text-green-700',
};

/** Cùng độ rộng cột như `HopDongForm` (chế độ sửa). */
function colGroup(withDelete: boolean) {
  return (
    <colgroup>
      <col className="w-[3.25rem]" />
      <col className="w-[6.5rem]" />
      <col className="w-[14%]" />
      <col className="w-[12%]" />
      <col className="w-[2.4rem]" />
      <col className="w-[2.6rem]" />
      <col className="w-[5.2rem]" />
      <col className="w-[3.25rem]" />
      <col className="w-[5.2rem]" />
      <col className="w-[4.2rem]" />
      <col className="w-[5.85rem]" />
      <col className="w-[3.15rem]" />
      <col className="w-[5.2rem]" />
      <col className="w-[5.85rem]" />
      <col className="w-[3.1rem]" />
      {withDelete ? <col className="w-[2.4rem]" /> : null}
    </colgroup>
  );
}

function tableHead(withDelete: boolean) {
  return (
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
        <th className="text-right text-orange-600">VC</th>
        <th className="text-right text-blue-700">GB gồm VC</th>
        <th className="text-right text-gray-600">CL%</th>
        <th className="text-right text-blue-700">Giá HĐ</th>
        <th className="text-right text-gray-600">Thành tiền</th>
        <th className="text-right text-gray-600">VAT</th>
        {withDelete ? <th className="text-center text-gray-600">Xóa</th> : null}
      </tr>
    </thead>
  );
}

function sttBadge(index: number) {
  return (
    <span className="inline-flex items-center justify-center min-w-[1.15rem] h-5 px-1 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[10px] font-bold tabular-nums">
      {index}
    </span>
  );
}

/** Ô Tên SP (CSDL) — viền xanh, tự cao theo nội dung (không cắt). */
function cellTenSpCsdl(text: string) {
  const label = text?.trim() || '—';
  const bordered = Boolean(text?.trim());
  return (
    <div className="relative w-full">
      <Search className="absolute left-2 top-2 z-[1] w-3 h-3 text-gray-400 pointer-events-none" />
      <div
        className={`input-field text-[13px] pl-7 pr-2 py-1 w-full whitespace-pre-wrap break-words leading-snug h-auto overflow-visible ${
          bordered ? 'border-green-400 ring-1 ring-green-400/25 bg-white' : 'border-gray-200 bg-white'
        }`}
      >
        {label}
      </div>
    </div>
  );
}

function borderedReadonlyBox(children: ReactNode, className = '') {
  return (
    <div
      className={`w-full px-1 py-1 text-[13px] border border-gray-200 rounded bg-white break-words whitespace-pre-wrap leading-snug ${className}`}
    >
      {children}
    </div>
  );
}

type RowCalc = {
  ct: ChiTietHopDongXem;
  sl: number;
  giaHD: number;
  giaVon: number;
  giaChua: number;
  vcPhanBo: number;
  giaBanCoVc: number;
  thanhTien: number;
  laiPct: number;
};

function buildRowCalcs(
  rows: ChiTietHopDongXem[],
  cheDoVC: number,
  phiVC: number,
  vcLines?: HopDongChiTiet[],
  sourceLines?: PhuLucHopDongChiTiet[],
): RowCalc[] {
  const basis = vcLines && vcLines.length > 0 ? vcLines : rows;
  const withVC = applyVanChuyenToChiTiet(
    basis.map((ct) => ({
      ...ct,
      gia_ban_chua_van_chuyen:
        Number((ct as ChiTietHopDongXem).gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0,
    })),
    cheDoVC,
    phiVC,
  );
  const vcByHopDongLine = new Map<number, { vc: number; giaGom: number }>();
  if (vcLines && vcLines.length > 0) {
    for (const ct of withVC) {
      const id = Number(ct.id);
      if (!id) continue;
      vcByHopDongLine.set(id, {
        vc: Number(ct.chi_phi_van_chuyen_phan_bo) || 0,
        giaGom: Number(ct.gia_ban_thuc_te) || 0,
      });
    }
  }

  return rows.map((row, idx) => {
    const src = sourceLines?.find((line) => lineKey(line) === (row.dong_key || (row.id != null ? `id-${row.id}` : '')))
      || sourceLines?.[idx];
    const hopDongLineId = Number(src?.hop_dong_chi_tiet_id || row.hop_dong_chi_tiet_id) || 0;
    const allocated = hopDongLineId ? vcByHopDongLine.get(hopDongLineId) : undefined;
    const fallback = !vcLines || vcLines.length === 0 ? withVC[idx] : undefined;
    const sl = Number(row.so_luong || 0);
    const giaHD = Number(row.gia_hop_dong || 0);
    const giaVon = Number(row.don_gia_von || 0);
    const giaChua = Number(row.gia_ban_chua_van_chuyen) || Number(row.gia_ban_thuc_te) || 0;
    const vcPhanBo = allocated
      ? allocated.vc
      : fallback
        ? Number(fallback.chi_phi_van_chuyen_phan_bo) || 0
        : 0;
    const giaBanCoVc = allocated
      ? allocated.giaGom || giaChua + vcPhanBo
      : fallback
        ? Number(fallback.gia_ban_thuc_te) || giaChua
        : giaChua + vcPhanBo;
    const ct = {
      ...row,
      chi_phi_van_chuyen_phan_bo: vcPhanBo,
      gia_ban_thuc_te: giaBanCoVc,
    };
    const giaBanThuan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
    const laiDonGia = giaBanThuan - giaVon;
    const laiPct = giaVon > 0 ? Math.round((laiDonGia / giaVon) * 100 * 10) / 10 : 0;
    return {
      ct,
      sl,
      giaHD,
      giaVon,
      giaChua,
      vcPhanBo,
      giaBanCoVc,
      thanhTien: sl * giaHD,
      laiPct,
    };
  });
}

/** Bảng chi tiết phụ lục — bố cục form chi tiết HĐ bán (ảnh tham chiếu). */
function lineKey(line: PhuLucHopDongChiTiet | undefined, fallback = ''): string {
  if (!line) return fallback;
  return line.clientKey || (line.id != null ? `id-${line.id}` : fallback);
}

export default function ChiTietPhuLucBang({
  mode,
  rows,
  cheDoVC,
  phiVC,
  emptyText,
  onPatchLine,
  onDeleteLine,
  onPickVatTu,
  canDeleteLine,
  sourceLines,
  vatTuList,
  vcLines,
  plainTextNames = false,
  groups,
}: {
  mode: 'view' | 'edit';
  rows: ChiTietHopDongXem[];
  cheDoVC: number;
  phiVC: number;
  emptyText: string;
  onPatchLine?: (key: string, patch: Partial<PhuLucHopDongChiTiet>) => void;
  onDeleteLine?: (key: string) => void;
  onPickVatTu?: (key: string, picked?: VatTu | null) => void;
  canDeleteLine?: (key: string) => boolean;
  sourceLines?: PhuLucHopDongChiTiet[];
  vatTuList?: VatTu[];
  vcLines?: HopDongChiTiet[];
  plainTextNames?: boolean;
  groups?: {
    key: string;
    title: string;
    rows: ChiTietHopDongXem[];
    actions?: ReactNode;
  }[];
}) {
  const withDelete = Boolean(onDeleteLine);
  const sections = groups && groups.length > 0
    ? groups
    : [{ key: 'all', title: '', rows, actions: undefined }];
  if (!groups && rows.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }
  if (groups && groups.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }

  const colCount = withDelete ? 16 : 15;
  const plainNames = mode === 'view' && plainTextNames;

  function renderRows(sectionRows: ChiTietHopDongXem[]) {
    const calcs = buildRowCalcs(sectionRows, cheDoVC, phiVC, vcLines, sourceLines);
    return calcs.map((row, idx) => {
            const { ct, sl, giaHD, giaVon, giaChua, vcPhanBo, giaBanCoVc, thanhTien, laiPct } = row;
            const src = sourceLines?.find((r) => lineKey(r) === (ct.dong_key || (ct.id != null ? `id-${ct.id}` : '')));
            const key = ct.dong_key || lineKey(src, `row-${idx}`) || `row-${idx}`;
            const isNew = Boolean(src && src.loai === 'moi' && !src.id);
            const loai = src?.loai;
            const qtyChange = Number(src?.so_luong_thay_doi) || sl;
            const loaiNote =
              mode === 'edit' && loai && qtyChange !== 0
                ? `${LOAI_LABEL[loai] || loai} ${qtyChange > 0 ? '+' : ''}${formatNumber(qtyChange)}`
                : null;
            const ghiChuView =
              mode !== 'edit' && ct.ghi_chu_dong ? (
                <div className="text-[12px] font-semibold text-primary-700 mt-0.5 leading-snug">{ct.ghi_chu_dong}</div>
              ) : loaiNote ? (
                <div className={`text-[12px] font-semibold mt-0.5 leading-snug ${LOAI_CLASS[loai || ''] || 'text-gray-600'}`}>
                  {loaiNote}
                </div>
              ) : null;

            const tenCsdl = ct.ten_theo_vat_tu || '';

            return (
              <tr key={key} className="border-b border-gray-100 hover:bg-blue-50/30 transition-colors">
                <td className="text-center align-middle px-0.5 py-1">
                  <div className="flex justify-center">{sttBadge(idx + 1)}</div>
                </td>
                <td className="align-middle font-medium text-slate-600 whitespace-nowrap text-[13px] py-1 overflow-visible">
                  <span className="inline-block max-w-full">{ct.ma_vat_tu || src?.ma_vat_tu || '—'}</span>
                </td>
                <td className="chi-tiet-name align-top py-1 overflow-visible">
                  {mode === 'edit' && isNew && onPickVatTu ? (
                    <HopDongVatTuFilterField
                      value={src?.vat_tu_id ? String(src.vat_tu_id) : ''}
                      onChange={(_id, picked) => onPickVatTu(key, picked)}
                      options={vatTuList || []}
                      allowFreeText
                      textValue={src?.ten_theo_vat_tu || src?.ten_san_pham || ''}
                      onTextChange={(text) => onPatchLine?.(key, { ten_theo_vat_tu: text, ten_san_pham: src?.ten_san_pham || text })}
                      getPickText={(vt) => vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || ''}
                      hideTonKho
                      placeholder="Tìm tên hoặc mã sản phẩm..."
                      className="w-full"
                    />
                  ) : plainNames ? (
                    <span className="text-gray-700">{tenCsdl.trim() || '—'}</span>
                  ) : (
                    cellTenSpCsdl(tenCsdl)
                  )}
                </td>
                <td className="chi-tiet-name font-medium text-gray-900 align-top py-1">
                  {plainNames ? (
                    <>
                      <div>{ct.ten_san_pham || '—'}</div>
                      {ghiChuView}
                    </>
                  ) : (
                    borderedReadonlyBox(
                      <>
                        <div>{ct.ten_san_pham || '—'}</div>
                        {ghiChuView}
                      </>,
                    )
                  )}
                </td>
                <td className="text-center text-gray-500 align-top py-1">
                  {ct.don_vi}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={Number(src.so_luong_thay_doi) || 0}
                      onChange={(v) => onPatchLine(key, { so_luong_thay_doi: v })}
                      min={src.loai === 'moi' ? 0 : -1e9}
                      className={`${inputCls} text-right tabular-nums`}
                    />
                  ) : (
                    formatNumber(sl)
                  )}
                </td>
                <td className="num-col align-top py-1">
                  <span className="text-blue-700">{formatVND(giaVon)}</span>
                </td>
                <td className={`num-col font-medium align-top py-1 ${laiPct >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                  {laiPct}%
                </td>
                <td className="num-col text-gray-700 align-top py-1">
                  {formatVND(giaChua)}
                </td>
                <td className="num-col text-orange-600 align-top py-1">
                  {formatVND(vcPhanBo)}
                </td>
                <td className="num-col font-semibold text-blue-700 align-top py-1">
                  {giaBanCoVc > 0 ? formatVND(giaBanCoVc) : <span className="text-gray-400 font-normal">0 ₫</span>}
                </td>
                <td className="num-col align-top py-1">
                  <span className="text-orange-600 font-medium">{formatPercent(ct.chenh_lech_phan_tram)}</span>
                </td>
                <td className="num-col align-top py-1">
                  <span className="text-blue-700 font-semibold">{formatVND(giaHD)}</span>
                </td>
                <td className="num-col font-semibold text-gray-800 align-top py-1">
                  {thanhTien > 0 ? formatVND(thanhTien) : <span className="text-gray-400 font-normal">0 ₫</span>}
                </td>
                <td className="num-col align-top py-1">
                  {formatPercent(ct.thue_suat)}
                </td>
                {withDelete ? (
                  <td className="text-center align-middle py-1">
                    {!canDeleteLine || canDeleteLine(key) ? (
                      <button
                        type="button"
                        className="p-1 rounded text-gray-500 hover:text-red-500 hover:bg-red-50"
                        title="Xóa dòng phụ lục"
                        onClick={() => onDeleteLine?.(key)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            );
    });
  }

  return (
    <div className="overflow-x-auto px-2 pb-2">
      <table className="chi-tiet-compact w-full min-w-[980px]">
        {colGroup(withDelete)}
        {tableHead(withDelete)}
        <tbody>
          {sections.map((section) => (
            <Fragment key={section.key}>
              {section.title ? (
                <tr className="bg-slate-50 border-b border-gray-200">
                  <td colSpan={colCount} className="px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-primary-700">{section.title}</span>
                      {section.actions}
                    </div>
                  </td>
                </tr>
              ) : null}
              {section.rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-4 py-3 text-sm text-gray-500">{emptyText}</td>
                </tr>
              ) : (
                renderRows(section.rows)
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}