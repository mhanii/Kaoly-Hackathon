import { headers } from "next/headers";
import { currentBrain } from "@/lib/policy";
export async function readBrain() {
  return currentBrain({ headers: await headers() });
}
