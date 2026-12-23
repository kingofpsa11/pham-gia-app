import { NavLink, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/auth';
import { visibleNavGroups, type NavItem } from '../../lib/navMenu';

function vietTat(label: string): string {
  return label
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase('vi'))
    .join('');
}

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

function SidebarLink({
  item,
  collapsed,
  pathname,
}: {
  item: NavItem;
  collapsed: boolean;
  pathname: string;
}) {
  return (
    <NavLink
      to={item.to}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) => {
        const active = isActive || Boolean(item.match?.(pathname));
        return cn(
          'flex rounded-lg text-sm font-medium transition-colors duration-150',
          collapsed
            ? 'flex-col items-center justify-center gap-1 px-0.5 py-2'
            : 'items-center gap-3 px-2.5 py-2.5',
          active
            ? 'bg-sidebar-active text-sidebar-text-active'
            : 'text-sidebar-text hover:bg-sidebar-hover hover:text-white',
        );
      }}
    >
      <item.icon size={18} className="flex-shrink-0" />
      {collapsed ? (
        <span className="text-[10px] font-bold leading-none tracking-tight text-center">
          {vietTat(item.label)}
        </span>
      ) : (
        <span className="whitespace-nowrap">{item.label}</span>
      )}
    </NavLink>
  );
}

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const location = useLocation();
  const isAdmin = useAuthStore((s) => s.isAdmin());
  const groups = visibleNavGroups(isAdmin);

  return (
    <aside
      className={cn(
        'hidden lg:flex lg:flex-col h-screen fixed left-0 top-0 z-30 bg-sidebar-bg transition-all duration-300 ease-in-out',
        collapsed ? 'lg:w-16' : 'lg:w-64'
      )}
    >
      {/* Logo */}
      <div className="flex items-center h-16 px-3 border-b border-slate-700 overflow-hidden">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 bg-primary-600 rounded-lg flex items-center justify-center flex-shrink-0">
            <span className="text-white font-bold text-sm">PG</span>
          </div>
          <div
            className={cn(
              'transition-all duration-300 overflow-hidden',
              collapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
            )}
          >
            <h1 className="text-white font-semibold text-sm leading-tight whitespace-nowrap">Phạm Gia</h1>
            <p className="text-sidebar-text text-xs whitespace-nowrap">Quản lý kinh doanh</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto scrollbar-thin py-3 px-2">
        <div className="flex flex-col gap-3">
          {groups.map((group, index) => (
            <div
              key={group.title ?? group.items[0]?.to ?? index}
              className={cn(index > 0 && 'border-t border-slate-700 pt-3')}
            >
              {group.title && !collapsed && (
                <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {group.title}
                </p>
              )}
              {group.title && collapsed && (
                <p className="sr-only">{group.title}</p>
              )}
              <ul className="space-y-1">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <SidebarLink
                      item={item}
                      collapsed={collapsed}
                      pathname={location.pathname}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      {/* Footer + toggle */}
      <div className="px-2 py-3 border-t border-slate-700 flex flex-col gap-2">
        {!collapsed && (
          <p className="text-sidebar-text text-xs text-center">v1.0.0</p>
        )}
        <button
          onClick={onToggle}
          className="flex items-center justify-center w-full py-1.5 rounded-lg text-sidebar-text hover:bg-sidebar-hover hover:text-white transition-colors"
          title={collapsed ? 'Mở rộng' : 'Thu gọn'}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
    </aside>
  );
}
