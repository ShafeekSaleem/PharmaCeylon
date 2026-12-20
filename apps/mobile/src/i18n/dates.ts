import { currentLanguage, type Language } from "./words";

/**
 * Dates come from `@pharmaceylon/shared`'s display helpers in English ("Mon 7 Dec", "7 Dec
 * 2026"), the same words the web shows. On the phone the short month and day names are swapped
 * for the chosen language's; the numbers and their order stay as they are.
 */

const MONTHS: Record<Exclude<Language, "en">, readonly string[]> = {
  si: ["ජන", "පෙබ", "මාර්තු", "අප්‍රේල්", "මැයි", "ජූනි", "ජූලි", "අගෝ", "සැප්", "ඔක්", "නොවැ", "දෙසැ"],
  ta: ["ஜன.", "பிப்.", "மார்.", "ஏப்.", "மே", "ஜூன்", "ஜூலை", "ஆக.", "செப்.", "அக்.", "நவ.", "டிச."],
};

const DAYS: Record<Exclude<Language, "en">, readonly string[]> = {
  si: ["ඉරිදා", "සඳුදා", "අඟහ", "බදාදා", "බ්‍රහස්", "සිකු", "සෙන"],
  ta: ["ஞாயி.", "திங்.", "செவ்.", "புத.", "வியா.", "வெள்.", "சனி"],
};

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 7 Dec" → "සඳුදා 7 දෙසැ" in Sinhala; English text comes back as it was. */
export function localDateWords(text: string, language: Language = currentLanguage()): string {
  if (language === "en") return text;
  return text
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (m) => MONTHS[language][EN_MONTHS.indexOf(m)] ?? m)
    .replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/g, (d) => DAYS[language][EN_DAYS.indexOf(d)] ?? d);
}
