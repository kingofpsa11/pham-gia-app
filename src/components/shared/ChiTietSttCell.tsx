import { ArrowUp, GripVertical, Plus } from 'lucide-react';
import type { DragEventHandler } from 'react';

interface ChiTietSttCellProps {
  index: number;
  onInsertBefore: () => void;
  onInsertAfter: () => void;
  dragHandleProps?: {
    draggable: boolean;
    onDragStart: DragEventHandler<HTMLButtonElement>;
    onDragEnd: DragEventHandler<HTMLButtonElement>;
  };
}

/** Cột STT: kéo thả · thêm dòng · số thứ tự. */
export default function ChiTietSttCell({
  index,
  onInsertBefore,
  onInsertAfter,
  dragHandleProps,
}: ChiTietSttCellProps) {
  const btnCls =
    'p-1 rounded-md border opacity-0 group-hover:opacity-100 transition-opacity shadow-sm';

  return (
    <td className="px-0.5 py-0.5 align-middle w-[3.25rem]">
      <div className="flex items-center justify-center gap-px">
        {dragHandleProps && (
          <button
            type="button"
            title="Kéo để sắp xếp"
            className="cursor-grab active:cursor-grabbing p-0.5 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 touch-none"
            {...dragHandleProps}
          >
            <GripVertical className="w-3 h-3" strokeWidth={2.25} />
          </button>
        )}
        <div className="flex flex-col items-center gap-px shrink-0">
          <button
            type="button"
            onClick={onInsertBefore}
            title="Thêm dòng phía trên"
            className={`${btnCls} bg-sky-100 text-sky-700 border-sky-200/80 hover:bg-sky-200 hover:text-sky-800`}
          >
            <ArrowUp className="w-3 h-3" strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={onInsertAfter}
            title="Thêm dòng bên dưới"
            className={`${btnCls} bg-emerald-100 text-emerald-700 border-emerald-200/80 hover:bg-emerald-200 hover:text-emerald-800`}
          >
            <Plus className="w-3 h-3" strokeWidth={2.5} />
          </button>
        </div>
        <span className="shrink-0 inline-flex items-center justify-center min-w-[1.15rem] h-5 px-1 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[10px] font-bold tabular-nums">
          {index}
        </span>
      </div>
    </td>
  );
}
