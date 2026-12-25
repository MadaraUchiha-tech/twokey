import type { Metadata } from "next";
import { Overpass, Overpass_Mono } from "next/font/google";
import "./globals.css";

const sans = Overpass({ subsets: ["latin", "latin-ext"], variable: "--sans" });
const mono = Overpass_Mono({ subsets: ["latin", "latin-ext"], variable: "--mono" });

export const metadata: Metadata = {
  title: { default: "Twokey: an approval gateway for AI agents", template: "%s | Twokey" },
  description:
    "Safe tool calls go through, forbidden ones stop, and risky ones wait until a person approves.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
