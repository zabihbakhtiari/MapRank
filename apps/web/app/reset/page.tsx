import type { Metadata } from "next";
import { Suspense } from "react";
import { Reset } from "@/components/auth";

export const metadata: Metadata = { title: "Choose a password" };

export default function Page() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}
