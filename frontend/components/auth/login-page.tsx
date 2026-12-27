"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../providers/auth-provider";
import { isLoginExpired, twoFactorErrorMessage } from "../../lib/two-factor";
import {
  Wallet,
  Lock,
  Mail,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";

/**
 * Login form. When the account has 2FA enabled, a second step asks for the
 * authenticator code or a recovery code. Signed-in users go to the dashboard.
 */
export default function LoginPage() {
  const { login, verifyTwoFactor, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Second step, when the account has two-factor authentication enabled
  const [step, setStep] = useState<"credentials" | "code">("credentials");
  const [code, setCode] = useState("");
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push("/");
    }
  }, [isAuthenticated, isLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await login({ email, password });
      if (result === "two_factor") {
        setPassword("");
        setCode("");
        setStep("code");
      }
    } catch (err: unknown) {
      setError(twoFactorErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await verifyTwoFactor(code);
    } catch (err: unknown) {
      setError(twoFactorErrorMessage(err));
      setCode("");
      if (isLoginExpired(err)) {
        setStep("credentials");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const backToCredentials = () => {
    setError(null);
    setCode("");
    setUseRecoveryCode(false);
    setStep("credentials");
  };

  if (step === "code") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-12 sm:px-6 lg:px-8">
        <div className="w-full max-w-md space-y-8 rounded-2xl bg-white p-8 shadow-xl border border-gray-100">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-200">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-gray-900">
              Verifica in due passaggi
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {useRecoveryCode
                ? "Inserisci uno dei codici di recupero che hai salvato. Ogni codice vale una sola volta."
                : "Inserisci il codice a 6 cifre generato dalla tua app di autenticazione."}
            </p>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3.5 text-sm font-medium text-red-700 border border-red-200">
              <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form className="mt-6 space-y-4" onSubmit={handleCode}>
            <div>
              <label
                htmlFor="two-factor-code"
                className="block text-xs font-semibold uppercase tracking-wider text-gray-700"
              >
                {useRecoveryCode ? "Codice di recupero" : "Codice"}
              </label>
              <input
                id="two-factor-code"
                name="code"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                inputMode={useRecoveryCode ? "text" : "numeric"}
                pattern={useRecoveryCode ? undefined : "[0-9 ]{6,7}"}
                maxLength={useRecoveryCode ? 32 : 7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={useRecoveryCode ? "xxxxx-xxxxx" : "123456"}
                className="mt-1.5 block w-full rounded-xl border border-gray-300 px-3 py-2.5 text-center font-mono text-lg tracking-widest text-gray-900 placeholder-gray-300 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-200 hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-60 transition"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Verifica in corso...
                </>
              ) : (
                "Verifica"
              )}
            </button>
          </form>

          <div className="flex flex-col items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCode("");
                setUseRecoveryCode(!useRecoveryCode);
              }}
              className="font-semibold text-emerald-600 hover:text-emerald-700 transition"
            >
              {useRecoveryCode
                ? "Usa il codice dell'app"
                : "Non hai l'app? Usa un codice di recupero"}
            </button>
            <button
              type="button"
              onClick={backToCredentials}
              className="text-gray-500 hover:text-gray-700 transition"
            >
              Torna all&apos;accesso
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-8 rounded-2xl bg-white p-8 shadow-xl border border-gray-100">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-200">
            <Wallet className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-gray-900">
            Bentornato
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Inserisci le tue credenziali per accedere al tuo Expense Tracker
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3.5 text-sm font-medium text-red-700 border border-red-200">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wider text-gray-700"
            >
              Email
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Mail className="h-5 w-5 text-gray-400" />
              </div>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@esempio.com"
                className="block w-full rounded-xl border border-gray-300 pl-10 pr-3 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wider text-gray-700"
            >
              Password
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Lock className="h-5 w-5 text-gray-400" />
              </div>
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="block w-full rounded-xl border border-gray-300 pl-10 pr-10 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Nascondi password" : "Mostra password"}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 transition"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" />
                ) : (
                  <Eye className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-200 hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-60 transition"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Accesso in corso...
              </>
            ) : (
              "Accedi"
            )}
          </button>
        </form>

        <div className="text-center text-sm text-gray-500">
          Non hai ancora un account?{" "}
          <Link
            href="/register"
            className="font-semibold text-emerald-600 hover:text-emerald-700 transition"
          >
            Registrati gratuitamente
          </Link>
        </div>
      </div>
    </div>
  );
}

