import { getPlan } from "@/lib/engine";
import { ok } from "../_util";

export async function GET() {
  return ok(getPlan());
}
