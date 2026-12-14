import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const APP_NAME = 'Phạm Gia';

/** Khớp prefix dài trước (đường dẫn cụ thể hơn). */
const TITLE_RULES: Array<{ test: (path: string) => boolean; title: string }> = [
  { test: (p) => p === '/login', title: 'Đăng nhập' },
  { test: (p) => p === '/dashboard' || p === '/', title: 'Dashboard' },
  { test: (p) => p.startsWith('/danh-muc/khach-hang'), title: 'Khách hàng' },
  { test: (p) => p.startsWith('/danh-muc/nha-cung-cap'), title: 'Nhà cung cấp' },
  { test: (p) => p.startsWith('/danh-muc/tai-khoan'), title: 'Tài khoản' },
  { test: (p) => p.startsWith('/danh-muc'), title: 'Danh mục' },
  { test: (p) => p === '/bao-gia/tao-moi', title: 'Tạo báo giá' },
  { test: (p) => p.startsWith('/bao-gia/'), title: 'Chi tiết báo giá' },
  { test: (p) => p.startsWith('/bao-gia'), title: 'Báo giá' },
  // hop-dong-mua trước hop-dong — tránh `/hop-dong` khớp nhầm `/hop-dong-mua`
  { test: (p) => p === '/hop-dong-mua/tao-moi', title: 'Tạo hợp đồng mua' },
  { test: (p) => p.startsWith('/hop-dong-mua/'), title: 'Chi tiết hợp đồng mua' },
  { test: (p) => p === '/hop-dong-mua', title: 'Hợp đồng mua' },
  { test: (p) => /\/hop-dong\/[^/]+\/phu-luc\/tao-moi/.test(p), title: 'Tạo phụ lục HĐ' },
  { test: (p) => /\/hop-dong\/[^/]+\/phu-luc\//.test(p), title: 'Phụ lục hợp đồng' },
  { test: (p) => p === '/hop-dong/tao-moi', title: 'Tạo hợp đồng bán' },
  { test: (p) => p.startsWith('/hop-dong/'), title: 'Chi tiết hợp đồng bán' },
  { test: (p) => p === '/hop-dong', title: 'Hợp đồng bán' },
  { test: (p) => p.startsWith('/phieu-giao-hang/'), title: 'Chi tiết phiếu giao' },
  { test: (p) => p.startsWith('/phieu-giao-hang'), title: 'Phiếu giao hàng' },
  { test: (p) => p.startsWith('/dong-tien'), title: 'Dòng tiền' },
  { test: (p) => p.startsWith('/cong-no'), title: 'Công nợ' },
  { test: (p) => p.startsWith('/chi-phi'), title: 'Chi phí' },
  { test: (p) => p.startsWith('/hoa-don-nhap'), title: 'Hóa đơn nhập' },
  { test: (p) => p.startsWith('/phieu-nhap-hang'), title: 'Phiếu nhập hàng' },
  { test: (p) => p.startsWith('/vat-tu'), title: 'Vật tư' },
  { test: (p) => p.startsWith('/bao-cao-ton-kho'), title: 'Báo cáo tồn kho' },
  { test: (p) => p.startsWith('/bang-chi-tiet'), title: 'Bảng chi tiết' },
  { test: (p) => p.startsWith('/phan-tich-dong-tien'), title: 'Phân tích dòng tiền' },
  { test: (p) => p.startsWith('/bao-cao'), title: 'Báo cáo' },
  { test: (p) => p.startsWith('/cai-dat'), title: 'Cài đặt' },
];

function titleForPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  const rule = TITLE_RULES.find((r) => r.test(path));
  return rule ? `${rule.title} · ${APP_NAME}` : APP_NAME;
}

/** Đặt title tab trình duyệt theo module đang mở. */
export default function DocumentTitle() {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = titleForPath(pathname);
  }, [pathname]);

  return null;
}
