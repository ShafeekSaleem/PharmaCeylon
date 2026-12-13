import { Injectable } from "@nestjs/common";
import type {
  ReadinessTaskContext,
  ReadinessTaskSource,
  SourcedReadinessTask,
} from "./readiness-task-source";
import { TeamSetupService } from "./team.service";

/**
 * OB1 B4 (decision 4): the team step is required unless the owner works alone. Done when at
 * least one other person has a role at the branch and no invitation for it is still waiting.
 */
@Injectable()
export class TeamTaskSource implements ReadinessTaskSource {
  constructor(private readonly team: TeamSetupService) {}

  async tasks({
    tenantId,
    branchId,
  }: ReadinessTaskContext): Promise<SourcedReadinessTask[]> {
    const state = await this.team.state(tenantId, branchId);
    const { worksAlone } = state.view;
    return [
      {
        key: "invite_team",
        title: "Invite your team",
        description: worksAlone
          ? "You said you work alone here. Invite people any time."
          : "Invite everyone who will work here, with their name, phone number and email.",
        complete: state.complete,
        available: true,
        href: "/get-started/team",
        facts: worksAlone
          ? [{ label: "Works alone", value: "Yes", ok: true }]
          : [
              {
                label: "Accepted",
                value: String(state.staffCount),
                ok: state.staffCount > 0,
              },
              ...(state.waitingCount
                ? [
                    {
                      label: "Waiting",
                      value: String(state.waitingCount),
                      ok: false,
                    },
                  ]
                : []),
            ],
      },
    ];
  }
}
