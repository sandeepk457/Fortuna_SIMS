import { Suspense } from "react";
import CountExecutionClient from "./CountExecutionClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <CountExecutionClient />
    </Suspense>
  );
}
