import type { Metadata } from "next";
import { Suspense } from "react";
import { Team } from "@/components/team";

export const metadata: Metadata = { title: "People" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <Team />
    </Suspense>
  );
}
