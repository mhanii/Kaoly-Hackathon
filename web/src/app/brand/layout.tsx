import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "churro.ai · Churro",
  description: "Churro in motion, the agent family and the churro.ai identity kit.",
  icons: { icon: "/brand/favicon.svg", apple: "/brand/app-icon.png" },
  openGraph: {
    title: "churro.ai",
    images: [{ url: "/brand/social.png", width: 1200, height: 630, alt: "Churro in full stride" }],
  },
};

export default function BrandLayout({ children }: { children: ReactNode }) {
  return children;
}
