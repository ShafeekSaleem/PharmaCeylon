# Local-session detection: what the counter can and cannot prove

P6 #52 (revised D10). Physical stock, cash and refund effects run at an enrolled counter. This page
is the one place that says what that does and does not prove, so nobody over-claims it in a UI,
a sales conversation or an incident review. Accepted by Shafeek for v1 on 2026-11-01
([POS_V1_REVIEW.md](POS_V1_REVIEW.md), D-P2a).

## What the desktop checks before it records an attendance proof

The trusted desktop process (not the renderer, not a request header) reads Windows' own answer
about the session it runs in (`main/attendance/windows-session.ts`):

| Evidence | Result |
|---|---|
| The process is in the session attached to the physical console, Windows reports it not remote and the client protocol is the console | `console`: a proof may be recorded |
| Remote Desktop (RDP), ICA, or the remote-session metric set | refused |
| Any failed or partial read | `unknown`: the server refuses it |
| A known remote-control tool is running (AnyDesk, TeamViewer, Chrome Remote Desktop, RustDesk, Splashtop, VNC, Supremo, LogMeIn; `main/attendance/remote-tools.ts`) | refused while it runs |

The proof is device-signed, bound to the exact command (digest, identity, staff session) and
verified by the API before anything executes (`LocalAttendanceVerifier`). A request that merely
claims to be local is not evidence.

## What it cannot prove

- **That a person inspected the goods or counted the cash.** The proof says the trusted process ran
  in the physical console session when the command was signed. It says nothing about what the
  person did with their hands.
- **That nobody is controlling the console remotely.** Tools that drive the console session look
  local to Windows. The tool list stops the casual "approve it from home" case; a renamed process
  passes.
- **Resistance to a hostile local administrator.** Out of scope for v1. No TPM or hardware anchor
  is required.
- **Presence at checkout co-sign.** A controlled-item co-sign relies on the attendance proved when
  the seller's session opened at that counter, not a proof bound to the sale.

Do not describe enrolment, a local-session flag or an attendance proof as proof of inspection,
presence detection or tamper resistance.

## What the control actually is: named people and an audit trail

Because detection is partial, the control is that every physical effect names the people involved
and can be reviewed afterwards:

- The executor is the signed-in staff member of the counter session (`actorUserId` on the
  `terminal.command_executed` audit event). It is never a role, a device or a shared login.
- Requester, approver and executor are recorded separately on the document (for example
  `requestedBy`, `approvedBy`/`executionApprovalId`, `executedBy`) and on the receipt. An
  authorized on-site manager may approve and execute; both records exist.
- The audit event carries the command's provenance: command ID, request digest, terminal,
  enrollment, key, register, till, work session and attendance proof ID, plus the operation and
  the approval evidence ID it executed against (`terminals/command-provenance.ts`).
- A pharmacist's co-sign or SLMC registration used by a clinical operation is recorded with whose
  registration it was.
- The effect, the domain audit event, the execution audit event and the receipt commit in one
  transaction; a failure leaves none of them. A retry replays the original receipt and writes
  nothing new.

Review a disputed physical action from the execution audit event: who signed in, at which counter
and work session, against which approval, with which attendance proof.

## Operating rules that carry the rest

- Named staff sign-ins only; no shared PINs. Staff are trained that confirming a physical action
  at the counter is a personal, recorded attestation.
- Remote-control software is not installed on counters. If it is found, treat it as an incident.
- Managers who approve on the web are approving a document version, not attesting to a physical
  check; the counter executor attests to the physical action.

Related: API_CONTRACT.md "Limits (accepted for v1, D-P2a)", POS_P2_IMPLEMENTATION.md D-P2a,
POS_V1_CONTRACT.md revised D10.

## What the web shows (P6 #52, W3/W9)

- **Prepared staff:** each person's Users page lists the counters they are prepared on and whether
  a PIN change means they need preparing again (`preparedCounters`).
- **Counter sync and stock cases:** the Counters page shows each counter's last upload, where its
  journal stopped, and open stock cases (`GET /terminals/offline-journal/sync-status`).
- **Cash by shift:** the Counters page's "Cash by shift" panel reads the W10 report
  (`GET /reports/shift-cash?days=14`, `reports.view`): expected, counted and difference per shift,
  and which shifts were opened through an offline counter. Figures are as of each counter's last
  sync; a counter that is offline holds more, and its own screen shows that.
- Nothing on these pages enables, extends or approves an offline operation. That is decided on the
  counter from a signed grant prepared online.
