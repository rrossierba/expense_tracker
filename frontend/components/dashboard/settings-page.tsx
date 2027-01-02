"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { CURRENCIES, timeZones } from "../../lib/currencies";
import { cn, todayIn } from "../../lib/utils";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import type { User, UserUpdatePayload } from "../../types/auth";
import type { ConversionRate, ExchangeRate, ManualRatePayload } from "../../types/exchange-rate";
import { PageHeader } from "../shared/page-header";
import { SettingsSection } from "../shared/settings-section";
import { DeleteUserSettings } from "./delete-user-settings";
import { PasswordSettings } from "./password-settings";
import { ThemeSettings } from "./theme-settings";
import { TwoFactorSettings } from "./two-factor-settings";
import { useConfirm } from "../shared/use-confirm";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
  sectionButtonClass,
} from "../shared/form-controls";

/** Queries whose amounts depend on the base currency or the exchange rates. */
const ANALYTICS_KEYS = [
  ["dashboard-summary"],
  ["dashboard-daily"],
  ["dashboard-categories"],
  ["analytics-trends"],
  ["budgets"],
  ["savings-goals"],
  ["exchange-rates-current"],
  ["exchange-rates-pair"],
];

/**
 * User settings: preferences (base currency, time zone),
 * password, two-factor authentication, exchange rates and deletion of the user.
 */
export default function SettingsPage() {
  const { user, refreshUserProfile } = useAuth();
  const { t, errorMessage, formatDate, formatNumber, currencyLabel } = useI18n();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();

  const [rateBase, setRateBase] = useState(user?.base_currency === "USD" ? "EUR" : "USD");
  const [rateQuote, setRateQuote] = useState(user?.base_currency ?? "EUR");
  const [rateValue, setRateValue] = useState("");
  const [rateDate, setRateDate] = useState(() => todayIn(user?.timezone));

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
      notify(t.notices.rateSaved);
    },
  });

  const deleteRate = useMutation({
    mutationFn: (id: string) => api.delete(`/exchange-rates/manual/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["exchange-rates-manual"] });
      await invalidateAnalytics();
      notify(t.notices.rateDeleted);
    },
  });

  // Accounts and rates can have others, from before there was a list to choose from
  const rateCurrencies = [
    ...new Set<string>([
      ...CURRENCIES,
      ...(currentRates.data ?? []).map((rate) => rate.currency),
      ...(manualRates.data ?? []).flatMap((rate) => [rate.base_currency, rate.quote_currency]),
    ]),
  ];
  const currencyOptions = rateCurrencies.map((code) => (
    <option key={code} value={code}>
      {currencyLabel(code)}
    </option>
  ));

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
          onSaved={async () => {
            await refreshUserProfile();
            await invalidateAnalytics();
            notify(t.notices.preferencesSaved);
          }}
        />
      )}

      <ThemeSettings />

      <PasswordSettings />

      <TwoFactorSettings />

      <SettingsSection title={t.settings.currentRates} hint={t.settings.currentRatesHint}>
        {currentRates.isLoading ? (
          <LoadingState label={t.settings.loadingRates} />
        ) : currentRates.error ? (
          <ErrorState message={errorMessage(currentRates.error)} />
        ) : (currentRates.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">{t.settings.noRatesNeeded}</p>
        ) : (
          <table className="w-full text-[15px]">
            <thead className="text-left text-muted">
              <tr>
                <th className="pb-2 font-normal">{t.common.currency}</th>
                <th className="pb-2 font-normal">{t.settings.rate}</th>
                <th className="pb-2 font-normal">{t.settings.date}</th>
                <th className="pb-2 font-normal">{t.settings.source}</th>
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
      </SettingsSection>

      <SettingsSection title={t.settings.manualRates} hint={t.settings.manualRatesHint}>
        <form onSubmit={handleRate} className="grid gap-4 sm:grid-cols-4">
          <Field label={t.settings.rateFrom} htmlFor="rate-base">
            <SelectInput
              id="rate-base"
              value={rateBase}
              onChange={(event) => {
                // Choosing the other one swaps them: they are never the same
                if (event.target.value === rateQuote) setRateQuote(rateBase);
                setRateBase(event.target.value);
              }}
            >
              {currencyOptions}
            </SelectInput>
          </Field>
          <Field label={t.settings.rateTo} htmlFor="rate-quote">
            <SelectInput
              id="rate-quote"
              value={rateQuote}
              onChange={(event) => {
                if (event.target.value === rateBase) setRateBase(rateQuote);
                setRateQuote(event.target.value);
              }}
            >
              {currencyOptions}
            </SelectInput>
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
            <button
              type="submit"
              className={cn(primaryButtonClass, sectionButtonClass)}
              disabled={saveRate.isPending}
            >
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
                <li key={rate.id} className="flex items-center justify-between py-1 text-[15px]">
                  <span className="text-ink">
                    {rateLabel(rate)}
                    <span className="ml-2 text-muted">{t.settings.since(formatDate(rate.rate_date))}</span>
                  </span>
                  <button
                    type="button"
                    title={t.settings.deleteConfirm}
                    onClick={() => askDeleteRate(rate)}
                    className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsSection>

      <DeleteUserSettings />

      {confirmDialog}
    </div>
  );
}

/**
 * Form for base currency and time zone. A new base currency also converts
 * budgets and goals, so it asks first. `onSaved` runs after the profile is
 * updated.
 */
function PreferencesForm({
  user,
  onSaved,
}: {
  user: User;
  onSaved: () => Promise<void>;
}) {
  const { t, errorMessage, currencyLabel } = useI18n();
  const zones = useMemo(() => timeZones(), []);
  const [baseCurrency, setBaseCurrency] = useState(user.base_currency);
  const [timezone, setTimezone] = useState(user.timezone);
  const { confirm, confirmDialog } = useConfirm();

  const updateProfile = useMutation({
    mutationFn: (payload: UserUpdatePayload) => api.patch<User>("/auth/me", payload),
    onSuccess: onSaved,
  });

  const handleProfile = (event: FormEvent) => {
    event.preventDefault();
    const payload = { base_currency: baseCurrency, timezone };
    if (baseCurrency === user.base_currency) {
      updateProfile.mutate(payload);
      return;
    }
    confirm({
      title: t.settings.currencyTitle(baseCurrency),
      message: t.settings.currencyMessage(user.base_currency, baseCurrency),
      confirmLabel: t.settings.currencyConfirm,
      onConfirm: () => updateProfile.mutateAsync(payload),
    });
  };

  return (
      <SettingsSection title={t.settings.preferences} hint={t.settings.preferencesHint}>
        <form onSubmit={handleProfile} className="grid gap-4 sm:grid-cols-2">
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
          <div className="sm:col-span-2">
            <button
              type="submit"
              className={cn(primaryButtonClass, sectionButtonClass)}
              disabled={updateProfile.isPending}
            >
              {t.settings.savePreferences}
            </button>
          </div>
          <div className="sm:col-span-2">
            <FormError message={updateProfile.error ? errorMessage(updateProfile.error) : null} />
          </div>
        </form>
        {confirmDialog}
      </SettingsSection>
  );
}
