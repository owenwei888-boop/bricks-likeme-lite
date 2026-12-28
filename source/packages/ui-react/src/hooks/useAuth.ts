import { useCallback, useState } from 'react';
import type { AuthState } from '../types.js';

const STORAGE_KEY = 'brickslikeme_clone_auth';

function loadInitial(): AuthState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { apiKey: '', provider: 'openai', model: 'gpt-4o-2024-11-20', savedAt: 0 };
}

export interface AuthApi {
  auth: AuthState;
  isAuthenticated: boolean;
  setAuth: (a: AuthState) => void;
  logout: () => void;
}

export function useAuth(): AuthApi {
  const [auth, setAuthState] = useState<AuthState>(loadInitial);

  const setAuth = useCallback((a: AuthState) => {
    const next: AuthState = {
      ...a,
      savedAt: a.savedAt !== undefined ? a.savedAt : Math.floor(Date.now() / 1000),
    };
    setAuthState(next);
    // setItem throws SecurityError when storage access is blocked (sandboxed
    // iframe, Safari private mode) — the panel must keep working in-memory.
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch { /* in-memory only */ }
  }, []);

  const logout = useCallback(() => {
    setAuthState({ apiKey: '', provider: 'openai', model: 'gpt-4o-2024-11-20', savedAt: 0 });
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch { /* in-memory only */ }
  }, []);

  return { auth, isAuthenticated: Boolean(auth.apiKey), setAuth, logout };
}
