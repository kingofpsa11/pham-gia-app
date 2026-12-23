import type { ReactNode } from 'react';
import { Search, Trash2 } from 'lucide-react';
import {
  applyVanChuyenToChiTiet,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
} from '../../lib/utils';
import type { ChiTietHopDongXem } from '../../lib/hopDongPhuLucChiTiet';
import type { PhuLucHopDongChiTiet, VatTu } from '../../types';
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

/** Ước lượng số dòng theo wrap thực tế (~14 ký tự/dòng trong cột form). */
function textareaRows(text: string, charsPerLine = 14): number {
  const explicitLines = ((text || '').match(/\n/g)?.length ?? 0) + 1;
  const fromLen = Math.ceil((text || '').length / charsPerLine);
  return Math.min(12, Math.max(3, explicitLines, fromLen));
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
  giaBanCoVc: number;
  thanhTien: number;
  laiPct: number;
};

function buildRowCalcs(rows: ChiTietHopDongXem[], cheDoVC: number, phiVC: number): RowCalc[] {
  const withVC = applyVanChuyenToChiTiet(
    rows.map((ct) => ({
      ...ct,
      gia_ban_chua_van_chuyen: Number(ct.gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0,
    })),
    cheDoVC,
    phiVC,
  );
  return withVC.map((ct) => {
    const sl = Number(ct.so_luong || 0);
    const giaHD = Number(ct.gia_hop_dong || 0);
    const giaVon = Number(ct.don_gia_von || 0);
    const giaChua = Number(ct.gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0;
    const giaBanCoVc = Number(ct.gia_ban_thuc_te) || giaChua;
    const giaBanThuan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
    const laiDonGia = giaBanThuan - giaVon;
    const laiPct = giaVon > 0 ? Math.round((laiDonGia / giaVon) * 100 * 10) / 10 : 0;
    return {
      ct,
      sl,
      giaHD,
      giaVon,
      giaChua,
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
  sourceLines,
  vatTuList,
}: {
  mode: 'view' | 'edit';
  rows: ChiTietHopDongXem[];
  cheDoVC: number;
  phiVC: number;
  emptyText: string;
  onPatchLine?: (key: string, patch: Partial<PhuLucHopDongChiTiet>) => void;
  onDeleteLine?: (key: string) => void;
  onPickVatTu?: (key: string, picked?: VatTu | null) => void;
  sourceLines?: PhuLucHopDongChiTiet[];
  vatTuList?: VatTu[];
}) {
  const withDelete = mode === 'edit' && Boolean(onDeleteLine);
  if (rows.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }

  const calcs = buildRowCalcs(rows, cheDoVC, phiVC);

  return (
    <div className="overflow-x-auto px-2 pb-2">
      <table className="chi-tiet-compact w-full min-w-[980px]">
        {colGroup(withDelete)}
        {tableHead(withDelete)}
        <tbody>
          {calcs.map((row, idx) => {
            const { ct, sl, giaHD, giaVon, giaChua, giaBanCoVc, thanhTien, laiPct } = row;
            const src = sourceLines?.find((r) => lineKey(r) === (ct.dong_key || (ct.id != null ? `id-${ct.id}` : '')));
            const key = ct.dong_key || lineKey(src, `row-${idx}`) || `row-${idx}`;
            const isNew = Boolean(src && !src.id);
            const loai = src?.loai;
            const loaiNote =
              mode === 'edit' && loai
                ? `${LOAI_LABEL[loai] || loai}${sl !== 0 ? ` ${sl > 0 ? '+' : ''}${formatNumber(sl)}` : ''}`
                : null;
            const ghiChuView =
              !loaiNote && ct.ghi_chu_dong ? (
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
                  ) : (
                    cellTenSpCsdl(tenCsdl)
                  )}
                </td>
                <td className="chi-tiet-name font-medium text-gray-900 align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <>
                      <textarea
                        value={src.ten_san_pham}
                        rows={textareaRows(src.ten_san_pham || '')}
                        onChange={(e) => onPatchLine(key, { ten_san_pham: e.target.value })}
                        className={`${inputCls} resize-y min-h-[3.25rem] whitespace-pre-wrap break-words leading-snug border border-gray-200 bg-white hover:border-gray-300`}
                        placeholder="Tên trên HĐ..."
                      />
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
                  {mode === 'edit' && onPatchLine && src ? (
                    <input
                      type="text"
                      value={src.don_vi || ''}
                      onChange={(e) => onPatchLine(key, { don_vi: e.target.value })}
                      className={`${inputCls} text-center border border-gray-200 bg-white`}
                      placeholder="ĐV"
                    />
                  ) : (
                    ct.don_vi
                  )}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={Number(src.so_luong_thay_doi) || 0}
                      onChange={(v) => onPatchLine(key, { so_luong_thay_doi: v })}
                      className={`${inputCls} text-right tabular-nums`}
                    />
                  ) : (
                    formatNumber(sl)
                  )}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={giaVon}
                      onChange={(v) => onPatchLine(key, { don_gia_von: v })}
                      format="money"
                      className={`${inputCls} text-right tabular-nums text-blue-700`}
                      min={0}
                    />
                  ) : (
                    <span className="text-blue-700">{formatVND(giaVon)}</span>
                  )}
                </td>
                <td className={`num-col font-medium align-top py-1 ${laiPct >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                  {laiPct}%
                </td>
                <td className="num-col text-gray-700 align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={giaChua}
                      onChange={(v) => onPatchLine(key, { gia_ban_thuc_te: v })}
                      format="money"
                      className={`${inputCls} text-right tabular-nums text-gray-700`}
                      min={0}
                    />
                  ) : (
                    formatVND(giaChua)
                  )}
                </td>
                <td className="num-col font-semibold text-blue-700 align-top py-1">
                  {giaBanCoVc > 0 ? formatVND(giaBanCoVc) : <span className="text-gray-400 font-normal">0 ₫</span>}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={Number(src.chenh_lech_phan_tram) || 0}
                      onChange={(v) => onPatchLine(key, { chenh_lech_phan_tram: v })}
                      className={`${inputCls} text-right tabular-nums text-orange-600 font-medium`}
                      min={-9999}
                      step={0.01}
                      format="number"
                    />
                  ) : (
                    <span className="text-orange-600 font-medium">{formatPercent(ct.chenh_lech_phan_tram)}</span>
                  )}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={giaHD}
                      onChange={(v) => onPatchLine(key, { gia_hop_dong: v })}
                      format="money"
                      className={`${inputCls} text-right tabular-nums text-blue-700 font-semibold`}
                      min={0}
                    />
                  ) : (
                    <span className="text-blue-700 font-semibold">{formatVND(giaHD)}</span>
                  )}
                </td>
                <td className="num-col font-semibold text-gray-800 align-top py-1">
                  {thanhTien > 0 ? formatVND(thanhTien) : <span className="text-gray-400 font-normal">0 ₫</span>}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <select
                      value={Number(src.thue_suat) || 0}
                      onChange={(e) => onPatchLine(key, { thue_suat: Number(e.target.value) })}
                      className="w-full px-0.5 py-0.5 text-[13px] text-right tabular-nums border border-gray-200 rounded focus:border-blue-400 focus:ring-1 focus:ring-blue-400 focus:outline-none bg-white"
                    >
                      <option value={0}>0%</option>
                      <option value={8}>8%</option>
                      <option value={10}>10%</option>
                    </select>
                  ) : (
                    formatPercent(ct.thue_suat)
                  )}
                </td>
                {withDelete ? (
                  <td className="text-center align-middle py-1">
                    <button
                      type="button"
                      className="p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50"
                      title="Xóa dòng phụ lục"
                      onClick={() => onDeleteLine?.(key)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}