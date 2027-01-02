"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CURRENCIES } from "../../lib/currencies";
import { MIN_PASSWORD_LENGTH, refusedField } from "../../lib/password";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { Field, FieldError, SelectInput, TextInput } from "../shared/form-controls";
import { AuthShell, PasswordInput, SubmitButton } from "./auth-shell";

/** Fields that can be refused; the names are also their ids. */
type FieldName = "email" | "password" | "confirmPassword";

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
  const [fieldError, setFieldError] = useState<{ field: FieldName; message: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.push("/");
    }
  }, [isAuthenticated, isLoading, router]);

  /** Show the error below its field and go back to it. */
  const refuse = (field: FieldName, message: string) => {
    setFieldError({ field, message });
    document.getElementById(field)?.focus();
  };
  const errorOf = (field: FieldName) =>
    fieldError?.field === field ? fieldError.message : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      refuse("password", t.auth.passwordTooShort(MIN_PASSWORD_LENGTH));
      return;
    }

    // Client-side check of two form fields, not a secret comparison.
    // eslint-disable-next-line security/detect-possible-timing-attacks
    if (password !== confirmPassword) {
      refuse("confirmPassword", t.auth.passwordMismatch);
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
      const field = refusedField(err);
      if (field) refuse(field, errorMessage(err));
      else setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.registerTitle}
      intro={t.auth.registerIntro}
      error={error}
      footer={
        <>
          {t.auth.haveAccount}{" "}
          <Link
            href="/login"
            className="font-semibold text-action transition-colors hover:text-action-hover"
          >
            {t.auth.loginLink}
          </Link>
        </>
      }
    >
      {/* "post" keeps what is typed out of the address, whatever sends the form */}
      <form method="post" className="space-y-5" onSubmit={handleSubmit}>
        <div>
          <Field label={t.common.email} htmlFor="email">
            <TextInput
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={errorOf("email") ? true : undefined}
              aria-describedby={errorOf("email") ? "email-error" : undefined}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.auth.emailPlaceholder}
            />
          </Field>
          <FieldError id="email-error" message={errorOf("email")} />
        </div>
        <Field label={t.common.baseCurrency} htmlFor="baseCurrency">
          <SelectInput
            id="baseCurrency"
            value={baseCurrency}
            onChange={(e) => setBaseCurrency(e.target.value)}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {currencyLabel(code)}
              </option>
            ))}
          </SelectInput>
        </Field>
        <PasswordInput
          id="password"
          label={t.common.password}
          hint={t.auth.passwordRules(MIN_PASSWORD_LENGTH)}
          error={errorOf("password")}
          value={password}
          autoComplete="new-password"
          visible={showPassword}
          onChange={setPassword}
          onToggle={() => setShowPassword(!showPassword)}
        />
        <PasswordInput
          id="confirmPassword"
          label={t.auth.confirmPassword}
          error={errorOf("confirmPassword")}
          value={confirmPassword}
          autoComplete="new-password"
          visible={showPassword}
          onChange={setConfirmPassword}
        />
        <SubmitButton pending={isSubmitting} pendingLabel={t.auth.registering}>
          {t.auth.register}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
