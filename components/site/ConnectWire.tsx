"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";
import { registerGsap } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";
import { ENTER, MOTION_OK, useReveal } from "./useReveal";
import "./story.css";

registerGsap();

const DEFAULT_URL = "https://telegraphese.vercel.app/api/mcp";
const TRY_PROMPT = "Use the telegraphese samples tool, then verify my steering file.";

const TOOLS: ReadonlyArray<{ name: string; args?: string; kind: string; body: string }> = [
  {
    name: "samples",
    kind: "Free and instant",
    body: "Lists the bundled samples, or returns one's recorded run. No model call.",
  },
  {
    name: "compress",
    args: "{ text }",
    kind: "Live",
    body: "The final text and a receipt with real token counts.",
  },
  {
    name: "verify",
    args: "{ text }",
    kind: "Live",
    body: "Every segment's SAFE / RISKY / LOST verdict and reason, then text and receipt.",
  },
];

const mcpJson = (url: string) => JSON.stringify({ mcpServers: { telegraphese: { url } } }, null, 2);
const kiroCommand = (url: string) => `kiro-cli mcp add --name telegraphese --url ${url} --scope workspace`;

type CopyId = "url" | "kiro-cmd" | "kiro-json" | "any-json" | "prompt";

/** Copies text to the clipboard and announces it. Fails silently when the clipboard is unavailable. */
function useCopy() {
  const [copied, setCopied] = useState<CopyId | null>(null);
  const [announce, setAnnounce] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async (id: CopyId, text: string, what: string) => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setCopied(id);
    setAnnounce(`Copied ${what}`);
    timer.current = setTimeout(() => {
      setCopied(null);
      setAnnounce("");
    }, 1500);
  };

  return { copied, announce, copy };
}

function CopyButton({ label, done, onClick, tone }: { label: string; done: boolean; onClick: () => void; tone: "dark" | "paper" }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={`cw-copy cw-copy-${tone} font-mono`} data-done={done}>
      <span aria-hidden="true">{done ? "Copied" : "Copy"}</span>
    </button>
  );
}

function CodeSlip({ code, label, done, onCopy }: { code: string; label: string; done: boolean; onCopy: () => void }) {
  return (
    <div className="cw-code">
      <pre>
        <code>{code}</code>
      </pre>
      <CopyButton label={label} done={done} onClick={onCopy} tone="paper" />
    </div>
  );
}

