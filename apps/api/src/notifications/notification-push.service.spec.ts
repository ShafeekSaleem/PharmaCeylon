import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { NotificationCategory } from "@prisma/client";
import { PUSH_SNOOZE_CATEGORY_ID } from "@pharmaceylon/shared";
import {
  EXPO_PUSH_URL,
  EXPO_RECEIPTS_URL,
  NotificationPushService,
  PUSH_CHANNEL_ID,
  PUSH_WINDOW_MS,
  isExpoPushToken,
  pushText,
} from "./notification-push.service";

const TOKEN = "ExponentPushToken[abcdefgh12345678]";
const OTHER = "ExponentPushToken[zzzzzzzz87654321]";

describe("pushText (D5: nothing private on the lock screen)", () => {
  it("names no amount, product or person", () => {
    expect(pushText([{ requiresAction: true }])).toEqual({
      title: "PharmaCeylon",
      body: "Something is waiting for your decision.",
    });
    expect(pushText([{ requiresAction: false }]).body).toBe("You have a new alert.");
    expect(pushText([{ requiresAction: true }, { requiresAction: true }]).body).toBe(
      "2 things are waiting for your decision.",
    );
    expect(
      pushText([{ requiresAction: true }, { requiresAction: false }, { requiresAction: false }])
        .body,
    ).toBe("You have 3 new alerts.");
  });

  it("says only which summary is ready (phone plan Phase 3)", () => {
    expect(
      pushText([{ requiresAction: false, dedupeKey: "phone-digest:morning:2026-12-18" }]).body,
    ).toBe("Your morning summary is ready.");
    expect(
      pushText([{ requiresAction: false, dedupeKey: "phone-digest:close:2026-12-19" }]).body,
    ).toBe("Your day-close summary is ready.");
    expect(
      pushText([
        { requiresAction: false, dedupeKey: "phone-digest:close:2026-12-19" },
        { requiresAction: false, dedupeKey: "stock:low:x" },
      ]).body,
    ).toBe("You have 2 new alerts.");
  });
});

describe("isExpoPushToken", () => {
  it("takes Expo tokens only", () => {
    expect(isExpoPushToken(TOKEN)).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[abcdefgh-_12]")).toBe(true);
    expect(isExpoPushToken("fcm:abc")).toBe(false);
    expect(isExpoPushToken("ExponentPushToken[short]")).toBe(false);
    expect(isExpoPushToken(42)).toBe(false);
  });
});

type Row = {
  id: string;
  tenantId: string;
  recipientUserId: string;
  branchId: string | null;
  category: NotificationCategory;
  requiresAction: boolean;
  dedupeKey: string;
  readAt: Date | null;
  archivedAt: Date | null;
  resolvedAt: Date | null;
  snoozedUntil: Date | null;
  pushStatus: string | null;
};

