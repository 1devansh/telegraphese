import { toMorse } from "@/lib/client/morse";

const STOP = toMorse("STOP");

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-soot">
      <div className="mx-auto max-w-[88rem] px-4 pb-8 pt-14 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-start justify-between gap-x-12 gap-y-6">
          <p className="max-w-[68ch] text-[0.95rem] leading-relaxed text-cream-dim">
            Built for Kiroween 2026. Telegraphese Office is an invented name, not a real telegraph company. Savings are
            counted on your own text with Claude&rsquo;s token counter; fidelity labels are LLM-judged.
          </p>
          <a
            href="https://github.com/1devansh/telegraphese"
            className="link-wire link-wire-static font-mono text-xs uppercase tracking-[0.18em] text-gas"
          >
            Source on GitHub
          </a>
        </div>
        <p className="mt-10 flex items-center gap-4 font-mono text-xs tracking-[0.3em] text-brass">
          <span aria-hidden="true" className="text-base tracking-[0.25em]">
            {STOP}
          </span>
          <span>STOP</span>
        </p>
        <p className="mt-3 font-mono text-[0.7rem] uppercase tracking-[0.18em] text-brass opacity-60">
          Open past midnight &middot; 31 Oct
        </p>
      </div>
      <p
        aria-hidden="true"
        className="pointer-events-none select-none whitespace-nowrap px-4 pb-2 text-center font-display text-[clamp(4rem,17vw,16rem)] font-light italic leading-[0.8] tracking-[-0.04em] text-cream/[0.06]"
      >
        Telegraphese
      </p>
    </footer>
  );
}
