# PharmaCeylon phone app: releasing on Google Play

Part of M2 #398 Phase 4. The owner and manager app (`apps/mobile`, package `com.pharmaceylon.app`)
is built in Expo's cloud by the **Mobile build** workflow and published by hand in the Play
Console. This page has the release steps, the store listing text, and suggested answers for the
Play Console's declarations. Everything you submit to Google is yours to check and submit: the
answers below describe what the app does today, and they must change when the app does.

## 1. One-time setup

| What | Where | Notes |
| --- | --- | --- |
| Google Play developer account | play.google.com/console | Google charges a one-time registration fee. A **personal** account created after 13 November 2023 must run a closed test with at least 12 testers, opted in for 14 days in a row, before it can publish to production ([Google's rule](https://support.google.com/googleplay/android-developer/answer/14151465)). Plan the first release around that. |
| Expo token | GitHub secret `EXPO_TOKEN` | Already used by preview builds. |
| API address | GitHub variable `MOBILE_API_BASE_URL` | The https address the store app talks to, ending in `/api/v1`. Google's reviewers use it too, so it must be up. |
| Push alerts | GitHub secret `GOOGLE_SERVICES_JSON`, FCM V1 key on expo.dev | As set up for Phase 3. |
| Crash reports | GitHub variable `MOBILE_SENTRY_DSN` | See section 5. Optional, but strongly suggested before the first release. |
| Privacy policy contact | web deployment variable `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` | The address shown on the privacy policy page for data requests. |

## 2. Make a release build

1. Raise `expo.version` in `apps/mobile/app.json` (plain `x.y.z`; the first store release is
   `1.0.0`) in a normal pull request and merge it to `develop`.
2. In GitHub, open **Actions › Mobile build › Run workflow**, choose **production**, and run it.
   This makes an Android App Bundle (`.aab`). Expo gives every production build the next version
   code by itself, so Google never sees the same number twice.
3. When the build finishes, open the build page from the job summary and download the `.aab`.

The first bundle has to be uploaded by hand in the Play Console. Expo signs it with the upload key
it keeps for the project; Google then signs what it delivers to phones with its own app signing
key. A phone that has a preview build (installed from Expo's build page) must uninstall it before
installing the app from Google Play, because the two are signed differently.

## 3. Publish in the Play Console

1. **Create app**: name `PharmaCeylon`, type App, Free, default language English (United Kingdom)
   or English (United States).
2. **App content**: fill in every declaration (section 6 has suggested answers).
3. **Main store listing**: text from section 4; graphics from `docs/mobile/play-store/` plus at
   least two phone screenshots taken from a preview build. Take them on Today, Daily work or
   Alerts: Approvals and the decision screen block screenshots and come out blank.
4. **Testing › Internal testing**: create a release, upload the `.aab`, add yourself as a tester,
   and install from the opt-in link. Check sign-in, the phone lock, Today, approvals and a push
   alert on a real phone.
5. **Testing › Closed testing**: for a personal account, the 12-tester, 14-day test from section 1.
6. **Production**: promote the tested release. Google reviews it before it goes live.

## 4. Store listing

- **App name**: PharmaCeylon
- **Short description** (80 characters at most):
  Approve refunds and orders and follow your pharmacy's day from your phone.
- **Full description**:

  > PharmaCeylon for owners and managers keeps your pharmacy in your pocket.
  >
  > See today's sales for one branch or all of them, which counters are open, and what's low or
  > out of stock. Follow the day's work: see what's overdue, who it belongs to, and assign or
  > escalate a task. Get alerts as they happen, and approve or reject refunds, purchase orders,
  > stock transfers and write-offs, with the same limits and checks as the web back office.
  >
  > Built for the people who run the pharmacy:
  > - Your phone's fingerprint, face or PIN is checked before you approve.
  > - Lock-screen alerts never show amounts or customer details.
  > - The last screens you opened stay readable without a connection.
  > - Every decision is checked again by PharmaCeylon before it counts.
  >
  > The app is for pharmacies that already use PharmaCeylon. Selling, dispensing and stock work
  > stay at the counter. Your account comes from your pharmacy's owner.

- **App icon**: `docs/mobile/play-store/icon-512.png` (512 x 512)
- **Feature graphic**: `docs/mobile/play-store/feature-graphic-1024x500.png`
- **Category**: Business
- **Contact details**: your support email (required), website optional
- **Privacy policy**: `<web back office address>/privacy/phone-app`

The icon and feature graphic are the in-app mark (white plus on teal) drawn as plain artwork, so
the store and the launcher match the app. Replace them when there is a designed logo:
`apps/mobile/assets/` holds the launcher icon, the adaptive icon foreground and the notification
icon (white on transparent, as Android requires).

## 5. Crash reports (Sentry)

1. Create a Sentry account and a **React Native** project, and copy its DSN.
2. Save the DSN as the GitHub repository variable `MOBILE_SENTRY_DSN` (it is not a secret).
3. In the Sentry project's settings, turn on **Prevent Storing of IP Addresses** and keep the
   default data scrubbing on.
4. Optional, for readable stack traces: save the variables `SENTRY_ORG` and `SENTRY_PROJECT`, and
   on expo.dev add `SENTRY_AUTH_TOKEN` as a **secret** environment variable for the preview and
   production environments. The token never goes into GitHub.

Without a DSN the app sends nothing. With one, `apps/mobile/src/crash/scrub.ts` removes the
signed-in person, request contents, query strings and console lines, and masks amounts, phone
numbers, record ids and email addresses before a report leaves the phone.

## 6. App content declarations (suggested answers)

These are your declarations to Google. The answers match the app as built in Phase 4.

- **Privacy policy**: the URL above.
- **Ads**: No, the app has no ads.
- **App access**: All or some functionality is restricted. Give Google a reviewer account: an
  owner sign-in in a demo pharmacy on the API the build talks to, with a little sample data and
  one waiting refund to approve. Say that the app asks to turn on the phone's screen lock after
  sign-in.
- **Content rating** (IARC questionnaire): category "Utility, Productivity, Communication or
  Other". No violence, sexual content, bad language, gambling or user-to-user chat. The app shows
  medicine names only as business records (stock and refunds), not as content about drug use.
- **Target audience**: 18 and over only. Not designed for children.
- **News app**: No. **Government app**: No.
- **Financial features**: the app has none for consumers (it approves a pharmacy's own business
  requests); choose the option that says the app provides no financial features.
- **Health apps declaration**: Google requires every app to complete it. The phone app handles a
  pharmacy's business operations (sales totals, tasks, approvals) and no health features for
  patients, so "My app doesn't provide any health features" looks right; read Google's list of
  health features before you certify.
- **Data safety**: see section 7.

## 7. Data safety form (suggested answers)

- Does the app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes** (production builds only reach an https API)
- Do you provide a way for users to request that their data is deleted? **Yes**, through the
  contact address on the privacy policy (accounts themselves are closed by the pharmacy)

Data collected (none of it is **shared**: Expo, Firebase, Sentry and the hosting service are
service providers working on PharmaCeylon's behalf, which Google does not count as sharing):

| Data type | Collected | Required | Processed only briefly | Purposes |
| --- | --- | --- | --- | --- |
| Personal info › Email address | Yes | Required | No | App functionality, Account management |
| Personal info › User IDs | Yes | Required | No | App functionality, Account management |
| App activity › App interactions (approve, reject and send back, stock requests to another branch, next month's sales targets, signing a staff member out) | Yes | Required | No | App functionality |
| App activity › Other user-generated content (reject reasons, send back questions, notes on stock requests) | Yes | Optional | No | App functionality |
| App activity › In-app search history (Stock tab product searches, sales lookups by invoice number or customer phone, loyalty lookups by customer phone or name) | Yes | Optional | No | App functionality |
| App info and performance › Crash logs | Yes | Required | No | App functionality, Analytics |
| App info and performance › Diagnostics | Yes | Required | No | App functionality, Analytics |
| Device or other IDs (push token) | Yes | Optional | No | App functionality |

Camera (phone plan Phase 3, barcode scan in Stock): the camera picture is read on the phone and
never leaves it, so Google does not count it as collected; the barcode number that is searched
for is already covered by the "In-app search history" row. The app asks for `CAMERA` only and
blocks `RECORD_AUDIO`. When this version goes to the Play Console, check the app content's
permissions page against these answers: no data safety row changes are needed for the camera
unless Google's form asks otherwise. Changing the answers in the Play Console is the owner's step.

Home screen widget and shortcuts (phone plan Phase 4 item 4): the widget shows a count of
decisions waiting, the branch scope and when the app last read it, written by the app into the
phone's own storage; the shortcuts only open the app. Nothing new leaves the phone and no new
permission is asked for, so no data safety row changes.

Not collected: location, contacts, photos and videos, files, calendar, messages, audio, health
and fitness, financial info, web browsing, installed apps. Business records the app **shows**
(sales, stock, customers on refunds, customers' loyalty points) come from PharmaCeylon's servers and are not collected from the
phone. If crash reports are not turned on (no DSN), the two "App info and performance" rows don't
apply.

## 8. Update policy

- **Normal updates**: raise the version, run a production build, and publish it in the Play
  Console. Google Play updates installed apps on its own.
- **Forcing an update**: when a server change would break older phones, set `MOBILE_MIN_VERSION`
  on the API (for example `1.1.0`) once the new version is live in the store. Any phone below it
  shows "Update PharmaCeylon" with a Play Store button instead of the app; it reads this from the
  public `GET /api/v1/mobile/app-status` before sign-in. Unset, or set to anything that isn't a
  plain version, nobody is locked out. A phone that can't reach the server carries on with its
  offline copy.
- Keep `MOBILE_MIN_VERSION` at the oldest version that still works, never ahead of what Google
  Play is serving, or people will be told to update to a version they can't get yet.
