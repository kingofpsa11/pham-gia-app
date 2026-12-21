import type { ReactNode } from 'react';
import {
  applyVanChuyenToChiTiet,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
} from '../../lib/utils';
import type { ChiTietHopDongXem } from '../../lib/hopDongPhuLucChiTiet';
import type { PhuLucHopDongChiTiet, VatTu } from '../../types';
import VatTuFilterField from '../shared/VatTuFilterField';
import NumInput from '../ui/NumInput';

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

/** Cùng độ rộng cột như `HopDongForm` (chế độ sửa), không cột Xóa. */
function colGroup() {
  return (
    <colgroup>
      <col className="w-[3.25rem]" />
      <col className="w-[3rem]" />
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
    </colgroup>
  );
}

function tableHead() {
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

function textareaRows(text: string): number {
  return Math.min(4, Math.max(1, Math.ceil((text || '').length / 28)));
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

function cellTenCsdlView(text: string, vatTuId: number | null | undefined, vatTuList: VatTu[]) {
  const label = text?.trim() || '';
  if (vatTuList.length > 0 && vatTuId) {
    return (
      <div className="pointer-events-none w-full">
        <VatTuFilterField
          value={String(vatTuId)}
          onChange={() => {}}
          options={vatTuList}
          allowFreeText
          textValue={label}
          hideTonKho
          getPickText={(vt) => vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || label}
          className="w-full"
        />
      </div>
    );
  }
  return borderedReadonlyBox(
    label || '—',
    label ? 'border-green-400 ring-1 ring-green-400/25 pl-7 relative' : '',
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
export default function ChiTietPhuLucBang({
  mode,
  rows,
  cheDoVC,
  phiVC,
  emptyText,
  onPatchLine,
  sourceLines,
  vatTuList = [],
}: {
  mode: 'view' | 'edit';
  rows: ChiTietHopDongXem[];
  cheDoVC: number;
  phiVC: number;
  emptyText: string;
  onPatchLine?: (id: number | undefined, patch: Partial<PhuLucHopDongChiTiet>) => void;
  sourceLines?: PhuLucHopDongChiTiet[];
  vatTuList?: VatTu[];
}) {
  if (rows.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }

  const calcs = buildRowCalcs(rows, cheDoVC, phiVC);

  return (
    <div className="overflow-x-auto px-2 pb-2">
      <table className="chi-tiet-compact w-full min-w-[980px]">
        {colGroup()}
        {tableHead()}
        <tbody>
          {calcs.map((row, idx) => {
            const { ct, sl, giaHD, giaVon, giaChua, giaBanCoVc, thanhTien, laiPct } = row;
            const src = sourceLines?.find((r) => r.id === ct.id);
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
              <tr key={ct.id ?? idx} className="border-b border-gray-100 hover:bg-blue-50/30 transition-colors">
                <td className="text-center align-middle px-0.5 py-1">
                  <div className="flex justify-center">{sttBadge(idx + 1)}</div>
                </td>
                <td className="align-middle font-medium text-slate-600 whitespace-nowrap text-[13px] py-1">
                  {ct.ma_vat_tu || '—'}
                </td>
                <td className="chi-tiet-name align-top py-1">
                  {mode === 'edit' ? (
                    <div className="pointer-events-none w-full">
                      <VatTuFilterField
                        value={src?.vat_tu_id ? String(src.vat_tu_id) : ''}
                        onChange={() => {}}
                        options={vatTuList}
                        allowFreeText
                        textValue={tenCsdl}
                        hideTonKho
                        getPickText={(vt) => vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || tenCsdl}
                        className="w-full"
                      />
                    </div>
                  ) : (
                    cellTenCsdlView(tenCsdl, ct.vat_tu_id, vatTuList)
                  )}
                </td>
                <td className="chi-tiet-name font-medium text-gray-900 align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <>
                      <textarea
                        value={src.ten_san_pham}
                        rows={textareaRows(src.ten_san_pham || '')}
                        onChange={(e) => onPatchLine(src.id, { ten_san_pham: e.target.value })}
                        className={`${inputCls} resize-none whitespace-pre-wrap break-words leading-snug border border-gray-200 bg-white hover:border-gray-300`}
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
                      onChange={(e) => onPatchLine(src.id, { don_vi: e.target.value })}
                      className={`${inputCls} text-center border border-gray-200 bg-white`}
                      placeholder="ĐV"
                    />
                  ) : (
                    ct.don_vi
                  )}
                </td>
                <td className="num-col align-top py-1">{formatNumber(sl)}</td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={giaVon}
                      onChange={(v) => onPatchLine(src.id, { don_gia_von: v })}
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
                      onChange={(v) => onPatchLine(src.id, { gia_ban_thuc_te: v })}
                      format="money"
                      className={`${inputCls} text-right tabular-nums text-gray-700`}
                      min={0}
                    />
                  ) : (
                    formatVND(giaChua)
                  )}
                </td>
                <td className="num-col font-semibold text-blue-700 align-top py-1">
                  <div>{giaBanCoVc > 0 ? formatVND(giaBanCoVc) : <span className="text-gray-400 font-normal">0 ₫</span>}</div>
                  {mode === 'edit' && onPatchLine && src && cheDoVC !== 0 ? (
                    <NumInput
                      value={Number(src.gia_ban_thuc_te) || giaBanCoVc}
                      onChange={(v) => onPatchLine(src.id, { gia_ban_thuc_te: v })}
                      format="money"
                      className={`${inputCls} mt-0.5 text-right tabular-nums text-blue-700`}
                      min={0}
                      title="Giá bán gồm VC (sửa khi HĐ chia phí VC)"
                    />
                  ) : null}
                </td>
                <td className="num-col align-top py-1">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={Number(src.chenh_lech_phan_tram) || 0}
                      onChange={(v) => onPatchLine(src.id, { chenh_lech_phan_tram: v })}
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
                      onChange={(v) => onPatchLine(src.id, { gia_hop_dong: v })}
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
                      onChange={(e) => onPatchLine(src.id, { thue_suat: Number(e.target.value) })}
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
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}