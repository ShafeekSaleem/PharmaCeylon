# PharmaCeylon phone app: pilot checklist

Part of M2 #398 Phase 5. The phone app's automated tests cover each screen and each role's tabs;
this checklist covers what only a real branch can show: a decision taken on the phone is carried
out at that branch's counter, and the two refusals read clearly to the person holding the phone.
Run it once on the pilot branch, fill in the record at the end, and post that record on
[T1 #275](https://github.com/ShafeekSaleem/PharmaCeylon/issues/275) under the box
"Exercise manager web/mobile-web review → correct branch/counter execution".

## Before you start

| What | Check |
| --- | --- |
| Phone | Android, with the latest **preview** or store build of the app installed, signed in. |
| Branch | The pilot branch is live, with an enrolled desktop counter that is online and has an open shift. |
| People | Two approvers at that branch, **Approver A** and **Approver B** (an owner and a manager, or two managers), plus a cashier and an inventory clerk. |
| Rules | Settings › Approval rules: transfers need approval, and the approvers' roles may not approve their own requests. |
| Web | The back office open on a computer, for the inventory clerk and Approver A to sign in. |
| Stock | A product with stock at the pilot branch, and a second branch to transfer it to. |

Write down the phone's app version (Profile › About) and the time you start.

## 1. Approve on the phone, carry it out at the counter

Do each row in order, deciding on the phone as **Approver A**.

| # | Raise | Decide on the phone | Then at the pilot branch's counter | Pass when |
| --- | --- | --- | --- | --- |
| 1.1 | A refund on a sale from today, prepared at the counter by the cashier. | It shows in **Approvals** and as an alert. Approve. | The refund waits in **Counter work**. Pay it back. | The phone says it is waiting at the counter; the counter pays it once; the web shows it refunded. |
| 1.2 | A transfer from the pilot branch to the second branch, on the web, by the inventory clerk. | Approve. | **Counter work** shows the transfer to ship. Ship it. | Stock leaves the pilot branch once; the second branch sees it on the way. |
| 1.3 | A write-off held for approval, raised at the counter. | Approve. | Post the write-off in **Counter work**. | It posts once; the web shows no Post button for it. |
| 1.4 | A purchase order on the web, by the inventory clerk. | Approve. | Nothing at the counter until the delivery comes. | The web shows the order issued to the supplier. |
| 1.5 | Any one of the above, a second time. | **Reject** it with a reason. | Nothing reaches the counter. | The person who raised it sees it declined with the reason. |

## 2. Stale decision: it changed after you opened it

| # | Steps | Pass when |
| --- | --- | --- |
| 2.1 | Have the inventory clerk raise a new purchase order. Open it on the phone and stop on its screen. On the web, the clerk changes a line's quantity and saves. Now press **Approve** on the phone. | The phone says: "This changed since you opened it. It has been read again: look it over before you decide." The screen shows the new quantity, nothing was approved, and approving again works. |
| 2.2 | Approve a new held write-off on the phone. Before the counter posts it, change its quantity on the web. | The counter can't post it on the old approval: it is back in **Approvals** on the phone. Approve it again; then the counter posts it once. |

## 3. Self-approval: you raised it

| # | Steps | Pass when |
| --- | --- | --- |
| 3.1 | As Approver A, raise a transfer on the web. Open it on the phone as Approver A. | The screen says "You raised this, so someone else has to approve it." and offers no Approve button. |
| 3.2 | Sign the phone in as Approver B and open the same transfer. | Approve shows and works, and the counter can ship it. |

## 4. Other checks while you're there

- Offline: turn on flight mode and open **Today**. It shows the kept copy with "Offline. Showing
  what you last saw at …" and no Approve buttons work until the phone is back online.
- Roles: sign in as a pharmacist, cashier or inventory clerk if they have the app. They see
  Today, Daily work and Alerts, and no Approvals tab.
- Push alerts show no amounts on the lock screen.

## Record for T1 #275

Copy this into a comment on #275 and fill it in.

```
M2 phone app pilot (docs/mobile/PILOT_CHECKLIST.md)
Branch:            
Date and time:     
App version:       
Counter:           
Approver A / B:    (roles only, no names needed)

1.1 refund          pass / fail:
1.2 transfer        pass / fail:
1.3 write-off       pass / fail:
1.4 purchase order  pass / fail:
1.5 reject          pass / fail:
2.1 stale on phone  pass / fail:
2.2 stale at counter pass / fail:
3.1 own request     pass / fail:
3.2 other approver  pass / fail:
4 offline, roles, alerts  pass / fail:

Notes:
```

A failure is worth a screenshot of the phone and the counter, and the time it happened, so the
logs can be matched.
