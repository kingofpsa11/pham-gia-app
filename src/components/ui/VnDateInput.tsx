import { useRef } from 'react';
import { Calendar } from 'lucide-react';
import { isoToVN, vnToISO, todayVN } from '../../lib/utils';

interface VnDateInputProps {
  value: string;
  onChange: (vnDate: string) => void;
  className?: string;
  placeholder?: string;
}

/**
 * Hiển thị dd/mm/yyyy; click ô hoặc icon mở lịch native.
 * Dùng type=date phủ lên (opacity-0, đủ kích thước) — showPicker trên input ẩn/sr-only thường lỗi trên Chrome/Windows.
 */
export default function VnDateInput({
  value,
  onChange,
  className = 'input-field text-sm w-full',
  placeholder = 'dd/mm/yyyy',
}: VnDateInputProps) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const isoValue = vnToISO(value) || vnToISO(todayVN());

  function onPickerChange(iso: string) {
    if (!iso) return;
    onChange(isoToVN(iso));
  }

  function openCalendar() {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
        return;
      }
    } catch {
      /* fall through */
    }
    el.focus();
    el.click();
  }

  return (
    <div className="relative flex items-center gap-2">
      <div className="relative flex-1 min-w-0">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={className}
          placeholder={placeholder}
          maxLength={10}
          inputMode="numeric"
          autoComplete="off"
        />
        {/* Phủ toàn bộ ô ngày — click trực tiếp mở lịch native */}
        <input
          ref={pickerRef}
          type="date"
          value={isoValue}
          onChange={(e) => onPickerChange(e.target.value)}
          className="absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
          title="Chọn ngày"
          aria-label="Chọn ngày"
        />
      </div>
      <button
        type="button"
        onClick={openCalendar}
        className="relative z-20 flex items-center justify-center w-10 h-10 shrink-0 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:border-primary-400"
        title="Mở lịch"
        aria-label="Mở lịch chọn ngày"
      >
        <Calendar className="w-4 h-4 pointer-events-none" />
      </button>
    </div>
  );
}
