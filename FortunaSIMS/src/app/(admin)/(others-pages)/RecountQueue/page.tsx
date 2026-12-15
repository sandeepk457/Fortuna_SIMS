import { Suspense } from "react";
import RecountQueueClient from "./RecountQueueClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <RecountQueueClient />
    </Suspense>
  );
}
