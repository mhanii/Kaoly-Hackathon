"use client";

import dynamic from "next/dynamic";
import { useInView } from "motion/react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

const MeshGradient = dynamic(
  () => import("@paper-design/shaders-react").then((m) => m.MeshGradient),
  { ssr: false },
);

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
// The replay button and GPU layers must agree, even if the OS changes mid-page.
export function useStillMode() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(motionQuery).matches,
    () => false,
  );
}

let capable: boolean | undefined;
export function useGraphics() {
  const [enabled, setEnabled] = useState(false);
  const reduced = useStillMode();
  useEffect(() => {
    if (window.matchMedia(motionQuery).matches) return;
    if (capable === undefined) {
      const gl = document.createElement("canvas").getContext("webgl2");
      capable = !!gl;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    const frame = requestAnimationFrame(() => setEnabled(!!capable));
    return () => cancelAnimationFrame(frame);
  }, [reduced]);
  return enabled && !reduced;
}

// Sparse embers: the same integer lattice as the cursor and the horse.
const sparks = [
  [6, 18],
  [20, 14],
  [35, 20],
  [46, 15],
  [57, 26],
  [64, 18],
  [72, 11],
  [96, 16],
  [94, 32],
  [50, 45],
  [3, 72],
  [42, 72],
  [24, 92],
  [34, 83],
  [56, 78],
  [93, 70],
  [64, 89],
  [76, 84],
  [88, 90],
  [98, 60],
];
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
    const pitch = () =>
      parseFloat(getComputedStyle(node).getPropertyValue("--pitch"));
    let size = pitch();
    const ro = new ResizeObserver(() => {
      size = pitch();
    });
    ro.observe(node);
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
    return () => {
      node.removeEventListener("pointermove", paint);
      ro.disconnect();
    };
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
            maxPixelCount={600000}
          />
        )}
      </div>
      <div className="foyer-embers" aria-hidden="true">
        {sparks.map(([x, y], i) => (
          <i
            key={i}
            style={{
              left: "round(down, " + x + "%, var(--pitch))",
              top: "round(down, " + y + "%, var(--pitch))",
              animationDelay: -(i * 0.83) + "s",
              animationPlayState: running ? "running" : "paused",
            }}
          />
        ))}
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
