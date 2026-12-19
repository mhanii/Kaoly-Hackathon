import { getPlan } from "@/lib/engine";
import { CASE_BY_ID } from "@/lib/agent/data";
import queue from "@/brevane/queue.json";
import AuditLog from "@/components/product/AuditLog";

export default function Page() {
  const clients = Object.fromEntries([
    ...Array.from(CASE_BY_ID.values(), (c) => [c.id, c.clientName]),
    ...getPlan().jobs.map((job) => [job.id, job.client.name]),
    ...queue.map((row) => [row.id, row.client]),
  ]);
  return <AuditLog clients={clients} />;
}
