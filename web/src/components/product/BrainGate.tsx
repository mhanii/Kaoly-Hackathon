import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import type { CSSProperties } from "react";
import type { Preview } from "@/lib/brain";
import BrainCore from "./BrainCore";
import { useProduct } from "./common";

// Positions are in the same 1200 × 340 space as the paths. One mark per
// changed record, irrespective of how many source/destination pairs it spans.
function CaseStream({
  rows,
  reversed,
}: {
  rows: Preview["affected"];
  reversed: boolean;
}) {
  const count = rows.length;
  const columns = Math.ceil(Math.sqrt(count * 1.2));
  const lanes = Math.ceil(count / columns);
  const step = Math.min(40, 290 / columns, 242 / lanes);
  const size = Math.min(23, step * 0.69);
  return (
    <svg viewBox="0 0 1200 340" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 21 }, (_, i) => {
        const spread = (i - 10) * 14;
        return (
          <path
            key={i}
            d={`M152 170 C320 ${170 + spread * 0.2} 390 ${170 + spread * 1.4} 600 ${170 + spread} S875 170 1050 170`}
          />
        );
      })}
      {rows.map((row, i) => {
        const col = i % columns;
        const lane = Math.floor(i / columns);
        const depth = col / columns;
        const x = 550 - col * step;
        const taper = 1 - 0.27 * depth * depth;
        const y = 170 + (lane - (lanes - 1) / 2) * step * taper;
        const delay = reversed ? 1 - depth : depth;
        return (
          <rect
            key={row.id}
            x={x - size / 2}
            y={y - (size * taper) / 2}
            width={size}
            height={size * taper}
            style={
              {
                "--origin-x": `${152 - x}px`,
                "--origin-y": `${170 - y}px`,
                "--across": `${1200 - 2 * x}px`,
                "--lift": `${(170 - y) * 0.75}px`,
                "--drift": `${((i % 7) - 3) * 12}px`,
                "--burst": `${(1 - depth) * 460 + (i % 11) * 27}ms`,
                "--delay": `${260 + delay * 820 + (i % 7) * 32}ms`,
              } as CSSProperties
            }
          />
        );
      })}
    </svg>
  );
}

export default function BrainGate({
  preview,
  applied,
  reversed,
  pending,
}: {
  preview: Preview;
  applied: boolean;
  reversed: boolean;
  pending: boolean;
}) {
  const { owner } = useProduct();
  const labels = (side: "from" | "to") =>
    [...new Set(preview.affected.map((row) => owner(row[side])))].join(" / ");
  return (
    <div className="b-gate-scene">
      <div className="b-flow">
        <BrainCore
          state={
            pending ? "thinking" : applied || reversed ? "approved" : "found"
          }
        />
        {preview.affected.length > 0 && (
          <CaseStream
            key={reversed ? "reverse" : "forward"}
            rows={preview.affected}
            reversed={reversed}
          />
        )}
        <div className="b-gate" aria-hidden="true">
          <i />
          <i />
          <span>{applied ? <LockKeyholeOpen /> : <LockKeyhole />}</span>
        </div>
      </div>
      {!!preview.affected.length && (
        <div className="b-owners">
          <div>
            <small>{applied ? "Previous" : "Current"}</small>
            <strong>{labels("from")}</strong>
          </div>
          <div>
            <small>
              {applied ? "Current" : reversed ? "Previous" : "Proposed"}
            </small>
            <strong>{labels("to")}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
