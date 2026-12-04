"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useRef } from "react";
import { registerGsap } from "./SmoothScroll";
import { ENTER, MOTION_OK } from "./useReveal";
import "./story.css";

registerGsap();

/**
 * The wire between two sections: a brass line strung across the seam with a station at its centre.
 * As the seam arrives, the line is drawn left to right and the station lights briefly when the
 * current reaches it. A soft blend under the line melts the neighbouring backgrounds together;
 * `to="soot"` blends down into the footer's soot.
 * Markup is the final state (line drawn, station unlit); reduced motion gets exactly that.
 */
export function WireSeam({ to = "night" }: { to?: "night" | "soot" }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: ENTER.start, once: true } });
        tl.fromTo(el.querySelector(".wire-seam-line"), { scaleX: 0 }, { scaleX: 1, duration: 1.1, ease: ENTER.ease }, 0)
          .from(el.querySelector(".wire-seam-station"), { scale: 0.4, autoAlpha: 0, duration: 0.6, ease: ENTER.ease }, 0.3)
          .fromTo(el.querySelector(".wire-seam-glow"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2, ease: "power2.out" }, 0.7)
          .to(el.querySelector(".wire-seam-glow"), { autoAlpha: 0, duration: 1, ease: "power2.inOut" }, 1.1);
      });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="wire-seam" data-to={to} aria-hidden="true">
      <span className="wire-seam-blend" />
      <span className="wire-seam-track">
        <span className="wire-seam-line" />
        <span className="wire-seam-station">
          <span className="wire-seam-glow" />
        </span>
      </span>
    </div>
  );
}
