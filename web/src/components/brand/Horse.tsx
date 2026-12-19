"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import "../../../public/brand/horse.js";

export type HorseState = "idle" | "listening" | "thinking" | "found" | "blocked" | "approved";
type Playback = {
  setState(state: HorseState): void;
  play(): void;
  pause(): void;
  destroy(): void;
};
declare global {
  interface Window {
    Horse: {
      draw(canvas: HTMLCanvasElement, state: HorseState, elapsedMs: number): void;
      mount(canvas: HTMLCanvasElement, options?: { state?: HorseState; paused?: boolean }): Playback;
    };
  }
}

type HorseProps = {
  state?: HorseState;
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

export default Horse;
