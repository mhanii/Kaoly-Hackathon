"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { FillSegment, MaskResult } from "@/lib/privacy";
import styles from "./Scramble.module.css";

export type ScramblePart = { from: string; to: string };

/** No name inference here: only the gateway's actual replacements change. */
export function maskParts(
  original: string,
  result: MaskResult,
): ScramblePart[] {
  const parts: ScramblePart[] = [];
  let pos = 0;
  for (const r of result.replacements) {
    const plain = result.text.slice(pos, r.outStart);
    if (plain) parts.push({ from: plain, to: plain });
    parts.push({
      from: original.slice(r.start, r.end),
      to: result.text.slice(r.outStart, r.outEnd),
    });
    pos = r.outEnd;
  }
  const end = result.text.slice(pos);
  if (end) parts.push({ from: end, to: end });
  return parts;
}

/** Pass only the segments of a successful, approved fill. */
export function fillParts(segments: FillSegment[]): ScramblePart[] {
  return segments.map(({ variable, text }) => ({
    from: variable ? `{{${variable}}}` : text,
    to: text,
  }));
}

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Mount on the transition. A new key plays a new document. `skip` settles it. */
export function Scramble({
  parts,
  skip = false,
  duration = 1900,
  onDone,
  className,
}: {
  parts: readonly ScramblePart[];
  skip?: boolean;
  duration?: number;
  onDone?: () => void;
  className?: string;
}) {
  const [frame, setFrame] = useState(0);
  const finish = useEffectEvent(() => onDone?.());
  const changes = parts.some(({ from, to }) => from !== to);
  useEffect(() => {
    const immediate =
      skip ||
      !changes ||
      duration <= 0 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let timer: number;
    const tick = () => {
      const t = immediate
        ? 1
        : Math.min(1, (performance.now() - start) / duration);
      setFrame(t);
      if (t === 1) finish();
      else timer = window.setTimeout(tick, 54);
    };
    timer = window.setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [skip, changes, duration]);

  const done = frame === 1 || skip;
  return (
    <span className={className}>
      {parts.map(({ from, to }, index) => {
        if (from === to) return from;
        if (done)
          return (
            <span className={styles.settled} key={index}>
              {to}
            </span>
          );
        const before = Array.from(from);
        const after = Array.from(to);
        const width = Math.max(before.length, after.length);
        return (
          <span aria-hidden key={index}>
            {Array.from({ length: width }, (_, i) => {
              const offset = (i / width) * 0.54 + (index % 4) * 0.034;
              if (frame < offset) return before[i];
              if (frame > offset + 0.32) return after[i];
              const char =
                (i * 17 + Math.floor(frame * 130) + index) % alphabet.length;
              return (
                <span key={i} className={styles.cell}>
                  {alphabet[char]}
                </span>
              );
            })}
          </span>
        );
      })}
    </span>
  );
}

export default Scramble;
