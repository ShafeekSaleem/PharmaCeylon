import { NotificationCategory, RoleName } from "@prisma/client";
import { criticalEmail, digestEmail, formatRupees } from "./notification-email-content";
import {
  CRITICAL_EMAIL_MAX_ATTEMPTS,
  DEFAULT_CRITICAL_EMAIL_GRACE_MS,
  NotificationEmailService,
  digestDayDue,
  digestWeekDue,
} from "./notification-email.service";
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

describe("digestWeekDue (N1 review)", () => {
  const zone = "Asia/Colombo";
  it("sends on Monday from 07:00, for the Monday to Sunday just ended", () => {
    expect(digestWeekDue(zone, new Date("2026-12-14T01:00:00Z"))).toBeNull(); // Mon 06:30
    expect(digestWeekDue(zone, new Date("2026-12-14T01:30:00Z"))).toBe("w2026-12-07"); // Mon 07:00
    expect(digestWeekDue(zone, new Date("2026-12-15T05:00:00Z"))).toBeNull(); // Tuesday
  });
});

describe("summary and critical email headers (N1 review)", () => {
  it("offers a way out of every notification email and names a weekly summary", () => {
    const weekly = digestEmail({
      to: "o@x.test",
      fullName: "O",
      pharmacyName: "P",
      dayLabel: "the week of Mon 7 Dec",
      webUrl: "https://app.example",
      figures: [],
      waiting: [],
      topItems: [],
      weekly: true,
    });
    expect(weekly.headers?.["List-Unsubscribe"]).toBe("<https://app.example/settings/notifications>");
    expect(weekly.html).toContain("You asked for a weekly summary");
    expect(weekly.label).toBe("Weekly summary");
    const critical = criticalEmail({
      to: "o@x.test",
      fullName: "O",
      pharmacyName: "P",
      webUrl: "https://app.example",
      items: [{ title: "A", message: "", branchName: null, actionHref: null }],
    });
    expect(critical.headers?.["List-Unsubscribe"]).toBe("<https://app.example/settings/notifications>");
  });
});

describe("NotificationEmailService critical pass (N1 review)", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  function setup(env: Record<string, string | undefined> = {}) {
    const prisma = {
      notification: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const config = { get: (key: string) => env[key] };
    const service = new NotificationEmailService(prisma as never, config as never, {} as never);
    return { prisma, service };
  }

  it("looks at alerts critical for at least the grace period, and retries interrupted or failed sends", async () => {
    const { prisma, service } = setup();
    await service.sendCritical({ now });
    const where = prisma.notification.findMany.mock.calls[0][0].where;
    expect(where.criticalSince.lte).toEqual(new Date(now.getTime() - DEFAULT_CRITICAL_EMAIL_GRACE_MS));
    expect(where.OR).toEqual([
      { emailStatus: null },
      { emailStatus: "sending", emailedAt: { lt: expect.any(Date) } },
      {
        emailStatus: "failed",
        emailAttempts: { lt: CRITICAL_EMAIL_MAX_ATTEMPTS },
        emailedAt: { lt: expect.any(Date) },
      },
    ]);
  });

  it("can change the grace period", () => {
    expect(setup({ NOTIFICATION_EMAIL_GRACE_MS: "0" }).service.graceMs()).toBe(0);
    expect(setup().service.graceMs()).toBe(DEFAULT_CRITICAL_EMAIL_GRACE_MS);
  });

  it("stays idle, claiming nothing, while production email isn't configured", async () => {
    const { prisma, service } = setup({ NODE_ENV: "production", EMAIL_DELIVERY_MODE: "console" });
    await expect(service.run({ now })).resolves.toBeNull();
    expect(prisma.notification.findMany).not.toHaveBeenCalled();
  });
});
