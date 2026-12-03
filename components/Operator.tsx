import type { progressOf } from "@/lib/client/officeReducer";

type Progress = ReturnType<typeof progressOf>;

const STATUS: Record<Progress, string> = {
  idle: "OPERATOR ON DUTY STOP AWAITING YOUR TELEGRAM STOP",
  split: "MESSAGE RECEIVED STOP WIRING TELEGRAPHESE STOP",
  compress: "TAPE PRINTED STOP READING BACK BLIND STOP",
  readBack: "READ-BACK DONE STOP AUDITING EACH SEGMENT STOP",
  audit: "AUDIT DONE STOP COUNTING TOKENS STOP",
  restore: "RESTORED STOP PRINTING RECEIPT STOP",
  done: "MESSAGE READ BACK AND RECEIPTED STOP",
  error: "LINE FAULT STOP SEE NOTICE BELOW STOP",
};

/** R10.6 + R1.7: the ghostly operator; the status line is the pipeline's progress. */
export function Operator({ progress }: { progress: Progress }) {
  const busy = !["idle", "done", "error"].includes(progress);
  const tone = progress === "error" ? "fault" : busy ? "live" : "rest";
  return (
    <div className={`flex items-end gap-4 ${busy ? "operator-busy" : ""}`}>
      <svg viewBox="0 0 120 96" className="h-20 w-24 shrink-0 sm:h-24 sm:w-28" aria-hidden="true">
        <defs>
          <radialGradient id="ghost" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#f4ecd2" stopOpacity="0.85" />
            <stop offset="70%" stopColor="#eadcbe" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#eadcbe" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="ghost-fade">
            <rect width="120" height="80" fill="url(#fade)" />
          </mask>
        </defs>
        {/* The operator: head with eyeshade, shoulders fading into the desk. */}
        <g mask="url(#ghost-fade)">
          <ellipse cx="56" cy="52" rx="44" ry="40" fill="#e0a453" opacity="0.06" />
        <path d="M30 80 C30 56 40 46 56 46 C72 46 82 56 82 80 Z" fill="url(#ghost)" />
          <circle cx="56" cy="30" r="13" fill="url(#ghost)" />
        </g>
        <path d="M41 25 Q56 15 71 25 L67 28 Q56 22 45 28 Z" fill="#e0a453" opacity="0.35" />
        <circle cx="51" cy="31" r="1.4" fill="#15100c" opacity="0.7" />
        <circle cx="61" cy="31" r="1.4" fill="#15100c" opacity="0.7" />
        {/* Desk and telegraph key. */}
        <rect x="0" y="80" width="120" height="16" fill="#3a2c20" />
        <rect x="0" y="80" width="120" height="1.5" fill="#e0a453" opacity="0.25" />
        <rect x="80" y="74" width="30" height="6" rx="1" fill="#6b5236" />
        <g className="operator-key">
          <rect x="84" y="68" width="22" height="3" rx="1" fill="#a07d4f" />
          <circle cx="104" cy="66.5" r="3" fill="#2b1f14" stroke="#a07d4f" strokeWidth="1" />
        </g>
        <path d="M78 74 Q72 70 68 64" stroke="url(#ghost)" strokeWidth="5" strokeLinecap="round" fill="none" />
      </svg>
      <p role="status" aria-live="polite" className="status-board" data-tone={tone}>
        <span aria-hidden="true" className="status-lamp" />
        <span>{STATUS[progress]}</span>
      </p>
    </div>
  );
}
