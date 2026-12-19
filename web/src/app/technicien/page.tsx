import type { Metadata } from "next";
import { getPlan } from "@/lib/engine";
import { TechnicianStudio } from "@/components/phone/TechnicianStudio";

export const metadata: Metadata = {
  title: "Technician · churro.ai",
  description:
    "Record a field note, check the rules and share the result with the office.",
};

export default function TechnicienPage() {
  const { jobs } = getPlan();
  return <TechnicianStudio initialJobs={jobs} />;
}
