import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { khachHangApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { Search, X } from 'lucide-react';
import type { KhachHang } from '../../types';

interface KhachHangFilterFieldProps {
  /** ID khách hàng đang lọc (chuỗi rỗng = tất cả) */
  value: string;
  onChange: (khachHangId: string) => void;
  placeholder?: string;
  className?: string;
  /** Text phụ bên cạnh tên KH (vd. tên dự án) */
  getOptionHint?: (kh: KhachHang) => string | undefined;
  /** Menu nổi ra ngoài, để modal không cắt danh sách */
  portal?: boolean;
}

/** Ô lọc khách hàng có tìm kiếm — dùng trên danh sách báo giá, hợp đồng, ... */
export default function KhachHangFilterField({
  value,
  onChange,
  placeholder = 'Tìm khách hàng...',
  className = 'min-w-[220px] sm:min-w-[280px]',
  getOptionHint,
  portal = false,
}: KhachHangFilterFieldProps) {
  const addToast = useToastStore((s) => s.addToast);
  const [khSearch, setKhSearch] = useState('');
  const [khResults, setKhResults] = useState<KhachHang[]>([]);
  const [khDropOpen, setKhDropOpen] = useState(false);
  const [khSearching, setKhSearching] = useState(false);
  const khDropRef = useRef<HTMLDivElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const searchKhRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedNameRef = useRef('');

  const searchKhachHang = useCallback((q: string) => {
    if (searchKhRef.current) clearTimeout(searchKhRef.current);
    if (!q.trim()) {
      setKhResults([]);
      return;
    }
    searchKhRef.current = setTimeout(async () => {
      setKhSearching(true);
      try {
        const res = await khachHangApi.list({ search: q.trim(), limit: 20 });
        setKhResults((res.data as KhachHang[]) || []);
      } catch (err) {
        console.error('Loi tim khach hang:', err);
        setKhResults([]);
        addToast(
          'error',
          err instanceof Error ? err.message : 'Không thể tìm khách hàng. Kiểm tra kết nối API / SSH tunnel.'
        );
      } finally {
        setKhSearching(false);
      }
    }, 250);
  }, [addToast]);

  useEffect(() => {
    if (!khDropOpen) return;
    function handleClick(e: MouseEvent) {
      const t = e.target as Node;
      if (khDropRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setKhDropOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [khDropOpen]);

  useLayoutEffect(() => {
    if (!portal || !khDropOpen || !inputWrapRef.current) {
      setMenuPos(null);
      return;
    }
    function updatePos() {
      const el = inputWrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 320);
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      setMenuPos({
        top: rect.bottom + 4,
        left: Math.min(rect.left, maxLeft),
        width,
      });
    }
    updatePos();
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [portal, khDropOpen, khSearch, khResults.length]);

  useEffect(() => {
    if (!value) {
      setKhSearch('');
      selectedNameRef.current = '';
      return;
    }
    if (selectedNameRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await khachHangApi.get(Number(value));
        const name = String(res.data?.ten_cong_ty || '').trim();
        if (cancelled || !name || selectedNameRef.current) return;
        selectedNameRef.current = name;
        setKhSearch(name);
      } catch {
        /* ID đã chọn vẫn giữ; ô chỉ thiếu tên hiển thị */
      }
    })();
    return () => { cancelled = true; };
  }, [value]);

  function selectKhachHang(kh: KhachHang) {
    selectedNameRef.current = kh.ten_cong_ty;
    setKhSearch(kh.ten_cong_ty);
    onChange(String(kh.id));
    setKhDropOpen(false);
    setKhResults([]);
  }

  function clearSelection() {
    selectedNameRef.current = '';
    setKhSearch('');
    onChange('');
    setKhResults([]);
    setKhDropOpen(false);
  }

  const menu = khDropOpen ? (
    <div
      ref={menuRef}
      className={`${portal ? 'fixed z-[9999]' : 'absolute z-50 top-full left-0 mt-1'} bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto ${getOptionHint ? 'min-w-full w-max max-w-[min(420px,80vw)]' : portal ? '' : 'right-0'}`}
      style={portal && menuPos ? { top: menuPos.top, left: menuPos.left, width: menuPos.width } : undefined}
    >
      {!khSearch.trim() ? (
        <div className="px-3 py-2 text-xs text-gray-400">Nhập tên để tìm khách hàng</div>
      ) : khSearching ? (
        <div className="px-3 py-2 text-xs text-gray-400">Đang tìm...</div>
      ) : khResults.length === 0 ? (
        <div className="px-3 py-2 text-xs text-gray-400">Không tìm thấy khách hàng</div>
      ) : (
        khResults.map((kh) => {
          const hint = getOptionHint?.(kh)?.trim();
          return (
            <button
              key={kh.id}
              type="button"
              className={`w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors ${
                String(kh.id) === value ? 'bg-blue-50 font-medium' : ''
              }`}
              onClick={() => selectKhachHang(kh)}
            >
              {hint ? (
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words text-gray-900">{kh.ten_cong_ty}</span>
                  <span className="shrink-0 text-xs text-gray-500 text-right max-w-[50%] break-words">{hint}</span>
                </span>
              ) : (
                kh.ten_cong_ty
              )}
            </button>
          );
        })
      )}
    </div>
  ) : null;

  return (
    <div className={`relative min-w-0 ${className}`} ref={khDropRef}>
      <div className="relative" ref={inputWrapRef}>
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
        <input
          type="text"
          value={khSearch}
          onChange={(e) => {
            const v = e.target.value;
            setKhSearch(v);
            if (value && v !== selectedNameRef.current) {
              onChange('');
            }
            setKhDropOpen(true);
            searchKhachHang(v);
          }}
          onFocus={() => {
            setKhDropOpen(true);
            if (khSearch.trim()) searchKhachHang(khSearch);
          }}
          className={`input-field text-sm pl-8 pr-8 w-full ${value ? 'border-green-400 ring-1 ring-green-400/25' : ''}`}
          placeholder={placeholder}
        />
        {khSearch && (
          <button
            type="button"
            onClick={clearSelection}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            title="Xóa lọc khách hàng"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {portal ? (menu && menuPos ? createPortal(menu, document.body) : null) : menu}
    </div>
  );
}
