import type { ReactNode } from 'react';

export interface EntityInfoField {
  label: string;
  value: ReactNode;
  /** Trên mobile chiếm cả hàng (vd. thư mục Drive) */
  fullWidth?: boolean;
}

interface EntityInfoPanelProps {
  /** Bỏ title khi thông tin đã có ở tiêu đề trang */
  title?: string;
  fields: EntityInfoField[];
  /** Gắn dưới header, không dùng card lớn */
  embedded?: boolean;
}

/** Khối thông tin dạng nhãn: giá trị — gọn trên mobile, xếp hàng trên desktop. */
export default function EntityInfoPanel({ title, fields, embedded = false }: EntityInfoPanelProps) {
  const body = (
    <>
      {/* Mobile: mỗi dòng nhãn trái / giá trị phải — dùng hết chiều ngang */}
      <div className={`sm:hidden divide-y divide-gray-100 ${embedded ? 'px-3' : 'px-3'}`}>
        {fields.map((field, index) => (
          <div
            key={`${field.label}-${index}`}
            className="flex items-start justify-between gap-3 py-2 text-sm"
          >
            <span className="text-gray-500 shrink-0">{field.label}</span>
            <span className="font-semibold text-gray-900 text-right min-w-0 break-words">
              {field.value}
            </span>
          </div>
        ))}
      </div>

      {/* Desktop: gói linh hoạt */}
      <div
        className={`hidden sm:flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm ${
          embedded ? 'px-3 py-2' : 'px-4 py-2.5'
        }`}
      >
        {fields.map((field, index) => (
          <div
            key={`${field.label}-${index}`}
            className="inline-flex items-center gap-1.5 min-w-0 max-w-full"
          >
            <span className="text-gray-500 whitespace-nowrap">{field.label}:</span>
            <span className="font-semibold text-gray-900 min-w-0">{field.value}</span>
          </div>
        ))}
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="rounded-lg border border-gray-200 bg-gray-50 overflow-hidden">
        {title ? (
          <div className="px-3 py-1.5 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-700">{title}</h2>
          </div>
        ) : null}
        {body}
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      {title ? (
        <div className="px-3 sm:px-4 py-2 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        </div>
      ) : null}
      {body}
    </div>
  );
}
