import { getConfig } from "@/lib/config";
import { AnthropicProvider } from "@/lib/llm";
import { RateLimiter } from "@/lib/rateLimit";
import { handleTelegraph } from "@/lib/telegraphHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Three sequential model calls can take 30–90 s.
export const maxDuration = 300;

const config = getConfig();
const limiter = new RateLimiter(config.rateLimitPerHour);
const freeLimiter = new RateLimiter(config.freeRateLimitPerHour);

export async function POST(req: Request): Promise<Response> {
  return handleTelegraph(req, { config, limiter, freeLimiter, makeProvider: (model) => new AnthropicProvider(model) });
}
