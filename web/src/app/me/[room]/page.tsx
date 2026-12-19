import MeClient from "./MeClient";
export const metadata = { title: "Vous êtes le client", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ room: string }> }) {
  const { room } = await params;
  return <MeClient room={room} />;
}
