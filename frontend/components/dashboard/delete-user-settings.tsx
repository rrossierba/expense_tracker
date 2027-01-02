"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { cn } from "../../lib/utils";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import {
  Field,
  FormError,
  TextInput,
  dangerButtonClass,
  secondaryButtonClass,
  sectionButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";
import { SettingsSection } from "../shared/settings-section";

/** Panel to delete the user with all their data: a button that opens the dialog. */
export function DeleteUserSettings() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <SettingsSection title={t.deleteUser.title} hint={t.deleteUser.hint}>
      <button
        type="button"
        className={cn(
          secondaryButtonClass,
          sectionButtonClass,
          "text-danger enabled:hover:bg-danger/10"
        )}
        onClick={() => setOpen(true)}
      >
        {t.deleteUser.title}
      </button>
      {open && <DeleteUserDialog onClose={() => setOpen(false)} />}
    </SettingsSection>
  );
}

/**
 * Asks the password, and a code with the two-factor authentication, before
 * deleting the user. Render it only while it is open.
 */
function DeleteUserDialog({ onClose }: { onClose: () => void }) {
  const { user, deleteUser } = useAuth();
  const { t, errorMessage } = useI18n();
  const needsCode = user?.two_factor_enabled ?? false;
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  // On success the session ends and the page goes to the login
  const remove = useMutation({
    mutationFn: () => deleteUser({ password, code: needsCode ? code : null }),
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    remove.mutate();
  };

  return (
    <Modal
      open
      title={t.deleteUser.title}
      onClose={() => {
        if (!remove.isPending) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <p className="text-[15px]">
          {t.deleteUser.description}{" "}
          <Link href="/accounts" className="font-semibold text-action underline">
            {t.deleteUser.toAccounts}
          </Link>
        </p>
        <Field label={t.password.current} htmlFor="delete-user-password">
          <TextInput
            id="delete-user-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        {needsCode && (
          <Field label={t.twoFactor.anyCode} htmlFor="delete-user-code">
            <TextInput
              id="delete-user-code"
              required
              autoComplete="one-time-code"
              minLength={6}
              maxLength={32}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
        )}
        <FormError message={remove.error ? errorMessage(remove.error) : null} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={remove.isPending}
            onClick={onClose}
          >
            {t.common.cancel}
          </button>
          <button type="submit" className={dangerButtonClass} disabled={remove.isPending}>
            {remove.isPending ? t.deleteUser.deleting : t.deleteUser.confirm}
          </button>
        </div>
      </form>
    </Modal>
  );
}
