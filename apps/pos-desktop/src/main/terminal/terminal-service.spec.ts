import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  terminalSigningText,
  type LocalAttendanceAttestation,
  type Signed,
  type TerminalEnrollmentCommand,
  type TerminalPinSessionCommand,
  type TerminalPinSessionRequest,
  type TerminalSessionCommand,
  type WindowsSessionEvidence,
} from "@pharmaceylon/shared";
import { ApiError, type ApiSession, type AuthUser } from "../api/api-client";
import { buildAttestation, challengeDigest } from "../attendance/attestation";
import { classifyWindowsSession } from "../attendance/windows-session";
import { ipcContract } from "../../shared/ipc-contract";
import type { SecretProtector } from "../db/key-store";
import { migrations } from "../db/migrations";
import { DeviceKey } from "../device/device-key";
import { DeviceStore } from "../device/device-store";
import { openLocalStore, type LocalStore } from "../local-store";
import type { Logger } from "../logging/logger";
import { PinStore } from "../staff/pin-store";
import {
  HELD_TEST_RECEIPT_MS,
  TerminalService,
  explain,
} from "./terminal-service";

const fakeProtector: SecretProtector = {
  isAvailable: () => true,
  protect: (plain) => Buffer.from(plain.split("").reverse().join(""), "utf8"),
  unprotect: (blob) => blob.toString("utf8").split("").reverse().join(""),
};
const logger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  flush: async () => {},
};
const CONSOLE: WindowsSessionEvidence = {
  sessionId: 1,
  protocol: "console",
  remoteSession: false,
};

const tenantId = randomUUID();
const branchId = randomUUID();
const registerId = randomUUID();
const tillId = randomUUID();
const manager: AuthUser = {
  id: randomUUID(),
  tenantId,
  email: "manager@example.test",
  fullName: "Manager",
  roles: ["manager"],
  branchRoles: [{ branchId, role: "manager" }],
};
const cashier: AuthUser = {
  ...manager,
  id: randomUUID(),
  email: "cashier@example.test",
  fullName: "Cashier",
  roles: ["cashier"],
  branchRoles: [{ branchId, role: "cashier" }],
};

function verifies(
  envelope: Signed<unknown>,
  publicKeyHex: string,
  purpose: "command" | "attendance",
) {
  const key = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(publicKeyHex, "hex"),
    ]),
    format: "der",
    type: "spki",
  });
  return verify(
    null,
    Buffer.from(terminalSigningText(purpose, envelope.payload)),
    key,
    Buffer.from(envelope.signature, "base64url"),
  );
}

/** A server that checks what a real one would: signatures, digests and bindings. */
class FakeServer {
  user: AuthUser | null = null;
  checkIns: string[] = [];
  checkInBodies: Record<string, unknown>[] = [];
  checkInFails = false;
  enrollmentStatus: "active" | "revoked" = "active";
  enrollmentOfflineBackup = {
    authorizedAt: null as number | null,
    authorizedByUserId: null as string | null,
    authorizedByFullName: null as string | null,
    activatedAt: null as number | null,
    activatedByUserId: null as string | null,
    activatedByFullName: null as string | null,
  };
  lastTestReceipt: {
    confirmedAt: number;
    confirmedByName: string | null;
    printerName: string;
  } | null = null;
  /** What was recorded, and for whom: the server takes a confirmation only in a person's session. */
  readonly testReceipts: { confirmedBy: string; printerName: string }[] = [];
  testReceiptFails = false;
  private openSessionId: string | null = null;
  failFinishEnrollment: ApiError | null = null;
  pin: string | null = null;
  nominatedEnrollment: string | null = null;
  authorization: {
    authorizationId: string;
    targetEnrollmentId: string;
  } | null = null;
  enrolledIdentity: { enrollmentId: string } | null = null;
  pinVersion = 0;
  preparedVersion: number | null = null;
  /** When the server's PIN lock ends; null while the PIN isn't locked. */
  pinLockedUntil: string | null = null;
  /** Switched off after repeated locks, until the person signs in with their password. */
  pinOff = false;
  /** The person lost their role at the branch. */
  pinDenied = false;
  enrolledKey: string | null = null;
  /** When set, `/tenant/context` returns an empty branch code (upgrade gap). */
  emptyBranchCode = false;
  readonly proofs = new Map<string, LocalAttendanceAttestation>();
  readonly calls: string[] = [];
  private challenge:
    | TerminalEnrollmentCommand
    | TerminalSessionCommand
    | TerminalPinSessionCommand
    | null = null;
  private occupied = false;

  releaseCounter(): void {
    this.occupied = false;
  }

  readonly api = {
    get user() {
      return server.user;
    },
    login: async (email: string, password: string) =>
      this.api.adopt(await this.api.authenticate(email, password)),
    authenticate: async (email: string, password: string) => {
      if (password !== "password") {
        const { ApiError } = await import("../api/api-client");
        throw new ApiError(401, "HTTP_401", "Invalid credentials");
      }
      return {
        accessToken: "a",
        refreshToken: "r",
        user: email === cashier.email ? cashier : manager,
      };
    },
    adopt: (login: { user: typeof cashier }) => {
      this.user = login.user;
      return login.user;
    },
    logout: async () => {
      this.user = null;
    },
    request: async (
      method: string,
      path: string,
      opts: { body?: any; branchId?: string } = {},
    ) => {
      this.calls.push(`${method} ${path}`);
      return this.handle(method, path, opts.body);
    },
    requestWithoutToken: async (method: string, path: string, body: any) => {
      this.calls.push(`${method} ${path} (no token)`);
      return this.handle(method, path, body);
    },
  };

