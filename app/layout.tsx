import type { Metadata, Viewport } from "next";
import { Libre_Baskerville, Special_Elite } from "next/font/google";
import "./globals.css";

const typewriter = Special_Elite({ weight: "400", subsets: ["latin"], variable: "--font-special-elite", display: "swap" });
const serif = Libre_Baskerville({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-baskerville", display: "swap" });

export const metadata: Metadata = {
  title: "Telegraphese Office: compress prompts, read them back",
  description:
    "Rewrite LLM prompts in telegraph style, read them back, audit every sentence and restore what was lost. Honest token and cost savings.",
};

export const viewport: Viewport = { themeColor: "#15100c", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${typewriter.variable} ${serif.variable}`}>
      <body>{children}</body>
    </html>
  );
}
