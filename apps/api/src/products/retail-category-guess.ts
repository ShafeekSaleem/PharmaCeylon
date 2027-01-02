/**
 * Where a shop item is likely to be filed, from the words in its name (PD1 #559). A guess picks
 * the chip in the Add form; the person sees it and can tap another. No match is a normal answer.
 *
 * First match wins, so a narrower kind of thing comes before the wider one it sounds like:
 * "baby shampoo" is a baby toiletry, "shampoo" is hair care.
 */
const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(diaper|diapers|nappy|nappies|pampers|huggies|pull[- ]?ups)\b/, "BABY_CARE_DIAPERS"],
  [/\b(infant formula|follow[- ]on formula|lactogen|nan \d|sma|similac)\b/, "BABY_CARE_BABY_FORMULA"],
  [/\b(cerelac|nestum|baby (food|cereal|rice))\b/, "BABY_CARE_BABY_FOOD"],
  [/\b(feeding bottle|teat|teats|soother|pacifier|sipper|breast pump)\b/, "BABY_CARE_FEEDING"],
  [/\b(maternity|nursing pad|nursing pads|breast pad|breast pads)\b/, "BABY_CARE_MOTHER_CARE"],
  [/\bbaby\b.*\b(cream|lotion|oil|powder)\b/, "BABY_CARE_BABY_SKIN_CARE"],
  [/\bbaby\b.*\b(wipe|wipes|soap|shampoo|cologne|bath|wash)\b/, "BABY_CARE_BABY_TOILETRIES"],
  [/\b(baby|infant|toddler)\b/, "BABY_CARE"],
  [/\b(bp (monitor|apparatus)|blood pressure|sphygmomanometer)\b/, "MEDICAL_DEVICES_BP_MONITORS"],
  [/\b(glucometer|glucose (meter|monitor|strip|strips)|test strips?|lancets?)\b/, "MEDICAL_DEVICES_GLUCOSE_MONITORING"],
  [/\bthermometers?\b/, "MEDICAL_DEVICES_THERMOMETERS"],
  [/\bnebuli[sz]ers?\b/, "MEDICAL_DEVICES_NEBULIZERS"],
  [/\b(crutch|crutches|walker|wheelchair|walking stick)\b/, "MEDICAL_DEVICES_MOBILITY_AIDS"],
  [/\b(syringes?|cannula|catheter|stethoscope|oximeter|masks?|gloves?|urine bag)\b/, "MEDICAL_DEVICES_OTHER"],
  [/\b(gauze|dressing|dressings|cotton wool)\b/, "FIRST_AID_DRESSINGS"],
  [/\b(bandages?|plasters?|band[- ]?aid|handyplast|micropore)\b/, "FIRST_AID_BANDAGES"],
  [/\b(antiseptic|dettol liquid|surgical spirit|povidone)\b/, "FIRST_AID_ANTISEPTICS"],
  [/\b(knee|ankle|wrist|elbow|back) (support|brace|cap)\b|\bcervical collar\b/, "FIRST_AID_SUPPORTS_BRACES"],
  [/\bfirst aid (kit|box)\b/, "FIRST_AID_KITS"],
  [/\b(toothpaste|toothbrush|tooth brush|mouthwash|mouth wash|floss|denture)\b/, "PERSONAL_CARE_ORAL_CARE"],
  [/\b(shampoo|conditioner|hair (oil|cream|gel|colou?r|dye|serum|spray))\b/, "PERSONAL_CARE_HAIR_CARE"],
  [/\b(sanitary (napkin|napkins|pad|pads)|tampons?|panty liners?|menstrual)\b/, "PERSONAL_CARE_FEMININE_CARE"],
  [/\b(deodorant|antiperspirant|roll[- ]?on|body spray)\b/, "PERSONAL_CARE_DEODORANTS"],
  [/\b(razor|razors|shaving|after ?shave|blades?)\b/, "PERSONAL_CARE_MENS_GROOMING"],
  [/\b(hand sanitizer|sanitizer|sanitiser)\b/, "HOUSEHOLD_CONVENIENCE_SANITIZERS"],
  [/\b(sun ?screen|sun ?block|spf ?\d+)\b/, "BEAUTY_SKIN_CARE_SUN_CARE"],
  [/\b(acne|pimple)\b/, "BEAUTY_SKIN_CARE_ACNE_CARE"],
  [/\b(face|facial) ?(wash|cream|mask|pack|scrub|serum|toner)\b/, "BEAUTY_SKIN_CARE_FACE_CARE"],
  [/\b(lipstick|lip ?gloss|mascara|eyeliner|foundation|nail polish|kajal)\b/, "BEAUTY_SKIN_CARE_COSMETICS"],
  [/\b(body lotion|moisturi[sz]er|body cream|petroleum jelly|vaseline)\b/, "BEAUTY_SKIN_CARE_BODY_CARE"],
  [/\b(soap|body ?wash|shower gel|hand ?wash|talc|talcum|cologne)\b/, "PERSONAL_CARE_BATH_BODY"],
  [/\b(multivitamins?|centrum)\b/, "VITAMINS_SUPPLEMENTS_MULTIVITAMINS"],
  [/\b(vitamins?|vit [a-e]\d*)\b/, "VITAMINS_SUPPLEMENTS_VITAMINS"],
  [/\b(ensure|glucerna|pediasure|sustagen|nutren)\b/, "NUTRITION_WELLNESS_MEDICAL_NUTRITION"],
  [/\b(whey|protein)\b/, "NUTRITION_WELLNESS_PROTEIN_NUTRITION"],
  [/\b(ors|jeevanee|electrolyte|glucose powder|glucolin)\b/, "NUTRITION_WELLNESS_HYDRATION"],
  [/\b(water bottle|mineral water|drinking water)\b/, "FOOD_BEVERAGE_WATER"],
  [/\b(energy drink|red bull)\b/, "FOOD_BEVERAGE_ENERGY_DRINK"],
  [/\b(juice|nectar)\b/, "FOOD_BEVERAGE_JUICES"],
  [/\b(coca[- ]?cola|sprite|soft drink|ginger beer)\b/, "FOOD_BEVERAGE_SOFT_DRINKS"],
  [/\b(chocolate|toffee|candy|sweets|chewing gum|mints?)\b/, "FOOD_BEVERAGE_CONFECTIONERY"],
  [/\b(biscuits?|cookies|crackers|chips|snacks?)\b/, "FOOD_BEVERAGE_SNACKS"],
  [/\b(tissues?|toilet roll|serviettes?)\b/, "HOUSEHOLD_CONVENIENCE_TISSUES"],
  [/\b(detergent|bleach|cleaner|dish ?wash)\b/, "HOUSEHOLD_CONVENIENCE_CLEANING"],
];

/** The canonical key of the category a shop item's name points at, or null. */
export function guessRetailCategory(name: string): string | null {
  const text = name.toLowerCase().replace(/\s+/g, " ").trim();
  if (!text) return null;
  return RULES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}
