import { create } from 'zustand';
import type { UserProfile } from '../types';
import { apiFetch } from '../lib/apiFetch';

const USER_KEY = 'user';

interface LoginApiUser {
  id: number | string;
  email: string;
  role: 'admin' | 'staff';
  full_name?: string;
  ten?: string;
}

interface AuthState {
  user: UserProfile | null;
  session: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: UserProfile | null) => void;
  isAdmin: () => boolean;
  initialize: () => Promise<void>;
}

function mapApiUserToProfile(apiUser: LoginApiUser): UserProfile {
  return {
    id: String(apiUser.id),
    email: apiUser.email,
    role: apiUser.role,
    ten: apiUser.full_name ?? apiUser.ten ?? '',
  };
}

function clearStoredAuth() {
  localStorage.removeItem('token');
  localStorage.removeItem(USER_KEY);
}

function persistUser(user: UserProfile) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: false,
  loading: true,

  login: async (email: string, password: string) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.error || data.message || 'Đăng nhập thất bại');
    }

    const apiUser = data.user as LoginApiUser | undefined;
    if (!apiUser) {
      throw new Error('Phản hồi đăng nhập không hợp lệ');
    }

    const user = mapApiUserToProfile(apiUser);
    localStorage.removeItem('token');
    persistUser(user);
    set({ session: true, user });
  },

  logout: async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // vẫn xóa state local
    }
    clearStoredAuth();
    set({ user: null, session: false });
  },

  setUser: (user) => set({ user }),

  isAdmin: () => get().user?.role === 'admin',

  initialize: async () => {
    try {
      // Dọn token cũ trong localStorage (đã chuyển sang cookie httpOnly)
      localStorage.removeItem('token');

      const res = await apiFetch('/api/auth/me');
      if (!res.ok) {
        clearStoredAuth();
        set({ user: null, session: false, loading: false });
        return;
      }

      const data = await res.json().catch(() => ({}));
      const apiUser = data.user as LoginApiUser | undefined;
      if (!apiUser) {
        clearStoredAuth();
        set({ user: null, session: false, loading: false });
        return;
      }

      const user = mapApiUserToProfile(apiUser);
      persistUser(user);
      set({ session: true, user, loading: false });
    } catch {
      clearStoredAuth();
      set({ user: null, session: false, loading: false });
    }
  },
}));
