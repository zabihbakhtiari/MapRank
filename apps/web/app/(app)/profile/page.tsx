import type { Metadata } from "next";
import { Suspense } from "react";
import { Profile } from "@/components/profile";

export const metadata: Metadata = { title: "Your profile" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <Profile />
    </Suspense>
  );
}
