"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useI18n } from "./i18n-provider";

/** Something to do next, offered by a notice. */
interface NoticeAction {
  label: string;
  onClick: () => void;
}

type Notify = (message: string, action?: NoticeAction) => void;

interface Notice {
  id: number;
  message: string;
  action?: NoticeAction;
  /** Page the notice comes from: its action makes sense only there. */
  pathname: string;
}

const NoticeContext = createContext<Notify | undefined>(undefined);

/**
 * Shows a short message at the bottom of the page when something is saved, and
 * tells it to screen readers. A new notice replaces the previous one. Errors
 * do not go here: they stay next to what failed until it is corrected.
 */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastId = useRef(0);

  const startTimer = useCallback((hasAction: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), hasAction ? 12_000 : 6_000);
  }, []);

  const notify = useCallback<Notify>(
    (message, action) => {
      const next = { id: ++lastId.current, message, action, pathname };
      clearTimeout(timer.current);
      // After the dialog has closed: what is behind it is hidden from screen readers
      timer.current = setTimeout(() => {
        setNotice(next);
        startTimer(!!action);
      }, 50);
    },
    [pathname, startTimer]
  );

  const visible = notice && (!notice.action || notice.pathname === pathname) ? notice : null;
  // It does not disappear while it is being read or used
  const pause = () => clearTimeout(timer.current);
  const resume = () => startTimer(!!visible?.action);

  return (
    <NoticeContext.Provider value={notify}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center">
        {/* Always in the page, or screen readers would miss the first message */}
        <div role="status">
          {visible && (
            <div
              key={visible.id}
              onMouseEnter={pause}
              onMouseLeave={resume}
              onFocus={pause}
              onBlur={resume}
              className="pointer-events-auto flex items-center gap-1 rounded-md bg-ink pl-4 pr-1 text-[15px] font-medium text-surface shadow-2xl"
            >
              {/* The action goes under the message where there is no room beside it */}
              <div className="flex min-w-0 flex-wrap items-center gap-x-5">
                <span className="py-3">{visible.message}</span>
                {visible.action && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotice(null);
                      visible.action?.onClick();
                    }}
                    className="-ml-2 min-h-11 rounded-md px-2 text-left font-bold underline outline-current"
                  >
                    {visible.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label={t.common.close}
                onClick={() => setNotice(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md outline-current"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </NoticeContext.Provider>
  );
}

/**
 * The function that shows a notice, see {@link NoticeProvider}.
 *
 * @throws {Error} If used outside a `NoticeProvider`.
 */
export function useNotify(): Notify {
  const notify = useContext(NoticeContext);
  if (!notify) throw new Error("useNotify must be used within a NoticeProvider");
  return notify;
}