  private handle(method: string, path: string, body: any): unknown {
    const now = Date.now();
    if (path === "/tenant/context")
      return {
        branchRoles: [
          {
            branchId,
            branch: {
              id: branchId,
              code: this.emptyBranchCode ? "" : "MAIN",
              name: "Main",
            },
          },
        ],
      };
    if (path === "/terminals/counters")
      return [
        {
          registerId,
          tillId,
          label: "Counter 1",
          isActive: true,
          terminal: this.occupied
            ? {
                terminalId: randomUUID(),
                label: "Other",
                enrollmentId: null,
                enrolledAt: null,
              }
            : null,
        },
      ];
    if (path === "/terminals/enrollments/code-challenge") {
      if (body.code !== "ABCDE-12345")
        throw new ApiError(403, "ENROLLMENT_CODE_INVALID", "x");
      const command = this.handle(method, "/terminals/enrollments/challenge", {
        ...body,
        registerId,
      }) as TerminalEnrollmentCommand;
      return { command, counterLabel: "Code counter" };
    }
    if (path === "/terminals/enrollments/challenge") {
      this.challenge = {
        contractVersion: 1,
        kind: "terminal_enrollment",
        identity: {
          tenantId,
          branchId,
          terminalId: randomUUID(),
          enrollmentId: randomUUID(),
          keyId: body.keyId,
        },
        requestedByUserId: this.user!.id,
        registerId,
        tillId,
        label: body.label,
        publicKeyHex: body.publicKeyHex,
        issuedAt: now,
        expiresAt: now + 120_000,
        serverNonce: "a".repeat(64),
      };
      return this.challenge;
    }
    if (path === "/terminals/attendance-proofs") {
      const envelope = body as Signed<LocalAttendanceAttestation>;
      const a = envelope.payload;
      const key =
        this.challenge!.kind === "terminal_enrollment"
          ? this.challenge!.publicKeyHex
          : this.enrolledKey!;
      if (!verifies(envelope, key, "attendance"))
        throw new ApiError(403, "INVALID_SIGNATURE", "bad signature");
      if (a.payloadDigest !== challengeDigest(this.challenge))
        throw new ApiError(403, "CHALLENGE_INVALID", "digest");
      if (a.actorUserId !== this.user!.id)
        throw new ApiError(403, "IDENTITY_MISMATCH", "actor");
      this.proofs.set(a.proofId, a);
      return {
        proofId: a.proofId,
        purpose: a.purpose,
        expiresAt: now + 60_000,
      };
    }
    if (path === "/terminals/enrollments") {
      const challenge = this.challenge as TerminalEnrollmentCommand;
      if (!verifies(body.envelope, challenge.publicKeyHex, "command"))
        throw new ApiError(403, "INVALID_SIGNATURE", "x");
      if (this.proofs.get(body.attendanceProofId)?.purpose !== "enrollment")
        throw new ApiError(403, "LOCAL_ATTENDANCE_UNAVAILABLE", "x");
      if (this.failFinishEnrollment && !this.failFinishEnrollment.uncertain)
        throw this.failFinishEnrollment;
      this.enrolledKey = challenge.publicKeyHex;
      this.enrolledIdentity = challenge.identity;
      this.occupied = true;
      // An uncertain failure is a lost response: the server did enroll the device.
      if (this.failFinishEnrollment) throw this.failFinishEnrollment;
      return challenge.identity;
    }
    if (path.startsWith("/terminals/enrollments/"))
      return {
        enrollmentId: path.split("/").pop(),
        terminalId: randomUUID(),
        registerId,
        tillId,
        label: "PC",
        counterLabel: "Counter 1",
        status: this.enrollmentStatus,
        offlineBackup: this.enrollmentOfflineBackup,
        lastTestReceipt: this.lastTestReceipt,
      };
    if (path === "/terminals/sessions/challenge") {
      this.challenge = {
        contractVersion: 1,
        kind: "terminal_session",
        identity: body.identity,
        session: {
          workSessionId: randomUUID(),
          staffUserId: this.user!.id,
          registerId,
          tillId,
        },
        tokenVersion: 0,
        issuedAt: now,
        expiresAt: now + 120_000,
        serverNonce: "b".repeat(64),
      };
      return this.challenge;
    }
    if (path === "/terminals/sessions") {
      const challenge = this.challenge as TerminalSessionCommand;
      if (!verifies(body.envelope, this.enrolledKey!, "command"))
        throw new ApiError(403, "INVALID_SIGNATURE", "x");
      if (this.proofs.get(body.attendanceProofId)?.purpose !== "session")
        throw new ApiError(403, "LOCAL_ATTENDANCE_UNAVAILABLE", "x");
      this.openSessionId = challenge.session.workSessionId;
      return challenge.session;
    }
    if (path === "/terminals/pin-sessions/challenge") {
      const envelope = body as Signed<TerminalPinSessionRequest>;
      if (!verifies(envelope, this.enrolledKey!, "command"))
        throw new ApiError(403, "INVALID_SIGNATURE", "x");
      if (this.pinDenied) throw new ApiError(403, "PERMISSION_DENIED", "x");
      if (this.pin === null || this.preparedVersion !== this.pinVersion)
        throw new ApiError(403, "PIN_NOT_PREPARED", "x");
      // The server refuses a PIN it won't try before spending a challenge on it.
      if (this.pinOff) throw new ApiError(403, "PIN_SWITCHED_OFF", "x");
      this.challenge = {
        contractVersion: 1,
        kind: "terminal_pin_session",
        identity: envelope.payload.identity,
        session: {
          workSessionId: randomUUID(),
          staffUserId: envelope.payload.staffUserId,
          registerId,
          tillId,
        },
        pinVersion: this.pinVersion,
        tokenVersion: 0,
        issuedAt: now,
        expiresAt: now + 120_000,
        serverNonce: "e".repeat(64),
      };
      return this.challenge;
    }
    if (path === "/terminals/pin-sessions") {
      const challenge = this.challenge as TerminalPinSessionCommand;
      const attendance = body.attendance as Signed<LocalAttendanceAttestation>;
      if (
        !verifies(body.envelope, this.enrolledKey!, "command") ||
        !verifies(attendance, this.enrolledKey!, "attendance")
      )
        throw new ApiError(403, "INVALID_SIGNATURE", "x");
      if (
        attendance.payload.purpose !== "pin_session" ||
        attendance.payload.actorUserId !== challenge.session.staffUserId ||
        attendance.payload.payloadDigest !== challengeDigest(challenge)
      )
        throw new ApiError(403, "LOCAL_ATTENDANCE_UNAVAILABLE", "x");
      if (this.pinLockedUntil)
        throw new ApiError(403, "PIN_LOCKED", "x", {
          code: "PIN_LOCKED",
          lockedUntil: this.pinLockedUntil,
        });
      if (body.pin !== this.pin) throw new ApiError(403, "PIN_INCORRECT", "x");
      return {
        accessToken: "pin-access",
        refreshToken: "pin-refresh",
        user: [cashier, manager].find(
          (u) => u.id === challenge.session.staffUserId,
        ),
        session: challenge.session,
      };
    }
    if (path.endsWith("/end")) return undefined;
    if (path === "/terminals/offline-assignment")
      return {
        branchId,
        nomination: this.nominatedEnrollment
          ? {
              terminalId: randomUUID(),
              enrollmentId: this.nominatedEnrollment,
              version: 1,
              activatedAt: now,
            }
          : null,
        nominationVersion: this.nominatedEnrollment ? 1 : 0,
        delegations: [],
        authorizations: this.authorization
          ? [
              {
                ...this.authorization,
                targetTerminalId: randomUUID(),
                expectedNominationVersion: 0,
                reason: "Front desk",
                tenantId,
                branchId,
                authorizedByUserId: manager.id,
                authorizedAt: now,
                status: "authorized",
                authority: "owner",
                delegationId: null,
                revokedAt: null,
                revocationReason: null,
                consumedAt: null,
              },
            ]
          : [],
      };
    if (path === "/terminals/offline-assignment/activate/challenge") {
      this.challenge = {
        contractVersion: 1,
        kind: "online_operation",
        commandId: randomUUID(),
        identity: (this.challenge as TerminalSessionCommand).identity,
        session: {
          workSessionId: body.workSessionId,
          staffUserId: this.user!.id,
          registerId,
          tillId,
        },
        operation: "POST /api/v1/terminals/offline-assignment/activate",
        issuedAt: now,
        expiresAt: now + 120_000,
        serverNonce: "d".repeat(64),
        body: {
          authorizationId: body.authorizationId,
          expectedNominationVersion: body.expectedNominationVersion,
        },
        approvalEvidenceId: null,
        pharmacistEvidenceId: null,
        operatingHoursExceptionId: null,
      } as never;
      return this.challenge;
    }
    if (path === "/terminals/offline-assignment/activate") {
      if (!verifies(body.envelope, this.enrolledKey!, "command"))
        throw new ApiError(403, "INVALID_SIGNATURE", "x");
      if (this.proofs.get(body.attendanceProofId)?.purpose !== "command")
        throw new ApiError(403, "LOCAL_ATTENDANCE_UNAVAILABLE", "x");
      this.nominatedEnrollment = this.authorization!.targetEnrollmentId;
      this.authorization = null;
      return { nominationVersion: 1 };
    }
    const credential = () => ({
      pinSet: this.pin !== null,
      pinVersion: this.pinVersion,
      lockedUntil: null,
      preparedVersion: this.preparedVersion,
    });
    if (path.endsWith("/credential")) return credential();
    if (path.endsWith("/pin")) {
      if (body.password !== "password")
        throw new ApiError(401, "PASSWORD_INCORRECT", "x");
      this.pin = body.pin;
      this.pinVersion += 1;
      this.preparedVersion = this.pinVersion;
      return credential();
    }
    if (path.endsWith("/prepare")) {
      if (body.pin !== this.pin) throw new ApiError(401, "PIN_INCORRECT", "x");
      this.preparedVersion = this.pinVersion;
      return credential();
    }
    if (path.endsWith("/test-receipt")) {
      if (!this.user) throw new ApiError(401, "HTTP_401", "x");
      if (path.split("/").at(-2) !== this.openSessionId)
        throw new ApiError(403, "SESSION_NOT_OPEN", "x");
      if (this.testReceiptFails) throw new ApiError(0, "NETWORK", "offline");
      this.testReceipts.push({
        confirmedBy: this.user.id,
        printerName: body.printerName,
      });
      return { testReceiptId: randomUUID(), confirmedAt: now };
    }
    if (path.endsWith("/check-in")) {
      if (this.checkInFails) throw new ApiError(503, "UNAVAILABLE", "x");
      this.checkIns.push(body.appVersion);
      this.checkInBodies.push(body);
      return undefined;
    }
    throw new Error(`Unexpected ${method} ${path}`);
  }
}

