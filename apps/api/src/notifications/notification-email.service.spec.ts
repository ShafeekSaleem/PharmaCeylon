import { NotificationCategory, RoleName } from "@prisma/client";
import { criticalEmail, digestEmail, formatRupees } from "./notification-email-content";
import { digestDayDue } from "./notification-email.service";
import { effectiveEmailCategories, isOwner } from "./notification-email-prefs";

describe("notification email preferences", () => {
  it("defaults owners to every category and everyone else to none", () => {
    expect(effectiveEmailCategories(null, true)).toHaveLength(Object.values(NotificationCategory).length);
    expect(effectiveEmailCategories(null, false)).toEqual([]);
  });

  it("keeps a stored list, in the settings order, ignoring unknown values", () => {
    expect(effectiveEmailCategories(["transfers", "bogus", "inventory"], true)).toEqual(["inventory", "transfers"]);
    expect(effectiveEmailCategories([], true)).toEqual([]);
  });

  it("treats an owner role at any branch as an owner", () => {
    expect(isOwner([{ role: RoleName.cashier }, { role: RoleName.owner }])).toBe(true);
    expect(isOwner([{ role: RoleName.manager }])).toBe(false);
  });
});

describe("digestDayDue", () => {
  const zone = "Asia/Colombo";
  it("sends the evening summary for the same day from 20:00", () => {
    expect(digestDayDue(zone, "20:00", new Date("2026-12-11T14:29:00Z"))).toBeNull(); // 19:59
    expect(digestDayDue(zone, "20:00", new Date("2026-12-11T14:30:00Z"))).toBe("2026-12-11");
    expect(digestDayDue(zone, "20:00", new Date("2026-12-11T18:00:00Z"))).toBe("2026-12-11"); // 23:30
  });

  it("sends the morning summary for the day before from 07:00", () => {
    expect(digestDayDue(zone, "07:00", new Date("2026-12-12T01:00:00Z"))).toBeNull(); // 06:30
    expect(digestDayDue(zone, "07:00", new Date("2026-12-12T01:30:00Z"))).toBe("2026-12-11");
  });
});

describe("email content", () => {
  const webUrl = "https://app.example";
  it("names a single critical item in the subject and links to it", () => {
    const email = criticalEmail({
      to: "o@x.test",
      fullName: "Owner <b>",
      pharmacyName: "City Pharmacy",
      webUrl,
      items: [{ title: "Counter 2 not heard from", message: "", branchName: "Main", actionHref: "/settings/counters" }],
    });
    expect(email.subject).toBe("Needs attention: Counter 2 not heard from");
    expect(email.text).toContain(`${webUrl}/settings/counters`);
    expect(email.html).toContain("Owner &lt;b&gt;");
  });

  it("never links outside the web app", () => {
    const email = criticalEmail({
      to: "o@x.test",
      fullName: "O",
      pharmacyName: "P",
      webUrl,
      items: [
        { title: "A", message: "m", branchName: null, actionHref: "//evil.test" },
        { title: "B", message: "m", branchName: null, actionHref: "https://evil.test" },
      ],
    });
    expect(email.subject).toBe("2 things need attention at P");
    expect(email.text).not.toContain("evil");
  });

  it("lists figures and what is waiting in the summary", () => {
    const email = digestEmail({
      to: "o@x.test",
      fullName: "O",
      pharmacyName: "P",
      dayLabel: "Thu 11 Dec",
      webUrl,
      figures: [{ branchName: "Main", salesCount: 3, salesTotal: 1234.5, refundsCount: 1, refundsTotal: 100 }],
      waiting: [{ category: "purchasing", count: 2 }],
      topItems: [],
    });
    expect(email.subject).toBe("P summary for Thu 11 Dec");
    expect(email.text).toContain("Main: 3 sales, Rs 1,234.50; 1 refunds, Rs 100.00");
    expect(email.text).toContain("Purchase orders: 2");
    expect(formatRupees(0)).toBe("Rs 0.00");
  });
});
