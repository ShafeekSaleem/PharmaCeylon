import { defineWords } from "./words";

/**
 * The app's frame: the bottom tabs and the profile page's Language section. Drafts in Sinhala
 * and Tamil, to be checked by a reader of each before a store release.
 */
export const appWords = defineWords({
  tabToday: { en: "Today", si: "අද", ta: "இன்று" },
  tabWork: { en: "Work", si: "වැඩ", ta: "பணிகள்" },
  tabStock: { en: "Stock", si: "තොග", ta: "இருப்பு" },
  tabAlerts: { en: "Alerts", si: "දැනුම්දීම්", ta: "அறிவிப்புகள்" },

  languageSection: { en: "Language", si: "භාෂාව", ta: "மொழி" },
  languageNote: {
    en: "Names, amounts and messages from the server can still show in English.",
    si: "නම්, මුදල් සහ සේවාදායකයෙන් එන පණිවිඩ තවමත් ඉංග්‍රීසියෙන් පෙන්විය හැක.",
    ta: "பெயர்கள், தொகைகள் மற்றும் சேவையகத்திலிருந்து வரும் செய்திகள் இன்னும் ஆங்கிலத்தில் தெரியலாம்.",
  },
});
