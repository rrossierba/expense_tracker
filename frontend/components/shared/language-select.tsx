"use client";

import { LOCALE_NAMES, isLocale } from "../../lib/i18n/config";
import { useI18n } from "../providers/i18n-provider";
import { SelectInput } from "./form-controls";

/** Language of the pages before the login, where there is no account to save it in. */
export function LanguageSelect() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className="mx-auto w-40">
      <SelectInput
        aria-label={t.common.language}
        value={locale}
        onChange={(event) => {
          if (isLocale(event.target.value)) setLocale(event.target.value);
        }}
        className="mt-0!"
      >
        {LOCALE_NAMES.map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </SelectInput>
    </div>
  );
}
