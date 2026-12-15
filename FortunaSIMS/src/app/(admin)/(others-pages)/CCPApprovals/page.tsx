import { Suspense } from "react";
import ApprovalsClient from "./ApprovalsClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <ApprovalsClient />
    </Suspense>
  );
}
