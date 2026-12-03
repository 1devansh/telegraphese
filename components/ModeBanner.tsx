import type { FixtureReason } from "@/lib/client/officeReducer";
import { formatDate } from "./format";

const REASONS: Record<FixtureReason, string> = {
  no_key: "this server has no API key",
  rate_limited: "the hourly limit for live runs was reached",
  live_error: "the live run failed",
};

type Props = { reason: FixtureReason; detail?: string; at: string; model: string };

/** R6.4: says plainly that a precomputed result is on screen, and why. */
export function ModeBanner({ reason, detail, at, model }: Props) {
  return (
    <div role="status" className="rounded-[2px] border border-gas/50 bg-gas/10 px-4 py-3 text-sm text-cream">
      <p>
        <strong className="font-type tracking-wide text-gas">Recorded run, not live.</strong> Showing a precomputed result
        because {REASONS[reason]}
        {detail ? ` (${detail})` : ""}. Recorded {formatDate(at)} with {model}.
      </p>
    </div>
  );
}
