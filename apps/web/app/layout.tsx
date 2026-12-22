import type { Metadata } from "next";
import { Google_Sans, Google_Sans_Code } from "next/font/google";
import "./globals.css";

const body = Google_Sans({ variable: "--font-body", subsets: ["latin", "latin-ext"], axes: ["opsz", "GRAD"] });
const code = Google_Sans_Code({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "MapRank", template: "%s · MapRank" },
  description: "Topical maps, internal linking and consolidation plans for any website.",
  // a private working tool: keep it out of search engines
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${code.variable}`}>
      <body>{children}</body>
    </html>
  );
}
