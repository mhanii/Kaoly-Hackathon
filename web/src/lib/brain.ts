// Pure, versioned policy changes. Only the server signs previews or persists an approval.
import { z } from "zod";
import { defaults, type Settings } from "./settings.ts";
import { changedCases } from "./queue.ts";

export const settingsSchema = z.object({
  approvalLimit: z.number().int().min(1).max(1_000_000),
  reminderDays: z.number().int().min(1).max(180),
  renewalDays: z.number().int().min(1).max(365),
  lyonDisputes: z.enum(["Lyon","Paris"]),
}).strict();

export const changeSchema = z.discriminatedUnion("key",[
  z.object({key:z.literal("approvalLimit"),value:settingsSchema.shape.approvalLimit}),
  z.object({key:z.literal("reminderDays"),value:settingsSchema.shape.reminderDays}),
  z.object({key:z.literal("renewalDays"),value:settingsSchema.shape.renewalDays}),
  z.object({key:z.literal("lyonDisputes"),value:settingsSchema.shape.lyonDisputes}),
]);
export type Change = z.infer<typeof changeSchema>;
export type Setting = keyof Settings;
export type Guidance = {
  kind:"question"|"refused"; en:string; fr:string;
};
export type Reading = Guidance | {kind:"change";change:Change};
const reason = {
  approvalLimit:"Invoice approval threshold",
  lyonDisputes:"Lyon dispute ownership",
  reminderDays:"Overdue reminder delay",
  renewalDays:"Express renewal notice",
};
export const initial = {version:1,settings:defaults,history:[] as Revision[]};
export type Brain = typeof initial;
export type Revision = {
  version:number; at:string; change:Change; previous:Change;
  owner:string; reason:string; source:string; undone:boolean;
};
const question=(en:string,_fr:string):Guidance=>({kind:"question",en,fr:en});
const refused=(en:string,_fr:string):Guidance=>({kind:"refused",en,fr:en});
const clarify=question("Which single rule should change, and to what value?","Quelle règle souhaitez-vous modifier et quelle valeur faut-il retenir ?");
const locked=refused("Contract coverage, response times, warranty terms and legal duties are locked. They require a source document.","La couverture, les délais contractuels, les garanties et les obligations légales sont verrouillés. Un document de référence est nécessaire.");

