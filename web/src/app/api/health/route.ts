import { getPlan } from "@/lib/engine";
import { connection } from "next/server";
import { knownLoaded } from "@/lib/privacy";
import { ok } from "../_util";

export async function GET() {
  // The key exists only at run time.
  await connection();
  return ok({ ok: true, jobs: getPlan().summary.total, privacy: knownLoaded(), ai: process.env.GEMINI_API_KEY ? "configurée" : "absente (lecteur de règles)" });
}
