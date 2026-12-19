import { resolveModelConfig } from "@/lib/agent/model";
import { getPlan } from "@/lib/engine";
import { connection } from "next/server";
import { knownLoaded } from "@/lib/privacy";
import { ok } from "../_util";

function aiHealthStatus(): "configured" | "simulated" | "unavailable" {
  const cfg = resolveModelConfig();
  if (!cfg) return "unavailable";
  return cfg.provider === "fake" ? "simulated" : "configured";
}

export async function GET() {
  // The key exists only at run time.
  await connection();
  return ok({
    ok: true,
    jobs: getPlan().summary.total,
    privacy: knownLoaded(),
    ai: aiHealthStatus(),
  });
}
