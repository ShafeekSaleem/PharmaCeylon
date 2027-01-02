import { guessRetailCategory } from "./retail-category-guess";

describe("guessRetailCategory", () => {
  it.each([
    ["Pears baby wipes 72s", "BABY_CARE_BABY_TOILETRIES"],
    ["Baby shampoo 200 ml", "BABY_CARE_BABY_TOILETRIES"],
    ["Sunsilk black shine shampoo 180 ml", "PERSONAL_CARE_HAIR_CARE"],
    ["Digital thermometer", "MEDICAL_DEVICES_THERMOMETERS"],
    ["Ensure vanilla 400 g", "NUTRITION_WELLNESS_MEDICAL_NUTRITION"],
    ["Nivea sunscreen SPF50", "BEAUTY_SKIN_CARE_SUN_CARE"],
  ])("%s", (name, key) => expect(guessRetailCategory(name)).toBe(key));

  it("says nothing about a name it doesn't know", () => {
    expect(guessRetailCategory("Mystery thing")).toBeNull();
    expect(guessRetailCategory(" ")).toBeNull();
  });
});
