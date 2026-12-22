import type { Metadata } from "next";
import { Suspense } from "react";
import { NewProject } from "@/components/new-project";

export const metadata: Metadata = { title: "New project" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <NewProject />
    </Suspense>
  );
}
