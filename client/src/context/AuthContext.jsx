import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiGet, AUTH_CHANGE_EVENT } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const refreshSession = useCallback(async () => {
    const currentRequestId = ++requestId.current;
    const token = localStorage.getItem('zenova_token');
    if (!token) {
      setUser(null);
      setError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const result = await apiGet('/api/users/me');
      if (currentRequestId === requestId.current) setUser(result.user);
    } catch (requestError) {
      if (currentRequestId === requestId.current) {
        setUser(null);
        setError(requestError.message);
      }
    } finally {
      if (currentRequestId === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
    window.addEventListener(AUTH_CHANGE_EVENT, refreshSession);
    window.addEventListener('storage', refreshSession);
    return () => {
      requestId.current += 1;
      window.removeEventListener(AUTH_CHANGE_EVENT, refreshSession);
      window.removeEventListener('storage', refreshSession);
    };
  }, [refreshSession]);

  return (
    <AuthContext.Provider value={{ user, loading, error, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
