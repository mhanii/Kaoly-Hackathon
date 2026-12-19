import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "churro.ai · Churro",
  description: "Churro in motion, the agent family and the churro.ai identity kit.",
};

export default function BrandLayout({ children }: { children: ReactNode }) {
  return children;
}
