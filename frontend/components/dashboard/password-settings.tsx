"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { MIN_PASSWORD_LENGTH } from "../../lib/password";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import type { PasswordChangePayload } from "../../types/auth";
import {
  Field,
  FormError,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";

/** Password panel: a button that opens the dialog to change the password. */
export function PasswordSettings() {
  const { user } = useAuth();
  const { t } = useI18n();
  const needsCode = user?.two_factor_enabled ?? false;
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);

  return (
    <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
      <h2 className="text-lg font-bold text-ink">{t.common.password}</h2>
      <p className="mt-1 text-sm text-muted">
        {needsCode
          ? t.password.hintWithCode
          : t.password.hint}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => {
            setChanged(false);
            setOpen(true);
          }}
        >
          {t.password.change}
        </button>
        {changed && (
          <p className="text-sm font-medium text-action" role="status">
            {t.password.changed}
          </p>
        )}
      </div>
      {open && (
        <PasswordDialog
          needsCode={needsCode}
          onClose={() => setOpen(false)}
          onChanged={() => {
            setOpen(false);
            setChanged(true);
          }}
        />
      )}
    </section>
  );
}

/**
 * Form to change the password. With `needsCode` it also asks for a two-factor
 * code, which the backend requires. Its fields start empty when it is mounted,
 * so render it only while it is open.
 */
function PasswordDialog({
  needsCode,
  onClose,
  onChanged,
}: {
  needsCode: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, errorMessage } = useI18n();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const change = useMutation({
    mutationFn: (payload: PasswordChangePayload) => api.post("/auth/password", payload),
    onSuccess: onChanged,
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (newPassword !== confirmPassword) {
      setFormError(t.password.mismatch);
      return;
    }
    change.mutate({
      current_password: currentPassword,
      new_password: newPassword,
      code: needsCode ? code : null,
    });
  };

  return (
    <Modal
      open
      title={t.password.change}
      description={t.password.description(MIN_PASSWORD_LENGTH)}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <Field label={t.password.current} htmlFor="password-current">
          <TextInput
            id="password-current"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </Field>
        <Field label={t.password.new} htmlFor="password-new">
          <TextInput
            id="password-new"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={128}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </Field>
        <Field label={t.password.repeat} htmlFor="password-confirm">
          <TextInput
            id="password-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </Field>
        {needsCode && (
          <Field label={t.twoFactor.anyCode} htmlFor="password-code">
            <TextInput
              id="password-code"
              required
              autoComplete="one-time-code"
              maxLength={32}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
        )}
        <FormError
          message={formError ?? (change.error ? errorMessage(change.error) : null)}
        />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className={primaryButtonClass} disabled={change.isPending}>
            {change.isPending ? t.common.saving : t.password.change}
          </button>
        </div>
      </form>
    </Modal>
  );
}
