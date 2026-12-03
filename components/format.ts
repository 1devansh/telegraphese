const int = new Intl.NumberFormat("en-US");

export const formatInt = (n: number) => int.format(n);

/** Small dollar amounts keep 3 significant digits; larger ones round to cents. */
export function formatUsd(n: number): string {
  if (n === 0) return "$0.00";
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
