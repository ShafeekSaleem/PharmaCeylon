import { localDateWords } from "../i18n/dates";
import { currentLanguage, type Phrase, t } from "../i18n/words";
import { ownerWords } from "./owner.words";

/**
 * The owner screens spell some dates out in full ("Friday 18 December", "January 2027"). This
 * swaps the whole day and month names for the chosen language's, then the short ones
 * (`localDateWords`); numbers and their order stay as they are. English comes back as it was.
 */
const LONG_NAMES: Record<string, Phrase> = {
  Sunday: ownerWords.daySunday,
  Monday: ownerWords.dayMonday,
  Tuesday: ownerWords.dayTuesday,
  Wednesday: ownerWords.dayWednesday,
  Thursday: ownerWords.dayThursday,
  Friday: ownerWords.dayFriday,
  Saturday: ownerWords.daySaturday,
  January: ownerWords.monthJanuary,
  February: ownerWords.monthFebruary,
  March: ownerWords.monthMarch,
  April: ownerWords.monthApril,
  May: ownerWords.monthMay,
  June: ownerWords.monthJune,
  July: ownerWords.monthJuly,
  August: ownerWords.monthAugust,
  September: ownerWords.monthSeptember,
  October: ownerWords.monthOctober,
  November: ownerWords.monthNovember,
  December: ownerWords.monthDecember,
};

const LONG_NAME =
  /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|January|February|March|April|May|June|July|August|September|October|November|December)\b/g;

export function ownerDateWords(text: string): string {
  if (currentLanguage() === "en") return text;
  const long = text.replace(LONG_NAME, (name) => {
    const phrase = LONG_NAMES[name];
    return phrase ? t(phrase) : name;
  });
  return localDateWords(long);
}
