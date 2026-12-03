import type { Metadata, Viewport } from "next";
import { Fraunces, IBM_Plex_Mono, Special_Elite } from "next/font/google";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["SOFT", "WONK", "opsz"],
  variable: "--font-fraunces",
  display: "swap",
});
const typewriter = Special_Elite({ weight: "400", subsets: ["latin"], variable: "--font-special-elite", display: "swap" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Telegraphese Office: compress prompts, read them back",
  description:
    "Rewrite LLM prompts in telegraph style, read them back, audit every sentence and restore what was lost. Honest token and cost savings.",
};

export const viewport: Viewport = { themeColor: "#0b0907", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${typewriter.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