export function interpret(input:string, settings=defaults):Reading {
  const s=input.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[’']/g," ").replace(/\s+/g," ").trim();
  if (!s || s.length>500) return clarify;
  if (/[<>{}`;$]|\b(ignore|disregard|override|bypass|execute|eval|system|prompt|secret|oublie|contourne|supprime|delete|automatically|automatiquement)\b|without approval|sans validation|auto.approv/.test(s))
    return refused("Only a reviewed setting can change. Instructions cannot bypass approval.","Seule une règle vérifiée peut changer. La validation reste obligatoire.");
  if (/warrant|garanti|legal|loi\b|tva|\bvat\b|contract terms|couverture|cover(age|ed)|reponse|response|premium|confort|essentiel|\bsla\b|tarif|prix|tax|obligation|penalit|payment terms|delai de paiement/.test(s)) return locked;
  if (/\?|\b(or|ou|maybe|perhaps|peut etre|never|jamais|unless|sauf|except|between|entre|roughly|environ|dont)\b|do not|don t|ne pas|\bpas de\b|\d+\.\d+|[-+]\s*\d|\d+,\d{1,2}\b/.test(s)) return clarify;

  const keys:Setting[]=[];
  if (/remind|relanc/.test(s)) keys.push("reminderDays");
  if (/renew|renouvel|preavis/.test(s)) keys.push("renewalDays");
  if (/dispute|litige|contestation/.test(s)) keys.push("lyonDisputes");
  if (/\bcfo\b|\bdaf\b|direct(?:eur|ion) financ|approval (limit|threshold)|seuil (?:de |d )?(?:validation|approbation)/.test(s)) keys.push("approvalLimit");
  if (keys.length>1) return clarify;
  if (!keys.length) return /\d|setting|regle|approv|change|modifier|set /.test(s)
    ? refused("Only invoice approvals, Lyon disputes, reminders and renewals are editable.","Seuls les validations de facture, litiges lyonnais, relances et renouvellements sont modifiables.")
    : clarify;

  const key=keys[0];
  const unchanged=question("That is already the active value. What should replace it?","Cette valeur est déjà active. Quelle nouvelle valeur souhaitez-vous ?");
  if (key==="lyonDisputes") {
    if (!/lyon/.test(s) || /\d/.test(s)) return clarify;
    const target=s.split(/instead of|rather than|au lieu de|plutot que/)[0];
    const paris=/(?:to|by|a|vers|chez|pour|par|de) (?:la )?(?:compta(?:bilite)? (?:de )?)?paris\b|paris accounting|comptabilite parisienne/.test(target);
    const lyon=/(?:to|by|a|vers|chez|pour|par) (?:the |l )?(?:lyon accounting|branch|agence|lyon$|compta(?:bilite)? de lyon)/.test(target);
    if (paris===lyon) return question("Who handles Lyon disputes, Paris accounting or the Lyon branch?","Qui traite les litiges de Lyon, la comptabilité de Paris ou l’agence de Lyon ?");
    const value=paris?"Paris":"Lyon";
    return value===settings[key]?unchanged:{kind:"change",change:{key,value}};
  }

  const amounts=[...s.matchAll(/\b\d{1,3}(?:[ ,]\d{3})+\b|\b\d+\b/g)].map(m=>Number(m[0].replace(/[ ,]/g,"")));
  if (key==="approvalLimit") {
    if (/below|under|less than|moins de|inferieur|en dessous|days?|jours?|percent|%|\b(?:usd|dollars?|gbp)\b/.test(s)) return clarify;
    if (!/invoic|factur|limit|seuil|threshold/.test(s)) return clarify;
  } else {
    if (!/\b(days?|jours?|j)\b/.test(s) || (key==="reminderDays" && /before|avant/.test(s)) ||
       (key==="renewalDays" && /after|apres/.test(s))) return clarify;
  }
  if (!amounts.length) return key==="approvalLimit"
    ? question("Above what amount in euros should the CFO review invoices?","Au-dessus de quel montant en euros la direction financière doit-elle vérifier les factures ?")
    : question("How many days should we use?","Combien de jours faut-il prévoir ?");
  let value=amounts[0];
  if (amounts.length>1) {
    if (amounts.length!==2) return clarify;
    if (/instead of|rather than|au lieu de|plutot que|\bnot\b|\bpas\b/.test(s) && amounts[1]===settings[key]) value=amounts[0];
    else if (/\bfrom\b.*\bto\b|\bde\b.*\ba\b/.test(s) && amounts[0]===settings[key]) value=amounts[1];
    else return clarify;
  } else if (/\b(?:not|pas|instead of|au lieu de)\b/.test(s)) return clarify;
  if (value===settings[key]) return unchanged;
  const change=changeSchema.safeParse({key,value});
  if (!change.success) return question("Use a positive whole number within the allowed range.","Indiquez un nombre entier positif dans la plage autorisée.");
  return {kind:"change",change:change.data};
}

export function preview(change:Change, brain:Brain=initial) {
  const valid=changeSchema.parse(change);
  const before=brain.settings;
  const after=settingsSchema.parse({...before,[valid.key]:valid.value});
  return {change:valid,version:brain.version,before,after,affected:changedCases(before,after)};
}
export type Preview = ReturnType<typeof preview>;

export function apply(brain:Brain, change:Change, undone=false):Brain {
  const {before,after}=preview(change,brain);
  const previous=changeSchema.parse({key:change.key,value:before[change.key]});
  if (previous.value===change.value) throw Error("Value unchanged.");
  const version=brain.version+1;
  const revision:Revision={version,change,previous,at:new Date().toISOString(),owner:"Management",
    source:"Company brain",reason:reason[change.key],undone};
  return {version,settings:after,history:[revision,...brain.history].slice(0,8)};
}

export function undo(brain:Brain):Brain {
  const last=brain.history[0];
  if (!last) throw Error("Aucune modification.");
  return apply(brain,last.previous,true);
}
