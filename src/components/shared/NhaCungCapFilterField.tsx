import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X } from 'lucide-react';
import { nhaCungCapApi } from '../../lib/api';
import { textMatchesQuery } from '../../lib/searchText';
import type { NhaCungCap } from '../../types';

interface NhaCungCapFilterFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** `id` = lưu id NCC; `name` = lưu ten_nha_cung_cap (vd. ĐVSX) */
  valueMode?: 'id' | 'name';
  /** Danh sách cache (tùy chọn) — dropdown luôn tải lại từ API khi mở/tìm */
  options?: NhaCungCap[];
  placeholder?: string;
  className?: string;
  emptyLabel?: string;
  clearTitle?: string;
  /** Ô gọn trong bảng nhập Excel */
  dense?: boolean;
}

/** Ô lọc/chọn nhà cung cấp — tìm realtime từ API để luôn thấy NCC vừa thêm */
export default function NhaCungCapFilterField({
  value,
  onChange,
  valueMode = 'id',
  options = [],
  placeholder = 'Tìm nhà cung cấp...',
  className = 'min-w-[220px] sm:min-w-[280px]',
  emptyLabel = 'Không tìm thấy nhà cung cấp',
  clearTitle = 'Xóa lọc nhà cung cấp',
  dense = false,
}: NhaCungCapFilterFieldProps) {
  const [search, setSearch] = useState('');
  const [dropOpen, setDropOpen] = useState(false);
  const [results, setResults] = useState<NhaCungCap[]>([]);
  const [loading, setLoading] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);
  const selectedNameRef = useRef('');
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchIdRef = useRef(0);

  const matchValue = useCallback(
    (ncc: NhaCungCap) =>
      valueMode === 'name' ? ncc.ten_nha_cung_cap === value : String(ncc.id) === value,
    [value, valueMode],
  );

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) {
        setDropOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Đồng bộ tên khi đã chọn; không đụng ô tìm khi đang gõ (dropOpen)
  useEffect(() => {
    if (!value) {
      if (!dropOpen) {
        setSearch('');
        selectedNameRef.current = '';
      }
      return;
    }
    if (valueMode === 'name') {
      selectedNameRef.current = value;
      if (!dropOpen) setSearch(value);
      return;
    }
    const found =
      options.find((n) => String(n.id) === value) ||
      results.find((n) => String(n.id) === value);
    if (found) {
      selectedNameRef.current = found.ten_nha_cung_cap;
      if (!dropOpen) setSearch(found.ten_nha_cung_cap);
    }
  }, [value, valueMode, options, results, dropOpen]);

  const fetchResults = useCallback(async (q: string) => {
    const id = ++fetchIdRef.current;
    setLoading(true);
    try {
      const res = await nhaCungCapApi.list({
        search: q.trim() || undefined,
        limit: 30,
      });
      if (id !== fetchIdRef.current) return;
      setResults((res.data as NhaCungCap[]) || []);
    } catch {
      if (id !== fetchIdRef.current) return;
      const localQ = q.trim();
      const fallback = localQ
        ? options.filter((n) => textMatchesQuery(n.ten_nha_cung_cap, localQ))
        : options;
      setResults(fallback.slice(0, 30));
    } finally {
      if (id === fetchIdRef.current) setLoading(false);
    }
  }, [options]);

  function scheduleFetch(q: string) {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void fetchResults(q);
    }, 200);
  }

  function openDropdown() {
    setDropOpen(true);
    // Đã chọn: mở danh sách mới; đang gõ: giữ từ khóa hiện tại
    void fetchResults(value ? '' : search);
  }

  function selectNcc(ncc: NhaCungCap) {
    selectedNameRef.current = ncc.ten_nha_cung_cap;
    setSearch(ncc.ten_nha_cung_cap);
    onChange(valueMode === 'name' ? ncc.ten_nha_cung_cap : String(ncc.id));
    setDropOpen(false);
  }

  function clearSelection() {
    selectedNameRef.current = '';
    setSearch('');
    onChange('');
    setDropOpen(false);
  }

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const inputClass = dense
    ? `w-full text-xs pl-7 pr-7 py-1 border border-teal-200 rounded focus:outline-none focus:border-teal-500 bg-white ${
        value ? 'border-green-400 ring-1 ring-green-400/25' : ''
      }`
    : `input-field text-sm pl-8 pr-8 w-full ${value ? 'border-green-400 ring-1 ring-green-400/25' : ''}`;

  return (
    <div className={`relative ${className}`} ref={dropRef}>
      <div className="relative">
        <Search
          className={`absolute top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none ${
            dense ? 'left-2 w-3 h-3' : 'left-2.5 w-3.5 h-3.5'
          }`}
        />
        <input
          type="text"
          value={search}
          onChange={(e) => {
            const v = e.target.value;
            setSearch(v);
            if (value && v !== selectedNameRef.current) onChange('');
            setDropOpen(true);
            scheduleFetch(v);
          }}
          onFocus={openDropdown}
          className={inputClass}
          placeholder={placeholder}
        />
        {search && (
          <button
            type="button"
            onClick={clearSelection}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            title={clearTitle}
          >
            <X className={dense ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          </button>
        )}
      </div>
      {dropOpen && (
        <div
          className={`absolute z-50 top-full left-0 right-0 mt-0.5 bg-white border rounded shadow-lg overflow-y-auto ${
            dense ? 'border-teal-200 max-h-40 min-w-[180px]' : 'border-gray-200 rounded-lg mt-1 max-h-52'
          }`}
        >
          {loading && results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400">Đang tải...</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400">{emptyLabel}</div>
          ) : (
            results.map((ncc) => (
              <button
                key={ncc.id}
                type="button"
                className={`w-full text-left transition-colors ${
                  dense
                    ? `px-2 py-1.5 text-xs text-gray-800 hover:bg-teal-50 ${matchValue(ncc) ? 'bg-teal-50 font-medium' : ''}`
                    : `px-3 py-2 text-sm hover:bg-blue-50 ${matchValue(ncc) ? 'bg-blue-50 font-medium' : ''}`
                }`}
                onClick={() => selectNcc(ncc)}
              >
                {ncc.ten_nha_cung_cap}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
