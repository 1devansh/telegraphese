import { ConnectWire } from "@/components/site/ConnectWire";
import { Hero } from "@/components/site/Hero";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteNav } from "@/components/site/SiteNav";
import { SmoothScroll } from "@/components/site/SmoothScroll";
import { SounderProvider } from "@/components/site/SounderContext";
import { CostStory, FinalCta, HonestNumbers, HowItWorks } from "@/components/site/StorySections";
import { WireSeam } from "@/components/site/WireSeam";
import { TelegraphOffice } from "@/components/TelegraphOffice";
import { SAMPLES } from "@/fixtures";
import { getConfig } from "@/lib/config";

// Reads env at request time, so adding or removing the API key needs no rebuild.
export const dynamic = "force-dynamic";

export default function Home() {
  const config = getConfig();
  // Only a boolean about the key reaches the browser, never the key itself (R9.5).
  return (
    <SmoothScroll>
      <SounderProvider>
        <SiteNav />
        <main id="main">
          <Hero />
          <WireSeam />
          <CostStory />
          <WireSeam />
          <TelegraphOffice live={config.hasApiKey} maxInputChars={config.maxInputChars} samples={SAMPLES} localModes={config.localModes} />
          <WireSeam />
          <HowItWorks />
          <WireSeam />
          <ConnectWire />
          <WireSeam />
          <HonestNumbers />
          <WireSeam />
          <FinalCta />
          <WireSeam to="soot" />
        </main>
        <SiteFooter />
      </SounderProvider>
    </SmoothScroll>
  );
}
