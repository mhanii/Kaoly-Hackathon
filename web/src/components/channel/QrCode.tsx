"use client";
import qrcode from "qrcode-generator";
import { useMemo } from "react";

/** QR as inline SVG, generated in the browser. */
export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const svg = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(value); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [value]);
  return (
    <svg role="img" aria-label="QR code vers la page du client" viewBox={`0 0 ${svg.n} ${svg.n}`} width={size} height={size} shapeRendering="crispEdges" style={{ background: "#fff", borderRadius: 12 }}>
      <path d={svg.d} fill="#111" />
    </svg>
  );
}
