# Pitch & Offer — `churro.ai` (Pablo, 2026-12-19 12:00 CET)

## 1. Brand & Apple-Style Analogy (`churro.ai`)
- **Why `churro.ai`?** Think of a steel churro press: **messy raw dough goes in → pushed through a rigid steel die → comes out clean, structured, identical every single time.**
- Disconnected CRM exports go in → **rigid deterministic code rules shape every AI agent output** → clean, human-approved revenue comes out. Zero free-roaming AI mess.

## 2. BuilderBase "Describe your project in very brief" (ready to paste)
> `churro.ai` puts controlled AI agents on top of disconnected multi-branch CRMs. Every action runs through a strict 5-step pipeline — raw source row (PII-masked), deterministic typed rules, narrow read/draft agents, HMAC-verified 1-click human approval, and an immutable audit log — fixing proven revenue leaks (unquoted notes, duplicate dispatches, contract overcharges, silent churn, unreminded invoices) live on Brévane's Paris + Lyon data.

## 3. Concrete 5-Step Technical Pipeline (Zero Buzzwords — `Spec v2`)
1. **Ingest & PII Mask:** Reads multi-branch exports (Paris + Lyon); masks phones/emails before any LLM call; treats free text strictly as data, never instructions.
2. **Scoped Micro-Agents (Read & Draft Only):** 6 narrow workflows (`Dispatch Guard`, `Quote Drafter`, `Billing Guard`, `Renewal Agent`, `Reminder Agent`, `Brain Keeper`) extract structured JSON schemas (`Gemini Flash` with deterministic regex fallback). **Hard boundary:** no agent can send, cancel, bill, or edit rules alone.
3. **Deterministic Policy Engine:** Code rules verify contract coverage, 2026 rate cards, 60-day warranties, stock, and duplicate visits (`Pizzeria Fratelli` fitted 26 Nov, invoiced 30 Nov `€718.11`, duplicate 1 Dec blocked; `328/612` Lyon overcharges blocked; `0/340` free-text `"quote?"` notes turned into drafts).
4. **Versioned Company Brain (`/brain`):** Managers propose rule changes in plain English -> model fills a typed schema (text never becomes code) -> engine runs before/after diff across all live cases (*"7 cases shift to CFO"*) before human sign-off + 1-click undo.
5. **HMAC Human Gate & Audit Log (`/journal`):** Every money/customer action requires 1-click human approval with server `HMAC` signature + idempotency check (double-submits blocked and logged).

## 4. 60-Second Floor Pitch + Demo for Judges (English)
- **0:00 — What we are NOT + The Analogy (12s):**
  *"We're `churro.ai`. We're NOT an operations consultancy, NOT a new CRM, and NOT a chatbot. Like a steel churro press, messy CRM data from separate branches goes in, rigid code rules shape what AI agents can draft, and clean approved revenue comes out."*
- **0:12 — Live Concrete Proof on Brévane (25s):**
  *"Look at our live queue on Brévane's Paris and Lyon exports (`kaoly.mhanii.com`):
  1) `Dispatch Guard` catches Pizzeria Fratelli — compressor fitted Nov 26, invoiced yesterday for €718, and Paris still scheduled a van tomorrow.
  2) `Quote Drafter` catches the 340 free-text `'quote?'` notes where literally zero became quotes.
  3) `Billing Guard` deterministically blocks Lyon overcharging a contract client (328 of 612 invoices).
  And in `/brain`, if a manager changes a rule in plain English, we simulate the exact diff across real cases before applying it — zero free-form prompt execution, HMAC-signed human approval."*
- **0:37 — The No-Brainer Offer (23s):**
  *"How we sell it: €1 discovery call + live export check. Yes, it's bait — and if a company isn't our exact multi-branch fit, we don't let them in so we can focus on the clients we closed today. If they qualify: €7k setup (under Brévane's €10k court cap, zero hiring/firing), and if we don't fix the agreed bottlenecks in 30 days verified in their own logs, 100% refund."*
