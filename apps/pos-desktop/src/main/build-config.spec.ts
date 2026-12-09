import { setting } from "./build-config";

describe("settings built into a release (P7 #53)", () => {
  const built = { POS_API_BASE_URL: "https://pos.example.lk/api/v1", POS_OFFLINE_AUTHORITY_KEY_ID: null };

  it("come from the build when the PC sets nothing", () => {
    expect(setting("POS_API_BASE_URL", {}, built)).toBe("https://pos.example.lk/api/v1");
  });

  it("give way to an environment variable on the PC", () => {
    expect(setting("POS_API_BASE_URL", { POS_API_BASE_URL: "https://staging.example.lk" }, built)).toBe(
      "https://staging.example.lk",
    );
  });

  it("are unset when neither has a value (an empty variable counts as unset)", () => {
    expect(setting("POS_OFFLINE_AUTHORITY_KEY_ID", { POS_OFFLINE_AUTHORITY_KEY_ID: "" }, built)).toBeUndefined();
    expect(setting("POS_OFFLINE_AUTHORITY_PUBLIC_KEY", {}, {})).toBeUndefined();
  });
});
