import { z } from "zod";
import { getProposals, getThread } from "@/lib/engine";
import { guard, fail, ok } from "../../_util";

const Id = z.string().regex(/^PLAN-\d{4}-\d{4}$/);

const check = guard(300);
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const error = check();
  if (error) return error;
  const { id } = await ctx.params;
  if (!Id.safeParse(id).success) return fail("Identifiant d'intervention invalide.");
  const t = getThread(id);
  if (!t) return fail("Cette intervention n'existe pas.", 404);
  return ok({ ...t, proposals: getProposals(id) });
}
