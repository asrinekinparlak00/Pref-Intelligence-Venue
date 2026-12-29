import type { Metadata } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = { title: "Pref Intelligence Venue", description: "US preferreds & CEF market intelligence on FinKit" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
