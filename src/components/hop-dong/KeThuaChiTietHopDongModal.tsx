import { useEffect, useMemo, useState } from 'react';
import Modal from '../ui/Modal';
import { formatNumber } from '../../lib/utils';
import type { HopDongChiTiet } from '../../types';

export default function KeThuaChiTietHopDongModal({
  open,
  onOpenChange,
  products,
  alreadyIds,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: HopDongChiTiet[];
  alreadyIds: Set<number>;
  onConfirm: (selected: HopDongChiTiet[]) => void;
}) {
  const available = useMemo(
    () => products.filter((ct) => ct.id && !alreadyIds.has(Number(ct.id))),
    [products, alreadyIds],
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    if (open) setSelectedIds([]);
  }, [open]);

  const allSelected = available.length > 0 && selectedIds.length === available.length;

  function toggle(id: number) {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  }

  function confirm() {
    const picked = new Set(selectedIds);
    onConfirm(available.filter((ct) => ct.id && picked.has(Number(ct.id))));
    onOpenChange(false);
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Kế thừa từ chi tiết hợp đồng"
      panelClassName="max-w-3xl"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Hủy
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={confirm}
            disabled={selectedIds.length === 0}
          >
            Thêm vào phụ lục
          </button>
        </>
      )}
    >
      <p className="text-sm text-gray-600 mb-3">
        Chọn sản phẩm từ chi tiết hợp đồng. Chỉ các dòng đã chọn được đưa vào Chi tiết điều chỉnh của phụ lục.
      </p>
      {available.length === 0 ? (
        <p className="text-sm text-gray-500 py-6 text-center">
          {products.length === 0
            ? 'Hợp đồng chưa có sản phẩm trong chi tiết hợp đồng.'
            : 'Tất cả sản phẩm của hợp đồng đã có trên phụ lục.'}
        </p>
      ) : (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => setSelectedIds(allSelected ? [] : available.map((ct) => Number(ct.id)))}
                    aria-label="Chọn tất cả"
                  />
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Mã</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Tên trên HĐ</th>
                <th className="px-3 py-2 text-center text-xs font-semibold text-gray-600">ĐV</th>
                <th className="px-3 py-2 text-right text-xs font-semibold text-gray-600">SL hiện tại</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {available.map((ct) => {
                const id = Number(ct.id);
                const checked = selectedIds.includes(id);
                return (
                  <tr
                    key={id}
                    className={`cursor-pointer ${checked ? 'bg-blue-50' : 'hover:bg-gray-50'}`}
                    onClick={() => toggle(id)}
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(id)}
                        aria-label={`Chọn ${ct.ten_san_pham}`}
                      />
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-700 whitespace-nowrap">{ct.ma_vat_tu || '—'}</td>
                    <td className="px-3 py-2 text-gray-900">{ct.ten_san_pham}</td>
                    <td className="px-3 py-2 text-center text-gray-500">{ct.don_vi || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(Number(ct.so_luong) || 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
