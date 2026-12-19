import rows from "../brevane/queue.json" with { type: "json" };
import { defaults, invoiceOwner, type Settings } from "./settings.ts";
import type { Agency, Evidence, Proposal, QueueCase, QueueGroup, QueueId } from "./types";
import type { ProposalDraft } from "./rules";

type Row = {
  group: Exclude<QueueId,"dispatch">; id:string; agency:Agency; date:string; client:string; amount:number|null;
  source?:string; excerpt?:string; start?:string; plan?:string; visit?:string; contract?:string;
  equipment?:string; charged?:number; due?:number; labour?:number;
};
const data = rows as Row[];
export const queueIds = new Set(data.map(r=>r.id));
// Reuse the formatter across all invoice and renewal drafts in one queue.
const money = new Intl.NumberFormat("en-GB",{style:"currency",currency:"EUR"}).format;
const date = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
const day = (s:string) => date.format(new Date(s));
const planName = (plan:string) => plan === "Essentiel" ? "Essential" : plan === "Confort" ? "Comfort" : plan;
// The export has the same field note in four case/accent variants.
const note = (excerpt:string) => /^armoire ancienne, pr[eé]voir remplacement$/i.test(excerpt)
  ? "Old cabinet. Plan for replacement." : excerpt;
const offset = (date:string) => (Date.parse(date)-Date.UTC(2026,11,1))/86400000;

export function routing(r:Row, s:Settings) {
  const branch = r.agency==="Vénissieux" ? "Lyon" : "Paris";
  if (r.group==="renewals") return offset(r.date)<s.renewalDays ? {role:"Renewals",name:branch+" contracts"} : null;
  if (r.group==="quotes") return {role:"Sales",name:branch+" sales"};
  if (r.group==="reminders" && -offset(r.date)<s.reminderDays) return null;
  return invoiceOwner(s,r.charged ?? r.amount!,r.group==="billing",branch);
}

export function changedCases(before:Settings, after:Settings) {
  return data.flatMap(r=>{
    const from = routing(r,before)?.name ?? null;
    const to = routing(r,after)?.name ?? null;
    return from===to ? [] : [{id:r.id,client:r.client,amount:r.charged ?? r.amount,from,to,date:r.date}];
  }).sort((a,b)=>(b.amount??0)-(a.amount??0));
}