export function ConnectWire() {
  const root = useRef<HTMLElement>(null);
  const [url, setUrl] = useState(DEFAULT_URL);
  const { copied, announce, copy } = useCopy();
  useReveal(root);

  useEffect(() => {
    setUrl(`${window.location.origin}/api/mcp`);
  }, []);

  useGSAP(
    () => {
      const section = root.current;
      if (!section) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const plate = section.querySelector(".cw-plate");
        if (plate) {
          gsap.from(plate, {
            x: -40,
            autoAlpha: 0,
            duration: 1.1,
            ease: ENTER.ease,
            scrollTrigger: { trigger: plate, start: ENTER.start, once: true },
          });
        }
        section.querySelectorAll<HTMLElement>(".cw-slip").forEach((slip, i) => {
          gsap.from(slip, {
            y: 28,
            rotate: i % 2 === 0 ? -1.2 : 1.2,
            autoAlpha: 0,
            duration: ENTER.duration,
            ease: ENTER.ease,
            scrollTrigger: { trigger: slip, start: ENTER.start, once: true },
          });
        });
      });
    },
    { scope: root },
  );

  // Live tools need the judges' access code; the snippets carry a placeholder to replace.
  const lineUrl = `${url}?code=YOUR-CODE`;
  const json = mcpJson(lineUrl);

  return (
    <section ref={root} id="wire" aria-labelledby="wire-title" className="relative px-4 py-28 sm:px-6 sm:py-36 lg:px-10">
      <div className="mx-auto max-w-[72rem]">
        <p className="eyebrow reveal-fade">Station 6 &middot; Private line</p>
        <SplitWords
          as="h2"
          id="wire-title"
          text="Wire it into your editor"
          italicWords={["editor"]}
          accentClassName="italic text-gas"
          className="reveal-heading mt-5 max-w-[16ch] font-display text-[clamp(2.5rem,6vw,5.5rem)] font-light leading-[0.95] tracking-[-0.02em] text-cream"
        />
        <p className="reveal-fade mt-8 max-w-[56ch] text-[1.0625rem] leading-relaxed text-cream sm:text-lg">
          The same office, by MCP: call it from Kiro or any MCP client.
        </p>

        <div className="cw-plate mt-14">
          <p className="cw-plate-label font-mono">Line terminal &middot; Streamable HTTP</p>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="cw-url font-mono">{url}</p>
            <CopyButton label="Copy endpoint URL" done={copied === "url"} onClick={() => copy("url", url, "endpoint URL")} tone="dark" />
          </div>
          <p className="mt-4 max-w-[64ch] text-sm leading-relaxed text-cream-dim">
            Live tools need the access code shared with the hackathon judges: add{" "}
            <code className="font-mono text-cream">?code=YOUR-CODE</code> to the URL. Connecting and the{" "}
            <code className="font-mono text-cream">samples</code> tool work without it.
          </p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          <article className="cw-slip paper" aria-labelledby="wire-kiro">
            <h3 id="wire-kiro" className="cw-slip-title font-mono">
              1 &middot; Kiro
            </h3>
            <p className="cw-slip-text">Run in your project:</p>
            <CodeSlip
              code={kiroCommand(lineUrl)}
              label="Copy Kiro command"
              done={copied === "kiro-cmd"}
              onCopy={() => copy("kiro-cmd", kiroCommand(lineUrl), "Kiro command")}
            />
            <p className="cw-slip-text">
              or add to <code className="cw-inline">.kiro/settings/mcp.json</code>:
            </p>
            <CodeSlip code={json} label="Copy MCP JSON for Kiro" done={copied === "kiro-json"} onCopy={() => copy("kiro-json", json, "MCP JSON")} />
          </article>

          <article className="cw-slip paper" aria-labelledby="wire-any">
            <h3 id="wire-any" className="cw-slip-title font-mono">
              2 &middot; Any MCP client
            </h3>
            <p className="cw-slip-text">
              Point any MCP client that speaks Streamable HTTP at the URL. The same JSON shape works in most clients:
            </p>
            <CodeSlip code={json} label="Copy MCP JSON" done={copied === "any-json"} onCopy={() => copy("any-json", json, "MCP JSON")} />
          </article>
        </div>

        <div className="mt-16 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
          <div className="reveal-fade">
            <h3 className="eyebrow">Tools on this line</h3>
            <ul className="mt-6">
              {TOOLS.map((t) => (
                <li key={t.name} className="cw-tool">
                  <p className="font-mono text-[0.95rem] text-cream">
                    <code className="text-gas">{t.name}</code>
                    {t.args && <code className="text-cream-dim"> {t.args}</code>}
                  </p>
                  <p className="mt-1 text-[1.0625rem] leading-relaxed text-cream-dim">
                    <span className="text-cream">{t.kind}:</span> {t.body}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-6 max-w-[60ch] text-sm leading-relaxed text-cream-dim">
              Live calls run three model calls (about 20–60 s), are limited to 5 per hour per address and 6,000 characters.
              Start with <code className="font-mono text-cream">samples</code>, it costs nothing.
            </p>
          </div>

          <aside className="cw-slip paper" aria-labelledby="wire-try">
            <h3 id="wire-try" className="cw-slip-title font-mono">
              Try this
            </h3>
            <CodeSlip code={TRY_PROMPT} label="Copy prompt" done={copied === "prompt"} onCopy={() => copy("prompt", TRY_PROMPT, "prompt")} />
          </aside>
        </div>

        <p className="sr-only" aria-live="polite" role="status">
          {announce}
        </p>
      </div>
    </section>
  );
}
