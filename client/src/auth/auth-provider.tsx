import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { api, SESSION_EXPIRED_EVENT } from '../lib/api';
import { AuthContext, type CurrentUser } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: CurrentUser }>('/auth/me').then((data) => data.user),
    retry: false,
  });
  useEffect(() => {
    const handleExpiredSession = () => {
      queryClient.removeQueries({ predicate: (cachedQuery) => cachedQuery.queryKey[0] !== 'me' });
      queryClient.setQueryData(['me'], null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpiredSession);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpiredSession);
  }, [queryClient]);
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      queryClient.setQueryData(['me'], null);
    }
  };
  return <AuthContext.Provider value={{ user: query.data ?? null, loading: query.isLoading, logout }}>{children}</AuthContext.Provider>;
}
