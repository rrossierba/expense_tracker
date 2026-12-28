"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, clearCsrfToken } from "../../lib/api-client";
import {
  LoginCredentials,
  RegisterPayload,
  TwoFactorChallenge,
  User,
} from "../../types/auth";
import { useI18n } from "./i18n-provider";

// "two_factor": the password was right, the code from the authenticator app is needed
export type LoginResult = "signed_in" | "two_factor";

/** Session state and actions exposed by {@link useAuth}. */
interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (credentials: LoginCredentials) => Promise<LoginResult>;
  verifyTwoFactor: (code: string) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  refreshUserProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Holds the signed-in user for the whole app.
 *
 * On mount it asks the backend for the profile (the session lives in
 * HttpOnly cookies that JavaScript cannot read) and it clears the user when
 * the API client reports an expired session. The interface follows the
 * language of the account.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const router = useRouter();
  const { setLocale } = useI18n();

  const signIn = useCallback(
    (userData: User) => {
      setUser(userData);
      setLocale(userData.language);
    },
    [setLocale]
  );

  const fetchUserProfile = useCallback(async (): Promise<User | null> => {
    try {
      const userData = await api.get<User>("/auth/me");
      signIn(userData);
      return userData;
    } catch {
      setUser(null);
      return null;
    }
  }, [signIn]);

  useEffect(() => {
    // The session lives in HttpOnly cookies that JavaScript cannot read: ask
    // the backend who we are (it refreshes the session if needed).
    const initAuth = async () => {
      await fetchUserProfile();
      setIsLoading(false);
    };

    initAuth();
  }, [fetchUserProfile]);

  useEffect(() => {
    // ProtectedRoute sends the user to /login once `user` is null; public
    // pages such as /register stay where they are.
    const handleExpiredSession = () => {
      setUser(null);
    };

    window.addEventListener("auth:expired", handleExpiredSession);
    return () => window.removeEventListener("auth:expired", handleExpiredSession);
  }, []);

  const login = async (credentials: LoginCredentials): Promise<LoginResult> => {
    setIsLoading(true);
    try {
      // The backend sets the session cookies and returns the user profile, or
      // (202) asks for the second factor before starting the session
      const data = await api.post<User | TwoFactorChallenge>("/auth/login", credentials, {
        skipAuth: true,
      });
      if ("two_factor_required" in data) {
        return "two_factor";
      }
      signIn(data);
      router.push("/");
      return "signed_in";
    } finally {
      setIsLoading(false);
    }
  };

  const verifyTwoFactor = async (code: string) => {
    // The short-lived login ticket travels in an HttpOnly cookie
    const userData = await api.post<User>("/auth/login/2fa", { code }, { skipAuth: true });
    signIn(userData);
    router.push("/");
  };

  const register = async (payload: RegisterPayload) => {
    setIsLoading(true);
    try {
      await api.post<User>("/auth/register", payload, {
        skipAuth: true,
      });
      // Automatically login after successful registration
      await login({
        email: payload.email,
        password: payload.password,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      // Revokes the session server-side and clears the cookies
      await api.post("/auth/logout", undefined, { skipAuth: true });
    } catch {
      // Log out locally even if the server cannot be reached
    }
    clearCsrfToken();
    setUser(null);
    router.push("/login");
  };

  const refreshUserProfile = async () => {
    if (user) {
      await fetchUserProfile();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        login,
        verifyTwoFactor,
        register,
        logout,
        refreshUserProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Session state and actions of the {@link AuthProvider}.
 *
 * @throws {Error} If used outside an `AuthProvider`.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

