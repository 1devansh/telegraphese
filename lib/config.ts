// Server-side configuration. Never import this from client components.

export const DEFAULT_MODEL = "claude-opus-5-5";
export const DEFAULT_MAX_INPUT_CHARS = 12_000;
export const DEFAULT_RATE_LIMIT_PER_HOUR = 10;

export type Config = {
  model: string;
  maxInputChars: number;
  rateLimitPerHour: number;
  hasApiKey: boolean;
};

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function getConfig(env: Record<string, string | undefined> = process.env): Config {
  const key = env.ANTHROPIC_API_KEY?.trim();
  return {
    model: env.TELEGRAPHESE_MODEL?.trim() || DEFAULT_MODEL,
    maxInputChars: positiveInt(env.TELEGRAPHESE_MAX_INPUT_CHARS, DEFAULT_MAX_INPUT_CHARS),
    rateLimitPerHour: positiveInt(env.TELEGRAPHESE_RATE_LIMIT_PER_HOUR, DEFAULT_RATE_LIMIT_PER_HOUR),
    hasApiKey: Boolean(key) && key !== "your-key-here",
  };
}
