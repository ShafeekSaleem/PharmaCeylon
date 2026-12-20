import { ownerWords } from "../owner/owner.words";
import { ownerLookupWords } from "../owner/ownerLookup.words";
import { ownerPlansWords } from "../owner/ownerPlans.words";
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

  // today

  // work

  // decide

  // stock

  owner: ownerWords,
  ownerLookup: ownerLookupWords,
  ownerPlans: ownerPlansWords,

};
