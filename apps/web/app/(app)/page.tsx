import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectList } from "@/components/project-list";

export const metadata: Metadata = { title: "Projects" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <ProjectList />
    </Suspense>
  );
}
