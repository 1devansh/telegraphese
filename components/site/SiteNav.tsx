"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { SounderToggle } from "../SounderToggle";
import { scrollToId } from "./SmoothScroll";
import { useSounderContext } from "./SounderContext";

const LINKS = [
  { id: "office", label: "The office" },
  { id: "how", label: "How it works" },
  { id: "honest", label: "Honest numbers" },
] as const;

const GITHUB = "https://github.com/1devansh/telegraphese";

/** Small dot-dash glyph beside the wordmark ("T" is a dash; the dot is the live current). */
function WireGlyph() {
  return (
    <span aria-hidden="true" className="flex items-center gap-1">
      <span className="h-1.5 w-1.5 rounded-full bg-spectral shadow-[0_0_8px_var(--color-spectral)]" />
      <span className="h-1.5 w-4 rounded-full bg-brass" />
    </span>
  );
}

export function SiteNav() {
  const sounder = useSounderContext();
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const update = () => setSolid(window.scrollY > 40);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (id: string, focus = false) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setOpen(false);
    scrollToId(id, { focus });
  };

  const bar = solid || open ? "border-walnut-edge bg-soot/80 backdrop-blur-[12px]" : "border-transparent bg-transparent";

  return (
    <header className={`fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color] duration-300 ${bar}`}>
      <a
        href="#office"
        onClick={go("office", true)}
        className="sr-only rounded-[2px] bg-cream px-4 py-2 font-mono text-sm text-ink focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10"
      >
        Skip to the office
      </a>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-[88rem] items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6 lg:px-10">
        <a href="#top" onClick={go("top")} className="flex min-w-0 items-center gap-2 text-cream sm:gap-3">
          <span className="font-display text-xl italic leading-none sm:text-2xl tracking-tight">Telegraphese</span>
          <WireGlyph />
        </a>

        <ul className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <li key={l.id}>
              <a href={`#${l.id}`} onClick={go(l.id)} className="link-wire font-mono text-xs uppercase tracking-[0.18em] text-cream-dim">
                {l.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <SounderToggle compact on={sounder.on} onToggle={sounder.toggle} />
          <a href={GITHUB} className="hidden font-mono text-xs uppercase tracking-[0.18em] text-cream-dim transition-colors hover:text-cream sm:inline">
            GitHub
          </a>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-[2px] border border-walnut-edge px-2.5 font-mono sm:px-3 text-xs uppercase tracking-[0.18em] text-cream md:hidden"
          >
            Menu
            <svg viewBox="0 0 12 12" className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2 4.5 6 8l4-3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </nav>

      <div id="site-menu" hidden={!open} className="border-t border-walnut-edge md:hidden">
        <ul className="mx-auto flex max-w-[88rem] flex-col px-4 py-3 sm:px-6">
          {LINKS.map((l) => (
            <li key={l.id}>
              <a href={`#${l.id}`} onClick={go(l.id)} className="block py-3 font-mono text-sm uppercase tracking-[0.18em] text-cream">
                {l.label}
              </a>
            </li>
          ))}
          <li className="sm:hidden">
            <a href={GITHUB} className="block py-3 font-mono text-sm uppercase tracking-[0.18em] text-cream-dim">
              GitHub
            </a>
          </li>
        </ul>
      </div>
    </header>
  );
}
