/**
 * Phone plan Phase 4 item 1 (Sinhala and Tamil, owner's choice 20 Dec 2026: both, and the web
 * stays English for now): the app's words in three languages.
 *
 * Each area of the app keeps its words in one `*.words.ts` file, every phrase with its English,
 * Sinhala and Tamil side by side, so a reader of either language can check a whole screen at
 * once. `t()` picks the phone's chosen language, falls back to English for a phrase still
 * waiting for its translation, and fills `{name}` placeholders. A phrase that counts something
 * gives `one` and `other` forms (Sinhala and Tamil, like English, use those two).
 */

export type Language = "en" | "si" | "ta";

export const LANGUAGES: readonly Language[] = ["en", "si", "ta"];

/** One phrase in one language: plain, or the two forms of a counted phrase. */
export type Form = string | { one: string; other: string };

export type Phrase = Record<Language, Form>;

export type WordList = Record<string, Phrase>;

export type Params = Record<string, string | number>;

let current: Language = "en";

/** Set by the language store (`language.ts`); everything below reads it. */
export function setCurrentLanguage(language: Language): void {
  current = language;
}

export function currentLanguage(): Language {
  return current;
}

/**
 * Runs `read` with the words in another language, then puts the chosen one back. For the few
 * places that must compare with English text the API sends, such as "Done today" on Work.
 */
export function inLanguage<T>(language: Language, read: () => T): T {
  const chosen = current;
  current = language;
  try {
    return read();
  } finally {
    current = chosen;
  }
}

/** Keeps the keys and their phrases typed, so a missing key is a type error. */
export function defineWords<T extends WordList>(words: T): T {
  return words;
}

function isEmpty(form: Form | undefined): boolean {
  if (form === undefined) return true;
  return typeof form === "string" ? form.trim() === "" : !form.one.trim() || !form.other.trim();
}

function fill(text: string, params: Params | undefined): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}

/**
 * The phrase in the chosen language (or `language`), with its placeholders filled. A counted
 * phrase picks `one` for a `count` of exactly 1 and `other` for anything else.
 */
export function t(phrase: Phrase, params?: Params, language: Language = current): string {
  const form = isEmpty(phrase[language]) ? phrase.en : phrase[language];
  const text =
    typeof form === "string" ? form : Number(params?.count) === 1 ? form.one : form.other;
  return fill(text, params);
}

/** The `{placeholders}` a form uses, sorted, for the word list checks. */
export function placeholdersOf(form: Form): string[] {
  const texts = typeof form === "string" ? [form] : [form.one, form.other];
  const names = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/\{(\w+)\}/g)) names.add(match[1] ?? "");
  }
  return [...names].sort();
}

/**
 * What is wrong with a word list: a phrase with no English, a Sinhala or Tamil phrase missing,
 * or one whose placeholders differ from the English. Used by the tests over every list.
 */
export function wordListProblems(name: string, words: WordList): string[] {
  const problems: string[] = [];
  for (const [key, phrase] of Object.entries(words)) {
    if (isEmpty(phrase.en)) {
      problems.push(`${name}.${key}: no English`);
      continue;
    }
    const counted = typeof phrase.en !== "string";
    const wanted = placeholdersOf(phrase.en).join(",");
    for (const language of ["si", "ta"] as const) {
      const form = phrase[language];
      if (isEmpty(form)) {
        problems.push(`${name}.${key}: no ${language}`);
        continue;
      }
      if ((typeof form !== "string") !== counted) {
        problems.push(`${name}.${key}: ${language} should ${counted ? "" : "not "}have one/other forms`);
        continue;
      }
      const has = placeholdersOf(form).join(",");
      if (has !== wanted) problems.push(`${name}.${key}: ${language} has {${has}}, English has {${wanted}}`);
    }
  }
  return problems;
}
