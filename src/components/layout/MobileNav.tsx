import { NavLink } from 'react-router-dom';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/auth';
import { useLocation } from 'react-router-dom';
import { visibleNavGroups } from '../../lib/navMenu';

interface MobileNavProps {
  open: boolean;
  onClose: () => void;
}

export default function MobileNav({ open, onClose }: MobileNavProps) {
  const location = useLocation();
  const isAdmin = useAuthStore((s) => s.isAdmin());
  const groups = visibleNavGroups(isAdmin);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={onClose} />
          <div className="fixed left-0 top-0 bottom-0 w-72 bg-sidebar-bg animate-slide-in">
            <div className="flex items-center justify-between h-16 px-6 border-b border-slate-700">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-primary-600 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold text-sm">PG</span>
                </div>
                <h1 className="text-white font-semibold text-sm">Phạm Gia</h1>
              </div>
              <button onClick={onClose} className="text-sidebar-text hover:text-white">
                <X size={20} />
              </button>
            </div>

            <nav className="overflow-y-auto py-3 px-3 h-[calc(100%-4rem)] scrollbar-thin">
              <div className="flex flex-col gap-3">
                {groups.map((group, index) => (
                  <div
                    key={group.title ?? group.items[0]?.to ?? index}
                    className={cn(index > 0 && 'border-t border-slate-700 pt-3')}
                  >
                    {group.title && (
                      <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {group.title}
                      </p>
                    )}
                    <ul className="space-y-1">
                      {group.items.map((item) => (
                        <li key={item.to}>
                          <NavLink
                            to={item.to}
                            onClick={onClose}
                            className={({ isActive }) => {
                              const active = isActive || Boolean(item.match?.(location.pathname));
                              return cn(
                                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                                active
                                  ? 'bg-sidebar-active text-sidebar-text-active'
                                  : 'text-sidebar-text hover:bg-sidebar-hover hover:text-white',
                              );
                            }}
                          >
                            <item.icon size={18} />
                            <span>{item.label}</span>
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
