import type { Metadata } from "next";
import { TechnicianStudio } from "@/components/phone/TechnicianStudio";

export const metadata: Metadata = {
  title: "Technicien · Le Fil",
  description:
    "Dictez votre note terrain en 10 secondes : l'IA lit, les règles vérifient, le bureau reçoit le fil en direct.",
};

export default function TechnicienPage() {
  return <TechnicianStudio />;
}
