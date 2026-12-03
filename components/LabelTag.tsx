import type { Label } from "@/lib/types";

const STYLES: Record<Label, string> = {
  SAFE: "text-safe border-safe",
  RISKY: "text-risky border-risky",
  LOST: "text-lost border-lost",
};

/** Text label for an audit verdict, so colour is never the only signal (R9.1). */
export function LabelTag({ label, className = "" }: { label: Label; className?: string }) {
  return (
    <span
      className={`inline-block rounded-[2px] border px-1 align-[0.12em] font-type text-[0.65rem] leading-[1.35] tracking-wider ${STYLES[label]} ${className}`}
    >
      {label}
    </span>
  );
}
