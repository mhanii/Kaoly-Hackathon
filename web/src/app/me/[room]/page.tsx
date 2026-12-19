import { Suspense } from "react";
import MeClient from "./MeClient";
export const metadata = { title: "Vous êtes le client", robots: { index: false } };
async function Room({ params }: { params: Promise<{ room: string }> }) {
  const { room } = await params;
  return <MeClient room={room} />;
}
export default function Page({ params }: { params: Promise<{ room: string }> }) {
  return <Suspense fallback={null}><Room params={params} /></Suspense>;
}
