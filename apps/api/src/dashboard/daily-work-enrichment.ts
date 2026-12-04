import type {
  DailyWorkAssignee,
  DailyWorkItem,
  DailyWorkPerson,
  DailyWorkPriorityOverride,
} from "@pharmaceylon/shared";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { ActorAccess } from "../security/access.service";
import { canManageDailyWorkAssignment } from "./daily-work-access";
import type { RequesterLookup } from "./daily-work-requester";

export type RawDailyWorkRow = DailyWorkItem & {
  assigneeUserId?: string | null;
  assignedByUserId?: string | null;
  priorityOverrideLevel?: number | null;
  priorityReason?: string | null;
  prioritySetByUserId?: string | null;
  prioritySetAt?: string | null;
  priorityAuto?: number;
};

type UserCard = { id: string; fullName: string; role: string };

export function enrichDailyWorkItems(
  items: RawDailyWorkRow[],
  user: RequestUser,
  branchId: string,
  actor: ActorAccess,
  users: Map<string, UserCard>,
  requesters: RequesterLookup,
): DailyWorkItem[] {
  const canAssign = canManageDailyWorkAssignment(user, branchId, actor);
  return items.map((row) =>
    toDailyWorkItem(row, users, requesters.get(row.id) ?? null, canAssign),
  );
}

function toPerson(user: UserCard | undefined): DailyWorkPerson | null {
  if (!user) return null;
  return { id: user.id, name: user.fullName };
}

function toAssignee(user: UserCard | undefined): DailyWorkAssignee | null {
  if (!user) return null;
  return { id: user.id, name: user.fullName, role: user.role };
}

function toDailyWorkItem(
  row: RawDailyWorkRow,
  users: Map<string, UserCard>,
  requester: DailyWorkPerson | null,
  canAssign: boolean,
): DailyWorkItem {
  const priorityAuto = (row.priorityAuto ?? row.priority) as 0 | 1 | 2;
  const assignee = toAssignee(
    row.assigneeUserId ? users.get(row.assigneeUserId) : undefined,
  );
  const assignedBy = toPerson(
    row.assignedByUserId ? users.get(row.assignedByUserId) : undefined,
  );
  let priorityOverride: DailyWorkPriorityOverride | null = null;
  if (
    row.priorityOverrideLevel !== null &&
    row.priorityOverrideLevel !== undefined &&
    row.priorityReason &&
    row.prioritySetAt
  ) {
    const setBy = toPerson(
      row.prioritySetByUserId ? users.get(row.prioritySetByUserId) : undefined,
    );
    if (setBy) {
      priorityOverride = {
        level: row.priorityOverrideLevel as 0 | 1 | 2,
        reason: row.priorityReason,
        setBy,
        setAt: row.prioritySetAt,
      };
    }
  }

  const {
    assigneeUserId: _a,
    assignedByUserId: _b,
    priorityOverrideLevel: _c,
    priorityReason: _d,
    prioritySetByUserId: _e,
    prioritySetAt: _f,
    priorityAuto: _g,
    ...rest
  } = row;

  return {
    ...rest,
    priorityAuto,
    priority: (priorityOverride?.level ?? priorityAuto) as 0 | 1 | 2,
    priorityOverride,
    requester,
    assignee,
    assignedBy,
    assignedAt: row.assignedAt ?? null,
    assignmentVersion: row.assignmentVersion ?? 0,
    canAssign,
    team: row.team ?? false,
  };
}