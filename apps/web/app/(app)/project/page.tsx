import type { Metadata } from "next";
import { Suspense } from "react";
import { Workspace } from "@/components/workspace";

export const metadata: Metadata = { title: "Project" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <Workspace />
    </Suspense>
  );
}
