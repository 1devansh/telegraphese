"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { SounderToggle } from "../SounderToggle";
import { prefersReducedMotion } from "../useReducedMotion";
import { scrollToId } from "./SmoothScroll";
import { useSounderContext } from "./SounderContext";
import "./story.css";

const LINKS = [
  { id: "office", label: "The office" },
  { id: "how", label: "How it works" },
  { id: "honest", label: "Honest numbers" },
] as const;

/** Mobile menu rows, in page order. */
const MENU_LINKS = [
  { id: "office", label: "The office" },
  { id: "how", label: "How it works" },
  { id: "wire", label: "MCP server" },
  { id: "honest", label: "Honest numbers" },
] as const;

/** Every section the header tracks; only the linked ones show as active. */
const TRACKED = ["top", "story", "office", "how", "wire", "honest", "open"] as const;
const LINKED = new Set<string>(["office", "how", "wire", "honest"]);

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
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const spark = useRef<HTMLSpanElement>(null);

  // One rAF-throttled passive listener: progress wire (written straight to the DOM), the solid
  // bar, and hide-on-scroll-down after the hero. State only changes when a value flips.
  useEffect(() => {
    let frame = 0;
    let lastY = window.scrollY;
    let heroBottom = window.innerHeight;
    let trackWidth = 0;

    const measure = () => {
      heroBottom = document.getElementById("top")?.offsetHeight ?? window.innerHeight;
      trackWidth = track.current?.clientWidth ?? window.innerWidth;
    };

    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;

      if (fill.current) fill.current.style.transform = `scaleX(${p})`;
      if (spark.current) {
        spark.current.style.transform = `translate3d(${(p * trackWidth).toFixed(1)}px,0,0)`;
        spark.current.style.opacity = p > 0.002 && p < 0.998 ? "1" : "0";
      }

      setSolid(y > 40);
      const dy = y - lastY;
      if (y <= heroBottom || prefersReducedMotion()) {
        setHidden(false);
        lastY = y;
      } else if (Math.abs(dy) > 6) {
        setHidden(dy > 0);
        lastY = y;
      }
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onResize = () => {
      measure();
      onScroll();
    };

    measure();
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Active section: whichever tracked section crosses the band just above the viewport's middle.
  useEffect(() => {
    const els = TRACKED.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Menu: Escape closes and returns focus to the Menu button; opening moves focus to the first row.
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (id: string, focus = false) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setOpen(false);
    scrollToId(id, { focus });
  };

  const activeLink = active && LINKED.has(active) ? active : null;
  const current = (id: string) => (activeLink === id ? ("true" as const) : undefined);
  const bar = solid || open ? "border-walnut-edge bg-soot/80 backdrop-blur-[12px]" : "border-transparent bg-transparent";

  return (
    <header className={`nav-shell fixed inset-x-0 top-0 z-50 border-b ${bar}`} data-hidden={hidden && !open}>
      <a
        href="#office"
        onClick={go("office", true)}
        className="sr-only rounded-[2px] bg-cream px-4 py-2 font-mono text-sm text-ink focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10"
      >
        Skip to the office
      </a>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-[88rem] items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6 lg:px-10">
        <a href="#top" onClick={go("top")} className="flex min-w-0 items-center gap-2 text-cream sm:gap-3">
          <svg aria-hidden="true" viewBox="26 40 206 172" className="h-6 w-auto shrink-0 sm:h-7" focusable="false">
            <rect x="26" y="40" width="176" height="44" rx="22" fill="currentColor" />
            <rect x="92" y="60" width="44" height="150" fill="currentColor" />
            <circle cx="206" cy="184" r="26" fill="var(--color-spectral)" />
          </svg>
          <span className="font-display text-xl italic leading-none sm:text-2xl tracking-tight">Telegraphese</span>
          <WireGlyph />
        </a>

        <ul className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <li key={l.id}>
              <a
                href={`#${l.id}`}
                onClick={go(l.id)}
                aria-current={current(l.id)}
                className="link-wire nav-link font-mono text-xs uppercase tracking-[0.18em] text-cream-dim"
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <SounderToggle compact on={sounder.on} onToggle={sounder.toggle} />
          <a
            href="#wire"
            onClick={go("wire")}
            aria-label="MCP server"
            aria-current={current("wire")}
            className="nav-chip hidden items-center gap-2 font-mono md:inline-flex"
          >
            <span className="nav-chip-dot" aria-hidden="true" />
            <span aria-hidden="true">MCP</span>
          </a>
          <a href={GITHUB} className="hidden font-mono text-xs uppercase tracking-[0.18em] text-cream-dim transition-colors hover:text-cream sm:inline">
            GitHub
          </a>
          <button
            ref={menuButton}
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

      <div ref={menu} id="site-menu" className="nav-menu" data-open={open} inert={!open}>
        <div className="nav-menu-inner">
          <ul className="mx-auto flex max-w-[88rem] flex-col border-t border-walnut-edge px-4 py-3 sm:px-6">
            {MENU_LINKS.map((l, i) => (
              <li key={l.id} style={{ "--i": i } as CSSProperties}>
                <a
                  href={`#${l.id}`}
                  onClick={go(l.id)}
                  aria-current={current(l.id)}
                  className="nav-menu-link flex items-center gap-3 py-3 font-mono text-sm uppercase tracking-[0.18em] text-cream"
                >
                  {l.label}
                  {l.id === "wire" && <span className="nav-chip-dot" aria-hidden="true" />}
                </a>
              </li>
            ))}
            <li className="sm:hidden" style={{ "--i": MENU_LINKS.length } as CSSProperties}>
              <a href={GITHUB} className="block py-3 font-mono text-sm uppercase tracking-[0.18em] text-cream-dim">
                GitHub
              </a>
            </li>
          </ul>
        </div>
      </div>

      {/* Scroll progress: the message travelling down the wire. */}
      <span ref={track} className="nav-progress" aria-hidden="true">
        <span ref={fill} className="nav-progress-fill" />
        <span ref={spark} className="nav-progress-spark" />
      </span>
    </header>
  );
}
