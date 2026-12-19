import { getPlan } from "@/lib/engine";
import queue from "@/brevane/queue.json";
import AuditLog from "@/components/product/AuditLog";

export default function Page() {
  const clients = Object.fromEntries([
    ...getPlan().jobs.map((job) => [job.id, job.client.name]),
    ...queue.map((row) => [row.id, row.client]),
  ]);
  return <AuditLog clients={clients} />;
}
