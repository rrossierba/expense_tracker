import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

/** Tailwind classes shared by the text inputs and selects. */
export const inputClass =
  "mt-1.5 block min-h-11 w-full rounded-md border border-control bg-surface px-3 py-2 text-base font-normal text-ink placeholder:text-muted aria-invalid:border-danger disabled:bg-panel sm:text-[15px]";

/**
 * Error of one field, shown below it. The control refers to it with
 * `aria-describedby` and takes the focus, so it is read from there.
 */
export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-[13px] font-medium text-danger">
      {message}
    </p>
  );
}

/** Form field: a label wrapping its control, with an optional hint below. */
export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-semibold text-ink">
      {label}
      {children}
      {hint && <span className="mt-1 block text-[13px] font-normal text-muted">{hint}</span>}
    </label>
  );
}

/** `<input>` with the app style; extra classes are appended. */
export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

/** `<select>` with the app style; extra classes are appended. */
export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

/** Error message of a form; renders nothing without a message. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-danger/10 px-3 py-2.5 text-sm font-medium text-danger">
      {message}
    </p>
  );
}

const buttonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 text-[15px] font-semibold transition-[color,background-color,scale] duration-100 enabled:active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-60";

/** Tailwind classes of the main action button. */
export const primaryButtonClass = `${buttonClass} bg-action text-on-action enabled:hover:bg-action-hover`;

/** Tailwind classes of secondary buttons (cancel, back). */
export const secondaryButtonClass = `${buttonClass} border border-control text-ink enabled:hover:bg-panel`;

/**
 * Tailwind classes to add to the main buttons of the sections in Settings: one
 * above the other, they have the same width, enough for the longest label.
 */
export const sectionButtonClass = "w-full sm:w-80";

/** Tailwind classes of buttons that confirm a loss of data (delete, discard). */
export const dangerButtonClass = `${buttonClass} bg-danger text-on-danger enabled:hover:bg-danger/90`;
