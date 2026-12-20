import { setCurrentLanguage } from "../i18n/words";
import { createDecidedStore, DECIDED_KEEP_MS, decidedMatchTitle, decidedTitle } from "./decided";

describe("Decided just now (M2 #398 Phase 3)", () => {
  it("keeps recent decisions, newest first, for ten minutes", () => {
    let clock = 0;
    const store = createDecidedStore(() => clock);
    const listener = jest.fn();
    store.subscribe(listener);

    store.add({ entityId: "a", kind: "transfer.approve", subject: "A", outcome: "approved" });
    clock = 1000;
    store.add({ entityId: "b", kind: "purchase_order.approve", subject: "B", outcome: "rejected" });
    expect(store.recent().map((e) => e.entityId)).toEqual(["b", "a"]);
    expect(store.has("a")).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);

    clock = DECIDED_KEEP_MS + 500;
    expect(store.recent().map((e) => e.entityId)).toEqual(["b"]);
  });

  it("keeps one entry per document and at most twenty", () => {
    const store = createDecidedStore(() => 0);
    for (let i = 0; i < 25; i += 1) {
      store.add({ entityId: `d${i}`, kind: "transfer.approve", subject: "", outcome: "approved" });
    }
    store.add({ entityId: "d24", kind: "transfer.approve", subject: "", outcome: "rejected" });
    expect(store.recent()).toHaveLength(20);
    expect(store.recent()[0]).toMatchObject({ entityId: "d24", outcome: "rejected" });
  });
});

describe("Done today on Work, in another language (phone plan Phase 4 item 1)", () => {
  it("shows the title in the chosen language but matches the API's English record", () => {
    const entry = { kind: "sale_refund.approve" as const, outcome: "approved" as const };
    const english = decidedTitle(entry).toLowerCase();
    setCurrentLanguage("ta");
    try {
      expect(decidedTitle(entry).toLowerCase()).not.toBe(english);
      expect(decidedMatchTitle(entry)).toBe(english);
    } finally {
      setCurrentLanguage("en");
    }
  });
});
