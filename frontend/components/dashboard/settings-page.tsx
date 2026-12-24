"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { CURRENCIES, currencyLabel, timeZones } from "../../lib/currencies";
import { formatDate } from "../../lib/utils";
import { useAuth } from "../providers/auth-provider";
import type { User, UserUpdatePayload } from "../../types/auth";
import type { ConversionRate, ExchangeRate, ManualRatePayload } from "../../types/exchange-rate";
import { PageHeader } from "../shared/page-header";
import { PasswordSettings } from "./password-settings";
import { TwoFactorSettings } from "./two-factor-settings";
import { useConfirm } from "../shared/use-confirm";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
} from "../shared/form-controls";

/** Message to show for a failed request. */
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

/** Today's local date as `YYYY-MM-DD`, for date inputs. */
function todayValue() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/** Rate value in Italian format, with all its decimals. */
function formatRate(rate: number | string) {
  return Number(rate).toLocaleString("it-IT", { maximumFractionDigits: 10 });
}

/** A manual rate as text, e.g. `1 USD = 0,92 EUR`. */
function rateLabel(rate: ExchangeRate) {
  return `1 ${rate.base_currency} = ${formatRate(rate.rate)} ${rate.quote_currency}`;
}

/** Queries whose amounts depend on the base currency or the exchange rates. */
const ANALYTICS_KEYS = [
  ["dashboard-summary"],
  ["dashboard-categories"],
  ["analytics-trends"],
  ["budgets"],
  ["exchange-rates-current"],
];

/**
 * User settings: preferences (base currency, time zone), exchange rates and
 * two-factor authentication.
 */
