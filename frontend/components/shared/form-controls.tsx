import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

/** Tailwind classes shared by the text inputs and selects. */
export const inputClass =
  "mt-1.5 block w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 shadow-xs transition placeholder:text-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-100";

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
    <label htmlFor={htmlFor} className="block text-sm font-semibold text-gray-700">
      {label}
      {children}
      {hint && <span className="mt-1 block text-xs font-normal text-gray-400">{hint}</span>}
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
  return <p className="rounded-xl bg-red-50 px-3.5 py-3 text-sm font-medium text-red-700">{message}</p>;
}

/** Tailwind classes of the main action button. */
export const primaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm shadow-emerald-200 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60";

/** Tailwind classes of secondary buttons (cancel, back). */
export const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-bold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60";

/** Tailwind classes of buttons that confirm a loss of data (delete, discard). */
export const dangerButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm shadow-red-200 transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60";
