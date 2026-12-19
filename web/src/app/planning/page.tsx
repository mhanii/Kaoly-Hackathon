import { getPlan } from "@/lib/engine";
import Schedule from "@/components/product/Schedule";
export default function Page() {
  const visits = getPlan().jobs.map(
    ({
      id,
      date,
      slot,
      agency,
      client,
      technician,
      equipment,
      kind,
      checks,
    }) => ({
      id,
      date,
      slot,
      agency,
      client: client.name,
      city: client.city,
      technician: technician.name,
      equipment: equipment?.label,
      kind,
      checks: checks.map(({ kind, severity, evidence }) => ({
        kind,
        severity,
        conflicts:
          kind === "double_booked" ? evidence.map((e) => e.rowId) : undefined,
      })),
    }),
  );
  return <Schedule visits={visits} />;
}
