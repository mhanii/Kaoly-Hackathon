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
      mount(canvas: HTMLCanvasElement, options?: {state?: HorseState; paused?: boolean}): Playback;
    };
  }
}

type HorseProps = {
  state?: HorseState;
  size?: CSSProperties["width"];
  paused?: boolean;
  className?: string;
  label?: string;
  style?: CSSProperties;
};

export function Horse({ state = "idle", size = 48, paused = false, className, label, style }: HorseProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playback = useRef<Playback | null>(null);
  useEffect(() => {
    const player = window.Horse.mount(canvas.current!);
    playback.current = player;
    return () => player.destroy();
  }, []);
  useEffect(() => playback.current?.setState(state), [state]);
  useEffect(() => {
    if (paused) playback.current?.pause();
    else playback.current?.play();
  }, [paused]);
  return (
    <canvas ref={canvas} className={className} role={label ? "img" : undefined}
      aria-label={label} aria-hidden={!label}
      style={{ width: size, height: size, ...style }} />
  );
}

export default Horse;
