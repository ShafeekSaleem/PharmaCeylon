import type { Metadata } from "next";
import css from "./privacy.module.css";

export const metadata: Metadata = {
  title: "PharmaCeylon phone app privacy policy",
};

/** Last changed. Update it with every change below, and say what changed in the pull request. */
const UPDATED = "20 December 2026";

/**
 * M2 #398 Phase 4: the privacy policy of the PharmaCeylon phone app (Android, owners and managers),
 * linked from its Play Store listing. Public: Google and anyone thinking of installing the app
 * must be able to read it without an account. It describes what the app does today; when the
 * app starts sending something new, this page changes in the same pull request.
 *
 * The contact address comes from NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL, set on the web deployment.
 */
export default function PhoneAppPrivacyPage() {
  const contact = process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL?.trim();
  return (
    <main className={css.page}>
      <article className={css.article}>
        <h1 className={css.title}>PharmaCeylon phone app privacy policy</h1>
        <p className={css.updated}>Last updated {UPDATED}</p>

        <p>
          The PharmaCeylon phone app lets pharmacy owners and managers who
          already have a PharmaCeylon account see how their branches are doing,
          follow daily work and alerts, look up stock, ask another branch to
          send stock, and approve or reject requests such as refunds and
          purchase orders. This page explains what the app collects, why, and
          who can see it. It covers the phone app only.
        </p>

        <h2 className={css.heading}>Who is responsible for the data</h2>
        <p>
          Each pharmacy decides who gets a PharmaCeylon account and is
          responsible for its own business records, such as sales, stock,
          customers and staff. PharmaCeylon stores and processes those records
          on the pharmacy&apos;s behalf so its staff can use them. The phone app
          shows a pharmacy&apos;s records only to the people that pharmacy has
          given access to.
        </p>

        <h2 className={css.heading}>What the app collects and why</h2>
        <ul className={css.list}>
          <li>
            <strong>Your sign-in details.</strong> Your email address and
            password are sent to PharmaCeylon to sign you in. The password is
            never stored on the phone. A sign-in token is kept in the
            phone&apos;s secure storage so you stay signed in, and it is removed
            when you sign out.
          </li>
          <li>
            <strong>Your decisions.</strong> When you approve or reject a
            request, PharmaCeylon records who decided, when, and any reason you
            typed, in the pharmacy&apos;s records, just as it does on the web.
            When you send a purchase order back with a question, the question
            is kept on the order with your name, so whoever raised it can read
            and answer it. It is never shown in a push alert.
          </li>
          <li>
            <strong>Sales targets.</strong> When you set a branch&apos;s sales
            target for next month, the amount is kept in the pharmacy&apos;s
            records with your name, just as it is when set on the web.
          </li>
          <li>
            <strong>Stock searches.</strong> When you look up stock, the words
            you type are sent to PharmaCeylon to find matching products, just
            as they are on the web. They are used for nothing else.
          </li>
          <li>
            <strong>Barcode scans.</strong> If you choose to scan a pack in
            Stock, the app asks to use your phone&apos;s camera. The camera
            picture is read on your phone only to find the barcode&apos;s
            number, and is never saved or sent. The number is then searched for
            in the same way as typed words. The app never uses the microphone.
          </li>
          <li>
            <strong>Stock requests.</strong> When you ask another branch to send
            stock, the product, the number of units, the branch you asked and any
            note you typed are sent to PharmaCeylon and kept in the
            pharmacy&apos;s records with your name, just as they are on the web.
          </li>
          <li>
            <strong>Sales lookups.</strong> When you look up a sale, the
            invoice number or customer phone number you type is sent to
            PharmaCeylon to find matching sales, just as it is on the
            web&apos;s Sales page. It is used for nothing else.
          </li>
          <li>
            <strong>Loyalty lookups.</strong> When you look up a customer&apos;s
            points, the phone number or name you type is sent to PharmaCeylon
            to find matching customers, just as it is at the counter. The app
            then shows that customer&apos;s membership and recent points; it
            hides all but the last digits of other customers&apos; phone
            numbers in the list. None of it goes into the copy the app keeps
            for use without a connection, and the search is used for nothing
            else.
          </li>
          <li>
            <strong>Signing staff out.</strong> When you sign a staff member
            out of every device, PharmaCeylon records who did it and when in
            the pharmacy&apos;s records, just as it does on the web.
          </li>
          <li>
            <strong>A push alert address.</strong> If you allow notifications,
            the app registers a push token for your phone with PharmaCeylon so
            it can send you alerts. The token is linked to your account, is used
            for nothing else, and is removed when you sign out. Turning push
            alerts off in the app stops the alerts. Alerts on the lock screen
            never show amounts or customer details.
          </li>
          <li>
            <strong>Crash reports.</strong> If the app crashes or hits an error,
            it sends a report to Sentry, the service we use to find and fix
            bugs. A report holds the error, the screen it happened on, the app
            version, and the phone&apos;s model and Android version. Before it
            leaves the phone, the app removes who was signed in, the contents of
            requests, and any amounts, phone numbers, email addresses and record
            numbers in the error. Sentry deletes crash reports automatically
            after at most 90 days.
          </li>
        </ul>

        <h2 className={css.heading}>What stays on your phone</h2>
        <p>
          The app keeps a read-only copy of the screens you last opened so you
          can see them without a connection, including the first pages of the
          Stock list, which it searches on the phone when there is no
          connection. The copy is encrypted and is deleted when you sign out.
          Your fingerprint, face or PIN is checked by your phone itself; the app
          only learns whether the check passed and never receives your
          fingerprint or face data.
        </p>
        <p>
          If you add the PharmaCeylon widget to your home screen, it shows only
          how many decisions are waiting for you, with the branch and the time
          the app last checked. It never shows amounts, names or customer
          details, but anyone who can see your home screen can see that number.
          The widget reads nothing by itself; the app updates it while you use
          it, and it asks you to sign in again once you sign out. The
          shortcuts you see when you press and hold the app icon only open the
          app, which asks for your fingerprint, face or PIN as usual.
        </p>

        <h2 className={css.heading}>What the app does not do</h2>
        <ul className={css.list}>
          <li>
            It shows no advertising and has no advertising or tracking code.
          </li>
          <li>
            It does not read your location, contacts, photos or files. It uses
            the camera only while you scan a barcode, and never records audio,
            photos or video.
          </li>
          <li>
            We do not sell any data, or share it with anyone for their own use.
          </li>
        </ul>

        <h2 className={css.heading}>Who else handles data</h2>
        <p>
          PharmaCeylon uses service providers that work only on our
          instructions: the hosting service that runs PharmaCeylon&apos;s
          servers and database, Expo and Google Firebase to deliver push alerts,
          and Sentry for crash reports. All data between the app and these
          services travels encrypted over HTTPS.
        </p>

        <h2 className={css.heading}>How long data is kept</h2>
        <p>
          A pharmacy&apos;s records, including decisions made on the phone, are
          kept for as long as the pharmacy uses PharmaCeylon, or longer where
          the law requires it. Push tokens are deleted when you sign out. Crash
          reports are deleted after at most 90 days.
        </p>

        <h2 className={css.heading}>Your choices and requests</h2>
        <p>
          You can turn push alerts off in the app&apos;s Alerts tab or in your
          phone&apos;s settings, and signing out removes everything the app
          keeps on the phone. Your account is created and closed by your
          pharmacy, so ask your pharmacy&apos;s owner to close it.
          {contact ? (
            <>
              {" "}
              To ask what we hold about you, or to have it corrected or deleted,
              write to <a href={`mailto:${contact}`}>{contact}</a>.
            </>
          ) : (
            <>
              {" "}
              To ask what we hold about you, or to have it corrected or deleted,
              write to the contact email on PharmaCeylon&apos;s Play Store page.
            </>
          )}
        </p>

        <h2 className={css.heading}>Changes to this policy</h2>
        <p>
          When the app starts collecting something new, this page changes first
          and the date at the top shows when.
        </p>
      </article>
    </main>
  );
}
