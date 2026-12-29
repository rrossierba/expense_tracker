import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { readablePair } from "../../lib/colors";
import { cn, fitAmount } from "../../lib/utils";
import { Rosette } from "../shared/rosette";

type NoteSize = "small" | "medium" | "large";

/** Classes of the note, of its rosette and of the balance, for each size. */
function sizeClasses(size: NoteSize) {
  switch (size) {
    case "large":
      return {
        note: "min-h-44 sm:min-h-56 sm:px-7 sm:py-6",
        rosette: "-right-24 -top-28 h-110 w-110",
        amount: "[--amount-size:34px] sm:[--amount-size:48px]",
      };
    case "medium":
      return {
        note: "min-h-32 sm:min-h-48 sm:px-6 sm:py-5",
        rosette: "-right-20 -top-20 h-85 w-85",
        amount: "[--amount-size:28px] sm:[--amount-size:34px]",
      };
    default:
      return {
        note: "min-h-26 sm:min-h-36",
        rosette: "-right-18 -top-14 h-65 w-65",
        amount: "[--amount-size:25px]",
      };
  }
}

/** Waves of the rosette: always the same for an account, on every page. */
function lobesOf(accountId: string): number {
  const sum = [...accountId].reduce((total, char) => total + char.charCodeAt(0), 0);
  return 5 + (sum % 5);
}

/**
 * An account as a banknote, in the color chosen by the user. Between two pages
 * that show the same account it moves from one place to the other.
 */
export function AccountNote({
  accountId,
  color,
  title,
  amount,
  linked = false,
  size = "small",
  action,
  children,
}: {
  accountId: string;
  color: string | null | undefined;
  title: string;
  /** Balance, already formatted. */
  amount: string;
  /** Makes the whole note a link to the page of the account. */
  linked?: boolean;
  size?: NoteSize;
  /** Button in the top corner, above the link. */
  action?: ReactNode;
  /** Small text under the balance. */
  children?: ReactNode;
}) {
  const classes = sizeClasses(size);
  return (
    <ViewTransition name={`account-${accountId}`} share="note" default="none">
      <div
        className={cn(
          "relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-lg px-5 py-4",
          classes.note,
          linked && "transition-transform duration-200 ease-soft hover:-translate-y-0.5"
        )}
        style={readablePair(color)}
      >
        <Rosette
          lobes={lobesOf(accountId)}
          lines={11}
          strokeWidth={0.3}
          className={cn("pointer-events-none absolute opacity-20", classes.rosette)}
        />
        <div className="relative flex items-start justify-between gap-3">
          <span className="font-semibold wrap-anywhere">{title}</span>
          {action && <span className="relative z-10 -mr-2 -mt-1.5">{action}</span>}
        </div>
        <div className="@container relative">
          <b
            className={cn(
              "block whitespace-nowrap leading-tight tracking-tight tabular-nums font-stretch-[112%]",
              classes.amount
            )}
            style={fitAmount(amount)}
          >
            {amount}
          </b>
          {children && <span className="text-sm tabular-nums">{children}</span>}
        </div>
        {linked && (
          <Link
            href={`/accounts/${accountId}`}
            prefetch
            aria-label={`${title}, ${amount}`}
            className="absolute inset-0 rounded-lg outline-current focus-visible:-outline-offset-4"
          />
        )}
      </div>
    </ViewTransition>
  );
}
