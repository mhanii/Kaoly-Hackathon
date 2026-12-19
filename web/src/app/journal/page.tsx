import { getPlan } from "@/lib/engine";
import Journal from "@/components/desk/Journal";

export default function Page() {
  const clients = Object.fromEntries(
    getPlan().jobs.map((job) => [job.id, job.client.name]),
  );
  return <Journal clients={clients} />;
}
