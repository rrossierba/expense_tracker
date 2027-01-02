"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  api,
  clearCsrfToken,
  isTemporaryError,
  type SessionExpiredDetail,
} from "../../lib/api-client";
import { UNSAVED_DIALOG } from "../shared/modal";
import {
  AccountDeletionPayload,
  LoginCredentials,
  RegisterPayload,
  TwoFactorChallenge,
  User,
} from "../../types/auth";
import { useI18n } from "./i18n-provider";
import { useNotify } from "./notice-provider";

// "two_factor": the password was right, the code from the authenticator app is needed
export type LoginResult = "signed_in" | "two_factor";

/** Session state and actions exposed by {@link useAuth}. */
interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  /** The user has just signed out or deleted the account; not an expired session. */
  hasLeft: boolean;
  /** The session ended while a form was being filled in: `resume` keeps the page open. */
  isExpired: boolean;
  /** Why the session is still unknown, or null: the server could not answer. */
  sessionError: unknown;
  /** Asks for the session again, after a `sessionError`. */
  retrySession: () => Promise<void>;
  login: (credentials: LoginCredentials) => Promise<LoginResult>;
  verifyTwoFactor: (code: string) => Promise<void>;
  /** Signs the same user in again after the session expired, without leaving the page. */
  resume: (password: string) => Promise<LoginResult>;
  /** Gives up the expired session, and what was being written with it. */
  leave: () => void;
  register: (payload: RegisterPayload) => Promise<void>;
  /** Rejects, leaving the user signed in, if the server does not close the session. */
  logout: () => Promise<void>;
  /** Deletes the user with all their data and ends the session. */
  deleteUser: (payload: AccountDeletionPayload) => Promise<void>;
  refreshUserProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Holds the signed-in user for the whole app.
 *
 * On mount it asks the backend for the profile (the session lives in
 * HttpOnly cookies that JavaScript cannot read) and it clears the user when
 * the API client reports an expired session, unless a form has unsaved changes:
 * then the user can sign in again and the page stays open. If the server cannot
 * answer, the user stays as they are. The data loaded for a user is
 * dropped with them, so the next one never sees it. The interface follows the
 * language of the account.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionError, setSessionError] = useState<unknown>(null);
  const [hasLeft, setHasLeft] = useState(false);
  const [isExpired, setIsExpired] = useState(false);
  const router = useRouter();
  const { t, setLocale } = useI18n();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const userId = useRef<string | null>(null);
  // Tells the requests that wait for an expired session how it ended
  const endWait = useRef<((resumed: boolean) => void) | null>(null);

  const signIn = useCallback(
    (userData: User) => {
      // The session cookies can also change user from another tab
      const isSameUser = userId.current === userData.id;
      if (!isSameUser) queryClient.clear();
      userId.current = userData.id;
      endWait.current?.(isSameUser);
      endWait.current = null;
      setIsExpired(false);
      setUser(userData);
      setSessionError(null);
      setHasLeft(false);
      setLocale(userData.language);
    },
    [queryClient, setLocale]
  );

  const signOut = useCallback(() => {
    userId.current = null;
    endWait.current?.(false);
    endWait.current = null;
    setIsExpired(false);
    setUser(null);
    setSessionError(null);
    queryClient.clear();
  }, [queryClient]);

  const fetchUserProfile = useCallback(async (): Promise<User | null> => {
    try {
      const userData = await api.get<User>("/auth/me");
      signIn(userData);
      return userData;
    } catch (error) {
      if (isTemporaryError(error)) setSessionError(error);
      else signOut();
      return null;
    }
  }, [signIn, signOut]);

  useEffect(() => {
    // The session lives in HttpOnly cookies that JavaScript cannot read: ask
    // the backend who we are (it refreshes the session if needed).
    const initAuth = async () => {
      await fetchUserProfile();
      setIsLoading(false);
    };

    initAuth();
  }, [fetchUserProfile]);

  const retrySession = async () => {
    setIsLoading(true);
    await fetchUserProfile();
    setIsLoading(false);
  };

  useEffect(() => {
    // ProtectedRoute sends the user to /login once `user` is null; public
    // pages such as /register stay where they are.
    const handleExpired = (event: Event) => {
      if (userId.current && document.querySelector(UNSAVED_DIALOG)) {
        (event as CustomEvent<SessionExpiredDetail>).detail.resumed = new Promise((resolve) => {
          endWait.current = resolve;
        });
        setIsExpired(true);
        return;
      }
      if (userId.current) notify(t.notices.sessionExpired);
      signOut();
    };
    window.addEventListener("auth:expired", handleExpired);
    return () => window.removeEventListener("auth:expired", handleExpired);
  }, [notify, signOut, t]);

  const requestLogin = async (credentials: LoginCredentials): Promise<LoginResult> => {
    // The backend sets the session cookies and returns the user profile, or
    // (202) asks for the second factor before starting the session
    const data = await api.post<User | TwoFactorChallenge>("/auth/login", credentials, {
      skipAuth: true,
    });
    if ("two_factor_required" in data) {
      return "two_factor";
    }
    signIn(data);
    return "signed_in";
  };

  const login = async (credentials: LoginCredentials): Promise<LoginResult> => {
    setIsLoading(true);
    try {
      return await requestLogin(credentials);
    } finally {
      setIsLoading(false);
    }
  };

  const verifyTwoFactor = async (code: string) => {
    // The short-lived login ticket travels in an HttpOnly cookie
    const userData = await api.post<User>("/auth/login/2fa", { code }, { skipAuth: true });
    signIn(userData);
  };

  // Without isLoading, which would close the page and its form
  const resume = (password: string) => requestLogin({ email: user?.email ?? "", password });

  const leave = () => {
    setHasLeft(true);
    signOut();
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
    // Revokes the session server-side and clears the cookies, which JavaScript
    // cannot do: if it fails the session is still open, and the user must know
    await api.post("/auth/logout", undefined, { skipAuth: true });
    clearCsrfToken();
    setHasLeft(true);
    signOut();
    router.push("/login");
  };

  const deleteUser = async (payload: AccountDeletionPayload) => {
    await api.post("/auth/delete-account", payload);
    clearCsrfToken();
    setHasLeft(true);
    signOut();
    router.push("/login");
    notify(t.notices.userDeleted);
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
        hasLeft,
        isExpired,
        sessionError,
        retrySession,
        login,
        verifyTwoFactor,
        resume,
        leave,
        register,
        logout,
        deleteUser,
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

