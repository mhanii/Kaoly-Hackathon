import { clarifyWithModel } from "@/lib/brain-reader";
import { z } from "zod";
import { apply,changeSchema,initial,interpret,preview,undo,type Brain,type Change } from "@/lib/brain";
import { currentBrain,brainCookie,cookieName } from "@/lib/policy";
import { sealPolicy,openPolicy,sha } from "@/lib/sign";
import { fail,guard,ok,readJson } from "../_util";
import type { AuditEntry } from "@/lib/types";

const Body=z.discriminatedUnion("action",[
  z.object({action:z.literal("interpret"),text:z.string().trim().min(1).max(500)}).strict(),
  z.object({action:z.literal("apply"),token:z.string().max(2048)}).strict(),
  z.object({action:z.literal("undo"),version:z.number().int().positive()}).strict(),
  z.object({action:z.literal("reset")}).strict(),
]);
const Grant=z.object({base:z.string(),change:changeSchema,expires:z.number()}).strict();
const check=guard(60);
const fingerprint=(state:Brain)=>sha(brainCookie(state),32);
const conflict=()=>fail("La règle a changé. Vérifiez la nouvelle version.",409);

export function GET(req:Request) {
  return check() ?? ok({state:currentBrain(req)});
}

function save(state:Brain,entry?:AuditEntry) {
  const res=ok({state,entry});
  res.cookies.set(cookieName,brainCookie(state),{sameSite:"lax",httpOnly:true,path:"/"});
  return res;
}

function log(state:Brain,change:Change,action:AuditEntry["action"],undone=false):AuditEntry {
  const at=new Date().toISOString();
  // An approval creates a revision; a preview is against the current one.
  const version=action==="approved" ? state.version+1 : state.version;
  const label={approvalLimit:"CFO approval (€)",reminderDays:"Reminder (days)",renewalDays:"Renewal (days)",lyonDisputes:"Lyon disputes"}[change.key];
  return {id:"B-"+sha(at+Math.random()),threadId:"brain",at,actor:action==="proposed"?"Brain keeper":"Management",
    action,ruleId:"B-"+change.key,summary:`${undone?"Undo · ":""}v${version} · ${label} · ${state.settings[change.key]} → ${change.value}`};
}

export async function POST(req:Request) {
  const error=check();
  if (error) return error;
  if (req.headers.get("sec-fetch-site")==="cross-site" || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Origine ou format invalide.",403);
  const input=Body.safeParse(await readJson(req,4096).catch(()=>null));
  if(!input.success) return fail("Demande de modification invalide.");
  const body=input.data;
  const state=currentBrain(req);
  if(body.action==="reset") {
    const res=save(initial);
    res.cookies.delete("churro-coverage");
    res.cookies.delete("churro-autonomy");
    return res;
  }
  if(body.action==="interpret") {
    const reading=interpret(body.text,state.settings);
    if(reading.kind!=="change") return ok({state,...await clarifyWithModel(body.text,reading)});
    const {change}=reading;
    const token=sealPolicy({base:fingerprint(state),change,expires:Date.now()+600000});
    return ok({kind:"change",state,preview:preview(change,state),token,entry:log(state,change,"proposed")});
  }
  if(body.action==="undo") {
    if(state.version!==body.version || !state.history.length) return conflict();
    return save(undo(state),log(state,state.history[0].previous,"approved",true));
  }
  const grant=Grant.safeParse(openPolicy(body.token));
  if(!grant.success || grant.data.expires<Date.now() || grant.data.base!==fingerprint(state)) return conflict();
  return save(apply(state,grant.data.change),log(state,grant.data.change,"approved"));
}
