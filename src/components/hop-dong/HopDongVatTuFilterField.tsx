import { useState, useEffect, useRef, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Check } from 'lucide-react';
import { formatNumber } from '../../lib/utils';
import { textMatchesQuery } from '../../lib/searchText';
import type { VatTu } from '../../types';

interface HopDongVatTuFilterFieldProps {
  /** vat_tu_id đã chọn (chuỗi rỗng = chưa chọn) — dùng khi không multiSelect */
  value: string;
  onChange: (vatTuId: string, picked?: VatTu | null) => void;
  options: VatTu[];
  placeholder?: string;
  className?: string;
  /**
   * Cho phép gõ tên tự do (không bắt buộc chọn từ danh mục).
   * Khi có, ô hiển thị `textValue` và gọi `onTextChange` khi gõ.
   */
  allowFreeText?: boolean;
  textValue?: string;
  onTextChange?: (text: string) => void;
  /** Khi blur ô free-text (không chọn từ list) — dùng để tạo VT mới */
  onFreeTextCommit?: (text: string) => void;
  /** Ẩn tồn kho trong dropdown (form HĐ mua) */
  hideTonKho?: boolean;
  /** Hiển thị mã vật tư trong ô đã chọn (phân biệt cùng tên khác mã) */
  showMaInLabel?: boolean;
  /** Tên điền vào ô khi chọn từ danh mục (mặc định: theo HĐ mua / ten_vat_tu) */
  getPickText?: (vt: VatTu) => string;
  /**
   * Chọn nhiều trong dropdown (checkbox). Dropdown không đóng khi tick.
   * `selectedIds` = danh sách đã chọn; `onToggle` khi tick/bỏ tick.
   */
  multiSelect?: boolean;
  selectedIds?: Array<string | number>;
  onToggle?: (vt: VatTu, selected: boolean) => void;
}

function defaultPickText(vt: VatTu): string {
  return vt.ten_vat_tu || vt.ten_theo_hop_dong_mua || '';
}

function labelOf(vt: VatTu, showMa: boolean, getPickText?: (vt: VatTu) => string): string {
  const ten = (getPickText ? getPickText(vt) : defaultPickText(vt)) || '';
  const ma = vt.ma_vat_tu || '';
  if (showMa && ma) return ten ? `${ma} — ${ten}` : ma;
  return ten || ma;
}

