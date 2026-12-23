import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  FileText,
  BookOpen,
  Truck,
  Banknote,
  Receipt,
  BookMarked,
  FileInput,
  PackagePlus,
  Package,
  Warehouse,
  Table2,
  LineChart,
  Settings,
} from 'lucide-react';
import { isDanhMucPath } from './danhMucNav';

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  match?: (pathname: string) => boolean;
  adminOnly?: boolean;
};

export type NavGroup = {
  /** Tiêu đề nhóm — chỉ là nhãn, không phải liên kết. */
  title?: string;
  items: NavItem[];
};

/**
 * Menu sidebar dùng chung cho desktop và mobile.
 * Dashboard đứng đầu, Danh mục ngay dưới (không nhóm), Cài đặt đứng cuối.
 */
export const navGroups: NavGroup[] = [
  {
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/danh-muc/khach-hang', label: 'Danh mục', icon: BookMarked, match: isDanhMucPath },
    ],
  },
  {
    title: 'Bán hàng',
    items: [
      { to: '/bao-gia', label: 'Báo giá', icon: FileText },
      { to: '/hop-dong', label: 'Hợp đồng bán', icon: BookOpen },
      { to: '/phieu-giao-hang', label: 'Phiếu giao hàng', icon: Truck },
    ],
  },
  {
    title: 'Mua hàng',
    items: [
      { to: '/hop-dong-mua', label: 'Hợp đồng mua', icon: BookMarked },
      { to: '/phieu-nhap-hang', label: 'Phiếu nhập hàng', icon: PackagePlus },
      { to: '/hoa-don-nhap', label: 'Hóa đơn nhập', icon: FileInput },
    ],
  },
  {
    title: 'Kho',
    items: [
      { to: '/vat-tu', label: 'Vật tư', icon: Package },
      { to: '/bao-cao-ton-kho', label: 'Báo cáo tồn kho', icon: Warehouse },
    ],
  },
  {
    title: 'Tài chính',
    items: [
      { to: '/dong-tien', label: 'Dòng tiền', icon: Banknote },
      { to: '/cong-no', label: 'Công nợ', icon: Receipt },
    ],
  },
  {
    title: 'Báo cáo',
    items: [
      { to: '/bang-chi-tiet', label: 'Bảng chi tiết', icon: Table2 },
      { to: '/phan-tich-dong-tien', label: 'Phân tích dòng tiền', icon: LineChart },
    ],
  },
  {
    items: [{ to: '/cai-dat', label: 'Cài đặt', icon: Settings, adminOnly: true }],
  },
];

export function visibleNavGroups(isAdmin: boolean): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.adminOnly || isAdmin),
    }))
    .filter((group) => group.items.length > 0);
}
