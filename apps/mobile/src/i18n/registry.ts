import { appWords } from "./app.words";
import type { WordList } from "./words";

// One import slot per area, kept apart by a blank line like the list below.

import { shellWords } from "./shell.words";

import { alertsWords } from "../alerts/alerts.words";
import { todayWords } from "../today/today.words";

import { workWords } from "../work/work.words";

import { decideWords } from "../approvals/decide.words";

import { stockWords } from "../stock/stock.words";

import { ownerWords } from "../owner/owner.words";
import { ownerLookupWords } from "../owner/ownerLookup.words";
import { ownerPlansWords } from "../owner/ownerPlans.words";

/**
 * Every word list in the app, checked together by `words.test.ts` (each phrase has its Sinhala
 * and Tamil, with the same placeholders as the English). One slot per area, kept apart by a
 * blank line, so the areas can be added in any order.
 */
export const WORD_LISTS: Record<string, WordList> = {
  app: appWords,

  shell: shellWords,

  today: todayWords,
  alerts: alertsWords,

  work: workWords,

  decide: decideWords,

  stock: stockWords,

  owner: ownerWords,
  ownerLookup: ownerLookupWords,
  ownerPlans: ownerPlansWords,

};