/** Ô tìm vật tư trên form/phụ lục/BOM hợp đồng bán — lọc danh sách ngay khi gõ, kể cả lúc đang ghép dấu. */
export default function HopDongVatTuFilterField({
  value,
  onChange,
  options,
  placeholder = 'Gõ tên/mã VT (dùng * thay chuỗi ký tự)...',
  className = 'w-full',
  allowFreeText = false,
  textValue = '',
  onTextChange,
  onFreeTextCommit,
  hideTonKho = false,
  showMaInLabel = false,
  getPickText,
  multiSelect = false,
  selectedIds = [],
  onToggle,
}: HopDongVatTuFilterFieldProps) {
  const [search, setSearch] = useState('');
  const [liveQuery, setLiveQuery] = useState('');
  const [dropOpen, setDropOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedLabelRef = useRef('');
  const focusedRef = useRef(false);
  const composingRef = useRef(false);

  const selectedSet = useMemo(
    () => new Set(selectedIds.map((id) => String(id))),
    [selectedIds],
  );

  function applyTypedValue(v: string) {
    setSearch(v);
    setLiveQuery(v);
    if (!multiSelect && value && v !== selectedLabelRef.current) onChange('', null);
    if (allowFreeText) onTextChange?.(v);
    setDropOpen(true);
  }

  function syncFromProps() {
    if (multiSelect) {
      // Multi: ô tìm chỉ là từ khóa, không hiện tên đã chọn
      return;
    }
    if (value) {
      const found = options.find((v) => String(v.id) === value);
      if (found) {
        const label = labelOf(found, showMaInLabel, getPickText);
        selectedLabelRef.current = label;
        setSearch(label);
        setLiveQuery(label);
        return;
      }
    }
    if (allowFreeText) {
      selectedLabelRef.current = '';
      setSearch(textValue || '');
      setLiveQuery(textValue || '');
      return;
    }
    selectedLabelRef.current = '';
    setSearch('');
    setLiveQuery('');
  }

  useEffect(() => {
    if (focusedRef.current || composingRef.current) return;
    syncFromProps();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ sync khi blur / props đổi từ ngoài
  }, [value, options, allowFreeText, textValue, showMaInLabel, getPickText, multiSelect]);

  useLayoutEffect(() => {
    if (!dropOpen || !inputWrapRef.current) {
      setMenuPos(null);
      return;
    }
    function updatePos() {
      const el = inputWrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setMenuPos({
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, multiSelect ? 360 : 240),
      });
    }
    updatePos();
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [dropOpen, search, liveQuery, multiSelect]);

  useEffect(() => {
    if (!dropOpen) return;
    function handleClick(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setDropOpen(false);
      focusedRef.current = false;
      composingRef.current = false;
      if (allowFreeText && !multiSelect) {
        const tCommit = liveQuery.trim() || search.trim();
        if (tCommit && !value) onFreeTextCommit?.(tCommit);
      }
      if (!multiSelect) syncFromProps();
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropOpen, value, options, allowFreeText, textValue, multiSelect, liveQuery, search]);

  const results = useMemo(() => {
    const q = liveQuery.trim();
    if (!q) return options.slice(0, 50);
    return options
      .filter((v) => {
        const ma = v.ma_vat_tu || '';
        const names = [
          v.ten_vat_tu,
          v.ten_theo_hop_dong_mua,
          (v as VatTu & { ten_theo_hoa_don_mua?: string }).ten_theo_hoa_don_mua,
          (v as VatTu & { ten_theo_hoa_don_ban?: string }).ten_theo_hoa_don_ban,
        ]
          .filter(Boolean)
          .map((t) => String(t));
        return textMatchesQuery(ma, q) || names.some((t) => textMatchesQuery(t, q));
      })
      .slice(0, 50);
  }, [options, liveQuery]);

  function selectVatTu(vt: VatTu) {
    if (multiSelect) {
      const selected = selectedSet.has(String(vt.id));
      onToggle?.(vt, !selected);
      return;
    }
    const pickText = (getPickText ? getPickText(vt) : defaultPickText(vt)) || '';
    const label = labelOf(vt, showMaInLabel, getPickText);
    selectedLabelRef.current = label;
    setSearch(label);
    setLiveQuery(label);
    onChange(String(vt.id), vt);
    onTextChange?.(pickText || label);
    setDropOpen(false);
    focusedRef.current = false;
    composingRef.current = false;
  }

  function clearSelection() {
    if (multiSelect) {
      setSearch('');
      setLiveQuery('');
      setDropOpen(true);
      return;
    }
    selectedLabelRef.current = '';
    setSearch('');
    setLiveQuery('');
    onChange('', null);
    onTextChange?.('');
    setDropOpen(false);
  }

  const menu =
    dropOpen && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            className="fixed z-[9999] bg-white border border-gray-200 rounded-lg shadow-lg max-h-72 flex flex-col overflow-hidden"
            style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
          >
            <div className="overflow-y-auto flex-1 max-h-56">
              {options.length === 0 ? (
                <div className="px-3 py-2 text-xs text-gray-400">Chưa có dữ liệu vật tư</div>
              ) : results.length === 0 ? (
                <div className="px-3 py-2 text-xs text-gray-400">
                  {allowFreeText && liveQuery.trim()
                    ? 'Không có trong danh mục — sẽ dùng tên vừa gõ'
                    : 'Không tìm thấy vật tư'}
                </div>
              ) : (
                results.map((vt) => {
                  const isChecked = multiSelect
                    ? selectedSet.has(String(vt.id))
                    : String(vt.id) === value;
                  return (
                    <button
                      key={vt.id}
                      type="button"
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors flex items-start gap-2 ${
                        isChecked ? 'bg-blue-50' : ''
                      }`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectVatTu(vt);
                      }}
                    >
                      {multiSelect && (
                        <span
                          className={`mt-0.5 w-4 h-4 shrink-0 rounded border flex items-center justify-center ${
                            isChecked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'border-gray-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-gray-900 break-words whitespace-normal block">
                          {(getPickText ? getPickText(vt) : null) ||
                            vt.ten_vat_tu ||
                            vt.ten_theo_hop_dong_mua}
                        </span>
                        <span className="text-gray-500 text-xs break-words whitespace-normal block mt-0.5">
                          {vt.ma_vat_tu ? `${vt.ma_vat_tu}` : ''}
                          {!hideTonKho
                            ? `${vt.ma_vat_tu ? ' · ' : ''}tồn ${formatNumber(vt.ton_kho || 0)}`
                            : ''}
                          {!hideTonKho &&
                          Number((vt as VatTu & { so_luong_con_lai_hdm?: number }).so_luong_con_lai_hdm) >
                            1e-9
                            ? ` · HĐM còn ${formatNumber(
                                (vt as VatTu & { so_luong_con_lai_hdm?: number }).so_luong_con_lai_hdm || 0,
                              )}`
                            : ''}
                          {vt.don_vi_tinh ? ` · ${vt.don_vi_tinh}` : ''}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            {multiSelect && (
              <div className="border-t border-gray-100 px-3 py-2 flex items-center justify-between gap-2 bg-gray-50 text-xs">
                <span className="text-gray-600">
                  Đã chọn <strong>{selectedSet.size}</strong> mã
                </span>
                <button
                  type="button"
                  className="text-blue-600 font-medium hover:underline"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setDropOpen(false);
                    focusedRef.current = false;
                    setSearch('');
                    setLiveQuery('');
                  }}
                >
                  Xong
                </button>
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  const textRows = Math.min(6, Math.max(1, Math.ceil((search || liveQuery || '').length / 36) || 1));

  return (
    <div className={`relative ${className}`} ref={rootRef}>
      <div className="relative" ref={inputWrapRef}>
        <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
        <textarea
          value={search}
          rows={textRows}
          onChange={(e) => applyTypedValue(e.target.value)}
          onInput={(e) => applyTypedValue(e.currentTarget.value)}
          onCompositionStart={() => {
            composingRef.current = true;
            focusedRef.current = true;
            setDropOpen(true);
          }}
          onCompositionUpdate={(e) => {
            applyTypedValue(e.currentTarget.value);
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            applyTypedValue(e.currentTarget.value);
          }}
          onFocus={(e) => {
            focusedRef.current = true;
            setDropOpen(true);
            const el = e.currentTarget;
            requestAnimationFrame(() => {
              if (focusedRef.current) el.select();
            });
          }}
          onBlur={() => {
            setTimeout(() => {
              if (menuRef.current && document.activeElement && menuRef.current.contains(document.activeElement)) {
                return;
              }
              focusedRef.current = false;
              composingRef.current = false;
              setDropOpen(false);
              if (allowFreeText && !multiSelect) {
                const t = (liveQuery || search).trim();
                if (t && !value) onFreeTextCommit?.(t);
              }
            }, 150);
          }}
          className={`input-field text-sm pl-8 pr-8 w-full resize-none whitespace-pre-wrap break-words leading-snug ${
            !multiSelect && value ? 'border-green-400 ring-1 ring-green-400/25' : ''
          }`}
          placeholder={placeholder}
          autoComplete="off"
        />
        {(search || liveQuery) && (
          <button
            type="button"
            onClick={clearSelection}
            className="absolute right-2 top-2 text-gray-400 hover:text-gray-600"
            title="Xóa"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {menu}
    </div>
  );
}
