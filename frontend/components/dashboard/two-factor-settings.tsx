"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api-client";
import { twoFactorErrorMessage } from "../../lib/two-factor";
import { useAuth } from "../providers/auth-provider";
import type { RecoveryCodes, TwoFactorSetup, TwoFactorStatus } from "../../types/auth";
import { ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";

const STATUS_KEY = ["two-factor-status"];
const LOW_RECOVERY_CODES = 3;

/** Step of the 2FA settings panel currently shown. */
type Mode = "idle" | "password" | "scan" | "codes" | "disable" | "regenerate";

/** Secret split in groups of four characters, easier to type by hand. */
function groupSecret(secret: string) {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

/**
 * Two-factor authentication panel: status, setup (password, QR code, first
 * code, recovery codes), disabling and regeneration of the recovery codes.
 */
export function TwoFactorSettings() {
  const { refreshUserProfile } = useAuth();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("idle");
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const status = useQuery<TwoFactorStatus>({
    queryKey: STATUS_KEY,
    queryFn: () => api.get<TwoFactorStatus>("/auth/2fa"),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    await refreshUserProfile();
  };

  const showCodes = async (codes: string[]) => {
    setRecoveryCodes(codes);
    setSetup(null);
    setMode("codes");
    await refresh();
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Verifica in due passaggi</h2>
          <p className="mt-1 text-sm text-gray-500">
            All&apos;accesso, oltre alla password, viene chiesto un codice generato da
            un&apos;app di autenticazione (Google Authenticator, 1Password, Authy e simili).
          </p>
        </div>
        {status.data &&
          (status.data.enabled ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" /> Attiva
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600">
              <ShieldAlert className="h-4 w-4" /> Non attiva
            </span>
          ))}
      </div>

      <div className="mt-5">
        {status.isLoading ? (
          <LoadingState label="Caricamento" />
        ) : status.error ? (
          <ErrorState message={twoFactorErrorMessage(status.error)} />
        ) : mode === "codes" ? (
          <RecoveryCodesPanel codes={recoveryCodes} onDone={() => setMode("idle")} />
        ) : mode === "password" ? (
          <PasswordStep
            onCancel={() => setMode("idle")}
            onReady={(data) => {
              setSetup(data);
              setMode("scan");
            }}
          />
        ) : mode === "scan" && setup ? (
          <ScanStep
            setup={setup}
            onCancel={() => {
              setSetup(null);
              setMode("idle");
            }}
            onEnabled={showCodes}
          />
        ) : mode === "disable" ? (
          <ConfirmStep
            action="disable"
            onCancel={() => setMode("idle")}
            onDone={async () => {
              setMode("idle");
              await refresh();
            }}
          />
        ) : mode === "regenerate" ? (
          <ConfirmStep
            action="regenerate"
            onCancel={() => setMode("idle")}
            onDone={(codes) => showCodes(codes ?? [])}
          />
        ) : status.data?.enabled ? (
          <div className="space-y-4">
            <p
              className={`text-sm ${
                status.data.recovery_codes_remaining <= LOW_RECOVERY_CODES
                  ? "font-medium text-amber-700"
                  : "text-gray-600"
              }`}
            >
              Codici di recupero non ancora usati: {status.data.recovery_codes_remaining}.
              {status.data.recovery_codes_remaining <= LOW_RECOVERY_CODES &&
                " Generane di nuovi prima di restare senza."}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setMode("regenerate")}
              >
                Nuovi codici di recupero
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setMode("disable")}
              >
                Disattiva
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={primaryButtonClass} onClick={() => setMode("password")}>
            Attiva la verifica in due passaggi
          </button>
        )}
      </div>
    </section>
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
  const [password, setPassword] = useState("");
  const start = useMutation({
    mutationFn: () => api.post<TwoFactorSetup>("/auth/2fa/setup", { password }),
    onSuccess: onReady,
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    start.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-sm space-y-4">
      <Field label="Conferma la password" htmlFor="two-factor-password">
        <TextInput
          id="two-factor-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <FormError message={start.error ? twoFactorErrorMessage(start.error) : null} />
      <div className="flex gap-3">
        <button type="submit" className={primaryButtonClass} disabled={start.isPending}>
          Continua
        </button>
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>
          Annulla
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
  const [code, setCode] = useState("");
  const enable = useMutation({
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
          alt="Codice QR da inquadrare con l'app di autenticazione"
          width={200}
          height={200}
          unoptimized
          className="rounded-lg border border-gray-200"
        />
      </div>
      <div className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600">
          <li>Apri l&apos;app di autenticazione e aggiungi un nuovo account.</li>
          <li>Inquadra il codice QR, oppure inserisci a mano la chiave qui sotto.</li>
          <li>Scrivi il codice a 6 cifre che l&apos;app mostra.</li>
        </ol>
        <p className="rounded-lg bg-gray-50 px-3 py-2 font-mono text-sm tracking-wider text-gray-800 break-all">
          {groupSecret(setup.secret)}
        </p>
        <form onSubmit={handleSubmit} className="max-w-xs space-y-4">
          <Field label="Codice dall'app" htmlFor="two-factor-enable-code">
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
          <FormError message={enable.error ? twoFactorErrorMessage(enable.error) : null} />
          <div className="flex gap-3">
            <button type="submit" className={primaryButtonClass} disabled={enable.isPending}>
              Attiva
            </button>
            <button type="button" className={secondaryButtonClass} onClick={onCancel}>
              Annulla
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
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const confirm = useMutation({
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
    <form onSubmit={handleSubmit} className="max-w-sm space-y-4">
      <p className="text-sm text-gray-600">
        {action === "disable"
          ? "Disattivandola, l'accesso richiederà solo la password e le altre sessioni aperte verranno chiuse."
          : "I codici di recupero attuali smetteranno di funzionare."}
      </p>
      <Field label="Password" htmlFor="two-factor-confirm-password">
        <TextInput
          id="two-factor-confirm-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <Field label="Codice dall'app o di recupero" htmlFor="two-factor-confirm-code">
        <TextInput
          id="two-factor-confirm-code"
          required
          autoComplete="one-time-code"
          maxLength={32}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </Field>
      <FormError message={confirm.error ? twoFactorErrorMessage(confirm.error) : null} />
      <div className="flex gap-3">
        <button type="submit" className={primaryButtonClass} disabled={confirm.isPending}>
          {action === "disable" ? "Disattiva" : "Genera nuovi codici"}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>
          Annulla
        </button>
      </div>
    </form>
  );
}

/** Shows the recovery codes once, with copy and download buttons. */
function RecoveryCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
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
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        Salva questi codici in un posto sicuro, per esempio un gestore di password. Servono
        se perdi il telefono: ognuno vale una sola volta e non verranno più mostrati.
      </div>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-gray-50 p-4 font-mono text-sm text-gray-800 sm:grid-cols-5">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={secondaryButtonClass} onClick={copy}>
          <Copy className="mr-2 inline h-4 w-4" />
          {copied ? "Copiati" : "Copia"}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={download}>
          <Download className="mr-2 inline h-4 w-4" />
          Scarica
        </button>
        <button type="button" className={primaryButtonClass} onClick={onDone}>
          Ho salvato i codici
        </button>
      </div>
    </div>
  );
}
