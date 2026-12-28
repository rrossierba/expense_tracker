"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { CURRENCIES, timeZones } from "../../lib/currencies";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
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

/** Today's local date as `YYYY-MM-DD`, for date inputs. */
function todayValue() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/** Queries whose amounts depend on the base currency or the exchange rates. */
const ANALYTICS_KEYS = [
  ["dashboard-summary"],
  ["dashboard-daily"],
  ["dashboard-categories"],
  ["analytics-trends"],
  ["budgets"],
  ["exchange-rates-current"],
];

/**
 * User settings: preferences (base currency, time zone),
 * password, two-factor authentication and exchange rates.
 */
export default function SettingsPage() {
  const { user, refreshUserProfile } = useAuth();
  const { t, errorMessage, formatDate, formatNumber } = useI18n();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();

  // Kept here: the preferences form remounts after a change is saved
  const [profileSaved, setProfileSaved] = useState(false);
  const [rateBase, setRateBase] = useState("USD");
  const [rateQuote, setRateQuote] = useState(user?.base_currency ?? "EUR");
  const [rateValue, setRateValue] = useState("");
  const [rateDate, setRateDate] = useState(todayValue);

  /** Rate value with all its decimals. */
  const formatRate = (rate: number | string) => formatNumber(rate, 10);

  /** A manual rate as text, e.g. `1 USD = 0.92 EUR`. */
  const rateLabel = (rate: ExchangeRate) =>
    `1 ${rate.base_currency} = ${formatRate(rate.rate)} ${rate.quote_currency}`;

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
      title: t.settings.replaceTitle,
      message: t.settings.replaceMessage(
        formatDate(rateDate),
        rateLabel(existing),
        formatRate(rateValue)
      ),
      confirmLabel: t.settings.replaceConfirm,
      onConfirm: () => saveRate.mutateAsync(payload),
    });
  };

  const askDeleteRate = (rate: ExchangeRate) =>
    confirm({
      title: t.settings.deleteTitle,
      message: t.settings.deleteMessage(rateLabel(rate), formatDate(rate.rate_date)),
      confirmLabel: t.settings.deleteConfirm,
      danger: true,
      onConfirm: () => deleteRate.mutateAsync(rate.id),
    });

  const sourceLabel = (rate: ConversionRate) =>
    rate.source === "MANUAL" ? t.settings.manual : rate.source === "ECB" ? t.settings.ecb : "—";

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.settings.title}
        description={t.settings.description}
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

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
        <h2 className="text-lg font-bold text-ink">{t.settings.currentRates}</h2>
        <p className="mt-1 text-sm text-muted">
          {t.settings.currentRatesHint}
        </p>
        <div className="mt-4">
          {currentRates.isLoading ? (
            <LoadingState label={t.settings.loadingRates} />
          ) : currentRates.error ? (
            <ErrorState message={errorMessage(currentRates.error)} />
          ) : (currentRates.data ?? []).length === 0 ? (
            <p className="text-sm text-muted">{t.settings.noRatesNeeded}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2">{t.common.currency}</th>
                  <th className="py-2">{t.settings.rate}</th>
                  <th className="py-2">{t.settings.date}</th>
                  <th className="py-2">{t.settings.source}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(currentRates.data ?? []).map((rate) => (
                  <tr key={rate.currency}>
                    <td className="py-2.5 font-semibold text-ink">{rate.currency}</td>
                    <td className="py-2.5 text-ink">
                      {rate.rate == null ? (
                        <span className="font-medium text-warning">{t.settings.noRate}</span>
                      ) : (
                        `1 ${rate.currency} = ${formatNumber(rate.rate, 6)} ${rate.base_currency}`
                      )}
                    </td>
                    <td className="py-2.5 text-muted">{rate.rate_date ? formatDate(rate.rate_date) : "—"}</td>
                    <td className="py-2.5 text-muted">{sourceLabel(rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
        <h2 className="text-lg font-bold text-ink">{t.settings.manualRates}</h2>
        <p className="mt-1 text-sm text-muted">
          {t.settings.manualRatesHint}
        </p>
        <form onSubmit={handleRate} className="mt-5 grid gap-4 sm:grid-cols-4">
          <Field label={t.settings.rateFrom} htmlFor="rate-base">
            <TextInput
              id="rate-base"
              required
              maxLength={3}
              value={rateBase}
              onChange={(event) => setRateBase(event.target.value.toUpperCase())}
            />
          </Field>
          <Field label={t.settings.rateTo} htmlFor="rate-quote">
            <TextInput
              id="rate-quote"
              required
              maxLength={3}
              value={rateQuote}
              onChange={(event) => setRateQuote(event.target.value.toUpperCase())}
            />
          </Field>
          <Field label={t.settings.rate} htmlFor="rate-value">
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
          <Field label={t.settings.validFrom} htmlFor="rate-date">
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
              {t.settings.addRate}
            </button>
          </div>
          <div className="sm:col-span-4">
            <FormError message={saveRate.error ? errorMessage(saveRate.error) : null} />
          </div>
        </form>

        <div className="mt-6">
          {manualRates.isLoading ? (
            <LoadingState label={t.settings.loadingManualRates} />
          ) : manualRates.error ? (
            <ErrorState message={errorMessage(manualRates.error)} />
          ) : (manualRates.data ?? []).length === 0 ? (
            <EmptyState icon={ArrowLeftRight} title={t.settings.noManualTitle} description={t.settings.noManualDescription} />
          ) : (
            <ul className="divide-y divide-line">
              {(manualRates.data ?? []).map((rate) => (
                <li key={rate.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-ink">
                    {rateLabel(rate)}
                    <span className="ml-2 text-muted">{t.settings.since(formatDate(rate.rate_date))}</span>
                  </span>
                  <button
                    type="button"
                    title={t.settings.deleteConfirm}
                    onClick={() => askDeleteRate(rate)}
                    className="rounded-lg p-2 text-muted transition hover:bg-danger/10 hover:text-danger"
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
  const { t, errorMessage, currencyLabel } = useI18n();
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
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
        <h2 className="text-lg font-bold text-ink">{t.settings.preferences}</h2>
        <p className="mt-1 text-sm text-muted">
          {t.settings.preferencesHint}
        </p>
        <form onSubmit={handleProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label={t.common.baseCurrency} htmlFor="settings-currency">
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
          <Field label={t.settings.timeZone} htmlFor="settings-timezone">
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
              {t.settings.savePreferences}
            </button>
            {saved && <span className="text-sm font-medium text-action">{t.settings.saved}</span>}
          </div>
          <div className="sm:col-span-2">
            <FormError message={updateProfile.error ? errorMessage(updateProfile.error) : null} />
          </div>
        </form>
      </section>
  );
}
