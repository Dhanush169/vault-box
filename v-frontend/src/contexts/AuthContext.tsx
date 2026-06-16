import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { AuthResponse } from "@shared/api";

interface User {
  id: number;
  email: string;
  is_admin?: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;  // Access token (in memory only, NOT localStorage)
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const REFRESH_INTERVAL_MS = 9 * 60 * 1000; // 9 minutes (access token is 10 min)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  // Access token lives ONLY in React state — never written to localStorage
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Helpers ──────────────────────────────────────────────────────────────

  const clearSession = () => {
    setToken(null);
    setUser(null);
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  };

  const applySession = (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    scheduleRefresh();
  };

  const scheduleRefresh = () => {
    if (refreshTimerRef.current) clearInterval(refreshTimerRef.current);
    refreshTimerRef.current = setInterval(async () => {
      await silentRefresh();
    }, REFRESH_INTERVAL_MS);
  };

  // Calls /api/auth/refresh with the HttpOnly cookie — gets a new access token
  const silentRefresh = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "include", // sends the HttpOnly refresh token cookie
      });
      if (!res.ok) {
        clearSession();
        return false;
      }
      const data = await readJsonSafe<AuthResponse>(res);
      if (!data) {
        clearSession();
        return false;
      }
      setToken(data.token);
      setUser(data.user);
      return true;
    } catch {
      clearSession();
      return false;
    }
  };

  // ── On mount: try to restore session via refresh token cookie ─────────────

  useEffect(() => {
    silentRefresh().finally(() => setIsLoading(false));
    return () => {
      if (refreshTimerRef.current) clearInterval(refreshTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Auth actions ──────────────────────────────────────────────────────────

  const login = async (email: string, password: string) => {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include", // important — allows server to set HttpOnly cookie
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const error = await readJsonSafe<{ error?: string; unverified?: boolean; email?: string }>(response);
      const err = new Error(error?.error || `Login failed (${response.status})`) as any;
      err.unverified = error?.unverified;
      err.email = error?.email;
      throw err;
    }

    const data = await readJsonSafe<AuthResponse>(response);
    if (!data) throw new Error("Login failed: invalid server response");

    applySession(data.token, data.user);
  };

  const signup = async (email: string, password: string) => {
    const response = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const error = await readJsonSafe<any>(response);
      throw new Error(
        error?.error?.[0]?.message || error?.error || `Signup failed (${response.status})`
      );
    }

    // Signup doesn't auto-login — user must verify email first
    const data = await readJsonSafe<any>(response);
    if (!data) throw new Error("Signup failed: invalid server response");
    // Return the message so the caller can show it
    return data;
  };

  const logout = async () => {
    try {
      // Tell the server to blacklist the access token + delete the refresh token
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch {
      // Proceed with client-side cleanup even if server call fails
    } finally {
      clearSession();
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
