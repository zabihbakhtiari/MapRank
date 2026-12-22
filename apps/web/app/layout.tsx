import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const head = Schibsted_Grotesk({ variable: "--font-head", subsets: ["latin"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "MapRank", template: "%s · MapRank" },
  description: "Topical maps, internal linking and consolidation plans for any website.",
  // a private working tool: keep it out of search engines
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${head.variable} ${code.variable}`}>
      <body>{children}</body>
    </html>
  );
}
