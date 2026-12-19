"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import "../../../public/brand/horse.js";

export type HorseState = "idle" | "listening" | "thinking" | "found" | "blocked" | "approved";
type Scene = HorseState | "stampede";
type Playback = {
  setState(state: Scene): void;
  play(): void;
  pause(): void;
  destroy(): void;
};
declare global {
  interface Window {
    Horse: {
      draw(canvas: HTMLCanvasElement, state: Scene, elapsedMs: number): void;
      mount(canvas: HTMLCanvasElement, options?: { state?: Scene; paused?: boolean }): Playback;
    };
  }
}

type HorseProps = {
  state?: Scene;
  size?: CSSProperties["width"];
  paused?: boolean;
  /** Render a still instead of attaching playback. */
  elapsedMs?: number;
  className?: string;
  label?: string;
  style?: CSSProperties;
};

export function Horse({
  state = "idle",
  size = 48,
  paused = false,
  elapsedMs,
  className,
  label,
  style,
}: HorseProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playback = useRef<Playback | null>(null);
  useEffect(() => {
    const node = canvas.current!;
    if (elapsedMs !== undefined) {
      const draw = () => window.Horse.draw(node, state, elapsedMs);
      const observer = new ResizeObserver(draw);
      observer.observe(node);
      draw();
      return () => observer.disconnect();
    }
    const player = window.Horse.mount(node, { state });
    playback.current = player;
    return () => {
      player.destroy();
      playback.current = null;
    };
  }, [state, elapsedMs]);
  useEffect(() => {
    if (paused) playback.current?.pause();
    else playback.current?.play();
  }, [paused, state, elapsedMs]);
  return (
    <canvas
      ref={canvas}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={!label}
      style={{ width: size, height: size, ...style }}
    />
  );
}

/** One transparent canvas. Give its parent a width and height. */
export function Stampede(props: Omit<HorseProps, "state" | "size">) {
  return <Horse {...props} size="100%" state="stampede" />;
}

export default Horse;
