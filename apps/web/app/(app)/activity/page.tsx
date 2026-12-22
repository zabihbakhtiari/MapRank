import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityLog } from "@/components/activity";

export const metadata: Metadata = { title: "Activity" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <ActivityLog />
    </Suspense>
  );
}
