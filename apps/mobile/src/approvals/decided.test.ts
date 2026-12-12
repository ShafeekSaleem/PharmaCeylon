import { createDecidedStore, DECIDED_KEEP_MS } from "./decided";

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
