import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';

interface ChiTietRowActionsProps {
  canMoveUp: boolean;
  canMoveDown: boolean;
  canRemove: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}

/** Nút di chuyển lên/xuống và xóa dòng sản phẩm. */
export default function ChiTietRowActions({
  canMoveUp,
  canMoveDown,
  canRemove,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ChiTietRowActionsProps) {
  const moveCls =
    'p-1 rounded text-gray-300 hover:text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-20 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-gray-300';

  return (
    <div className="inline-flex items-center justify-center gap-0.5">
      <button
        type="button"
        onClick={onMoveUp}
        disabled={!canMoveUp}
        className={moveCls}
        title="Di chuyển lên"
      >
        <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={onMoveDown}
        disabled={!canMoveDown}
        className={moveCls}
        title="Di chuyển xuống"
      >
        <ChevronDown className="w-3.5 h-3.5" strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={onRemove}
        disabled={!canRemove}
        className="p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-20 disabled:cursor-not-allowed"
        title="Xóa dòng"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
