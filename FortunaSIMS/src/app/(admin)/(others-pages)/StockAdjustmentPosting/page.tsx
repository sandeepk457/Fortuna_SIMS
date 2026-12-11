import { Suspense } from "react";
import PostingClient from "./PostingClient";

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <PostingClient />
    </Suspense>
  );
}
