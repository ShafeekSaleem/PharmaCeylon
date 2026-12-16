import { phoneWords } from "./notification-phone-words";

describe("phoneWords (M2 #398 Dec 15)", () => {
  it("drops the branch and keeps one short line for low stock", () => {
    expect(
      phoneWords({
        title: "9 products are low on stock",
        message: "2 selling products are out of stock. Panadol 500mg, Amoxil 250mg and 7 more.",
        entityType: "inventory_alert",
        metadata: { affectedCount: 9, outCount: 3, sellingOutCount: 2 },
        branch: { name: "Galle Fort" },
      }),
    ).toEqual({ headline: "9 products are low on stock", summary: "2 out and still selling" });
  });

  it("shortens a counter alert and falls back to the message's first sentence", () => {
    expect(
      phoneWords({
        title: 'Till 2 at "Galle Fort" has gone quiet',
        message: "No heartbeat since 14:05. Check the counter's network.",
        entityType: "counter_alert.counter_quiet",
        metadata: null,
      }),
    ).toEqual({ headline: "Till 2 has gone quiet", summary: "No heartbeat since 14:05" });
  });

  it("has no summary when there is no message", () => {
    expect(
      phoneWords({ title: "Review transfer request TR-0042", message: null, entityType: null, metadata: null }),
    ).toEqual({ headline: "Review transfer request TR-0042", summary: null });
  });
});
