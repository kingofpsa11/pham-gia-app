import {
  applyVanChuyenToChiTiet,
  formatNumber,
  formatPercent,
  formatVND,
  giaBanThuanChoLoiNhuan,
} from '../../lib/utils';
import type { ChiTietHopDongXem } from '../../lib/hopDongPhuLucChiTiet';

export default function ChiTietHopDongXemTable({
  rows,
  cheDoVC,
  phiVC,
  emptyText,
}: {
  rows: ChiTietHopDongXem[];
  cheDoVC: number;
  phiVC: number;
  emptyText: string;
}) {
  if (rows.length === 0) {
    return <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{emptyText}</p>;
  }

  const withVC = applyVanChuyenToChiTiet(
    rows.map((ct) => ({
      ...ct,
      gia_ban_chua_van_chuyen:
        Number(ct.gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0,
    })),
    cheDoVC,
    phiVC,
  );

  return (
    <>
      <div className="md:hidden divide-y divide-gray-100">
        {withVC.map((ct, idx) => {
          const sl = Number(ct.so_luong || 0);
          const giaHD = Number(ct.gia_hop_dong || 0);
          const thanhTien = sl * giaHD;
          const giaBan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
          const giaVon = Number(ct.don_gia_von || 0);
          const laiThucTe = sl * (giaBan - giaVon);
          return (
            <div key={ct.id || idx} className="px-3 py-2.5 space-y-1.5">
              <p className="text-sm font-semibold text-gray-900 break-words leading-snug">
                {idx + 1}. {ct.ten_san_pham}
              </p>
              {ct.ghi_chu_dong ? (
                <p className="text-xs font-semibold text-primary-700">{ct.ghi_chu_dong}</p>
              ) : null}
              <div className="space-y-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 shrink-0">SL / ĐV</span>
                  <span className="font-medium text-gray-800 text-right">
                    {formatNumber(ct.so_luong)} {ct.don_vi}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 shrink-0">Giá HĐ</span>
                  <span className="font-medium text-blue-700 text-right">{formatVND(giaHD)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 shrink-0">Thành tiền</span>
                  <span className="font-semibold text-gray-900 text-right">{formatVND(thanhTien)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 shrink-0">Lãi thực tế</span>
                  <span className={`font-semibold text-right ${laiThucTe >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {formatVND(laiThucTe)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden md:block overflow-x-hidden">
        <table className="chi-tiet-compact chi-tiet-spaced !text-[13px] [&_th]:!text-[13px] [&_th]:!leading-tight [&_th]:!px-0.5 [&_th]:!normal-case [&_th]:!tracking-normal [&_td]:!text-[13px] [&_td]:!px-0.5">
          <colgroup>
            <col className="w-[6.2%]" />
            <col className="w-[14.1%]" />
            <col className="w-[14.1%]" />
            <col className="w-[4.2%]" />
            <col className="w-[4.6%]" />
            <col className="w-[7.2%]" />
            <col className="w-[7.2%]" />
            <col className="w-[6.2%]" />
            <col className="w-[7.2%]" />
            <col className="w-[4.4%]" />
            <col className="w-[4.8%]" />
            <col className="w-[7.2%]" />
            <col className="w-[8.8%]" />
            <col className="w-[3.8%]" />
          </colgroup>
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left text-gray-600">Mã VT</th>
              <th className="text-left text-gray-600">Tên sản phẩm</th>
              <th className="text-left text-gray-600">Tên sản phẩm trên hợp đồng</th>
              <th className="text-center text-gray-600">Đơn vị</th>
              <th className="text-right text-gray-600">Số lượng</th>
              <th className="text-right text-gray-600">Đơn giá vốn</th>
              <th className="text-right text-gray-600">Giá bán (chưa VC)</th>
              <th className="text-right text-gray-600">VC phân bổ</th>
              <th className="text-right text-gray-600">Giá bán (gồm VC)</th>
              <th className="text-right text-gray-600">Lãi (%)</th>
              <th className="text-right text-gray-600">Chênh lệch (%)</th>
              <th className="text-right text-gray-600">Giá hợp đồng</th>
              <th className="text-right text-gray-600">Thành tiền</th>
              <th className="text-right text-gray-600">VAT</th>
            </tr>
          </thead>
          <tbody>
            {withVC.map((ct) => {
              const sl = Number(ct.so_luong || 0);
              const giaHD = Number(ct.gia_hop_dong || 0);
              const giaChua =
                Number(ct.gia_ban_chua_van_chuyen) ||
                Number(ct.gia_ban_thuc_te) ||
                0;
              const vcPhanBo = Number(ct.chi_phi_van_chuyen_phan_bo) || 0;
              const giaBanCoVc = Number(ct.gia_ban_thuc_te) || giaChua;
              const giaBan = giaBanThuanChoLoiNhuan(ct, cheDoVC);
              const giaVon = Number(ct.don_gia_von || 0);
              const thanhTien = sl * giaHD;
              const laiDonGia = giaBan - giaVon;
              const laiPct = giaVon > 0 ? Math.round((laiDonGia / giaVon) * 100 * 10) / 10 : 0;
              return (
                <tr key={ct.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                  <td className="chi-tiet-name align-middle font-medium text-slate-600">
                    {ct.ma_vat_tu || '—'}
                  </td>
                  <td className="chi-tiet-name text-gray-700">
                    {ct.ten_theo_vat_tu || '—'}
                  </td>
                  <td className="chi-tiet-name font-medium text-gray-900">
                    <div>{ct.ten_san_pham || '—'}</div>
                    {ct.ghi_chu_dong ? (
                      <div className="text-[12px] font-semibold text-primary-700 mt-0.5 leading-snug">{ct.ghi_chu_dong}</div>
                    ) : null}
                  </td>
                  <td className="text-center text-gray-500">{ct.don_vi}</td>
                  <td className="num-col">{formatNumber(ct.so_luong)}</td>
                  <td className="num-col">{formatVND(ct.don_gia_von)}</td>
                  <td className="num-col">{formatVND(giaChua)}</td>
                  <td className="num-col text-orange-600">
                    {cheDoVC === 1 && vcPhanBo > 0 ? formatVND(vcPhanBo) : '—'}
                  </td>
                  <td className="num-col font-semibold text-blue-700">
                    {formatVND(giaBanCoVc)}
                  </td>
                  <td
                    className={`num-col font-medium ${
                      laiPct >= 0 ? 'text-green-600' : 'text-red-500'
                    }`}
                  >
                    {laiPct}%
                  </td>
                  <td className="num-col">{formatPercent(ct.chenh_lech_phan_tram)}</td>
                  <td className="num-col">{formatVND(ct.gia_hop_dong)}</td>
                  <td className="num-col font-semibold text-gray-900">
                    {formatVND(thanhTien)}
                  </td>
                  <td className="num-col">{formatPercent(ct.thue_suat)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
