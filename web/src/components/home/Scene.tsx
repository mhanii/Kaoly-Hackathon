"use client";

import dynamic from "next/dynamic";
import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

const MeshGradient = dynamic(
  () => import("@paper-design/shaders-react").then((m) => m.MeshGradient),
  { ssr: false },
);

let capable: boolean | undefined;
export function useGraphics() {
  const [enabled, setEnabled] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (capable === undefined) {
      const gl = document.createElement("canvas").getContext("webgl2");
      capable = !!gl;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    const sync = () => setEnabled(!!capable && !document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  return enabled && !reduced;
}

const palette = [
  "#ea4104",
  "#ff8733",
  "#962207",
  "#ff5c09",
  "#ffbf70",
  "#ea4506",
];
export function Scene({
  paused,
  children,
}: {
  paused: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  const graphics = useGraphics();
  const running = graphics && visible && !paused;
  // Recycle a short trail on the same grid as the backdrop. No idle animation loop.
  useEffect(() => {
    const node = ref.current;
    if (!node || !running) return;
    const trail = node.querySelectorAll<HTMLElement>(".pixel-trail i");
    const size = parseFloat(getComputedStyle(node).getPropertyValue("--pitch"));
    let n = 0,
      previous = "";
    function paint(e: PointerEvent) {
      if (e.pointerType !== "mouse" || !node) return;
      const r = node.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / size) * size;
      const y = Math.floor((e.clientY - r.top) / size) * size;
      const point = x + ":" + y;
      if (point === previous) return;
      previous = point;
      const cell = trail[n++ % trail.length];
      cell.style.transform = "translate(" + x + "px," + y + "px)";
      cell.getAnimations().forEach((a) => a.cancel());
      cell.animate([{ opacity: 0.52 }, { opacity: 0 }], {
        duration: 740,
        easing: "ease-out",
      });
    }
    node.addEventListener("pointermove", paint);
    return () => node.removeEventListener("pointermove", paint);
  }, [running]);
  return (
    <div className="foyer-scene" ref={ref}>
      <div className="foyer-sun" aria-hidden="true">
        {graphics && (
          <MeshGradient
            width="100%"
            height="100%"
            colors={palette}
            speed={running ? 0.32 : 0}
            swirl={0.64}
            grainOverlay={0.15}
            grainMixer={0.16}
            distortion={0.65}
            minPixelRatio={1}
            maxPixelCount={1050000}
          />
        )}
      </div>
      <div className="pixel-trail" aria-hidden="true">
        {Array.from({ length: 16 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      {children}
    </div>
  );
}
