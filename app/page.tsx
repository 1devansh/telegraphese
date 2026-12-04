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
  // Only booleans about the key and the compressor URL reach the browser, never the values (R9.5).
  // The browser model id is public (a Hub repo), so it is passed as is.
  const browserModel =
    config.localModes && config.browserModel ? { id: config.browserModel, rate: config.compressorRate, pricedAs: config.model } : null;
  return (
    <SmoothScroll>
      <SounderProvider>
        <SiteNav />
        <main id="main">
          <Hero />
          <WireSeam />
          <CostStory />
          <WireSeam />
          <TelegraphOffice live={config.hasApiKey} maxInputChars={config.maxInputChars} samples={SAMPLES} localModes={config.localModes} modelCompressor={Boolean(config.compressorUrl)} browserModel={browserModel} />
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