let server: FakeServer;
let processes: string[];
let dir: string;
let local: LocalStore;
let windowsSession: WindowsSessionEvidence;

function service(now?: () => Date) {
  return new TerminalService({
    now,
    store: new DeviceStore(local.db),
    pins: new PinStore(local.db),
    api: server.api as unknown as ApiSession,
    serverUrl: () => "https://pos.example.test/api/v1",
    serverUrlEditable: true,
    readWindowsSession: () => windowsSession,
    listProcesses: async () => processes,
    appVersion: "0.0.1",
    logger,
  });
}

async function enrolled(terminal = service()) {
  await terminal.signIn(manager.email, "password");
  return terminal.enroll({ branchId, registerId, label: "Front desk PC" });
}

beforeEach(() => {
  server = new FakeServer();
  windowsSession = CONSOLE;
  processes = ["explorer.exe", "Curalio POS.exe"];
  dir = mkdtempSync(join(tmpdir(), "pos-terminal-spec-"));
  local = openLocalStore(dir, fakeProtector, migrations);
});
afterEach(() => {
  local.db.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("TerminalService enrollment", () => {
  it("enrolls with a fresh key, proves attendance and signs the manager out", async () => {
    const state = await enrolled();
    expect(state.enrollment).toMatchObject({
      status: "active",
      branchName: "Main",
      branchCode: "MAIN",
      counterLabel: "Counter 1",
      registerId,
      tillId,
      enrolledByUserId: manager.id,
      enrolledByName: manager.fullName,
    });
    expect(state.operator).toBeNull();
    const key = new DeviceStore(local.db).key()!;
    expect(key.publicKeyHex).toBe(server.enrolledKey);
    // Nothing secret leaks into what the renderer receives.
    expect(JSON.stringify(state)).not.toContain(server.enrolledKey);
  });

  it("refuses to enroll from a remote session before contacting the server for a proof", async () => {
    const terminal = service();
    await terminal.signIn(manager.email, "password");
    windowsSession = { sessionId: 2, protocol: "rdp", remoteSession: true };
    await expect(
      terminal.enroll({ branchId, registerId, label: "PC" }),
    ).rejects.toMatchObject({
      code: "REMOTE_SESSION_DENIED",
    });
    expect(server.calls).not.toContain("POST /terminals/attendance-proofs");
    expect(new DeviceStore(local.db).read()).toBeNull();
  });

  it("refuses an attended action while a remote-control tool is running, before any proof", async () => {
    const terminal = service();
    await terminal.signIn(manager.email, "password");
    processes = [...processes, "AnyDesk.exe"];
    await expect(
      terminal.enroll({ branchId, registerId, label: "PC" }),
    ).rejects.toMatchObject({
      code: "REMOTE_TOOL_RUNNING",
      message: expect.stringContaining("AnyDesk"),
    });
    expect(server.calls).not.toContain("POST /terminals/attendance-proofs");
    processes = ["explorer.exe"];
    await expect(
      terminal.enroll({ branchId, registerId, label: "PC" }),
    ).resolves.toBeTruthy();
  });

  it("discards the saved key when the server definitely refused, keeps it when the outcome is unknown", async () => {
    server.failFinishEnrollment = new ApiError(403, "PERMISSION_DENIED", "no");
    const terminal = service();
    await terminal.signIn(manager.email, "password");
    await expect(
      terminal.enroll({ branchId, registerId, label: "PC" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(new DeviceStore(local.db).read()).toBeNull();

    server.failFinishEnrollment = new ApiError(0, "NETWORK", "offline");
    await expect(
      terminal.enroll({ branchId, registerId, label: "PC" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(new DeviceStore(local.db).read()?.status).toBe("pending");

    // The next sign-in asks the server, which did accept it, and promotes the pending enrollment.
    server.failFinishEnrollment = null;
    await terminal.signIn(cashier.email, "password");
    expect(new DeviceStore(local.db).read()?.status).toBe("active");
  });

  it("will not enroll onto a counter another computer occupies", async () => {
    await enrolled();
    const other = mkdtempSync(join(tmpdir(), "pos-terminal-spec-"));
    const second = openLocalStore(other, fakeProtector, migrations);
    try {
      const terminal = new TerminalService({
        store: new DeviceStore(second.db),
        pins: new PinStore(second.db),
        api: server.api as unknown as ApiSession,
        serverUrl: () => "https://pos.example.test/api/v1",
        serverUrlEditable: true,
        readWindowsSession: () => windowsSession,
        appVersion: "0.0.1",
        logger,
      });
      await terminal.signIn(manager.email, "password");
      await expect(
        terminal.enroll({ branchId, registerId, label: "PC 2" }),
      ).rejects.toMatchObject({
        code: "COUNTER_OCCUPIED",
      });
    } finally {
      second.db.close();
      rmSync(other, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  });
});

describe("TerminalService staff sessions", () => {
  it("opens a session for the person who signs in and logs it locally", async () => {
    const terminal = service();
    await enrolled(terminal);
    const state = await terminal.signIn(cashier.email, "password");
    expect(state.staffSession).toMatchObject({
      staffUserId: cashier.id,
      staffName: "Cashier",
    });
    expect(new DeviceStore(local.db).openSession()?.staffUserId).toBe(
      cashier.id,
    );

    const after = await terminal.signOut();
    expect(after.staffSession).toBeNull();
    expect(new DeviceStore(local.db).openSession()).toBeNull();
    expect(server.calls.some((c) => c.endsWith("/end"))).toBe(true);
  });

  it("switching user closes the previous person's session first", async () => {
    const terminal = service();
    await enrolled(terminal);
    const first = (await terminal.signIn(cashier.email, "password"))
      .staffSession!;
    const second = (await terminal.signIn(manager.email, "password"))
      .staffSession!;
    expect(second.workSessionId).not.toBe(first.workSessionId);
    expect(new DeviceStore(local.db).openSession()?.workSessionId).toBe(
      second.workSessionId,
    );
  });

  it("a wrong password at switch user leaves the current person signed in", async () => {
    const terminal = service();
    await enrolled(terminal);
    const first = (await terminal.signIn(cashier.email, "password"))
      .staffSession!;
    await expect(terminal.signIn(manager.email, "wrong")).rejects.toMatchObject({
      status: 401,
    });
    expect(terminal.state().staffSession?.workSessionId).toBe(first.workSessionId);
    expect(new DeviceStore(local.db).openSession()?.workSessionId).toBe(
      first.workSessionId,
    );
    expect(server.calls.some((c) => c.endsWith("/end"))).toBe(false);
  });

  it("refuses to open a session once the back office has revoked the counter", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentStatus = "revoked";
    await expect(
      terminal.signIn(cashier.email, "password"),
    ).rejects.toMatchObject({ code: "TERMINAL_REVOKED" });
    expect(terminal.state().enrollment?.status).toBe("revoked");
    expect(terminal.state().operator).toBeNull();
  });
});

describe("attendance building blocks", () => {
  it("binds the attestation to the challenge digest the server computes", () => {
    const key = DeviceKey.generate();
    const challenge: TerminalSessionCommand = {
      contractVersion: 1,
      kind: "terminal_session",
      identity: {
        tenantId,
        branchId,
        terminalId: randomUUID(),
        enrollmentId: randomUUID(),
        keyId: key.keyId,
      },
      session: {
        workSessionId: randomUUID(),
        staffUserId: cashier.id,
        registerId,
        tillId,
      },
      tokenVersion: 3,
      issuedAt: 1,
      expiresAt: 2,
      serverNonce: "c".repeat(64),
    };
    const attestation = buildAttestation({
      challenge,
      purpose: "session",
      actorUserId: cashier.id,
      windowsSession: CONSOLE,
      appVersion: "1.2.3",
      now: 5,
    });
    const expected = createHash("sha256")
      .update(terminalSigningText("command", challenge))
      .digest("hex");
    expect(attestation).toMatchObject({
      payloadDigest: expected,
      registerId,
      tillId,
      identity: challenge.identity,
    });
    expect(
      verifies(
        key.sign(attestation, "attendance"),
        key.publicKeyHex,
        "attendance",
      ),
    ).toBe(true);
    expect(
      verifies(
        key.sign(attestation, "attendance"),
        key.publicKeyHex,
        "command",
      ),
    ).toBe(false);
  });

  it("restores a stored key only when it matches its pinned public key", () => {
    const key = DeviceKey.generate();
    expect(
      DeviceKey.fromStored(key.keyId, key.exportPkcs8(), key.publicKeyHex)
        .publicKeyHex,
    ).toBe(key.publicKeyHex);
    expect(() =>
      DeviceKey.fromStored(
        key.keyId,
        key.exportPkcs8(),
        DeviceKey.generate().publicKeyHex,
      ),
    ).toThrow();
  });

  it.each([
    [null, "unknown", false],
    [
      {
        processSessionId: 1,
        activeConsoleSessionId: 1,
        remoteSessionMetric: false,
        clientProtocol: 0,
      },
      "console",
      false,
    ],
    [
      {
        processSessionId: 2,
        activeConsoleSessionId: 1,
        remoteSessionMetric: true,
        clientProtocol: 2,
      },
      "rdp",
      true,
    ],
    [
      {
        processSessionId: 1,
        activeConsoleSessionId: 1,
        remoteSessionMetric: true,
        clientProtocol: 0,
      },
      "unknown",
      true,
    ],
    [
      {
        processSessionId: 2,
        activeConsoleSessionId: 1,
        remoteSessionMetric: false,
        clientProtocol: 0,
      },
      "unknown",
      false,
    ],
    [
      {
        processSessionId: 1,
        activeConsoleSessionId: 0xffffffff,
        remoteSessionMetric: false,
        clientProtocol: 0,
      },
      "unknown",
      false,
    ],
    [
      {
        processSessionId: 1,
        activeConsoleSessionId: 1,
        remoteSessionMetric: false,
        clientProtocol: null,
      },
      "unknown",
      false,
    ],
  ] as const)(
    "classifies Windows session facts %j as %s",
    (facts, protocol, remote) => {
      const result = classifyWindowsSession(facts);
      expect(result.protocol).toBe(protocol);
      expect(result.remoteSession).toBe(remote);
    },
  );
});

describe("TerminalService PINs and locking", () => {
  it("sets a PIN here, keeps a local verifier and unlocks only with that PIN", async () => {
    const terminal = service();
    await enrolled(terminal);
    let state = await terminal.signIn(cashier.email, "password");
    expect(state.pin).toEqual({
      set: false,
      prepared: false,
      lockedUntil: null,
    });
    expect(() => terminal.lock()).toThrow(/Prepare your PIN/);

    state = await terminal.setPin("4821", "password");
    expect(state.pin).toMatchObject({ set: true, prepared: true });
    state = terminal.lock();
    expect(state.locked).toBe(true);
    expect(terminal.current()).toBeNull();
    await expect(terminal.setPin("1111", "password")).rejects.toMatchObject({
      code: "LOCKED",
    });

    expect(() => terminal.unlock("0000")).toThrow(
      expect.objectContaining({ code: "PIN_INCORRECT" }),
    );
    expect(terminal.unlock("4821").locked).toBe(false);
    // The verifier is a scrypt hash, never the PIN.
    const row = local.db
      .prepare("SELECT verifier FROM staff_credential")
      .get() as { verifier: Buffer };
    expect(row.verifier.includes(Buffer.from("4821"))).toBe(false);
  });

  it("locks the local PIN after five wrong attempts, across restarts", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(cashier.email, "password");
    await terminal.setPin("4821", "password");
    terminal.lock();
    for (let i = 0; i < 4; i++)
      expect(() => terminal.unlock("0000")).toThrow(
        expect.objectContaining({ code: "PIN_INCORRECT" }),
      );
    expect(() => terminal.unlock("0000")).toThrow(
      expect.objectContaining({ code: "PIN_LOCKED" }),
    );
    // A fresh service (app restart) reads the same persisted lockout.
    expect(
      new PinStore(local.db).check(
        cashier.id,
        terminal.state().enrollment!.enrollmentId,
        "4821",
      ),
    ).toBe("locked");
  });

  it("prepares a counter for a PIN set elsewhere and drops a verifier made stale by a change", async () => {
    server.pin = "2468";
    server.pinVersion = 3;
    server.preparedVersion = null;
    const terminal = service();
    await enrolled(terminal);
    let state = await terminal.signIn(cashier.email, "password");
    expect(state.pin).toMatchObject({ set: true, prepared: false });
    await expect(terminal.preparePin("1357")).rejects.toMatchObject({
      code: "PIN_INCORRECT",
    });
    state = await terminal.preparePin("2468");
    expect(state.pin?.prepared).toBe(true);

    // Changed on another counter: version 4. Signing in here again forgets the old verifier.
    server.pin = "9753";
    server.pinVersion = 4;
    await terminal.signOut();
    state = await terminal.signIn(cashier.email, "password");
    expect(state.pin).toMatchObject({ set: true, prepared: false });
    expect(
      local.db.prepare("SELECT count(*) AS n FROM staff_credential").get(),
    ).toEqual({ n: 0 });
  });
});

describe("TerminalService PIN sign-in (D-W5)", () => {
  /** An enrolled counter the cashier has prepared a PIN on, with the manager signed in. */
  async function preparedForCashier(terminal = service()) {
    await enrolled(terminal);
    await terminal.signIn(cashier.email, "password");
    await terminal.setPin("4821", "password");
    await terminal.signIn(manager.email, "password");
    return terminal;
  }
  const pinCalls = () =>
    server.calls.filter((call) => call.includes("/pin-sessions"));

  it("lists the people prepared here, with their role and whether they're signed in", async () => {
    const terminal = await preparedForCashier();
    expect(terminal.state().counterStaff).toEqual([
      {
        staffUserId: cashier.id,
        staffName: "Cashier",
        role: "cashier",
        state: "ready",
        lockedUntil: null,
      },
    ]);
  });

  it("signs a prepared colleague in with their PIN, in place of whoever was signed in", async () => {
    const terminal = await preparedForCashier();
    const before = terminal.state().staffSession!;

    const state = await terminal.signInWithPin(cashier.id, "4821");

    expect(state.staffSession).toMatchObject({ staffUserId: cashier.id });
    expect(state.staffSession!.workSessionId).not.toBe(before.workSessionId);
    expect(state.locked).toBe(false);
    expect(state.pin).toMatchObject({ set: true, prepared: true });
    expect(state.counterStaff[0]?.state).toBe("signed_in");
    expect(server.user?.id).toBe(cashier.id);
    expect(new DeviceStore(local.db).openSession()?.staffUserId).toBe(
      cashier.id,
    );
    // Both steps go without a token: the device key and the attendance proof vouch for them.
    expect(pinCalls()).toEqual([
      "POST /terminals/pin-sessions/challenge (no token)",
      "POST /terminals/pin-sessions (no token)",
    ]);
  });

  it("leaves whoever is signed in signed in when the PIN is wrong", async () => {
    const terminal = await preparedForCashier();
    const before = terminal.state().staffSession!;
    await expect(
      terminal.signInWithPin(cashier.id, "0000"),
    ).rejects.toMatchObject({ code: "PIN_INCORRECT" });
    expect(terminal.state().staffSession?.workSessionId).toBe(
      before.workSessionId,
    );
    expect(server.user?.id).toBe(manager.id);
  });

  it("unlocks locally for the signed-in person's own PIN, without the server", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(cashier.email, "password");
    await terminal.setPin("4821", "password");
    terminal.lock();
    const state = await terminal.signInWithPin(cashier.id, "4821");
    expect(state.locked).toBe(false);
    expect(pinCalls()).toEqual([]);
  });

  it("forgets a verifier the server says is stale, and shows a server lock on the list", async () => {
    const terminal = await preparedForCashier();
    // Locked a while ago at another counter: the list shows the server's end, not a fresh 15 minutes.
    const lockedUntil = new Date(Date.now() + 60_000).toISOString();
    server.pinLockedUntil = lockedUntil;
    await expect(
      terminal.signInWithPin(cashier.id, "4821"),
    ).rejects.toMatchObject({ code: "PIN_LOCKED" });
    expect(terminal.state().counterStaff[0]).toMatchObject({
      state: "locked",
      lockedUntil,
    });

    server.pinLockedUntil = null;
    server.pinVersion += 1; // changed on another counter
    await expect(
      terminal.signInWithPin(cashier.id, "4821"),
    ).rejects.toMatchObject({ code: "PIN_NOT_PREPARED" });
    expect(terminal.state().counterStaff).toEqual([]);
  });

  it("shows a PIN the server switched off until that person signs in with their password", async () => {
    const terminal = await preparedForCashier();
    server.pinOff = true;
    const refusal = await terminal
      .signInWithPin(cashier.id, "4821")
      .catch((error: unknown) => explain(error));
    expect(refusal).toMatchObject({
      code: "PIN_SWITCHED_OFF",
      message: expect.stringContaining("Sign in with your email and password"),
    });
    expect(terminal.state().counterStaff[0]).toMatchObject({
      state: "pin_off",
      lockedUntil: null,
    });

    // A right password is what the server takes to switch the PIN back on.
    server.pinOff = false;
    await terminal.signIn(cashier.email, "password");
    await terminal.signIn(manager.email, "password");
    expect(terminal.state().counterStaff[0]).toMatchObject({ state: "ready" });
  });

  it("stops offering someone who may no longer work at this branch", async () => {
    const terminal = await preparedForCashier();
    server.pinDenied = true;
    await expect(
      terminal.signInWithPin(cashier.id, "4821"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(terminal.state().counterStaff).toEqual([]);
  });

  it("asks nothing of the server for someone not prepared here, or from a remote session", async () => {
    const terminal = await preparedForCashier();
    await expect(
      terminal.signInWithPin(randomUUID(), "4821"),
    ).rejects.toMatchObject({ code: "PIN_NOT_PREPARED" });
    windowsSession = { sessionId: 3, protocol: "rdp", remoteSession: true };
    await expect(
      terminal.signInWithPin(cashier.id, "4821"),
    ).rejects.toMatchObject({ code: "REMOTE_SESSION_DENIED" });
    expect(pinCalls()).toEqual([]);
  });
});

describe("TerminalService enrollment status cache", () => {
  it("persists till and offline-backup facts and reloads them after a restart", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentOfflineBackup = {
      authorizedAt: Date.UTC(2026, 9, 13, 12),
      authorizedByUserId: manager.id,
      authorizedByFullName: "Branch Owner",
      activatedAt: null,
      activatedByUserId: null,
      activatedByFullName: null,
    };
    await terminal.signIn(manager.email, "password");
    const live = await terminal.refreshStatus();
    expect(live.enrollment?.enrollmentFactsLive).toBe(true);
    expect(live.enrollment?.offlineBackup.authorizedAt).toBe(
      server.enrollmentOfflineBackup.authorizedAt,
    );
    expect(new DeviceStore(local.db).readEnrollmentStatusCache()).toMatchObject({
      counterLabel: "Counter 1",
      offlineBackup: server.enrollmentOfflineBackup,
    });

    const restarted = service();
    const cached = restarted.state().enrollment;
    expect(cached?.enrollmentFactsLive).toBe(false);
    expect(cached?.enrollmentStatusFetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(cached?.offlineBackup).toEqual(server.enrollmentOfflineBackup);
  });

  it("clears stale cache when enrolling again in the same session", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentOfflineBackup = {
      authorizedAt: Date.UTC(2026, 9, 13, 12),
      authorizedByUserId: manager.id,
      authorizedByFullName: "Branch Owner",
      activatedAt: Date.UTC(2026, 9, 14, 12),
      activatedByUserId: manager.id,
      activatedByFullName: manager.fullName,
    };
    await terminal.signIn(manager.email, "password");
    await terminal.refreshStatus();
    server.releaseCounter();
    local.db
      .prepare("UPDATE device_identity SET status = 'retired' WHERE id = 1")
      .run();
    await terminal.signIn(manager.email, "password");
    await terminal.enroll({
      branchId,
      registerId,
      label: "Replacement PC",
    });
    expect(terminal.state().enrollment?.offlineBackup.authorizedAt).toBeNull();
    expect(terminal.state().enrollment?.enrollmentFactsLive).toBe(false);
    expect(new DeviceStore(local.db).readEnrollmentStatusCache()).toBeNull();
  });

  it("returns null from disk when offline-backup JSON is corrupt", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentOfflineBackup = {
      authorizedAt: Date.UTC(2026, 9, 13, 12),
      authorizedByUserId: manager.id,
      authorizedByFullName: "Branch Owner",
      activatedAt: null,
      activatedByUserId: null,
      activatedByFullName: null,
    };
    await terminal.signIn(manager.email, "password");
    await terminal.refreshStatus();
    local.db
      .prepare(
        `UPDATE device_identity SET enrollment_offline_backup_json = ? WHERE id = 1`,
      )
      .run("{not valid json");
    expect(new DeviceStore(local.db).readEnrollmentStatusCache()).toBeNull();
  });

  it("returns null from disk when the cache enrollment id does not match the row", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentOfflineBackup = {
      authorizedAt: Date.UTC(2026, 9, 13, 12),
      authorizedByUserId: manager.id,
      authorizedByFullName: "Branch Owner",
      activatedAt: null,
      activatedByUserId: null,
      activatedByFullName: null,
    };
    await terminal.signIn(manager.email, "password");
    await terminal.refreshStatus();
    local.db
      .prepare(
        `UPDATE device_identity SET enrollment_status_enrollment_id = ? WHERE id = 1`,
      )
      .run(randomUUID());
    expect(new DeviceStore(local.db).readEnrollmentStatusCache()).toBeNull();
  });

  it("keeps disk cache when enrollment fails before pending is saved", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.enrollmentOfflineBackup = {
      authorizedAt: Date.UTC(2026, 9, 13, 12),
      authorizedByUserId: manager.id,
      authorizedByFullName: "Branch Owner",
      activatedAt: null,
      activatedByUserId: null,
      activatedByFullName: null,
    };
    await terminal.signIn(manager.email, "password");
    await terminal.refreshStatus();
    const before = new DeviceStore(local.db).readEnrollmentStatusCache();
    expect(before).not.toBeNull();

    server.releaseCounter();
    local.db
      .prepare("UPDATE device_identity SET status = 'retired' WHERE id = 1")
      .run();
    await terminal.signIn(manager.email, "password");
    windowsSession = { sessionId: 3, protocol: "rdp", remoteSession: true };
    await expect(
      terminal.enroll({ branchId, registerId, label: "Replacement PC" }),
    ).rejects.toMatchObject({ code: "REMOTE_SESSION_DENIED" });
    windowsSession = CONSOLE;
    expect(new DeviceStore(local.db).readEnrollmentStatusCache()).toEqual(before);
  });
});

describe("TerminalService enrollment display backfill", () => {
  it("backfills branch code on any online sign-in, not only the enroller", async () => {
    const terminal = service();
    await enrolled(terminal);
    local.db.prepare("UPDATE device_identity SET branch_code = ''").run();
    await terminal.signIn(cashier.email, "password");
    const device = new DeviceStore(local.db).read()!;
    expect(device.branchCode).toBe("MAIN");
    expect(device.enrolledByName).toBe(manager.fullName);
  });

  it("backfills enroller name only when the enroller signs in", async () => {
    const terminal = service();
    await enrolled(terminal);
    local.db.prepare("UPDATE device_identity SET enrolled_by_name = NULL").run();
    await terminal.signIn(cashier.email, "password");
    expect(new DeviceStore(local.db).read()?.enrolledByName).toBeNull();
    await terminal.signOut();
    await terminal.signIn(manager.email, "password");
    expect(new DeviceStore(local.db).read()?.enrolledByName).toBe(manager.fullName);
  });

  it("does not write an empty branch code when tenant context has no code", async () => {
    await enrolled();
    local.db.prepare("UPDATE device_identity SET branch_code = ''").run();
    server.emptyBranchCode = true;
    const fresh = service();
    await fresh.signIn(cashier.email, "password");
    expect(new DeviceStore(local.db).read()?.branchCode).toBe("");
  });
});

describe("TerminalService check-in (W6 #68 Phase B)", () => {
  it("checks in with the app version as soon as someone signs in, and again when asked", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    await new Promise((resolve) => setImmediate(resolve));
    expect(server.checkIns).toEqual(["0.0.1"]);
    expect(await terminal.checkIn()).toBe(true);
    expect(server.checkIns).toEqual(["0.0.1", "0.0.1"]);
    expect(
      server.calls.filter((c) => c.startsWith("POST /terminals/sessions/") && c.endsWith("/check-in")),
    ).toHaveLength(2);
  });

  it("does nothing with nobody signed in", async () => {
    const terminal = service();
    await enrolled(terminal);
    expect(await terminal.checkIn()).toBe(false);
    expect(server.checkIns).toEqual([]);
  });

  it("swallows a failed check-in; the next tick tries again", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    server.checkInFails = true;
    await expect(terminal.checkIn()).resolves.toBe(false);
    server.checkInFails = false;
    await expect(terminal.checkIn()).resolves.toBe(true);
  });

  it("sends this computer's health with the check-in, and goes without it if reading fails", async () => {
    const health = {
      freeDiskBytes: 2 * 1024 ** 3,
      clock: { trusted: true as const, anchoredAt: 1_000 },
      lastBackupAt: null,
      backupFailures: 0,
      undeliveredSupportRecords: 1,
      unresolvedCardPayments: 0,
    };
    const asked: string[] = [];
    let fail = false;
    const terminal = new TerminalService({
      store: new DeviceStore(local.db),
      pins: new PinStore(local.db),
      api: server.api as unknown as ApiSession,
      serverUrl: () => "https://pos.example.test/api/v1",
      serverUrlEditable: true,
      readWindowsSession: () => windowsSession,
      listProcesses: async () => processes,
      appVersion: "0.0.1",
      logger,
      health: async (enrollmentId) => {
        asked.push(enrollmentId);
        if (fail) throw new Error("disk unreadable");
        return health;
      },
    });
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    await new Promise((resolve) => setImmediate(resolve));
    expect(server.checkInBodies.at(-1)).toEqual({ appVersion: "0.0.1", health });
    // Asked about this computer's own enrollment.
    expect(asked.at(-1)).toBe(new DeviceStore(local.db).read()!.identity.enrollmentId);
    fail = true;
    await expect(terminal.checkIn()).resolves.toBe(true);
    expect(server.checkInBodies.at(-1)).toEqual({ appVersion: "0.0.1" });
  });

  it("logs a run of failures once, and the recovery once", async () => {
    const warn = jest.spyOn(logger, "warn");
    const info = jest.spyOn(logger, "info");
    try {
      const terminal = service();
      await enrolled(terminal);
      await terminal.signIn(manager.email, "password");
      await new Promise((resolve) => setImmediate(resolve));
      warn.mockClear();
      info.mockClear();
      server.checkInFails = true;
      for (let i = 0; i < 5; i++) await terminal.checkIn();
      const failed = (spy: jest.SpyInstance, event: string) =>
        spy.mock.calls.filter((call) => call[0] === event).length;
      expect(failed(warn, "terminal.check_in_failed")).toBe(1);
      server.checkInFails = false;
      await terminal.checkIn();
      await terminal.checkIn();
      expect(failed(info, "terminal.check_in_restored")).toBe(1);
    } finally {
      warn.mockRestore();
      info.mockRestore();
    }
  });
});

describe("TerminalService test receipt confirmed during set-up", () => {
  const printer = "EPSON TM-T88";

  it("takes the answer after enrolling has signed the enroller out, and records nothing yet", async () => {
    const terminal = service();
    const state = await enrolled(terminal);
    expect(state.operator).toBeNull();
    expect(state.staffSession).toBeNull();

    const result = await terminal.confirmTestReceipt(printer);
    expect(result).toMatchObject({ recorded: false, confirmedByName: null });
    // What the set-up screen gets back is what the bridge lets through.
    expect(
      ipcContract.confirmTestReceipt.output.safeParse({
        ok: true,
        value: result,
      }).success,
    ).toBe(true);
    expect(server.testReceipts).toEqual([]);
    expect(terminal.state().enrollment).toMatchObject({
      lastTestReceipt: null,
      heldTestReceipt: { printerName: printer },
    });
    // The enroller is still signed out, and a restart keeps the answer.
    expect(terminal.state().operator).toBeNull();
    expect(service().state().enrollment?.heldTestReceipt).toEqual(
      terminal.state().enrollment?.heldTestReceipt,
    );
  });

  it("records it once, under the person who set the counter up, when they sign in", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.confirmTestReceipt(printer);
    const state = await terminal.signIn(manager.email, "password");
    expect(server.testReceipts).toEqual([
      { confirmedBy: manager.id, printerName: printer },
    ]);
    expect(state.enrollment).toMatchObject({
      lastTestReceipt: {
        confirmedByName: manager.fullName,
        printerName: printer,
      },
      heldTestReceipt: null,
    });
    await terminal.signOut();
    await terminal.signIn(manager.email, "password");
    expect(server.testReceipts).toHaveLength(1);
  });

  it("does not put it in someone else's name, but lets them confirm it themselves", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.confirmTestReceipt(printer);
    const state = await terminal.signIn(cashier.email, "password");
    expect(server.testReceipts).toEqual([]);
    expect(state.enrollment?.heldTestReceipt).toMatchObject({
      printerName: printer,
    });

    await expect(terminal.confirmTestReceipt(printer)).resolves.toMatchObject({
      recorded: true,
      confirmedByName: cashier.fullName,
    });
    expect(server.testReceipts).toEqual([
      { confirmedBy: cashier.id, printerName: printer },
    ]);
    expect(terminal.state().enrollment?.heldTestReceipt).toBeNull();
  });

  it("never costs the sign-in: a failed record stays held for the next one", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.confirmTestReceipt(printer);
    server.testReceiptFails = true;
    const state = await terminal.signIn(manager.email, "password");
    expect(state.staffSession).toMatchObject({ staffUserId: manager.id });
    expect(state.enrollment?.heldTestReceipt).toMatchObject({
      printerName: printer,
    });
    server.testReceiptFails = false;
    await terminal.signOut();
    await terminal.signIn(manager.email, "password");
    expect(server.testReceipts).toHaveLength(1);
  });

  it("lets go of one nobody recorded within a week", async () => {
    let now = new Date();
    const terminal = service(() => now);
    await enrolled(terminal);
    await terminal.confirmTestReceipt(printer);
    now = new Date(now.getTime() + HELD_TEST_RECEIPT_MS);
    expect(terminal.state().enrollment?.heldTestReceipt).toBeNull();
    await terminal.signIn(manager.email, "password");
    expect(server.testReceipts).toEqual([]);
  });

  it("refuses on a computer that is not enrolled", async () => {
    await expect(service().confirmTestReceipt(printer)).rejects.toMatchObject({
      code: "NOT_ENROLLED",
    });
  });
});

