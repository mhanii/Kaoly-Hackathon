"use client";

import { useEffect, useRef } from "react";
import Horse, { type HorseState } from "@/components/brand/Horse";

// Four bundles of projected filaments, one for each editable rule.
// The centre stays clear so the keeper's response is always legible.
export default function BrainCore({ state }: { state: HorseState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const tau = 2 * Math.PI;
    let frame = 0,
      last = 0,
      phase = 0,
      visible = false;

    function draw(c: CanvasRenderingContext2D, time: number) {
      c.clearRect(-300, -300, 600, 600);
      c.globalCompositeOperation = "lighter";
      const blocked = state === "blocked";
      const pulse = state === "listening" ? 10 : 4;
      for (let i = 0; i < 88; i++) {
        const band = i % 4;
        const lane = Math.floor(i / 4) / 22;
        const twist = time + lane * 1.3 + (band * tau) / 4;
        c.beginPath();
        for (let j = 0; j <= 160; j++) {
          const a = (j * tau) / 160;
          const fold = Math.sin(3 * a + twist);
          const radius =
            168 +
            39 * fold +
            14 * Math.sin(5 * a - twist + lane * 3) +
            pulse * Math.sin(9 * a + time * 3);
          const x = Math.cos(a) * radius;
          const y = Math.sin(a) * radius * (0.88 + 0.12 * Math.cos(twist));
          c.lineTo(x + y * 0.21 * Math.sin(twist), y);
        }
        c.closePath();
        c.strokeStyle = blocked
          ? "#ff311e68"
          : band === 0
            ? "#ffa84c68"
            : "#ff510d60";
        c.lineWidth = i % 11 === 0 ? 2 : 0.95;
        c.stroke();
      }
      for (let i = 0; i < 900; i++) {
        const a = i * 2.4 + time * (0.3 + (i % 5) * 0.05);
        const r = 100 + ((i * 119) % 181) + 10 * Math.cos(a * 4 + time);
        const size = i % 13 ? 1.6 : 4;
        c.fillStyle = i % 3 ? "#ff7127b0" : "#ffc47c";
        c.fillRect(Math.cos(a) * r, Math.sin(a) * r * 0.88, size, size);
      }
    }
    function tick(now: number) {
      if (now - last > 40) {
        phase +=
          Math.min(now - last, 70) * (state === "thinking" ? 0.002 : 0.00027);
        draw(ctx!, phase);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden) return;
      const size = Math.round(
        canvas.clientWidth * Math.min(devicePixelRatio, 1.5),
      );
      canvas.width = canvas.height = size;
      ctx!.setTransform(size / 600, 0, 0, size / 600, size / 2, size / 2);
      draw(ctx!, phase);
      if (!reduced.matches) frame = requestAnimationFrame(tick);
    }
    const inView = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    const resize = new ResizeObserver(update);
    resize.observe(canvas);
    inView.observe(canvas);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      inView.disconnect();
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [state]);
  return (
    <div className="b-core" aria-hidden>
      <canvas ref={ref} />
      <Horse state={state} size="27%" />
    </div>
  );
}
