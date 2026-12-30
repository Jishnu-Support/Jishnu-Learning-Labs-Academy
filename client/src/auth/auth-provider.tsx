import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { api, ensureFreshAccessToken, SESSION_EXPIRED_EVENT } from '../lib/api';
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
      try {
        window.sessionStorage.setItem(
          'jll:session-expired-reason',
          'Your session ended because this account was signed in on another device/tab or expired. Sign in again to continue.',
        );
      } catch {
        // Session notice is optional when storage is unavailable.
      }
      queryClient.removeQueries({ predicate: (cachedQuery) => cachedQuery.queryKey[0] !== 'me' });
      queryClient.setQueryData(['me'], null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpiredSession);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpiredSession);
  }, [queryClient]);
  useEffect(() => {
    if (!query.data) return;
    const timer = window.setInterval(() => {
      void ensureFreshAccessToken();
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [query.data]);
  const logout = async () => {
    try {
      window.sessionStorage.setItem('jll:manual-logout', '1');
    } catch {
      // Optional when storage is unavailable.
    }
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
      queryClient.setQueryData(['me'], null);
    }
  };
  return <AuthContext.Provider value={{ user: query.data ?? null, loading: query.isLoading, logout }}>{children}</AuthContext.Provider>;
}