describe("TerminalService test receipt confirmation", () => {
  it("returns the confirmer name from the signed-in operator, or staff when absent", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    const withOperator = await terminal.confirmTestReceipt("EPSON TM-T88");
    expect(withOperator).toMatchObject({
      confirmedByName: manager.fullName,
    });
    expect(withOperator.confirmedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(
      server.calls.some((c) => c.startsWith("POST /terminals/sessions/") && c.includes("/test-receipt")),
    ).toBe(true);
  });

  it("shows the confirmation at once and keeps it after a restart", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    await terminal.refreshStatus();
    expect(terminal.state().enrollment?.lastTestReceipt).toBeNull();
    const result = await terminal.confirmTestReceipt("EPSON TM-T88");
    const expected = {
      confirmedAt: Date.parse(result.confirmedAt),
      confirmedByName: manager.fullName,
      printerName: "EPSON TM-T88",
    };
    expect(terminal.state().enrollment?.lastTestReceipt).toEqual(expected);
    expect(service().state().enrollment?.lastTestReceipt).toEqual(expected);
  });

  it("keeps a confirmation made before the first status fetch, across a restart", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    const result = await terminal.confirmTestReceipt("EPSON TM-T88");
    const expected = {
      confirmedAt: Date.parse(result.confirmedAt),
      confirmedByName: manager.fullName,
      printerName: "EPSON TM-T88",
    };
    expect(terminal.state().enrollment?.lastTestReceipt).toEqual(expected);
    expect(terminal.lastTestReceipt()).toEqual(expected);
    expect(service().lastTestReceipt()).toEqual(expected);
  });

  it("does not let an older status reply replace a newer local confirmation", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    const result = await terminal.confirmTestReceipt("EPSON TM-T88");
    const confirmedAt = Date.parse(result.confirmedAt);
    server.lastTestReceipt = null;
    await terminal.refreshStatus();
    expect(terminal.lastTestReceipt()?.confirmedAt).toBe(confirmedAt);
    server.lastTestReceipt = {
      confirmedAt: confirmedAt - 60_000,
      confirmedByName: "Dilini Fernando",
      printerName: "Old printer",
    };
    await terminal.refreshStatus();
    expect(terminal.lastTestReceipt()).toMatchObject({ confirmedAt, printerName: "EPSON TM-T88" });
    expect(service().lastTestReceipt()).toMatchObject({ confirmedAt, printerName: "EPSON TM-T88" });
  });

  it("takes the last confirmation from the server's enrollment status and caches it", async () => {
    const terminal = service();
    await enrolled(terminal);
    server.lastTestReceipt = {
      confirmedAt: Date.UTC(2026, 9, 14, 9),
      confirmedByName: "Dilini Fernando",
      printerName: "EPSON TM-T82III",
    };
    await terminal.signIn(manager.email, "password");
    const live = await terminal.refreshStatus();
    expect(live.enrollment?.lastTestReceipt).toEqual(server.lastTestReceipt);
    const restarted = service().state().enrollment;
    expect(restarted?.enrollmentFactsLive).toBe(false);
    expect(restarted?.lastTestReceipt).toEqual(server.lastTestReceipt);
  });

  it("patchEnrollmentDisplay does not persist an empty branch code", async () => {
    const terminal = service();
    await enrolled(terminal);
    local.db.prepare("UPDATE device_identity SET branch_code = 'KOL'").run();
    new DeviceStore(local.db).patchEnrollmentDisplay({ branchCode: "" });
    expect(new DeviceStore(local.db).read()?.branchCode).toBe("KOL");
  });
});

