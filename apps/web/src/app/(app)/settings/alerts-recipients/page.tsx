import { redirect } from "next/navigation";

/** Recipients & channels folded into Counter alerts (UI1 Phase 5, #205); old links land there. */
export default function AlertsRecipientsRedirectPage() {
  redirect("/settings/counter-alerts");
}
