import type { Metadata } from "next";
import { getPlan } from "@/lib/engine";
import { TechnicianStudio } from "@/components/phone/TechnicianStudio";

export const metadata: Metadata = {
  title: "Technicien · churro.ai",
  description:
    "Dictez votre note terrain en 10 secondes : l'IA lit, les règles vérifient, le bureau reçoit le fil en direct.",
};

export default function TechnicienPage() {
  const { jobs } = getPlan();
  return <TechnicianStudio initialJobs={jobs} />;
}
