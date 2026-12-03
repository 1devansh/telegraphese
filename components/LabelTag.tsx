import type { Label } from "@/lib/types";

/** Text label for an audit verdict, so colour is never the only signal (R9.1). Inked like a tiny rubber stamp. */
export function LabelTag({ label, className = "" }: { label: Label; className?: string }) {
  return <span className={`label-stamp label-stamp-${label} ${className}`}>{label}</span>;
}
