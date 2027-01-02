"use client";

import { useState, type FormEvent } from "react";
import { isLoginExpired } from "../../lib/two-factor";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { FormError } from "../shared/form-controls";
import { Modal } from "../shared/modal";
import { CodeInput, PasswordInput, SubmitButton } from "./auth-shell";

/**
 * Asks the user to sign in again when the session ends while a form is being
 * filled in. The form stays open below, and what it was saving goes on by
 * itself. The page is hidden meanwhile: whoever is there may not be the user.
 */
export function SessionExpiredDialog() {
  const { user, resume, verifyTwoFactor, leave } = useAuth();
  const { t, errorMessage } = useI18n();
  const [step, setStep] = useState<"password" | "code">("password");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [isRecoveryCode, setIsRecoveryCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsPending(true);
    try {
      if (step === "code") {
        await verifyTwoFactor(code);
      } else if ((await resume(password)) === "two_factor") {
        setPassword("");
        setStep("code");
      }
    } catch (cause) {
      setError(errorMessage(cause));
      setCode("");
      if (isLoginExpired(cause)) setStep("password");
    } finally {
      setIsPending(false);
    }
  };

  const codeIntro = isRecoveryCode ? t.auth.recoveryIntro : t.auth.codeIntro;
  return (
    <Modal
      open
      hidePage
      title={t.auth.expiredTitle}
      description={step === "code" ? codeIntro : t.auth.expiredIntro(user?.email ?? "")}
      closeWarning={{
        title: t.auth.leaveTitle,
        message: t.auth.leaveMessage,
        confirmLabel: t.auth.leaveConfirm,
      }}
      onClose={leave}
    >
      <form method="post" className="space-y-5" onSubmit={handleSubmit}>
        {step === "code" ? (
          <>
            <CodeInput isRecoveryCode={isRecoveryCode} value={code} onChange={setCode} />
            <button
              type="button"
              className="min-h-11 text-left font-semibold text-action hover:text-action-hover"
              onClick={() => {
                setError(null);
                setCode("");
                setIsRecoveryCode(!isRecoveryCode);
              }}
            >
              {isRecoveryCode ? t.auth.useAppCode : t.auth.useRecoveryCode}
            </button>
          </>
        ) : (
          <PasswordInput
            id="session-password"
            label={t.common.password}
            value={password}
            autoComplete="current-password"
            visible={showPassword}
            onChange={setPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
        )}
        <FormError message={error} />
        <SubmitButton pending={isPending} pendingLabel={t.auth.signingIn}>
          {t.auth.signIn}
        </SubmitButton>
      </form>
    </Modal>
  );
}
