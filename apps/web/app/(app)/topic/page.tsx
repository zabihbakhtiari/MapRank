import type { Metadata } from "next";
import { Suspense } from "react";
import { TopicPage } from "@/components/topic-page";

export const metadata: Metadata = { title: "Topic" };

// The shell holds this page back until the session is confirmed, so it cannot render instantly.
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <TopicPage />
    </Suspense>
  );
}