function draft(r:Row, owner:Proposal["owner"], s:Settings):ProposalDraft {
  const common = {owner,needsApproval:true};
  const ev = (file:string,rowId:string,quote:string,date?:string):Evidence=>({file,rowId,quote,...(date?{date}:{})});
  switch (r.group) {
    case "quotes": return {...common,kind:"draft_quote",title:"Review a replacement quote",
      why:"The maintenance report recommends replacing the cabinet. No quote is linked.",
      rule:{id:"R-DEVIS-REMPLACEMENT",text:"Draft a quote when a report recommends replacement. Leave pricing to sales."},
      evidence:[ev(r.source!,r.id,note(r.excerpt!),r.date)],
      message:"Replacement refrigerated cabinet. Confirm the model and dimensions before pricing."};
    case "billing": return {...common,kind:"block_invoice",title:"Check the contract before billing",
      why:`Billed ${money(r.charged!)} excl. VAT. The contract allows ${money(r.due!)} excl. VAT. Check the difference before issuing credit.`,
      amountHt:r.due,
      rule:{id:"R-CONTRAT-COUVERTURE",text:"All plans cover travel and labour on return visits. Comfort and Premium also cover labour on the first visit. Premium covers parts."},
      evidence:[ev("factures_lyon_ebp",r.id,money(r.charged!)+" excl. VAT",r.date),
        ev("interventions_lyon",r.visit!,"Labour due · "+money(r.labour!)),
        ev("parc_equipements",r.equipment!,r.contract!),ev("contrats_maintenance",r.contract!,planName(r.plan!))]};
    case "renewals": return {...common,kind:"customer_message",title:"Review the renewal letter",
      why:`Estimated expiry ${day(r.date)}. No renewal email found for this term. Verify the date first.`,
      rule:{id:"R-RENEW",text:`Review express renewals within ${s.renewalDays} days. Estimate the end as one year less one day from renewal or start.`},
      evidence:[ev("contrats_maintenance",r.id,`${planName(r.plan!)} · ${money(r.amount!)} per year excl. VAT`,r.start)],
      amountHt:r.amount!,message:`Hello,\n\nWould you like to renew your ${planName(r.plan!)} contract ${r.id} at the current annual rate of ${money(r.amount!)} excl. VAT? We can send you a renewal proposal to sign.\n\nKind regards,\nBrévane`};
    case "reminders": return {...common,kind:"customer_message",title:"Review the payment reminder",
      why:`${-offset(r.date)} days overdue. No payment recorded. Confirm the customer and balance before contact.`,
      rule:{id:"R-REMIND",text:`At least ${s.reminderDays} day(s) overdue with zero recorded reminders. A blank count is unknown.`},
      evidence:[ev(r.agency==="Vénissieux"?"factures_lyon_ebp":"factures_idf_sage",r.id,money(r.amount!)+" incl. VAT · 0 reminders",r.date)],
      message:`Hello,\n\nOur records show an outstanding balance of ${money(r.amount!)} incl. VAT on invoice ${r.id}, due on ${day(r.date)}. Could you confirm when we can expect payment? If you’ve already paid, please disregard this reminder.\n\nKind regards,\nBrévane`};
  }
}
const agents = {quotes:"Quote drafter",billing:"Billing guard",renewals:"Renewal agent",reminders:"Reminder agent"};
export function groups(dispatch:QueueCase[], sign:(id:string,d:ProposalDraft)=>Proposal, s=defaults):QueueGroup[] {
  const cases:Record<QueueId,QueueCase[]>={dispatch,quotes:[],billing:[],renewals:[],reminders:[]};
  for (const r of data) {
    const owner=routing(r,s);
    if (!owner) continue;
    const proposal=sign(r.id,draft(r,owner,s));
    cases[r.group].push({id:r.id,groupId:r.group,client:r.client,agency:r.agency,agent:agents[r.group],date:r.date,
      amount:r.amount,title:proposal.title,detail:proposal.why,proposal});
  }
  cases.reminders.sort((a,b)=>b.amount!-a.amount! || a.date.localeCompare(b.date));
  cases.renewals.sort((a,b)=>a.date.localeCompare(b.date));
  cases.billing.sort((a,b)=>b.amount!-a.amount!);
  cases.quotes.sort((a,b)=>b.date.localeCompare(a.date));
  function group(id:QueueId,name:string,sentence:string,amountType:QueueGroup["amountType"]):QueueGroup {
    const list=cases[id];
    const amount=id==="dispatch" ? list.length : id==="quotes" ? null : Math.round(list.reduce((sum,c)=>sum+(c.amount??0),0)*100)/100;
    return {id,name,sentence,amountType,count:list.length,amount,cases:list};
  }
  return [
    group("dispatch","Repeat visits","These visits look complete. Confirm with the customer before cancelling.","visits"),
    group("quotes","Missed quotes","No linked quote followed these replacement notes before September. Prices need review.","unpriced"),
    group("billing","Lyon billing","328 of 612 invoices checked exceed estimated contract charges excl. VAT.","refunds"),
    group("renewals","Upcoming renewals",`Estimated expiry within ${s.renewalDays} days, with no renewal email found this term.`,"annual"),
    group("reminders","Overdue invoices","Unpaid balances incl. VAT with zero recorded reminders. Blank counts excluded.","receivable"),
  ];
}

export function queueDraft(id:string,settings:Settings) {
  const row=data.find(r=>r.id===id);
  if(!row) return null;
  const owner=routing(row,settings);
  return owner ? draft(row,owner,settings) : null;
}
