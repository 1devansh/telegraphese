import { TelegraphOffice } from "@/components/TelegraphOffice";
import { SAMPLES } from "@/fixtures";
import { getConfig } from "@/lib/config";

// Reads env at request time, so adding or removing the API key needs no rebuild.
export const dynamic = "force-dynamic";

export default function Home() {
  const config = getConfig();
  // Only a boolean about the key reaches the browser, never the key itself (R9.5).
  return <TelegraphOffice live={config.hasApiKey} maxInputChars={config.maxInputChars} samples={SAMPLES} />;
}
