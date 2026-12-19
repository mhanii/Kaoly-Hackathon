import assert from "node:assert/strict";
let cookie="";
const root="http://localhost:3101/api/";
async function request(path,body,status=200) {
  const res=await fetch(root+path,{method:body?"POST":"GET",headers:{cookie,"content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal(res.status,status,path);
  if(res.headers.has("set-cookie")) cookie=res.headers.get("set-cookie").split(";")[0];
  return res.json();
}
const ask=text=>request("brain",{action:"interpret",text});
const save=token=>request("brain",{action:"apply",token});
const queue=async()=> (await request("queue")).groups;
const note=async()=> (await request("note",{threadId:"PLAN-2026-0145",text:"Réparé en 75 minutes."})).proposals.find(p=>p.kind==="draft_invoice");
const initial=await queue();
assert.deepEqual(initial.map(g=>g.count),[48,340,328,32,742]);
const change=await ask("Invoices above 4,000 euros go to the CFO, not 3,000");
assert.equal(change.preview.affected.length,4);
const id=change.preview.affected[0].id;
const find=groups=>groups.flatMap(g=>g.cases).find(c=>c.id===id).proposal;
const stale=find(initial);
assert.equal(stale.owner.name,"CFO");
await request("brain",{action:"apply",token:change.token+"x"},409);
const applied=await save(change.token);
assert.equal(applied.entry.action,"approved");
await request("brain",{action:"apply",token:change.token},409);
assert.notEqual(find(await queue()).owner.name,"CFO");
assert.equal((await request("decide",{proposal:stale,decision:"approve",actor:"Test",seen:[]})).action,"invalid_blocked");
const undone=await request("brain",{action:"undo",version:applied.state.version});
assert.equal(undone.state.settings.approvalLimit,3000);
assert.equal(find(await queue()).owner.name,"CFO");
await save((await ask("Factures au-dessus de 200 euros au DAF")).token);
assert.equal((await note()).owner.name,"CFO");
await request("brain",{action:"reset"});
assert.notEqual((await note()).owner.name,"CFO");
for(const text of ["Lyon disputes to Paris accounting","Reminders after 30 days","Renewal notice 90 days before expiry"]) {
  const {preview,token}=await ask(text);
  await save(token);
  const items=(await queue()).flatMap(g=>g.cases);
  for(const item of preview.affected) assert.equal(items.find(i=>i.id===item.id)?.proposal.owner.name??null,item.to);
  console.log(text,preview.affected.length);
}
console.log("Policy preview, approval, forged and stale requests, undo, reset, notes and queue verified.");
