"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api-client";
import { cn } from "../../lib/utils";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import type { RecoveryCodes, TwoFactorSetup, TwoFactorStatus } from "../../types/auth";
import { ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
  sectionButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";
import { SettingsSection } from "../shared/settings-section";

const STATUS_KEY = ["two-factor-status"];
const LOW_RECOVERY_CODES = 3;

/** What the dialog is open for. */
type Action = "setup" | "disable" | "regenerate";

/** Key of the requests that change the 2FA: while one runs, the dialog stays open. */
const CHANGE_KEY = ["two-factor-change"];

/** Secret split in groups of four characters, easier to type by hand. */
function groupSecret(secret: string) {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

/**
 * Two-factor authentication panel: its status, and the buttons that open the
 * dialog to turn it on or off and to replace the recovery codes.
 */
export function TwoFactorSettings() {
  const { t, errorMessage } = useI18n();
  const [action, setAction] = useState<Action | null>(null);
  const status = useQuery<TwoFactorStatus>({
    queryKey: STATUS_KEY,
    queryFn: () => api.get<TwoFactorStatus>("/auth/2fa"),
  });
  const buttonClass = cn(secondaryButtonClass, sectionButtonClass);

  // Turned on or off, the button that opened the dialog is gone: without this
  // the focus would go back to the top of the page
  const controls = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !action && document.activeElement === document.body) {
      controls.current?.focus();
    }
    wasOpen.current = !!action;
  }, [action]);

  return (
    <SettingsSection
      title={t.twoFactor.title}
      hint={t.twoFactor.description}
      status={
        status.data &&
        (status.data.enabled ? (
          <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-action">
            <ShieldCheck className="h-4 w-4" /> {t.twoFactor.enabled}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-muted">
            <ShieldAlert className="h-4 w-4" /> {t.twoFactor.disabled}
          </span>
        ))
      }
    >
      <div ref={controls} tabIndex={-1} className="outline-none">
        {status.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : status.error ? (
          <ErrorState message={errorMessage(status.error)} />
        ) : status.data?.enabled ? (
          <div className="space-y-4">
            <p
              className={`text-sm ${
                status.data.recovery_codes_remaining <= LOW_RECOVERY_CODES
                  ? "font-medium text-warning"
                  : "text-muted"
              }`}
            >
              {t.twoFactor.codesLeft(status.data.recovery_codes_remaining)}
              {status.data.recovery_codes_remaining <= LOW_RECOVERY_CODES &&
                ` ${t.twoFactor.codesLow}`}
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={buttonClass} onClick={() => setAction("regenerate")}>
                {t.twoFactor.newCodes}
              </button>
              <button type="button" className={buttonClass} onClick={() => setAction("disable")}>
                {t.twoFactor.disable}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={cn(primaryButtonClass, sectionButtonClass)}
            onClick={() => setAction("setup")}
          >
            {t.twoFactor.start}
          </button>
        )}
      </div>
      {action && <TwoFactorDialog action={action} onClose={() => setAction(null)} />}
    </SettingsSection>
  );
}

/**
 * Dialog of the 2FA. To turn it on it goes through the password, the QR code
 * with a first code, and the recovery codes; replacing the codes ends with the
 * new ones too. The keyboard focus follows the steps.
 */
function TwoFactorDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const { refreshUserProfile } = useAuth();
  const { t } = useI18n();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const isChanging = useIsMutating({ mutationKey: CHANGE_KEY }) > 0;
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const step = recoveryCodes ? "codes" : setup ? "scan" : "confirm";

  // The button that opens a step disappears with the focus: the panel takes it
  const panel = useRef<HTMLDivElement>(null);
  const focusedStep = useRef(step);
  useEffect(() => {
    if (focusedStep.current === step) return;
    focusedStep.current = step;
    panel.current?.focus();
  }, [step]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    await refreshUserProfile();
  };
  const showCodes = async (codes: string[]) => {
    setRecoveryCodes(codes);
    await refresh();
  };
  const title =
    action === "setup"
      ? t.twoFactor.start
      : action === "disable"
        ? t.twoFactor.disableTitle
        : t.twoFactor.newCodes;

  return (
    <Modal
      open
      title={title}
      closeWarning={
        recoveryCodes
          ? {
              title: t.twoFactor.leaveCodesTitle,
              message: t.twoFactor.leaveCodesMessage,
              confirmLabel: t.twoFactor.leaveCodesConfirm,
              cancelLabel: t.twoFactor.leaveCodesCancel,
            }
          : undefined
      }
      // Closing would hide the outcome of a request already sent, and the codes
      onClose={() => {
        if (!isChanging) onClose();
      }}
    >
      <div ref={panel} tabIndex={-1} className="outline-none">
        {recoveryCodes ? (
          <RecoveryCodesPanel
            codes={recoveryCodes}
            onDone={() => {
              onClose();
              notify(
                action === "setup" ? t.notices.twoFactorEnabled : t.notices.recoveryCodesReplaced
              );
            }}
          />
        ) : setup ? (
          <ScanStep setup={setup} onCancel={onClose} onEnabled={showCodes} />
        ) : action === "setup" ? (
          <PasswordStep onCancel={onClose} onReady={setSetup} />
        ) : (
          <ConfirmStep
            action={action}
            onCancel={onClose}
            onDone={async (codes) => {
              if (codes) {
                await showCodes(codes);
                return;
              }
              await refresh();
              onClose();
              notify(t.notices.twoFactorDisabled);
            }}
          />
        )}
      </div>
    </Modal>
  );
}

