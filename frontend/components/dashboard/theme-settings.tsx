"use client";

import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyTheme, currentTheme, type Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { useI18n } from "../providers/i18n-provider";
import { secondaryButtonClass } from "../shared/form-controls";
import { SettingsSection } from "../shared/settings-section";

/** Choice between light, dark and the theme of the device; it applies at once. */
export function ThemeSettings() {
  const { t } = useI18n();
  // Rendered only in the browser, once the session is loaded
  const [selected, setSelected] = useState<Theme>(currentTheme);
  const options = [
    { theme: "system", label: t.settings.themeSystem, icon: Monitor },
    { theme: "light", label: t.settings.themeLight, icon: Sun },
    { theme: "dark", label: t.settings.themeDark, icon: Moon },
  ] as const;

  return (
    <SettingsSection title={t.settings.theme} hint={t.settings.themeHint}>
      <div role="group" aria-label={t.settings.theme} className="grid gap-2.5 sm:max-w-lg sm:grid-cols-3">
        {options.map(({ theme, label, icon: Icon }) => (
          <button
            key={theme}
            type="button"
            aria-pressed={selected === theme}
            onClick={() => {
              applyTheme(theme);
              setSelected(theme);
            }}
            className={cn(
              secondaryButtonClass,
              selected === theme && "border-action bg-action/10 text-action"
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
    </SettingsSection>
  );
}
