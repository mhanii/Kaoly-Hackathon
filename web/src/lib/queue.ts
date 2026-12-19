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
const money = (n:number) => n.toLocaleString("fr-FR",{style:"currency",currency:"EUR"});
const day = (s:string) => s.split("-").reverse().join("/");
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
      evidence:[ev(r.source!,r.id,r.excerpt!,r.date)],
      message:"Remplacement de l’armoire réfrigérée. Modèle et dimensions à confirmer. Prix à compléter."};
    case "billing": return {...common,kind:"block_invoice",title:"Check the contract before billing",
      why:`${money(r.charged!)} billed before tax. Contract calculation gives ${money(r.due!)}. Verify the difference before any credit.`,
      amountHt:r.due,
      rule:{id:"R-CONTRAT-COUVERTURE",text:"Travel is covered. Return labour is covered, as is initial labour on Confort and Premium. Premium covers parts."},
      evidence:[ev("factures_lyon_ebp",r.id,money(r.charged!)+" HT",r.date),
        ev("interventions_lyon",r.visit!,"Labour due · "+money(r.labour!)),
        ev("parc_equipements",r.equipment!,r.contract!),ev("contrats_maintenance",r.contract!,r.plan!)]};
    case "renewals": return {...common,kind:"customer_message",title:"Review the renewal letter",
      why:`Estimated expiry ${day(r.date)}. No renewal email found for this term. Verify the date first.`,
      rule:{id:"R-RENEW",text:`Review express renewals within ${s.renewalDays} days. Estimate the end as one year less one day from renewal or start.`},
      evidence:[ev("contrats_maintenance",r.id,`${r.plan} · ${money(r.amount!)} HT / an`,r.start)],
      amountHt:r.amount!,message:`Bonjour, souhaitez-vous renouveler votre contrat ${r.plan} ${r.id} au tarif annuel actuel de ${money(r.amount!)} HT ? Nous pouvons vous adresser la proposition à signer. Bien cordialement, Brévane.`};
    case "reminders": return {...common,kind:"customer_message",title:"Review the payment reminder",
      why:`${-offset(r.date)} days overdue. No payment recorded. Confirm the customer and balance before contact.`,
      rule:{id:"R-REMIND",text:`At least ${s.reminderDays} day(s) overdue with zero recorded reminders. A blank count is unknown.`},
      evidence:[ev(r.agency==="Vénissieux"?"factures_lyon_ebp":"factures_idf_sage",r.id,money(r.amount!)+" TTC · 0 relance",r.date)],
      message:`Bonjour, sauf erreur de notre part, la facture ${r.id} de ${money(r.amount!)} TTC, échue le ${day(r.date)}, reste à régler. Pourriez-vous nous confirmer la date de règlement prévue ? Si votre paiement est déjà parti, merci de ne pas tenir compte de ce message. Bien cordialement, Brévane.`};
  }
}
const agents = {quotes:"Quote drafter",billing:"Billing guard",renewals:"Renewal agent",reminders:"Reminder agent"};
export function groups(dispatch:QueueCase[], sign:(id:string,d:ProposalDraft)=>Proposal, s=defaults):QueueGroup[] {
  const cases:Record<QueueId,QueueCase[]>={dispatch,quotes:[],billing:[],renewals:[],reminders:[]};
  const totals=new Map<string,number>();
  for (const r of data) {
    const owner=routing(r,s);
    if (!owner) continue;
    const proposal=sign(r.id,draft(r,owner,s));
    cases[r.group].push({id:r.id,groupId:r.group,client:r.client,agency:r.agency,agent:agents[r.group],date:r.date,
      amount:r.amount,title:proposal.title,detail:proposal.why,proposal});
    if (r.group==="reminders") totals.set(r.client,(totals.get(r.client)??0)+r.amount!);
  }
  cases.reminders.sort((a,b)=>totals.get(b.client)!-totals.get(a.client)! || a.client.localeCompare(b.client) || b.amount!-a.amount! || a.date.localeCompare(b.date));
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
    group("billing","Lyon billing","328 of 612 invoices checked exceed estimated contract charges before tax.","refunds"),
    group("renewals","Upcoming renewals",`Estimated expiry within ${s.renewalDays} days, with no renewal email found this term.`,"annual"),
    group("reminders","Overdue invoices","Unpaid balances including tax with zero recorded reminders. Blank counts excluded.","receivable"),
  ];
}

export function queueDraft(id:string,settings:Settings) {
  const row=data.find(r=>r.id===id);
  if(!row) return null;
  const owner=routing(row,settings);
  return owner ? draft(row,owner,settings) : null;
}
