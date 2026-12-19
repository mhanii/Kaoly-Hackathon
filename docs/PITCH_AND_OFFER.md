# Pitch & Offer — DECIDED IDEA (draft for Hani + Pablo to freeze)

> Status: **proposed by Pablo, 2026-12-19 11:05 CET**. Product = Hani's "one live thread per breakdown" (`docs/bottlenecks:solution_ideas.md`).
> Rule for everything below: **honesty first**. Every number traces to `bottlenecks_found.md` v3. Nothing invented.

## 1. The idea in one line

**One breakdown = one live thread.** The technician sends a 10-second French voice note. AI only reads and drafts.
Fixed rules in code check duplicates, contract cover and warranty. A human approves anything involving money or a cancellation.

## 2. The niche (why not generic)

- **Who:** field-service SMBs (refrigeration, HVAC, commercial kitchens), 50-500 staff, technicians in vans who do not use computers.
- **What we own:** the handoff between the technician's visit and everything after it (plan, quote, invoice, customer message).
- **What we do NOT do:** no chatbot, no ERP replacement, no new screen for technicians, no competing with OpenAI/Anthropic.
  We use their models as a commodity; our value is the rules, the data plumbing and the audit trail.

## 3. Demo (one story, real data)

1. **Pizzeria Fratelli, Paris 15e.** Compressor fitted 26 Nov, invoiced €718.11. The 1 Dec plan sends a technician to fit it again.
   → The system flags it before the van leaves. (48 of 95 return visits planned 1-5 Dec look like this. Confirm with customer before cancelling.)
2. **The note nobody reads.** "Old cabinet, plan replacement (quote?)" in free text → **0 of 340** became a quote. With the checkbox → **484 of 484**.
   → The voice note becomes a draft quote the same day.
3. **The blocked case.** A Lyon invoice on a machine under contract → rule blocks the overcharge (328 of 612 checked were overcharged).
4. **Audit trail.** Every action shows: source row, rule applied, who approved.

## 4. Offer to Brévane (20-second slide, required by slide 07)

| | |
|---|---|
| **€1 audit** | We run the rules on your exports and show every leak, with the row it comes from. Yes, it is a hook. We say so. |
| **€7,000 setup** | Under the court's €10k limit. No hiring, no firing: same people, fewer chases. |
| **~€300/month** | Hosting + AI calls (estimate; real cost to verify before stage). |
| **Guarantee** | If 30 days after go-live we have not recovered or prevented **€7,000**, measured in your own logs, **you get the €7,000 back**. |

**Why we can promise it (floor, high/medium confidence only):** Lyon overcharges to refund ~€25k/yr + missed warranty claims ~€16k/yr
= **~€41k/yr** before counting quotes, duplicate visits or lapsed contracts. €7k vs €41k floor.

## 5. Offer to the jury (YC / founder CEOs)

- "Your customers are companies like Brévane. Our wedge is one workflow, done right, with rules you can audit."
- **€1 audit for anyone in this room:** send one export, we send back the leaks with row references. If we find nothing, keep the euro.
- Kaoly embeds AI engineers in SMBs; we are the field-service module they can deploy on Monday, not a rival.

## 6. Honesty lines (use them on stage)

- "We're students. We can't promise you a €5k penalty. We can promise you a full refund."
- "The €1 is bait. If what we built is useful, you'll pay for the rest. If not, you lost one euro."
- "Some of the numbers you heard internally are wrong: '80% fixed first time' is 69%. 'Quotes in 48 hours' is 17%."
- "Things we tested and could NOT prove, so we don't claim them: skipped preventive visits cause breakdowns; return visits make customers leave."

## 7. Social proof — only what is true

- Outreach: state the **exact** number of founders actually contacted (logs show 25 sent + a 16-row second batch: confirm before stage).
- Meetings today / feedback: name only people who agreed to be named and only what they actually said.
- **Do not** call anyone a "client" unless there is a signed paper or a payment.

## 8. Pitch, 3 minutes (English)

- **0:00 Hook:** "On December 1st, Brévane will send a van to Pizzeria Fratelli to replace a compressor they replaced and billed five days ago. Nobody inside the company knows. We do."
- **0:20 Problem:** "€14.2M revenue, €410k loss, a court says no hiring, no firing, nothing over €10k. The work gets done. The money dies between people."
- **0:40 Demo:** voice note → duplicate flagged → note becomes quote → overcharge blocked → audit trail.
- **1:50 Why it's not AI bullshit:** "The AI only reads and drafts. Rules in code decide. A human approves money."
- **2:10 Offer:** €1 audit → €7k → full refund if we don't recover €7k in 30 days.
- **2:40 Close:** "Before AI replaces companies like this, someone has to make them AGI-proof. We start with one thread."
