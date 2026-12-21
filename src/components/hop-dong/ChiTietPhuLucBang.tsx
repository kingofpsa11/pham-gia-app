import { Search } from 'lucide-react';
import {
  applyVanChuyenToChiTiet,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
} from '../../lib/utils';
import type { ChiTietHopDongXem } from '../../lib/hopDongPhuLucChiTiet';
import type { PhuLucHopDongChiTiet } from '../../types';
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

function colGroup() {
  return (
    <colgroup>
      <col className="w-[3.25rem]" />
      <col className="w-[4.75rem]" />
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
      <col className="w-[4.25rem]" />
    </colgroup>
  );
}

function tableHead(showXoa: boolean) {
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
        {showXoa ? <th className="text-center text-gray-600">Xóa</th> : null}
      </tr>
    </thead>
  );
}

/** Ô tên SP (CSDL) chỉ đọc — cùng kiểu viền xanh như form HĐ bán. */
function cellTenCsdl(text: string) {
  const label = text || '—';
  const bordered = Boolean(text?.trim());
  return (
    <div className="relative w-full pointer-events-none">
      <Search className="absolute left-2 top-2 w-3 h-3 text-gray-400" />
      <div
        className={`input-field text-[13px] pl-7 pr-2 py-1 w-full min-h-[1.75rem] whitespace-pre-wrap break-words leading-snug bg-white ${
          bordered ? 'border-green-400 ring-1 ring-green-400/25' : 'border-gray-200'
        }`}
      >
        {label}
      </div>
    </div>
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
  return Math.min(5, Math.max(2, Math.ceil((text || '').length / 22)));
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

/** Bảng chi tiết phụ lục — cùng bố cục cột với form chi tiết hợp đồng bán. */
export default function ChiTietPhuLucBang({
  mode,
  rows,
  cheDoVC,
  phiVC,
  emptyText,
  onPatchLine,
  sourceLines,
}: {
  mode: 'view' | 'edit';
  rows: ChiTietHopDongXem[];
  cheDoVC: number;
  phiVC: number;
  emptyText: string;
  onPatchLine?: (id: number | undefined, patch: Partial<PhuLucHopDongChiTiet>) => void;
  /** Dòng gốc phụ lục khi sửa — khớp id với `rows`. */
  sourceLines?: PhuLucHopDongChiTiet[];
}) {
  if (rows.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }

  const calcs = buildRowCalcs(rows, cheDoVC, phiVC);
  const showXoa = mode === 'edit';

  return (
    <div className={`rounded-lg border-0 ${mode === 'edit' ? 'overflow-x-auto px-2 pb-2' : 'overflow-hidden'}`}>
      <table className="chi-tiet-compact w-full min-w-[980px]">
        {colGroup()}
        {tableHead(showXoa)}
        <tbody>
          {calcs.map((row, idx) => {
            const { ct, sl, giaHD, giaVon, giaChua, giaBanCoVc, thanhTien, laiPct } = row;
            const src = sourceLines?.find((r) => r.id === ct.id);
            const loai = src?.loai;
            const loaiNote =
              mode === 'edit' && loai
                ? `${LOAI_LABEL[loai] || loai}${sl !== 0 ? ` ${sl > 0 ? '+' : ''}${formatNumber(sl)}` : ''}`
                : null;
            const ghiChu =
              !loaiNote && ct.ghi_chu_dong ? (
                <div className="text-[12px] font-semibold text-primary-700 mt-0.5 leading-snug">{ct.ghi_chu_dong}</div>
              ) : loaiNote ? (
                <div className={`text-[12px] font-semibold mt-0.5 leading-snug ${LOAI_CLASS[loai || ''] || 'text-gray-600'}`}>
                  {loaiNote}
                </div>
              ) : null;

            return (
              <tr key={ct.id ?? idx} className="border-b border-gray-100 hover:bg-blue-50/30 transition-colors">
                <td className="text-center align-middle px-0.5">
                  <div className="flex justify-center">{sttBadge(idx + 1)}</div>
                </td>
                <td className="align-middle font-medium text-slate-600 text-[12px] break-all leading-snug">
                  {ct.ma_vat_tu || '—'}
                </td>
                <td className="chi-tiet-name">
                  {mode === 'edit' ? cellTenCsdl(ct.ten_theo_vat_tu || '') : cellTenCsdl(ct.ten_theo_vat_tu || '—')}
                </td>
                <td className="chi-tiet-name font-medium text-gray-900">
                  {mode === 'edit' && onPatchLine && src ? (
                    <>
                      <textarea
                        value={src.ten_san_pham}
                        rows={textareaRows(src.ten_san_pham || '')}
                        onChange={(e) => onPatchLine(src.id, { ten_san_pham: e.target.value })}
                        className={`${inputCls} resize-y min-h-[2.5rem] whitespace-pre-wrap break-words leading-snug input-field`}
                        placeholder="Tên trên HĐ..."
                      />
                      {ghiChu}
                    </>
                  ) : (
                    <>
                      <div>{ct.ten_san_pham || '—'}</div>
                      {ghiChu}
                    </>
                  )}
                </td>
                <td className="text-center text-gray-500">
                  {mode === 'edit' && onPatchLine && src ? (
                    <input
                      type="text"
                      value={src.don_vi || ''}
                      onChange={(e) => onPatchLine(src.id, { don_vi: e.target.value })}
                      className={`${inputCls} text-center`}
                      placeholder="ĐV"
                    />
                  ) : (
                    ct.don_vi
                  )}
                </td>
                <td className="num-col">{formatNumber(sl)}</td>
                <td className="num-col">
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
                <td className={`num-col font-medium ${laiPct >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                  {laiPct}%
                </td>
                <td className="num-col text-gray-700">{formatVND(giaChua)}</td>
                <td className="num-col font-semibold text-blue-700">
                  {mode === 'edit' && onPatchLine && src ? (
                    <NumInput
                      value={giaBanCoVc}
                      onChange={(v) => onPatchLine(src.id, { gia_ban_thuc_te: v })}
                      format="money"
                      className={`${inputCls} text-right tabular-nums font-semibold text-blue-700`}
                      min={0}
                    />
                  ) : giaBanCoVc > 0 ? (
                    formatVND(giaBanCoVc)
                  ) : (
                    <span className="text-gray-400 font-normal">0</span>
                  )}
                </td>
                <td className="num-col">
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
                <td className="num-col">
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
                <td className="num-col font-semibold text-gray-800">
                  {thanhTien > 0 ? formatVND(thanhTien) : <span className="text-gray-400 font-normal">0</span>}
                </td>
                <td className="num-col">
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
                {showXoa ? <td className="text-center align-middle" aria-hidden /> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}