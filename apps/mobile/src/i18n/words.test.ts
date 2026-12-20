import { localDateWords } from "./dates";
import { WORD_LISTS } from "./registry";
import { defineWords, placeholdersOf, t, wordListProblems } from "./words";

const words = defineWords({
  hello: { en: "Hello {name}", si: "ආයුබෝවන් {name}", ta: "வணக்கம் {name}" },
  waiting: {
    en: { one: "{count} decision waiting", other: "{count} decisions waiting" },
    si: { one: "තීරණ {count}ක් ඉතිරියි", other: "තීරණ {count}ක් ඉතිරියි" },
    ta: { one: "{count} முடிவு காத்திருக்கிறது", other: "{count} முடிவுகள் காத்திருக்கின்றன" },
  },
  draft: { en: "Only English so far", si: "", ta: "" },
});

describe("words", () => {
  it("picks the language and fills placeholders", () => {
    expect(t(words.hello, { name: "Nimal" }, "en")).toBe("Hello Nimal");
    expect(t(words.hello, { name: "Nimal" }, "si")).toBe("ආයුබෝවන් Nimal");
    expect(t(words.hello, { name: "Nimal" }, "ta")).toBe("வணக்கம் Nimal");
  });

  it("counts with one and other", () => {
    expect(t(words.waiting, { count: 1 }, "en")).toBe("1 decision waiting");
    expect(t(words.waiting, { count: 3 }, "en")).toBe("3 decisions waiting");
    expect(t(words.waiting, { count: 1 }, "ta")).toBe("1 முடிவு காத்திருக்கிறது");
  });

  it("falls back to English for a phrase not translated yet", () => {
    expect(t(words.draft, undefined, "si")).toBe("Only English so far");
  });

  it("leaves a placeholder it wasn't given", () => {
    expect(t(words.hello, {}, "en")).toBe("Hello {name}");
  });

  it("finds missing translations and mismatched placeholders", () => {
    expect(placeholdersOf(words.waiting.en)).toEqual(["count"]);
    expect(wordListProblems("test", words)).toEqual(["test.draft: no si", "test.draft: no ta"]);
    expect(
      wordListProblems("bad", { x: { en: "{a} and {b}", si: "{a}", ta: { one: "{a}", other: "{b}" } } }),
    ).toEqual(["bad.x: si has {a}, English has {a,b}", "bad.x: ta should not have one/other forms"]);
  });

  it("translates the short month and day names in dates", () => {
    expect(localDateWords("Mon 7 Dec", "en")).toBe("Mon 7 Dec");
    expect(localDateWords("Mon 7 Dec", "ta")).toBe("திங். 7 டிச.");
    expect(localDateWords("7 May 2026", "si")).toBe("7 මැයි 2026");
  });

  it("has every phrase of every list in Sinhala and Tamil", () => {
    const problems = Object.entries(WORD_LISTS).flatMap(([name, list]) => wordListProblems(name, list));
    expect(problems).toEqual([]);
  });
});