describe("NotificationPushService", () => {
  const now = new Date("2026-12-14T04:00:00Z");
  const row = (over: Partial<Row> = {}): Row => ({
    id: "n1",
    tenantId: "t1",
    recipientUserId: "u1",
    branchId: "b1",
    category: NotificationCategory.transfers,
    requiresAction: true,
    dedupeKey: "event:transfer:x",
    readAt: null,
    archivedAt: null,
    resolvedAt: null,
    snoozedUntil: null,
    pushStatus: null,
    ...over,
  });

  function setup(
    opts: {
      rows?: Row[];
      prefs?: Record<string, unknown> | null;
      devices?: string[];
      phoneSessions?: number;
      member?: boolean;
      tickets?: { status: "ok" | "error"; id?: string; details?: { error?: string } }[];
      env?: Record<string, string>;
    } = {},
  ) {
    const prisma = {
      notification: {
        findMany: jest.fn().mockResolvedValue(opts.rows ?? []),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      notificationPreference: { findUnique: jest.fn().mockResolvedValue(opts.prefs ?? null) },
      pushDevice: {
        findMany: jest
          .fn()
          .mockResolvedValue((opts.devices ?? [TOKEN]).map((token) => ({ token }))),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      session: { count: jest.fn().mockResolvedValue(opts.phoneSessions ?? 1) },
      tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
      pushTicket: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      tenantMembership: {
        findMany: jest.fn().mockResolvedValue(opts.member === false ? [] : [{ userId: "u1" }]),
      },
    };
    const env = opts.env ?? {};
    const config = { get: (key: string) => env[key] };
    const service = new NotificationPushService(prisma as never, config as never);
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: opts.tickets ?? (opts.devices ?? [TOKEN]).map(() => ({ status: "ok" })),
      }),
    });
    service.fetchImpl = fetchImpl as never;
    return { prisma, service, fetchImpl };
  }

  const statusCalls = (prisma: ReturnType<typeof setup>["prisma"]) =>
    prisma.notification.updateMany.mock.calls
      .map(([args]) => args)
      .filter((args) => Array.isArray(args.where.id?.in))
      .map((args) => ({ ids: args.where.id.in, status: args.data.pushStatus }));

  describe("phones", () => {
    const phone = { tenantId: "t1", userId: "u1", client: "phone" } as never;

    it("registers a phone session's push token", async () => {
      const { prisma, service } = setup();
      await expect(service.registerDevice(phone, TOKEN, "android")).resolves.toEqual({
        registered: true,
      });
      expect(prisma.pushDevice.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { token: TOKEN },
          create: expect.objectContaining({ tenantId: "t1", userId: "u1", token: TOKEN }),
        }),
      );
    });

    it("refuses a web or counter session, and anything that isn't a push token", async () => {
      const { service } = setup();
      await expect(
        service.registerDevice({ tenantId: "t1", userId: "u1" } as never, TOKEN, "android"),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.registerDevice(phone, "nope", "android")).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it("forgets only the caller's own phone", async () => {
      const { prisma, service } = setup();
      await service.forgetDevice(phone, TOKEN);
      expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
        where: { token: TOKEN, tenantId: "t1", userId: "u1" },
      });
    });
  });

  describe("sending", () => {
    it("only looks at new notifications that were never pushed, or whose send was interrupted", async () => {
      const { prisma, service } = setup();
      await service.sendNew({ now });
      const where = prisma.notification.findMany.mock.calls[0][0].where;
      expect(where.createdAt.gte).toEqual(new Date(now.getTime() - PUSH_WINDOW_MS));
      expect(where.OR).toEqual([
        { pushStatus: null },
        { pushStatus: "sending", pushedAt: { lt: expect.any(Date) } },
      ]);
    });

    it("pushes one generic message per phone with the newest notification's id", async () => {
      const { prisma, service, fetchImpl } = setup({
        rows: [row({ id: "n1" }), row({ id: "n2", requiresAction: false })],
        devices: [TOKEN, OTHER],
      });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 2, skipped: 0, failed: 0 });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, init] = fetchImpl.mock.calls[0];
      expect(url).toBe(EXPO_PUSH_URL);
      const body = JSON.parse(init.body);
      expect(body).toHaveLength(2);
      expect(body[0]).toEqual({
        to: TOKEN,
        title: "PharmaCeylon",
        body: "You have 2 new alerts.",
        sound: "default",
        priority: "high",
        channelId: PUSH_CHANNEL_ID,
        data: { notificationId: "n2" },
      });
      expect(init.headers.Authorization).toBeUndefined();
      expect(statusCalls(prisma)).toEqual([{ ids: ["n1", "n2"], status: "sent" }]);
    });

    it("claims each row so a second server can't push it again", async () => {
      const { prisma, service, fetchImpl } = setup({ rows: [row()] });
      prisma.notification.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 0, skipped: 0, failed: 0 });
      expect(prisma.notification.updateMany.mock.calls[0][0]).toEqual({
        where: { id: "n1", tenantId: "t1", pushStatus: null },
        data: { pushStatus: "sending", pushedAt: now },
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("sends Expo's access token when one is set", async () => {
      const { service, fetchImpl } = setup({ rows: [row()], env: { EXPO_ACCESS_TOKEN: "secret" } });
      await service.sendNew({ now });
      expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe("Bearer secret");
    });

    it.each([
      ["push is turned off", { prefs: { pushEnabled: false } }],
      ["the category is turned off", { prefs: { transfersEnabled: false } }],
      ["no phone is registered", { devices: [] }],
      ["no phone is still signed in", { phoneSessions: 0 }],
      ["the person is no longer a member", { member: false }],
    ])("skips when %s", async (_label, opts) => {
      const { prisma, service, fetchImpl } = setup({ rows: [row()], ...opts });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 0, skipped: 1, failed: 0 });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(statusCalls(prisma)).toEqual([{ ids: ["n1"], status: "skipped" }]);
    });

    it("skips what was already read, archived, resolved or snoozed, and pushes the rest", async () => {
      const { prisma, service, fetchImpl } = setup({
        rows: [
          row({ id: "read", readAt: now }),
          row({ id: "archived", archivedAt: now }),
          row({ id: "resolved", resolvedAt: now }),
          row({ id: "snoozed", snoozedUntil: new Date(now.getTime() + 60_000) }),
          row({ id: "open" }),
        ],
      });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 1, skipped: 4, failed: 0 });
      expect(JSON.parse(fetchImpl.mock.calls[0][1].body)[0].body).toBe(
        "Something is waiting for your decision.",
      );
      expect(statusCalls(prisma)).toEqual([
        { ids: ["read", "archived", "resolved", "snoozed"], status: "skipped" },
        { ids: ["open"], status: "sent" },
      ]);
    });

    it("forgets phones Expo says no longer take pushes", async () => {
      const { prisma, service } = setup({
        rows: [row()],
        devices: [TOKEN, OTHER],
        tickets: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }],
      });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 1, skipped: 0, failed: 0 });
      expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: "t1", token: { in: [OTHER] } },
      });
    });

    it("marks the send failed when no phone took it", async () => {
      const { prisma, service } = setup({ rows: [row()] });
      (service.fetchImpl as jest.Mock).mockResolvedValue({ ok: false, status: 500 });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 0, skipped: 0, failed: 1 });
      expect(statusCalls(prisma)).toEqual([{ ids: ["n1"], status: "failed" }]);
    });

    it("marks a person's items failed when looking them up breaks, and carries on", async () => {
      const { prisma, service } = setup({
        rows: [row({ id: "a" }), row({ id: "b", recipientUserId: "u2" })],
      });
      prisma.notificationPreference.findUnique.mockRejectedValueOnce(new Error("db down"));
      prisma.tenantMembership.findMany.mockResolvedValue([{ userId: "u1" }, { userId: "u2" }]);
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 1, skipped: 0, failed: 1 });
    });

    it("is off under tests unless an interval is set", () => {
      expect(setup().service.intervalMs()).toBe(0);
      expect(setup({ env: { NOTIFICATION_PUSH_INTERVAL_MS: "5000" } }).service.intervalMs()).toBe(
        5000,
      );
      expect(setup({ env: { NOTIFICATION_PUSH_INTERVAL_MS: "0" } }).service.intervalMs()).toBe(0);
    });
  });

  describe("Snooze 1 h on the push (phone phase 2)", () => {
    const sent = (fetchImpl: jest.Mock) => JSON.parse(fetchImpl.mock.calls[0][1].body)[0];

    it("names the snooze buttons on a push for one alert the Alerts tab could snooze", async () => {
      const { service, fetchImpl, prisma } = setup({ rows: [row({ requiresAction: false })] });
      await service.sendNew({ now });
      const message = sent(fetchImpl);
      expect(message.categoryId).toBe(PUSH_SNOOZE_CATEGORY_ID);
      // Still only the id and generic words (D5).
      expect(message.data).toEqual({ notificationId: "n1" });
      expect(message.body).toBe("You have a new alert.");
      expect(prisma.notification.findMany.mock.calls[0][0].select.dedupeKey).toBe(true);
    });

    it("gives no buttons to a decision, a task notice or a push for several alerts", async () => {
      for (const rows of [
        [row()],
        [row({ requiresAction: false, dedupeKey: "operational:b1:work:po:1:purchase_order.receive" })],
        [row({ requiresAction: false, dedupeKey: "event:work-assigned:todo:1:2026" })],
        [row({ id: "a", requiresAction: false }), row({ id: "b", requiresAction: false })],
      ]) {
        const { service, fetchImpl } = setup({ rows });
        await service.sendNew({ now });
        expect(sent(fetchImpl)).not.toHaveProperty("categoryId");
      }
    });
  });

  describe("channels, quiet hours and branches (phone app review, Phase 1)", () => {
    // `now` is 09:30 in Colombo.
    const sent = (fetchImpl: jest.Mock) => JSON.parse(fetchImpl.mock.calls[0][1].body)[0];

    it("sends decisions, stock and other alerts to their own channels", async () => {
      const decision = setup({ rows: [row()] });
      await decision.service.sendNew({ now });
      expect(sent(decision.fetchImpl).channelId).toBe("alerts");

      const stock = setup({
        rows: [
          row({ id: "a", requiresAction: false, category: NotificationCategory.inventory }),
          row({ id: "b", requiresAction: false, category: NotificationCategory.expiry }),
        ],
      });
      await stock.service.sendNew({ now });
      expect(sent(stock.fetchImpl).channelId).toBe("stock");

      const general = setup({ rows: [row({ requiresAction: false })] });
      await general.service.sendNew({ now });
      expect(sent(general.fetchImpl)).toMatchObject({
        channelId: "general",
        sound: "default",
        priority: "high",
      });
    });

    it("sends quietly during quiet hours, in pharmacy time, and loudly outside them", async () => {
      const quiet = setup({
        rows: [row()],
        prefs: { pushQuietFrom: "09:00", pushQuietTo: "10:00" },
      });
      await expect(quiet.service.sendNew({ now })).resolves.toEqual({
        sent: 1,
        skipped: 0,
        failed: 0,
      });
      const message = sent(quiet.fetchImpl);
      expect(message.channelId).toBe("quiet");
      expect(message.priority).toBe("normal");
      expect(message).not.toHaveProperty("sound");

      const overnight = setup({
        rows: [row()],
        prefs: { pushQuietFrom: "22:00", pushQuietTo: "07:00" },
      });
      await overnight.service.sendNew({ now });
      expect(sent(overnight.fetchImpl).channelId).toBe("alerts");
    });

    it("pushes only the chosen branches' alerts, and always the ones with no branch", async () => {
      const { prisma, service } = setup({
        rows: [
          row({ id: "b1" }),
          row({ id: "b2", branchId: "b2" }),
          row({ id: "all", branchId: null }),
        ],
        prefs: { pushBranchIds: ["b1"] },
      });
      await expect(service.sendNew({ now })).resolves.toEqual({ sent: 2, skipped: 1, failed: 0 });
      expect(statusCalls(prisma)).toEqual([
        { ids: ["b2"], status: "skipped" },
        { ids: ["b1", "all"], status: "sent" },
      ]);
    });

    it("keeps Expo's tickets so the delivery receipts can be read later", async () => {
      const { prisma, service } = setup({
        rows: [row()],
        devices: [TOKEN, OTHER],
        tickets: [
          { status: "ok", id: "ticket-1" },
          { status: "ok", id: "ticket-2" },
        ],
      });
      await service.sendNew({ now });
      expect(prisma.pushTicket.createMany).toHaveBeenCalledWith({
        data: [
          { id: "ticket-1", tenantId: "t1", token: TOKEN },
          { id: "ticket-2", tenantId: "t1", token: OTHER },
        ],
        skipDuplicates: true,
      });
    });
  });

  describe("delivery receipts (phone app review, Phase 1)", () => {
    const ticket = (id: string, minutesAgo: number, token = TOKEN) => ({
      id,
      tenantId: "t1",
      token,
      createdAt: new Date(now.getTime() - minutesAgo * 60_000),
    });

    it("forgets phones Google no longer reaches, and drops the tickets it read", async () => {
      const { prisma, service, fetchImpl } = setup();
      prisma.pushTicket.findMany.mockResolvedValue([
        ticket("ok-1", 20),
        ticket("gone-1", 20, OTHER),
        ticket("other-error", 20),
        ticket("not-yet", 20),
        ticket("too-old", 25 * 60),
      ]);
      fetchImpl.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            "ok-1": { status: "ok" },
            "gone-1": { status: "error", details: { error: "DeviceNotRegistered" } },
            "other-error": { status: "error", details: { error: "MessageRateExceeded" } },
          },
        }),
      });
      await expect(service.readReceipts(now)).resolves.toEqual({ read: 3, gone: 1, failed: 1 });
      expect(fetchImpl.mock.calls[0][0]).toBe(EXPO_RECEIPTS_URL);
      expect(JSON.parse(fetchImpl.mock.calls[0][1].body).ids).toHaveLength(5);
      const where = prisma.pushTicket.findMany.mock.calls[0][0].where;
      expect(where.createdAt.lte).toEqual(new Date(now.getTime() - 15 * 60_000));
      expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: "t1", token: { in: [OTHER] } },
      });
      // A receipt Expo hasn't made yet is asked for again next time, unless it is a day old.
      expect(prisma.pushTicket.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: "t1", id: { in: ["ok-1", "gone-1", "other-error", "too-old"] } },
      });
    });

    it("keeps the tickets when Expo can't be reached, and reads nothing when there are none", async () => {
      const { prisma, service, fetchImpl } = setup();
      await expect(service.readReceipts(now)).resolves.toEqual({ read: 0, gone: 0, failed: 0 });
      expect(fetchImpl).not.toHaveBeenCalled();

      prisma.pushTicket.findMany.mockResolvedValue([ticket("ok-1", 20)]);
      fetchImpl.mockRejectedValue(new Error("offline"));
      await expect(service.readReceipts(now)).resolves.toEqual({ read: 0, gone: 0, failed: 0 });
      expect(prisma.pushTicket.deleteMany).not.toHaveBeenCalled();
    });

    it("reads receipts at most every 15 minutes from the regular run", async () => {
      const { prisma, service } = setup();
      await service.run({ now });
      await service.run({ now: new Date(now.getTime() + 60_000) });
      expect(prisma.pushTicket.findMany).toHaveBeenCalledTimes(1);
      await service.run({ now: new Date(now.getTime() + 16 * 60_000) });
      expect(prisma.pushTicket.findMany).toHaveBeenCalledTimes(2);
    });
  });
});