export default function SettingsPage() {
  const { user, refreshUserProfile } = useAuth();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();

  // Kept here: the preferences form remounts after a change is saved
  const [profileSaved, setProfileSaved] = useState(false);
  const [rateBase, setRateBase] = useState("USD");
  const [rateQuote, setRateQuote] = useState(user?.base_currency ?? "EUR");
  const [rateValue, setRateValue] = useState("");
  const [rateDate, setRateDate] = useState(todayValue);

  const invalidateAnalytics = () =>
    Promise.all(ANALYTICS_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const currentRates = useQuery<ConversionRate[]>({
    queryKey: ["exchange-rates-current"],
    queryFn: () => api.get<ConversionRate[]>("/exchange-rates/current"),
  });
  const manualRates = useQuery<ExchangeRate[]>({
    queryKey: ["exchange-rates-manual"],
    queryFn: () => api.get<ExchangeRate[]>("/exchange-rates/manual"),
  });

  const saveRate = useMutation({
    mutationFn: (payload: ManualRatePayload) =>
      api.post<ExchangeRate>("/exchange-rates/manual", payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["exchange-rates-manual"] });
      await invalidateAnalytics();
      setRateValue("");
    },
  });

  const deleteRate = useMutation({
    mutationFn: (id: string) => api.delete(`/exchange-rates/manual/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["exchange-rates-manual"] });
      await invalidateAnalytics();
    },
  });

  const handleRate = (event: FormEvent) => {
    event.preventDefault();
    const payload: ManualRatePayload = {
      base_currency: rateBase,
      quote_currency: rateQuote,
      rate: Number(rateValue),
      rate_date: rateDate,
    };
    // The backend replaces the rate of the same pair and date
    const existing = manualRates.data?.find(
      (rate) =>
        rate.base_currency === rateBase &&
        rate.quote_currency === rateQuote &&
        rate.rate_date === rateDate
    );
    if (!existing || Number(existing.rate) === payload.rate) {
      saveRate.mutate(payload);
      return;
    }
    confirm({
      title: "Sostituire il tasso?",
      message: `Dal ${formatDate(rateDate)} esiste già il tasso ${rateLabel(existing)}. Verrà sostituito con ${formatRate(rateValue)}.`,
      confirmLabel: "Sostituisci tasso",
      onConfirm: () => saveRate.mutateAsync(payload),
    });
  };

  const askDeleteRate = (rate: ExchangeRate) =>
    confirm({
      title: "Eliminare il tasso?",
      message: `Il tasso ${rateLabel(rate)} dal ${formatDate(rate.rate_date)} verrà eliminato definitivamente. Totali, budget e grafici potrebbero cambiare.`,
      confirmLabel: "Elimina tasso",
      danger: true,
      onConfirm: () => deleteRate.mutateAsync(rate.id),
    });

  const sourceLabel = (rate: ConversionRate) =>
    rate.source === "MANUAL" ? "Manuale" : rate.source === "ECB" ? "BCE" : "—";

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Account"
        title="Impostazioni"
        description="Valuta di riferimento, fuso orario, sicurezza dell'accesso e tassi di cambio usati per i totali."
      />

      {user && (
        <PreferencesForm
          // Remount with fresh values whenever the saved profile changes
          key={`${user.base_currency}|${user.timezone}`}
          user={user}
          saved={profileSaved}
          onSubmit={() => setProfileSaved(false)}
          onSaved={async () => {
            setProfileSaved(true);
            await refreshUserProfile();
            await invalidateAnalytics();
          }}
        />
      )}

      <PasswordSettings />

      <TwoFactorSettings />

      <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-gray-900">Tassi in uso oggi</h2>
        <p className="mt-1 text-sm text-gray-500">
          Per ogni valuta dei tuoi conti: i tassi manuali hanno la precedenza su quelli di
          riferimento della Banca Centrale Europea, aggiornati ogni giorno lavorativo.
        </p>
        <div className="mt-4">
          {currentRates.isLoading ? (
            <LoadingState label="Caricamento tassi" />
          ) : currentRates.error ? (
            <ErrorState message={errorMessage(currentRates.error)} />
          ) : (currentRates.data ?? []).length === 0 ? (
            <p className="text-sm text-gray-500">Tutti i tuoi conti sono già nella valuta di riferimento.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-gray-400">
                <tr>
                  <th className="py-2">Valuta</th>
                  <th className="py-2">Tasso</th>
                  <th className="py-2">Data</th>
                  <th className="py-2">Fonte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(currentRates.data ?? []).map((rate) => (
                  <tr key={rate.currency}>
                    <td className="py-2.5 font-semibold text-gray-800">{rate.currency}</td>
                    <td className="py-2.5 text-gray-700">
                      {rate.rate == null ? (
                        <span className="font-medium text-amber-700">Nessun tasso: aggiungine uno</span>
                      ) : (
                        `1 ${rate.currency} = ${Number(rate.rate).toLocaleString("it-IT", {
                          maximumFractionDigits: 6,
                        })} ${rate.base_currency}`
                      )}
                    </td>
                    <td className="py-2.5 text-gray-500">{rate.rate_date ? formatDate(rate.rate_date) : "—"}</td>
                    <td className="py-2.5 text-gray-500">{sourceLabel(rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-gray-900">Tassi manuali</h2>
        <p className="mt-1 text-sm text-gray-500">
          Utili per valute senza tasso BCE o per usare il cambio effettivo della tua banca. Un
          tasso vale dalla sua data in poi, finché non ne aggiungi uno più recente.
        </p>
        <form onSubmit={handleRate} className="mt-5 grid gap-4 sm:grid-cols-4">
          <Field label="Da (1 unità)" htmlFor="rate-base">
            <TextInput
              id="rate-base"
              required
              maxLength={3}
              value={rateBase}
              onChange={(event) => setRateBase(event.target.value.toUpperCase())}
            />
          </Field>
          <Field label="A" htmlFor="rate-quote">
            <TextInput
              id="rate-quote"
              required
              maxLength={3}
              value={rateQuote}
              onChange={(event) => setRateQuote(event.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Tasso" htmlFor="rate-value">
            <TextInput
              id="rate-value"
              required
              type="number"
              inputMode="decimal"
              min="0.0000000001"
              step="any"
              value={rateValue}
              onChange={(event) => setRateValue(event.target.value)}
            />
          </Field>
          <Field label="Valido dal" htmlFor="rate-date">
            <TextInput
              id="rate-date"
              required
              type="date"
              value={rateDate}
              onChange={(event) => setRateDate(event.target.value)}
            />
          </Field>
          <div className="sm:col-span-4">
            <button type="submit" className={primaryButtonClass} disabled={saveRate.isPending}>
              Aggiungi tasso
            </button>
          </div>
          <div className="sm:col-span-4">
            <FormError message={saveRate.error ? errorMessage(saveRate.error) : null} />
          </div>
        </form>

        <div className="mt-6">
          {manualRates.isLoading ? (
            <LoadingState label="Caricamento tassi manuali" />
          ) : manualRates.error ? (
            <ErrorState message={errorMessage(manualRates.error)} />
          ) : (manualRates.data ?? []).length === 0 ? (
            <EmptyState icon={ArrowLeftRight} title="Nessun tasso manuale" description="Vengono usati i tassi della BCE." />
          ) : (
            <ul className="divide-y divide-gray-100">
              {(manualRates.data ?? []).map((rate) => (
                <li key={rate.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-gray-800">
                    {rateLabel(rate)}
                    <span className="ml-2 text-gray-400">dal {formatDate(rate.rate_date)}</span>
                  </span>
                  <button
                    type="button"
                    title="Elimina tasso"
                    onClick={() => askDeleteRate(rate)}
                    className="rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {confirmDialog}
    </div>
  );
}

/**
 * Form for base currency and time zone. `onSubmit` runs before saving and
 * `onSaved` after the profile is updated.
 */
function PreferencesForm({
  user,
  saved,
  onSubmit,
  onSaved,
}: {
  user: User;
  saved: boolean;
  onSubmit: () => void;
  onSaved: () => Promise<void>;
}) {
  const zones = useMemo(() => timeZones(), []);
  const [baseCurrency, setBaseCurrency] = useState(user.base_currency);
  const [timezone, setTimezone] = useState(user.timezone);

  const updateProfile = useMutation({
    mutationFn: (payload: UserUpdatePayload) => api.patch<User>("/auth/me", payload),
    onSuccess: onSaved,
  });

  const handleProfile = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
    updateProfile.mutate({ base_currency: baseCurrency, timezone });
  };

  return (
      <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-gray-900">Preferenze</h2>
        <p className="mt-1 text-sm text-gray-500">
          I totali, i budget e i grafici sono espressi nella valuta di riferimento. Mesi e anni
          iniziano alla mezzanotte del tuo fuso orario.
        </p>
        <form onSubmit={handleProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Valuta di riferimento" htmlFor="settings-currency">
            <SelectInput
              id="settings-currency"
              value={baseCurrency}
              onChange={(event) => setBaseCurrency(event.target.value)}
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {currencyLabel(code)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Fuso orario" htmlFor="settings-timezone">
            <SelectInput
              id="settings-timezone"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button type="submit" className={primaryButtonClass} disabled={updateProfile.isPending}>
              Salva preferenze
            </button>
            {saved && <span className="text-sm font-medium text-emerald-700">Salvate</span>}
          </div>
          <div className="sm:col-span-2">
            <FormError message={updateProfile.error ? errorMessage(updateProfile.error) : null} />
          </div>
        </form>
      </section>
  );
}
