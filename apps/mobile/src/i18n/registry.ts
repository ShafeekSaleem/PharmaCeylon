import { alertsWords } from "../alerts/alerts.words";
import { todayWords } from "../today/today.words";
import { appWords } from "./app.words";
import type { WordList } from "./words";

/**
 * Every word list in the app, checked together by `words.test.ts` (each phrase has its Sinhala
 * and Tamil, with the same placeholders as the English). One slot per area, kept apart by a
 * blank line, so the areas can be added in any order.
 */
export const WORD_LISTS: Record<string, WordList> = {
  app: appWords,

  // shell

  today: todayWords,
  alerts: alertsWords,

  // work

  // decide

  // stock

  // owner

};
