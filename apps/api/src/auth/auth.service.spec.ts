import { UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { RoleName } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { AuditService } from "../audit/audit.service";
import { UploadsService } from "../uploads/uploads.service";
import { AuthService, PHONE_APP_REFUSED_MESSAGE } from "./auth.service";
import { SESSION_REVOKED_REASONS, SessionStore } from "./session.store";
import { UserContextService } from "./user-context.service";

jest.mock("bcrypt");
const mockedBcrypt = bcrypt as jest.Mocked<typeof bcrypt>;

describe("AuthService", () => {
  let prisma: any;
  let jwtService: JwtService;
  let configService: ConfigService;
  let sessionStore: jest.Mocked<SessionStore>;
  let userContext: jest.Mocked<UserContextService>;
  let auditService: jest.Mocked<AuditService>;
  let uploadsService: jest.Mocked<UploadsService>;
  let service: AuthService;

  const baseUser = {
    id: "user-id",
    tenantId: "tenant-id",
    lastTenantId: "tenant-id",
    email: "demo@pharma.com",
    fullName: "Demo User",
    passwordHash: "hash",
    tokenVersion: 3,
    isActive: true,
    tenant: { code: "demo", isActive: true },
    tenantMemberships: [
      {
        tenantId: "tenant-id",
        isActive: true,
        tenant: { code: "demo", isActive: true },
      },
    ],
    userBranchRoles: [
      { tenantId: "tenant-id", branchId: "branch-1", role: RoleName.manager },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      appUser: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      session: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      terminalStaffSession: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      // The service uses $transaction(callback) — pass a tx mock through.
      $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) =>
        fn({
          session: {
            create: prisma.session.create,
            update: prisma.session.update,
            updateMany: prisma.session.updateMany,
          },
          appUser: { update: prisma.appUser.update },
          terminalStaffSession: {
            updateMany: prisma.terminalStaffSession.updateMany,
          },
        }),
      ),
    };

    jwtService = {
      signAsync: jest.fn(),
      verifyAsync: jest.fn(),
    } as unknown as JwtService;

    configService = {
      getOrThrow: jest.fn((key: string) => {
        const map: Record<string, string> = {
          JWT_ACCESS_SECRET: "access-secret",
          JWT_REFRESH_SECRET: "refresh-secret",
        };
        return map[key];
      }),
      get: jest.fn((_key: string, defaultValue: number) => defaultValue),
    } as unknown as ConfigService;

    sessionStore = {
      findActiveById: jest.fn(),
      matchToken: jest.fn(),
      revokeFamily: jest.fn().mockResolvedValue(0),
      revokeById: jest.fn().mockResolvedValue(undefined),
      revokeAllForUser: jest.fn().mockResolvedValue(0),
    } as unknown as jest.Mocked<SessionStore>;

    userContext = {
      invalidate: jest.fn(),
      load: jest.fn(),
      clearAll: jest.fn(),
      openCounterSession: jest.fn(),
    } as unknown as jest.Mocked<UserContextService>;

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AuditService>;

    uploadsService = {
      uploadImage: jest.fn(),
    } as unknown as jest.Mocked<UploadsService>;

    service = new AuthService(
      prisma,
      jwtService,
      configService,
      sessionStore,
      userContext,
      auditService,
      uploadsService,
    );
  });

  describe("shared password verification", () => {
    it("rejects locked accounts even with the correct password", async () => {
      await expect(
        service.verifyAccountPassword(
          {
            ...baseUser,
            lockedUntil: new Date(Date.now() + 60_000),
            failedLoginAttempts: 5,
          } as never,
          "correct",
          "tenant-id",
        ),
      ).rejects.toThrow(/temporarily locked/);
      expect(mockedBcrypt.compare).not.toHaveBeenCalled();
    });
    it("counts invitation failures and locks the fifth failure", async () => {
      mockedBcrypt.compare.mockResolvedValue(false as never);
      await expect(
        service.verifyAccountPassword(
          { ...baseUser, failedLoginAttempts: 4 } as never,
          "wrong",
          "tenant-id",
        ),
      ).rejects.toThrow(/Invalid credentials/);
      expect(prisma.appUser.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { failedLoginAttempts: 5, lockedUntil: expect.any(Date) },
        }),
      );
    });
    it("turns a switched-off PIN back on once the password is right", async () => {
      mockedBcrypt.compare.mockResolvedValue(true as never);
      await service.verifyAccountPassword(
        { ...baseUser, posPinLockouts: 3 } as never,
        "correct",
        "tenant-id",
      );
      expect(prisma.appUser.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            posPinLockouts: 0,
            failedPosPinAttempts: 0,
            posPinLockedUntil: null,
          }),
        }),
      );
    });
  });

  describe("login", () => {
    it("issues an access+refresh token pair, creates a session, and clears the user-context cache", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.compare.mockResolvedValue(true as never);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-1",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("signed-refresh")
        .mockResolvedValueOnce("signed-access");

      const result = await service.login({
        email: "demo@pharma.com",
        password: "password123",
      });

      expect(result.accessToken).toBe("signed-access");
      expect(result.refreshToken).toBe("signed-refresh");
      expect(result.user.tenantCode).toBe("demo");
      expect(result.csrfToken).toMatch(/^[a-f0-9]{64}$/);
      expect(prisma.appUser.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { email: "demo@pharma.com" },
        }),
      );
      expect(prisma.session.create).toHaveBeenCalledTimes(1);
      expect(prisma.session.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "session-1", tenantId: "tenant-id" },
          data: expect.objectContaining({ refreshTokenHash: "hashed" }),
        }),
      );
      expect(userContext.invalidate).toHaveBeenCalledWith("user-id");
    });

    it("rejects an invalid password", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.compare.mockResolvedValue(false as never);

      await expect(
        service.login({ email: "demo@pharma.com", password: "wrong" }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(prisma.session.create).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "auth.login_failed",
          entityId: baseUser.id,
        }),
      );
    });

    it("rejects an unknown email or inactive user/tenant", async () => {
      prisma.appUser.findUnique.mockResolvedValue(null);
      await expect(
        service.login({ email: "nobody@pharma.com", password: "password123" }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe("phone app logins (M2 #398)", () => {
    function mockIssue() {
      mockedBcrypt.compare.mockResolvedValue(true as never);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-1",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("signed-refresh")
        .mockResolvedValueOnce("signed-access");
    }

    it("marks a manager's phone login and gives it a week, not two weeks", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockIssue();

      const result = await service.login({
        email: "demo@pharma.com",
        password: "password123",
        client: "phone",
      });

      expect(result.refreshTtlSeconds).toBe(604800);
      expect(prisma.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ client: "phone" }),
        }),
      );
      // M2 #398 Phase 3: the access token says it is the phone, so counter jobs can refuse it.
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ type: "access", client: "phone" }),
        expect.anything(),
      );
    });

    it("leaves browser logins unmarked with the usual two weeks", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockIssue();

      const result = await service.login({
        email: "demo@pharma.com",
        password: "password123",
      });

      expect(result.refreshTtlSeconds).toBe(1209600);
      expect(prisma.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ client: null }),
        }),
      );
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.not.objectContaining({ client: expect.anything() }),
        expect.anything(),
      );
    });

    it("refuses a phone login for someone who is not an owner or manager, after the password", async () => {
      prisma.appUser.findUnique.mockResolvedValue({
        ...baseUser,
        userBranchRoles: [
          {
            tenantId: "tenant-id",
            branchId: "branch-1",
            role: RoleName.cashier,
          },
        ],
      });
      mockedBcrypt.compare.mockResolvedValue(true as never);

      await expect(
        service.login({
          email: "demo@pharma.com",
          password: "password123",
          client: "phone",
        }),
      ).rejects.toThrow(PHONE_APP_REFUSED_MESSAGE);
      expect(mockedBcrypt.compare).toHaveBeenCalled();
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it("keeps the phone mark when a phone login rotates", async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: "user-id",
        tenantId: "tenant-id",
        sessionId: "session-1",
        familyId: "family-1",
        type: "refresh",
      });
      sessionStore.findActiveById.mockResolvedValue({
        id: "session-1",
        tenantId: "tenant-id",
        userId: "user-id",
        familyId: "family-1",
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        counterSessionId: null,
        client: "phone",
      } as any);
      sessionStore.matchToken.mockResolvedValue(true);
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-2",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("rotated-refresh")
        .mockResolvedValueOnce("rotated-access");

      const result = await service.refresh("presented-token");

      expect(result.refreshTtlSeconds).toBe(604800);
      expect(prisma.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ client: "phone" }),
        }),
      );
    });

    it("ends a phone login once its person is no longer an owner or manager", async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: "user-id",
        tenantId: "tenant-id",
        sessionId: "session-1",
        familyId: "family-1",
        type: "refresh",
      });
      sessionStore.findActiveById.mockResolvedValue({
        id: "session-1",
        tenantId: "tenant-id",
        userId: "user-id",
        familyId: "family-1",
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        counterSessionId: null,
        client: "phone",
      } as any);
      sessionStore.matchToken.mockResolvedValue(true);
      prisma.appUser.findUnique.mockResolvedValue({
        ...baseUser,
        userBranchRoles: [{ branchId: "branch-1", role: RoleName.pharmacist }],
      });

      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessionStore.revokeById).toHaveBeenCalledWith(
        "session-1",
        SESSION_REVOKED_REASONS.adminInvalidated,
      );
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it("lists a phone login as a phone", async () => {
      const at = new Date("2026-12-12T03:00:00Z");
      prisma.session.findMany.mockResolvedValue([
        {
          id: "s-phone",
          userAgent: "okhttp",
          ipAddress: null,
          createdAt: at,
          lastUsedAt: at,
          expiresAt: at,
          counterSessionId: null,
          client: "phone",
        },
        {
          id: "s-web",
          userAgent: "Chrome",
          ipAddress: null,
          createdAt: at,
          lastUsedAt: at,
          expiresAt: at,
          counterSessionId: null,
          client: null,
        },
      ]);

      const sessions = await service.listMySessions("user-id");

      expect(sessions.map((s) => [s.id, s.kind])).toEqual([
        ["s-phone", "phone"],
        ["s-web", "browser"],
      ]);
      expect(sessions[0]).not.toHaveProperty("client");
    });
  });

  describe("issueCounterSession (D-W5 PIN sign-in)", () => {
    // The caller's transaction: the PIN sign-in binds the till in it, so both commit or neither.
    const callerTx = () => ({
      appUser: {
        findUnique: prisma.appUser.findUnique,
        update: prisma.appUser.update,
      },
      session: { create: prisma.session.create, update: prisma.session.update },
    });

    it("marks the login with its counter session and gives it a working day, not two weeks", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-1",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("refresh-token")
        .mockResolvedValueOnce("access-token");

      const result = await service.issueCounterSession(
        callerTx() as never,
        "user-id",
        "tenant-id",
        "work-session-1",
      );

      expect(result.accessToken).toBe("access-token");
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(result.refreshTtlSeconds).toBe(43200);
      const created = prisma.session.create.mock.calls[0][0].data;
      expect(created.counterSessionId).toBe("work-session-1");
      expect(created.expiresAt.getTime()).toBeLessThanOrEqual(
        Date.now() + 43200 * 1000,
      );
      expect(jwtService.signAsync).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sub: "user-id",
          type: "access",
          counterSessionId: "work-session-1",
        }),
        expect.anything(),
      );
    });

    it("leaves password logins without a counter session", async () => {
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.compare.mockResolvedValue(true as never);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-1",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("refresh-token")
        .mockResolvedValueOnce("access-token");

      await service.login({ email: "demo@pharma.com", password: "pw" });

      expect(
        prisma.session.create.mock.calls[0][0].data.counterSessionId,
      ).toBeNull();
      expect(
        (jwtService.signAsync as jest.Mock).mock.calls[1][0],
      ).not.toHaveProperty("counterSessionId");
    });
  });

  describe("refresh", () => {
    const session = {
      id: "session-1",
      tenantId: "tenant-id",
      userId: "user-id",
      familyId: "family-1",
      refreshTokenHash: "stored-hash",
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      revokedReason: null,
      replacedById: null,
      createdAt: new Date(),
      lastUsedAt: null,
      userAgent: null,
      ipAddress: null,
    };

    function mockRefreshVerify(
      payload: Partial<{
        sub: string;
        familyId: string;
        sessionId: string;
      }> = {},
    ) {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: payload.sub ?? "user-id",
        tenantId: "tenant-id",
        sessionId: payload.sessionId ?? "session-1",
        familyId: payload.familyId ?? "family-1",
        type: "refresh",
      });
    }

    it("rotates the session and issues a new pair on a valid refresh", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue(session as any);
      sessionStore.matchToken.mockResolvedValue(true);
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-2",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("rotated-refresh")
        .mockResolvedValueOnce("rotated-access");

      const result = await service.refresh("presented-token");

      expect(result.accessToken).toBe("rotated-access");
      expect(result.refreshToken).toBe("rotated-refresh");
      // old session marked revoked → rotated
      expect(prisma.session.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "session-1", tenantId: "tenant-id" },
          data: expect.objectContaining({
            revokedReason: SESSION_REVOKED_REASONS.rotated,
            replacedById: "session-2",
          }),
        }),
      );
    });

    it("keeps a PIN-opened counter login tied to its counter session while it is open", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue({
        ...session,
        counterSessionId: "work-session-1",
      } as any);
      sessionStore.matchToken.mockResolvedValue(true);
      userContext.openCounterSession.mockResolvedValue({
        branchId: "branch-1",
      });
      prisma.appUser.findUnique.mockResolvedValue(baseUser);
      mockedBcrypt.hash.mockResolvedValue("hashed" as never);
      prisma.session.create.mockResolvedValue({
        id: "session-2",
        familyId: "family-1",
      });
      (jwtService.signAsync as jest.Mock)
        .mockResolvedValueOnce("rotated-refresh")
        .mockResolvedValueOnce("rotated-access");

      const result = await service.refresh("presented-token");

      expect(userContext.openCounterSession).toHaveBeenCalledWith(
        "work-session-1",
        "user-id",
        "tenant-id",
      );
      expect(prisma.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ counterSessionId: "work-session-1" }),
        }),
      );
      expect(jwtService.signAsync).toHaveBeenLastCalledWith(
        expect.objectContaining({ counterSessionId: "work-session-1" }),
        expect.anything(),
      );
      expect(result.refreshTtlSeconds).toBe(43200);
    });

    it("ends a PIN-opened counter login once its counter session has closed", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue({
        ...session,
        counterSessionId: "work-session-1",
      } as any);
      sessionStore.matchToken.mockResolvedValue(true);
      userContext.openCounterSession.mockResolvedValue(null);
      prisma.appUser.findUnique.mockResolvedValue(baseUser);

      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessionStore.revokeById).toHaveBeenCalledWith(
        "session-1",
        SESSION_REVOKED_REASONS.counterSessionClosed,
      );
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it("detects refresh-token reuse, revokes the family, and bumps tokenVersion", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue({
        ...session,
        revokedAt: new Date(),
      } as any);

      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessionStore.revokeFamily).toHaveBeenCalledWith(
        "family-1",
        SESSION_REVOKED_REASONS.reuseDetected,
      );
      expect(prisma.appUser.update).toHaveBeenCalledWith({
        where: { id: "user-id" },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(userContext.invalidate).toHaveBeenCalledWith("user-id");
    });

    it("rejects a refresh token whose hash no longer matches the session (theft / replay)", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue(session as any);
      sessionStore.matchToken.mockResolvedValue(false);

      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessionStore.revokeFamily).toHaveBeenCalledWith(
        "family-1",
        SESSION_REVOKED_REASONS.reuseDetected,
      );
    });

    it("rejects when the refresh JWT signature is invalid", async () => {
      (jwtService.verifyAsync as jest.Mock).mockRejectedValue(new Error("bad"));
      await expect(service.refresh("garbage")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects when family/userId in the JWT doesn't match the stored session", async () => {
      mockRefreshVerify({ familyId: "other-family" });
      sessionStore.findActiveById.mockResolvedValue(session as any);
      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects when the session has expired", async () => {
      mockRefreshVerify();
      sessionStore.findActiveById.mockResolvedValue({
        ...session,
        expiresAt: new Date(Date.now() - 1_000),
      } as any);
      await expect(service.refresh("presented-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe("logout", () => {
    it("revokes the session identified by a valid refresh token", async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: "user-id",
        tenantId: "tenant-id",
        sessionId: "session-99",
        familyId: "family-7",
        type: "refresh",
      });

      await service.logout("valid-refresh");
      expect(sessionStore.revokeById).toHaveBeenCalledWith(
        "session-99",
        SESSION_REVOKED_REASONS.logout,
      );
    });

    it("is a silent no-op when no refresh token is provided", async () => {
      await service.logout(null);
      expect(sessionStore.revokeById).not.toHaveBeenCalled();
    });

    it("is a silent no-op when the refresh token is malformed/expired (so clearing cookies is still idempotent)", async () => {
      (jwtService.verifyAsync as jest.Mock).mockRejectedValue(new Error("bad"));
      await service.logout("garbage");
      expect(sessionStore.revokeById).not.toHaveBeenCalled();
    });
  });

  describe("logoutAll", () => {
    it("revokes every active session and bumps tokenVersion", async () => {
      await service.logoutAll("user-id");

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: "user-id", revokedAt: null },
        data: expect.objectContaining({
          revokedReason: SESSION_REVOKED_REASONS.logoutAll,
        }),
      });
      expect(prisma.appUser.update).toHaveBeenCalledWith({
        where: { id: "user-id" },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(userContext.invalidate).toHaveBeenCalledWith("user-id");
    });
  });

  describe("invalidateUserContext (soft, for role/branch changes)", () => {
    it("bumps tokenVersion WITHOUT revoking sessions — refresh transparently re-issues with fresh roles", async () => {
      await service.invalidateUserContext("user-id");

      expect(prisma.appUser.update).toHaveBeenCalledWith({
        where: { id: "user-id" },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
      expect(userContext.invalidate).toHaveBeenCalledWith("user-id");
    });
  });

  describe("revokeAllSessions (hard, for password change / suspension)", () => {
    it("revokes every session AND bumps tokenVersion", async () => {
      await service.revokeAllSessions("user-id", "password_changed");

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: "user-id", revokedAt: null },
        data: expect.objectContaining({
          revokedReason: SESSION_REVOKED_REASONS.passwordChanged,
        }),
      });
      expect(prisma.appUser.update).toHaveBeenCalledWith({
        where: { id: "user-id" },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(userContext.invalidate).toHaveBeenCalledWith("user-id");
    });
  });

  describe("counter sessions (W3 #65)", () => {
    it("force logout for one pharmacy also ends that person's counter sign-ins", async () => {
      prisma.session.updateMany.mockResolvedValue({ count: 1 });
      prisma.appUser.update.mockResolvedValue({});
      prisma.terminalStaffSession.updateMany.mockResolvedValue({ count: 2 });

      await expect(
        service.revokeTenantSessions("tenant-id", "user-id"),
      ).resolves.toEqual({
        counterSessionsEnded: 2,
      });
      expect(prisma.terminalStaffSession.updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: "tenant-id",
          staffUserId: "user-id",
          closedAt: null,
        },
        data: { closedAt: expect.any(Date) },
      });
    });

    it("lists a counter login with its counter, and hides one whose counter binding ended", async () => {
      const at = new Date("2026-12-07T03:00:00Z");
      prisma.session.findMany.mockResolvedValue([
        {
          id: "s-web",
          userAgent: "Chrome",
          ipAddress: null,
          createdAt: at,
          lastUsedAt: at,
          expiresAt: at,
          counterSessionId: null,
        },
        {
          id: "s-open",
          userAgent: "PharmaCeylon POS",
          ipAddress: null,
          createdAt: at,
          lastUsedAt: at,
          expiresAt: at,
          counterSessionId: "ws-open",
        },
        {
          id: "s-ended",
          userAgent: "PharmaCeylon POS",
          ipAddress: null,
          createdAt: at,
          lastUsedAt: at,
          expiresAt: at,
          counterSessionId: "ws-ended",
        },
      ]);
      prisma.terminalStaffSession.findMany.mockResolvedValue([
        {
          id: "ws-open",
          openedAt: at,
          counter: { label: "Counter 1", branch: { name: "Main" } },
        },
      ]);

      const sessions = await service.listMySessions("user-id");

      expect(sessions.map((s) => [s.id, s.kind])).toEqual([
        ["s-web", "browser"],
        ["s-open", "counter"],
      ]);
      expect(sessions[1].counter).toEqual({
        label: "Counter 1",
        branchName: "Main",
        signedInAt: at,
      });
      expect(sessions[0]).not.toHaveProperty("counterSessionId");
    });

    it("signing out a counter login remotely ends its counter binding", async () => {
      prisma.session.findFirst.mockResolvedValue({
        counterSessionId: "ws-open",
      });
      prisma.session.updateMany.mockResolvedValue({ count: 1 });

      await service.revokeMySession("tenant-id", "user-id", "s-open");

      expect(prisma.terminalStaffSession.updateMany).toHaveBeenCalledWith({
        where: {
          id: "ws-open",
          tenantId: "tenant-id",
          staffUserId: "user-id",
          closedAt: null,
        },
        data: { closedAt: expect.any(Date) },
      });
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "auth.counter_session_revoked",
          payload: { counterSessionId: "ws-open" },
        }),
      );
    });

    it("signing out a browser login leaves counters alone", async () => {
      prisma.session.findFirst.mockResolvedValue({ counterSessionId: null });
      prisma.session.updateMany.mockResolvedValue({ count: 1 });

      await service.revokeMySession("tenant-id", "user-id", "s-web");

      expect(prisma.terminalStaffSession.updateMany).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventName: "auth.session_revoked" }),
      );
    });
  });
});
