import type { Metadata } from "next";
import { Suspense } from "react";
import { Monitor } from "@/components/monitor";

export const metadata: Metadata = { title: "SEO Monitoring" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <Monitor />
    </Suspense>
  );
}
