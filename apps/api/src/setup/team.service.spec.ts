import { TeamSetupService } from "./team.service";
import { TeamTaskSource } from "./team-task.source";

const tenantId = "t-1";
const branchId = "b-1";
const future = new Date(Date.now() + 86_400_000);
const past = new Date(Date.now() - 86_400_000);

function setup(
  options: {
    worksAloneAt?: Date | null;
    roles?: unknown[];
    invitations?: unknown[];
    preparations?: { staffUserId: string; pinVersion: number }[];
  } = {},
) {
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({
        id: branchId,
        name: "Nugegoda",
        worksAloneAt: options.worksAloneAt ?? null,
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    userBranchRole: {
      findMany: jest.fn().mockResolvedValue(options.roles ?? []),
    },
    staffInvitation: {
      findMany: jest.fn().mockResolvedValue(options.invitations ?? []),
    },
    terminalStaffPreparation: {
      findMany: jest.fn().mockResolvedValue(options.preparations ?? []),
    },
    terminalTestReceipt: { count: jest.fn().mockResolvedValue(0) },
    appUser: {
      findMany: jest.fn().mockResolvedValue(
        (options.preparations ?? []).map((p) => ({
          id: p.staffUserId,
          posPinVersion: p.pinVersion,
        })),
      ),
    },
  };
  const audit = { log: jest.fn() };
  const service = new TeamSetupService(prisma as never, audit as never);
  return { service, prisma, audit, source: new TeamTaskSource(service) };
}

const role = (
  id: string,
  name: string,
  r: string,
  phone: string | null = null,
) => ({
  role: r,
  roleRef: null,
  user: { id, fullName: name, email: `${id}@x.lk`, phone },
});

describe("TeamSetupService", () => {
  it("lists members and open invitations with their phone numbers", async () => {
    const { service } = setup({
      roles: [
        role("owner-1", "Nadeesha Perera", "owner"),
        role("u-2", "Sanduni Fernando", "manager", "077 111 2222"),
      ],
      invitations: [
        {
          id: "i-1",
          fullName: "Kamal Silva",
          email: "kamal@x.lk",
          phone: "077 345 6789",
          expiresAt: future,
          roles: [{ role: "cashier", roleRef: null }],
        },
        {
          id: "i-2",
          fullName: "Old Invite",
          email: "old@x.lk",
          phone: null,
          expiresAt: past,
          roles: [{ role: "pharmacist", roleRef: null }],
        },
      ],
      preparations: [{ staffUserId: "u-2", pinVersion: 1 }],
    });
    const view = await service.view(tenantId, branchId, "owner-1");
    expect(
      view.people.map((p) => [
        p.name,
        p.roleLabel,
        p.status,
        p.phone,
        p.counterReady,
      ]),
    ).toEqual([
      ["Nadeesha Perera", "Owner", "you", null, false],
      ["Sanduni Fernando", "Manager", "accepted", "077 111 2222", true],
      ["Kamal Silva", "Cashier", "invited", "077 345 6789", false],
      ["Old Invite", "Pharmacist", "expired", null, false],
    ]);
    expect([view.counterReady, view.counterTotal]).toEqual([1, 3]);
  });

  it("is not done while anyone is still to accept", async () => {
    const { source } = setup({
      roles: [
        role("owner-1", "Owner", "owner"),
        role("u-2", "Manager", "manager"),
      ],
      invitations: [
        {
          id: "i-1",
          fullName: "Kamal",
          email: "k@x.lk",
          phone: null,
          expiresAt: future,
          roles: [{ role: "cashier", roleRef: null }],
        },
      ],
    });
    const [task] = await source.tasks({ tenantId, branchId });
    expect(task.key).toBe("invite_team");
    expect(task.complete).toBe(false);
    expect(task.optional).toBeUndefined();
  });

  it("is done once someone else works here and nobody is waiting", async () => {
    const { source } = setup({
      roles: [
        role("owner-1", "Owner", "owner"),
        role("u-2", "Cashier", "cashier"),
      ],
    });
    const [task] = await source.tasks({ tenantId, branchId });
    expect(task.complete).toBe(true);
  });

  it("is not done for an owner on their own, unless they work alone", async () => {
    const alone = setup({ roles: [role("owner-1", "Owner", "owner")] });
    expect((await alone.source.tasks({ tenantId, branchId }))[0].complete).toBe(
      false,
    );
    const solo = setup({
      roles: [role("owner-1", "Owner", "owner")],
      worksAloneAt: new Date(),
    });
    expect((await solo.source.tasks({ tenantId, branchId }))[0].complete).toBe(
      true,
    );
  });

  it("records working alone, audited", async () => {
    const { service, prisma, audit } = setup();
    await service.setWorksAlone(tenantId, branchId, "owner-1", true);
    expect(prisma.branch.updateMany).toHaveBeenCalledWith({
      where: { id: branchId, tenantId },
      data: { worksAloneAt: expect.any(Date) },
    });
    expect(audit.log.mock.calls[0][0].eventName).toBe("onboarding.works_alone");
  });
});
