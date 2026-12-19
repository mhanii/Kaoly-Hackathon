import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getThread, getProposals } from "@/lib/engine";
import Dossier from "@/components/desk/Dossier";
type Props = { params: Promise<{ id: string }> };
async function Detail({ params }: Props) {
  const { id } = await params;
  const thread = getThread(id);
  if (!thread) notFound();
  return <Dossier thread={thread} initial={getProposals(id)} />;
}
export default function Page(props: Props) {
  return (
    <Suspense fallback={<main className="desk">Chargement…</main>}>
      <Detail {...props} />
    </Suspense>
  );
}
