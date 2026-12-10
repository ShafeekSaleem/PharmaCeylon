import { PosMovedNotice } from "./components/pos-moved-notice";

/**
 * The web till is gone (W2 #64 Phase E, done under P7 #53): every branch sells from
 * PharmaCeylon POS. `/pos` and any bookmarked deep link land on where things are now.
 */
export default function PosPage() {
  return <PosMovedNotice />;
}
