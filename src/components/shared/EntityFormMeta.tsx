import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** Vùng meta phía trên form báo giá / hợp đồng */
export function EntityFormMetaSection({ children, dense = false }: { children: ReactNode; dense?: boolean }) {
  return (
    <div
      className={cn(
        'border-b border-gray-100 bg-gray-50/40',
        dense ? 'px-3 py-3 sm:px-4 sm:py-3' : 'px-4 py-4 sm:px-5 sm:py-5',
      )}
    >
      <div className={dense ? 'space-y-2.5' : 'space-y-4'}>{children}</div>
    </div>
  );
}

interface EntityFormMetaRowProps {
  children: ReactNode;
  /**
   * 'end' (mặc định): canh đáy — dùng khi trong hàng có ô không có nhãn (vd. EntityFormVersionBadge).
   * 'start': canh trên — mọi nhãn nằm cùng 1 dòng, các ô nhập thẳng hàng kể cả khi 1 ô có thêm dòng gợi ý.
   */
  align?: 'start' | 'end';
  dense?: boolean;
  className?: string;
}

/** Một hàng field — lưới 12 cột trên màn hình lớn (có thể đổi số cột qua className, vd. 3xl:grid-cols-[...]) */
export function EntityFormMetaRow({ children, align = 'end', dense = false, className }: EntityFormMetaRowProps) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12',
        dense ? 'gap-x-3 gap-y-2' : 'gap-x-4 gap-y-3',
        align === 'start' ? 'lg:items-start' : 'lg:items-end',
        className,
      )}
    >
      {children}
    </div>
  );
}

interface EntityFormFieldProps {
  label: string;
  required?: boolean;
  /** Ví dụ: lg:col-span-5 */
  className?: string;
  children: ReactNode;
}

export function EntityFormField({ label, required, className = 'lg:col-span-3', children }: EntityFormFieldProps) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label className="block text-xs font-medium text-gray-600 mb-1.5">
        {label}
        {required ? <span className="text-red-500 ml-0.5">*</span> : null}
      </label>
      {children}
    </div>
  );
}

/** Ô phiên bản chỉ đọc */
export function EntityFormVersionBadge({ value }: { value: string | number }) {
  return (
    <div
      className="h-10 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-sm font-semibold text-primary-700 tabular-nums"
      title="Phiên bản"
    >
      PB{value}
    </div>
  );
}
