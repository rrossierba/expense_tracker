import type { ReactNode } from "react";

/** Section of the settings: title and explanation beside its controls, above them on small screens. */
export function SettingsSection({
  title,
  hint,
  status,
  children,
}: {
  title: string;
  hint: string;
  /** Current state, under the explanation. */
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="gap-x-14 border-t border-line pt-7 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <div>
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-1 text-[15px] text-muted">{hint}</p>
        {status && <div className="mt-3">{status}</div>}
      </div>
      <div className="mt-5 min-w-0 lg:mt-0">{children}</div>
    </section>
  );
}
