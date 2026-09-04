import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api, tokenStore, setUnauthorizedHandler } from './api';
import { User, Permissions } from './types';

const NO_PERMS: Permissions = { createCase: false, deleteAny: false, manageUsers: false, approve: false, reject: false };

interface Auth {
  user: User | null;
  perms: Permissions;
  ready: boolean;
  error: string;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Auth>({ user: null, perms: NO_PERMS, ready: false, error: '', login: async () => {}, logout: () => {}, refresh: async () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [perms, setPerms] = useState<Permissions>(NO_PERMS);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setUnauthorizedHandler(() => { setUser(null); setPerms(NO_PERMS); });
    const token = tokenStore.get();
    if (!token) { setReady(true); return; }
    api.get<{ user: User; permissions: Permissions }>('/auth/me')
      .then((r) => { setUser(r.user); setPerms(r.permissions || NO_PERMS); })
      .catch(() => { tokenStore.clear(); setUser(null); })
      .finally(() => setReady(true));
  }, []);

  const login = async (email: string, password: string) => {
    setError('');
    try {
      const r = await api.post<{ token: string; user: User; permissions: Permissions }>('/auth/login', { email, password });
      tokenStore.set(r.token);
      setUser(r.user);
      setPerms(r.permissions || NO_PERMS);
    } catch (e: any) {
      setError(e.message || 'Login failed');
      throw e;
    }
  };

  const logout = () => { tokenStore.clear(); setUser(null); setPerms(NO_PERMS); };

  // re-read the current user (e.g. after a forced password change clears the flag)
  const refresh = async () => {
    const r = await api.get<{ user: User; permissions: Permissions }>('/auth/me');
    setUser(r.user);
    setPerms(r.permissions || NO_PERMS);
  };

  return <Ctx.Provider value={{ user, perms, ready, error, login, logout, refresh }}>{children}</Ctx.Provider>;
}
