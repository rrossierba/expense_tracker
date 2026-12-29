import type { Locale } from "../config";
import { en } from "./en";
import { es } from "./es";
import { it, type Messages } from "./it";

export type { Messages };

/** All the texts of the interface in one language. */
export function getMessages(locale: Locale): Messages {
  switch (locale) {
    case "en":
      return en;
    case "es":
      return es;
    default:
      return it;
  }
}
