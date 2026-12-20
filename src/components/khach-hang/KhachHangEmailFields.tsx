import { Plus, Trash2 } from 'lucide-react';

interface KhachHangEmailFieldsProps {
  emails: string[];
  onChange: (emails: string[]) => void;
}

export default function KhachHangEmailFields({ emails, onChange }: KhachHangEmailFieldsProps) {
  const rows = emails.length ? emails : [''];

  function updateAt(index: number, value: string) {
    onChange(rows.map((email, i) => (i === index ? value : email)));
  }

  function removeAt(index: number) {
    const next = rows.filter((_, i) => i !== index);
    onChange(next.length ? next : ['']);
  }

  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
      <div className="space-y-2">
        {rows.map((email, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => updateAt(index, e.target.value)}
              className="input-field w-full"
              placeholder={index === 0 ? 'Nhập email' : 'Nhập email khác'}
            />
            <button
              type="button"
              onClick={() => removeAt(index)}
              className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
              title="Xóa email"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange([...rows, ''])}
        className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:text-primary-700"
      >
        <Plus className="w-4 h-4" />
        Thêm email
      </button>
      <p className="mt-1 text-xs text-gray-500">
        Email đầu tiên là email chính, dùng ở hợp đồng, báo giá và các trang khác.
      </p>
    </div>
  );
}
