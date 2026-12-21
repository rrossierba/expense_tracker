"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { MIN_PASSWORD_LENGTH, passwordErrorMessage } from "../../lib/password";
import { useAuth } from "../providers/auth-provider";
import type { PasswordChangePayload } from "../../types/auth";
import { Field, FormError, TextInput, primaryButtonClass } from "../shared/form-controls";

export function PasswordSettings() {
  const { user } = useAuth();
  const needsCode = user?.two_factor_enabled ?? false;
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  const change = useMutation({
    mutationFn: (payload: PasswordChangePayload) => api.post("/auth/password", payload),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setCode("");
      setChanged(true);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setChanged(false);
    setFormError(null);
    if (newPassword !== confirmPassword) {
      setFormError("Le due nuove password non coincidono.");
      return;
    }
    change.mutate({
      current_password: currentPassword,
      new_password: newPassword,
      code: needsCode ? code : null,
    });
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs">
      <h2 className="text-lg font-bold text-gray-900">Password</h2>
      <p className="mt-1 text-sm text-gray-500">
        Almeno {MIN_PASSWORD_LENGTH} caratteri; le password più comuni non sono accettate.
        Dopo il cambio, le altre sessioni aperte vengono chiuse.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 max-w-sm space-y-4">
        <Field label="Password attuale" htmlFor="password-current">
          <TextInput
            id="password-current"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </Field>
        <Field label="Nuova password" htmlFor="password-new">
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
        <Field label="Ripeti la nuova password" htmlFor="password-confirm">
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
          <Field label="Codice dall'app o di recupero" htmlFor="password-code">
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
          message={formError ?? (change.error ? passwordErrorMessage(change.error) : null)}
        />
        {changed && (
          <p className="text-sm font-medium text-emerald-700" role="status">
            Password cambiata. Le altre sessioni sono state chiuse.
          </p>
        )}
        <button type="submit" className={primaryButtonClass} disabled={change.isPending}>
          Cambia password
        </button>
      </form>
    </section>
  );
}
