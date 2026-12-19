import { ConfigService } from "@nestjs/config";
import { transactionDefaults } from "./prisma.service";

const config = (values: Record<string, string>) => new ConfigService(values);

describe("transactionDefaults", () => {
  it("keeps Prisma's own defaults when nothing is set", () => {
    expect(transactionDefaults(config({}))).toBeUndefined();
    expect(
      transactionDefaults(config({ PRISMA_TRANSACTION_TIMEOUT_MS: "" })),
    ).toBeUndefined();
  });

  it("reads the timeout and the wait", () => {
    expect(
      transactionDefaults(
        config({
          PRISMA_TRANSACTION_TIMEOUT_MS: "60000",
          PRISMA_TRANSACTION_MAX_WAIT_MS: "30000",
        }),
      ),
    ).toEqual({ timeout: 60_000, maxWait: 30_000 });
    expect(
      transactionDefaults(config({ PRISMA_TRANSACTION_TIMEOUT_MS: "60000" })),
    ).toEqual({ timeout: 60_000 });
  });

  it("refuses a value that isn't a whole number of milliseconds", () => {
    for (const bad of ["abc", "0", "-5", "1.5"]) {
      expect(() =>
        transactionDefaults(config({ PRISMA_TRANSACTION_TIMEOUT_MS: bad })),
      ).toThrow("PRISMA_TRANSACTION_TIMEOUT_MS");
    }
  });
});
