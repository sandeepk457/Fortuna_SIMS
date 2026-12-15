import { Suspense } from "react";
import ReconciliationClient from "./ReconciliationClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <ReconciliationClient />
    </Suspense>
  );
}
