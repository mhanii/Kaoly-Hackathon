import { getPlan } from "@/lib/engine";
import { ok } from "../_util";

// The key exists only at run time.
export const dynamic = "force-dynamic";
export async function GET() {
  return ok({ ok: true, jobs: getPlan().summary.total, ai: process.env.GEMINI_API_KEY ? "configurée" : "absente (lecteur de règles)" });
}
