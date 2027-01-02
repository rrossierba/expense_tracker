"use client";

import { ViewTransition, type ReactNode } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useI18n } from "../providers/i18n-provider";
import {
  Field,
  FieldError,
  FormError,
  TextInput,
  inputClass,
  primaryButtonClass,
} from "../shared/form-controls";
import { LanguageSelect } from "../shared/language-select";
import { Rosette } from "../shared/rosette";
import { useHydrated } from "../shared/use-hydrated";

/**
 * Frame of the pages before the login: the blue sheet with the title, beside
 * the form on large screens and above it on small ones. The sheet stays in
 * place when moving between these pages.
 */
export function AuthShell({
  title,
  intro,
  error,
  children,
  footer,
}: {
  title: string;
  intro: string;
  error: string | null;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <ViewTransition name="auth-sheet" share="note" default="none">
        <header className="hero relative shrink-0 overflow-hidden bg-surface px-5 pb-9 pt-6 text-ink sm:px-10 lg:flex lg:w-[46%] lg:flex-col lg:justify-between lg:p-14">
          <Rosette
            lobes={12}
            lines={18}
            strokeWidth={0.16}
            className="pointer-events-none absolute -right-40 -top-40 h-100 w-100 text-[#c9d8ff] opacity-25 lg:-bottom-60 lg:-right-60 lg:top-auto lg:h-200 lg:w-200"
          />
          <p className="relative text-lg font-bold font-stretch-[115%]">Expense Tracker</p>
          <div className="relative mt-9 lg:mt-0">
            <h1 className="text-[clamp(2.25rem,9vw,3.25rem)] font-bold leading-[1.05] tracking-[-.03em] font-stretch-[125%] wrap-anywhere lg:text-[clamp(2.75rem,4.4vw,4.25rem)]">
              {title}
            </h1>
            <p className="mt-3 max-w-[40ch] text-muted lg:text-lg">{intro}</p>
          </div>
        </header>
      </ViewTransition>
      <main className="flex flex-1 items-center justify-center px-5 py-9 sm:px-10">
        <div className="w-full max-w-sm space-y-6">
          <FormError message={error} />
          {children}
          <div className="text-[15px] text-muted">{footer}</div>
          <LanguageSelect />
        </div>
      </main>
    </div>
  );
}

/** Password with a button that shows it; `visible` is shared by the fields of a form. */
export function PasswordInput({
  id,
  label,
  value,
  autoComplete,
  visible,
  hint,
  error,
  onChange,
  onToggle,
}: {
  id: string;
  label: string;
  value: string;
  autoComplete: "current-password" | "new-password";
  visible: boolean;
  /** Rules of the password, shown below the field. */
  hint?: string;
  error?: string;
  onChange: (value: string) => void;
  /** Without it the field has no button. */
  onToggle?: () => void;
}) {
  const { t } = useI18n();
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} ${onToggle ? "pr-12" : ""}`}
        />
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted transition-colors hover:text-ink"
          >
            {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        )}
      </div>
      <FieldError id={`${id}-error`} message={error} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-[13px] text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Second step of the login: a code from the authenticator app, or a recovery code. */
export function CodeInput({
  isRecoveryCode,
  value,
  onChange,
}: {
  isRecoveryCode: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <Field
      label={isRecoveryCode ? t.auth.recoveryCode : t.auth.code}
      htmlFor="two-factor-code"
    >
      <TextInput
        id="two-factor-code"
        name="code"
        type="text"
        required
        autoFocus
        autoComplete="one-time-code"
        inputMode={isRecoveryCode ? "text" : "numeric"}
        pattern={isRecoveryCode ? undefined : "[0-9 ]{6,7}"}
        maxLength={isRecoveryCode ? 32 : 7}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={isRecoveryCode ? "xxxxx-xxxxx" : "123456"}
        className="text-center font-mono text-lg! tracking-widest"
      />
    </Field>
  );
}

/**
 * Button that sends the form; while `pending` it is disabled and says so. It is
 * also disabled until the page is ready: the browser would send the form by
 * itself, not through the API. Enter does nothing either while it is disabled.
 */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}) {
  const isReady = useHydrated();
  return (
    <button type="submit" disabled={pending || !isReady} className={`${primaryButtonClass} w-full`}>
      {pending ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" /> {pendingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}
