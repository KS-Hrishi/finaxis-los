import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { api } from './api';
import { User } from './types';

interface Store { users: User[]; }

const Ctx = createContext<Store>({ users: [] });
export const useStore = () => useContext(Ctx);

// Provides the roster of users for assignment dropdowns. Mounted only after login.
export function StoreProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<User[]>([]);
  useEffect(() => { api.get<User[]>('/users').then(setUsers).catch(() => {}); }, []);
  return <Ctx.Provider value={{ users }}>{children}</Ctx.Provider>;
}