describe("TerminalService enrollment codes", () => {
  it("lets a cashier enroll with a manager's code", async () => {
    const terminal = service();
    await terminal.signIn(cashier.email, "password");
    await expect(
      terminal.enrollWithCode({ branchId, code: "WRONG-CODE0", label: "PC" }),
    ).rejects.toMatchObject({
      code: "ENROLLMENT_CODE_INVALID",
    });
    const state = await terminal.enrollWithCode({
      branchId,
      code: "ABCDE-12345",
      label: "PC",
    });
    expect(state.enrollment).toMatchObject({
      status: "active",
      counterLabel: "Code counter",
    });
    expect(new DeviceStore(local.db).read()?.enrolledByUserId).toBe(cashier.id);
    expect(new DeviceStore(local.db).read()?.enrolledByName).toBe(cashier.fullName);
    expect(new DeviceStore(local.db).read()?.branchCode).toBe("MAIN");
  });
});

describe("TerminalService offline counter activation", () => {
  it("shows a waiting authorization and activates it with a signed, attended command", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    expect(await terminal.offlineCounter()).toMatchObject({
      thisCounterNominated: false,
      authorization: null,
    });

    server.authorization = {
      authorizationId: randomUUID(),
      targetEnrollmentId: server.enrolledIdentity!.enrollmentId,
    };
    const waiting = await terminal.offlineCounter();
    expect(waiting.authorization?.authorizationId).toBe(
      server.authorization.authorizationId,
    );
    const after = await terminal.activateOffline(
      waiting.authorization!.authorizationId,
    );
    expect(after).toMatchObject({
      thisCounterNominated: true,
      authorization: null,
    });
    expect(
      [...server.proofs.values()].some((p) => p.purpose === "command"),
    ).toBe(true);
  });

  it("refuses to activate from a remote session", async () => {
    const terminal = service();
    await enrolled(terminal);
    await terminal.signIn(manager.email, "password");
    server.authorization = {
      authorizationId: randomUUID(),
      targetEnrollmentId: server.enrolledIdentity!.enrollmentId,
    };
    windowsSession = { sessionId: 3, protocol: "rdp", remoteSession: true };
    await expect(
      terminal.activateOffline(server.authorization.authorizationId),
    ).rejects.toMatchObject({
      code: "REMOTE_SESSION_DENIED",
    });
    expect(server.nominatedEnrollment).toBeNull();
  });
});

describe("explain", () => {
  it("tells staff a manager has to set the branch's hours", () => {
    expect(
      explain(
        new ApiError(
          403,
          "BRANCH_HOURS_NOT_CONFIGURED",
          "Terminal authorization failed",
        ),
      ),
    ).toEqual({
      code: "BRANCH_HOURS_NOT_CONFIGURED",
      message: expect.stringContaining(
        "A manager has to set the branch's hours",
      ),
    });
  });
});

describe("explain", () => {
  it("says plainly that the disk is full, and that nothing was saved", () => {
    for (const code of ["SQLITE_FULL", "ENOSPC"])
      expect(explain(Object.assign(new Error("full"), { code }))).toEqual({
        code: "DISK_FULL",
        message: expect.stringContaining("disk is full, so nothing was saved"),
      });
    expect(explain(new Error("other")).code).toBe("UNEXPECTED");
  });
});
