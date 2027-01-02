import { Suspense } from "react";
import { QuickEditPage } from "./quick-edit-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <QuickEditPage />
    </Suspense>
  );
}