/** First setup step: the password confirms the user and returns a new secret. */
function PasswordStep({
  onCancel,
  onReady,
}: {
  onCancel: () => void;
  onReady: (setup: TwoFactorSetup) => void;
}) {
  const { t, errorMessage } = useI18n();
  const [password, setPassword] = useState("");
  const start = useMutation({
    mutationKey: CHANGE_KEY,
    mutationFn: () => api.post<TwoFactorSetup>("/auth/2fa/setup", { password }),
    onSuccess: onReady,
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    start.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Field label={t.twoFactor.confirmPassword} htmlFor="two-factor-password">
        <TextInput
          id="two-factor-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <FormError message={start.error ? errorMessage(start.error) : null} />
      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button type="button" className={secondaryButtonClass} disabled={start.isPending} onClick={onCancel}>
          {t.common.cancel}
        </button>
        <button type="submit" className={primaryButtonClass} disabled={start.isPending}>
          {t.twoFactor.continue}
        </button>
      </div>
    </form>
  );
}

/**
 * Second setup step: shows the QR code and the secret, and enables 2FA with
 * a first code from the app. `onEnabled` receives the recovery codes.
 */
function ScanStep({
  setup,
  onCancel,
  onEnabled,
}: {
  setup: TwoFactorSetup;
  onCancel: () => void;
  onEnabled: (codes: string[]) => void;
}) {
  const { t, errorMessage } = useI18n();
  const [code, setCode] = useState("");
  const enable = useMutation({
    mutationKey: CHANGE_KEY,
    mutationFn: () => api.post<RecoveryCodes>("/auth/2fa/enable", { code }),
    onSuccess: (data) => onEnabled(data.recovery_codes),
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    enable.mutate();
  };

  return (
    <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
      <div className="flex flex-col items-center gap-2">
        <Image
          src={setup.qr_code_svg}
          alt={t.twoFactor.qrCode}
          width={200}
          height={200}
          unoptimized
          // Dark on white in both themes, or the apps could not scan it
          className="rounded-lg border border-line bg-[#ffffff]"
        />
      </div>
      <div className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>{t.twoFactor.stepOpen}</li>
          <li>{t.twoFactor.stepScan}</li>
          <li>{t.twoFactor.stepCode}</li>
        </ol>
        <p className="rounded-lg bg-panel px-3 py-2 font-mono text-sm tracking-wider text-ink break-all">
          {groupSecret(setup.secret)}
        </p>
        <form onSubmit={handleSubmit} className="space-y-5">
          <Field label={t.twoFactor.appCode} htmlFor="two-factor-enable-code">
            <TextInput
              id="two-factor-enable-code"
              required
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              placeholder="123456"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <FormError message={enable.error ? errorMessage(enable.error) : null} />
          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button type="button" className={secondaryButtonClass} disabled={enable.isPending} onClick={onCancel}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={enable.isPending}>
              {t.twoFactor.enable}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Asks password and code to disable 2FA or regenerate the recovery codes.
 * `onDone` receives the new codes when regenerating.
 */
function ConfirmStep({
  action,
  onCancel,
  onDone,
}: {
  action: "disable" | "regenerate";
  onCancel: () => void;
  onDone: (codes?: string[]) => void | Promise<void>;
}) {
  const { t, errorMessage } = useI18n();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const confirm = useMutation({
    mutationKey: CHANGE_KEY,
    mutationFn: async () => {
      if (action === "disable") {
        await api.post("/auth/2fa/disable", { password, code });
        return undefined;
      }
      const data = await api.post<RecoveryCodes>("/auth/2fa/recovery-codes", { password, code });
      return data.recovery_codes;
    },
    onSuccess: (codes) => onDone(codes),
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    confirm.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <p className="text-sm text-muted">
        {action === "disable"
          ? t.twoFactor.disableHint
          : t.twoFactor.regenerateHint}
      </p>
      <Field label={t.common.password} htmlFor="two-factor-confirm-password">
        <TextInput
          id="two-factor-confirm-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <Field label={t.twoFactor.anyCode} htmlFor="two-factor-confirm-code">
        <TextInput
          id="two-factor-confirm-code"
          required
          autoComplete="one-time-code"
          maxLength={32}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </Field>
      <FormError message={confirm.error ? errorMessage(confirm.error) : null} />
      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button type="button" className={secondaryButtonClass} disabled={confirm.isPending} onClick={onCancel}>
          {t.common.cancel}
        </button>
        <button type="submit" className={primaryButtonClass} disabled={confirm.isPending}>
          {action === "disable" ? t.twoFactor.disable : t.twoFactor.regenerate}
        </button>
      </div>
    </form>
  );
}

/** Shows the recovery codes once, with copy and download buttons. */
function RecoveryCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "expense-tracker-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-md bg-warning/10 p-4 text-sm text-warning">
        {t.twoFactor.saveCodes}
      </div>
      <ul className="grid grid-cols-2 gap-2 rounded-md bg-panel p-4 font-mono text-sm text-ink">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <button type="button" className={secondaryButtonClass} onClick={copy}>
          <Copy className="mr-2 inline h-4 w-4" />
          {copied ? t.twoFactor.copied : t.twoFactor.copy}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={download}>
          <Download className="mr-2 inline h-4 w-4" />
          {t.twoFactor.download}
        </button>
        <button type="button" className={primaryButtonClass} onClick={onDone}>
          {t.twoFactor.codesSaved}
        </button>
      </div>
    </div>
  );
}
