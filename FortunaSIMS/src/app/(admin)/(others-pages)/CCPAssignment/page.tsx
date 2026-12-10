import { Suspense } from "react";
import CCPAssignmentClient from "./CCPAssignmentClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <CCPAssignmentClient />
    </Suspense>
  );
}