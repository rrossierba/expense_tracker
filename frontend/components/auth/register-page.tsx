"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MIN_PASSWORD_LENGTH } from "../../lib/password";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { LanguageSelect } from "../shared/language-select";
import { Wallet, Lock, Mail, Eye, EyeOff, Loader2, AlertCircle, Coins } from "lucide-react";

/** Base currencies offered here; the settings have them all. */
const BASE_CURRENCIES = ["EUR", "USD", "GBP", "CHF"];

/**
 * Registration form with password confirmation and base currency; on success
 * the user is signed in and taken to the dashboard.
 */
export default function RegisterPage() {
  const { register, isAuthenticated, isLoading } = useAuth();
  const { locale, t, errorMessage, currencyLabel } = useI18n();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [baseCurrency, setBaseCurrency] = useState("EUR");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push("/");
    }
  }, [isAuthenticated, isLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t.auth.passwordTooShort(MIN_PASSWORD_LENGTH));
      return;
    }

    // Client-side check of two form fields, not a secret comparison.
    // eslint-disable-next-line security/detect-possible-timing-attacks
    if (password !== confirmPassword) {
      setError(t.auth.passwordMismatch);
      return;
    }

    setIsSubmitting(true);

    try {
      // Auto-detect timezone or fallback to UTC
      const detectedTimezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

      await register({
        email,
        password,
        base_currency: baseCurrency,
        timezone: detectedTimezone,
        language: locale,
      });
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-panel px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-8 rounded-2xl bg-surface p-8 shadow-xl border border-line">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-action text-on-action">
            <Wallet className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-ink">
            {t.auth.registerTitle}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t.auth.registerIntro}
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl bg-danger/10 p-3.5 text-sm font-medium text-danger">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wider text-ink"
            >
              {t.common.email}
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Mail className="h-5 w-5 text-muted" />
              </div>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.auth.emailPlaceholder}
                className="block w-full rounded-xl border border-control pl-10 pr-3 py-2.5 text-sm text-ink placeholder:text-muted transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="baseCurrency"
              className="block text-xs font-semibold uppercase tracking-wider text-ink"
            >
              {t.common.baseCurrency}
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Coins className="h-5 w-5 text-muted" />
              </div>
              <select
                id="baseCurrency"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value)}
                className="block w-full rounded-xl border border-control pl-10 pr-3 py-2.5 text-sm text-ink transition bg-surface"
              >
                {BASE_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {currencyLabel(code)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wider text-ink"
            >
              {t.auth.passwordWithMin(MIN_PASSWORD_LENGTH)}
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Lock className="h-5 w-5 text-muted" />
              </div>
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="block w-full rounded-xl border border-control pl-10 pr-10 py-2.5 text-sm text-ink placeholder:text-muted transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted hover:text-ink transition"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" />
                ) : (
                  <Eye className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="block text-xs font-semibold uppercase tracking-wider text-ink"
            >
              {t.auth.confirmPassword}
            </label>
            <div className="relative mt-1.5 rounded-lg">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Lock className="h-5 w-5 text-muted" />
              </div>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="block w-full rounded-xl border border-control pl-10 pr-3 py-2.5 text-sm text-ink placeholder:text-muted transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex w-full items-center justify-center rounded-xl bg-action px-4 py-3 text-sm font-semibold text-on-action hover:bg-action-hover disabled:opacity-60 transition"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t.auth.registering}
              </>
            ) : (
              t.auth.register
            )}
          </button>
        </form>

        <div className="text-center text-sm text-muted">
          {t.auth.haveAccount}{" "}
          <Link
            href="/login"
            className="font-semibold text-action hover:text-action-hover transition"
          >
            {t.auth.loginLink}
          </Link>
        </div>

        <LanguageSelect />
      </div>
    </div>
  );
}

