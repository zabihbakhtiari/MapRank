import type { Metadata } from "next";
import { Suspense } from "react";
import { Forgot } from "@/components/auth";

export const metadata: Metadata = { title: "Reset password" };

export default function Page() {
  return (
    <Suspense>
      <Forgot />
    </Suspense>
  );
}
