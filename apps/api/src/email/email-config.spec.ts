import { EmailConfigStartupValidator, emailConfigProblem } from "./email-config";

const config = (env: Record<string, string | undefined>) => ({ get: (key: string) => env[key] }) as never;
const good = {
  NODE_ENV: "production",
  EMAIL_DELIVERY_MODE: "resend",
  RESEND_API_KEY: "re_x",
  EMAIL_FROM: "PharmaCeylon <alerts@pharmaceylon.lk>",
  PUBLIC_WEB_URL: "https://app.pharmaceylon.lk",
};

describe("email configuration (N1 review M2)", () => {
  it("accepts console mode outside production", () => {
    expect(emailConfigProblem(config({ NODE_ENV: "development" }))).toBeNull();
  });

  it("needs Resend, a key, a sender and a public web address in production", () => {
    expect(emailConfigProblem(config(good))).toBeNull();
    expect(emailConfigProblem(config({ ...good, EMAIL_DELIVERY_MODE: "console" }))).toMatch(/resend/);
    expect(emailConfigProblem(config({ ...good, RESEND_API_KEY: undefined }))).toMatch(/RESEND_API_KEY/);
    expect(emailConfigProblem(config({ ...good, EMAIL_FROM: "" }))).toMatch(/EMAIL_FROM/);
    expect(emailConfigProblem(config({ ...good, PUBLIC_WEB_URL: undefined }))).toMatch(/PUBLIC_WEB_URL/);
    expect(emailConfigProblem(config({ ...good, PUBLIC_WEB_URL: "http://localhost:3000" }))).toMatch(/this machine/);
    expect(emailConfigProblem(config({ ...good, PUBLIC_WEB_URL: "not a url" }))).toMatch(/not a web address/);
  });

  it("refuses to start a production API without email, unless told it is a local release", () => {
    expect(() => new EmailConfigStartupValidator(config({ NODE_ENV: "production" })).onModuleInit()).toThrow(
      /Email is not configured/,
    );
    expect(() =>
      new EmailConfigStartupValidator(config({ NODE_ENV: "production", EMAIL_REQUIRED: "false" })).onModuleInit(),
    ).not.toThrow();
    expect(() => new EmailConfigStartupValidator(config(good)).onModuleInit()).not.toThrow();
  });
});
