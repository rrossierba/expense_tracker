"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { Field, TextInput } from "../shared/form-controls";
import { isLoginExpired } from "../../lib/two-factor";
import { AuthShell, PasswordInput, SubmitButton } from "./auth-shell";

/**
 * Login form. When the account has 2FA enabled, a second step asks for the
 * authenticator code or a recovery code. Signed-in users go to `destination`,
 * the page they had asked for.
 */
export default function LoginPage({ destination }: { destination: string }) {
  const { login, verifyTwoFactor, isAuthenticated, isLoading } = useAuth();
  const { t, errorMessage } = useI18n();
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
      router.push(destination);
    }
  }, [destination, isAuthenticated, isLoading, router]);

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
      setError(errorMessage(err));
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
      setError(errorMessage(err));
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
      <AuthShell
        title={t.auth.twoFactorTitle}
        intro={useRecoveryCode ? t.auth.recoveryIntro : t.auth.codeIntro}
        error={error}
        footer={
          <div className="flex flex-col items-start">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCode("");
                setUseRecoveryCode(!useRecoveryCode);
              }}
              className="min-h-11 text-left font-semibold text-action transition-colors hover:text-action-hover"
            >
              {useRecoveryCode ? t.auth.useAppCode : t.auth.useRecoveryCode}
            </button>
            <button
              type="button"
              onClick={backToCredentials}
              className="min-h-11 text-left transition-colors hover:text-ink"
            >
              {t.auth.backToLogin}
            </button>
          </div>
        }
      >
        {/* The key makes a new form, or the email field would be reused and autoFocus ignored */}
        <form key="code" method="post" className="space-y-5" onSubmit={handleCode}>
          <Field
            label={useRecoveryCode ? t.auth.recoveryCode : t.auth.code}
            htmlFor="two-factor-code"
          >
            <TextInput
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
              className="text-center font-mono text-lg! tracking-widest"
            />
          </Field>
          <SubmitButton pending={isSubmitting} pendingLabel={t.auth.verifying}>
            {t.auth.verify}
          </SubmitButton>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t.auth.welcome}
      intro={t.auth.loginIntro}
      error={error}
      footer={
        <>
          {t.auth.noAccount}{" "}
          <Link
            href="/register"
            className="font-semibold text-action transition-colors hover:text-action-hover"
          >
            {t.auth.registerLink}
          </Link>
        </>
      }
    >
      {/* "post" keeps what is typed out of the address, whatever sends the form */}
      <form method="post" className="space-y-5" onSubmit={handleSubmit}>
        <Field label={t.common.email} htmlFor="email">
          <TextInput
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.auth.emailPlaceholder}
          />
        </Field>
        <PasswordInput
          id="password"
          label={t.common.password}
          value={password}
          autoComplete="current-password"
          visible={showPassword}
          onChange={setPassword}
          onToggle={() => setShowPassword(!showPassword)}
        />
        <SubmitButton pending={isSubmitting} pendingLabel={t.auth.signingIn}>
          {t.auth.signIn}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
