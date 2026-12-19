# Bottlenecks found at Brévane

[Versión en español](problemas_encontrados.md)

**Version 4, 19 Dec 2026, 11:00.** Cross-checked by four independent analyses: money, customers, operations and root cause.
Ideas for what to build: [`solution_ideas.md`](solution_ideas.md).

Source: the Brévane data room, 1 Dec 2024 to 30 Nov 2026. "Last year" means December 2025 to November 2026.
The goal set for the recovery plan is about **€1M a year of better net result**: no hiring, no layoffs, nothing above €10k without approval.

## The bigger picture

Every department believes its own step works. The losses sit **between** the steps, in three places.

### A. The job gets lost between people
No tool follows a breakdown from the first call to the payment. What is recorded as a linked field gets done. What stays in a text note does not.

- When a technician ticks "quote needed", a linked quote follows **484 times out of 484**. When they only write "old cabinet, plan replacement (quote?)" in a maintenance report, a linked quote follows **0 times out of 340**.
- **48 of the 95 return visits planned for 1-5 December look already done**: the same part was fitted and the fault closed in late November. The technician's report knows; the plan does not.
- The same plan puts a technician in two or three places at once **20 times**, so 22 jobs cannot happen as written.
- A part already in the warehouse takes as long as one ordered from a supplier: about 5.3 days to the return visit. No message records that a part has arrived.

### B. The calendar is upside down
Demand peaks in summer. Staff presence and planned work do the opposite.

| Paris | Winter (Dec-Feb) | August |
|---|---|---|
| Technicians at work | 81-96% | **57%** |
| Field hours logged per technician per day | 3.5 to 4.0 | **8.6** |
| Typical wait for an urgent (P1) breakdown | 5 to 17 hours | **7 to 9 days** |
| Preventive visits | **none at all** | about 120 a month |

Winter 2025-26 had roughly 5,000 spare field hours in Paris, counting a 6-hour field day. Logged hours exclude admin and warehouse time, so check this with the operations director.

### C. Promises are not connected to the work
- Premium customers pay for a 4-hour response to urgent breakdowns. **36% get it. Customers with no contract get 34%.** The contract level has no visible effect on who is served first.
- Lyon cannot see the contracts managed in Paris, so it charges contract customers by mistake.
- Contracts signed since 2023 end unless the customer signs again, and often nobody writes to them.

```mermaid
flowchart TD
  ROOT["No shared live view of jobs, contracts and capacity"]
  ROOT --> A["A. Job lost between people"]
  ROOT --> B["B. Calendar upside down"]
  ROOT --> C["C. Promises not connected to work"]
  A --> A1["Arrive without the part:<br/>31% not fixed first time"]
  A1 --> A2["3 to 4 times more calls<br/>after an unfixed visit"]
  A2 --> A3["32% of calls missed<br/>Monday 8-10h"]
  A3 -->|"67% call back within 2 h"| A2
  A --> A4["Replacement notes<br/>never quoted"]
  B --> B1["August: urgent jobs<br/>wait 7 to 9 days"]
  B --> B2["Winter: idle hours,<br/>no preventive visits"]
  C --> C1["Premium served<br/>like everyone else"]
  C --> C2["Contracts lapse<br/>without a word"]
  C --> C3["Lyon bills<br/>contract customers"]
```

## Every bottleneck, with its cost

**Do not add these up.** They mix revenue, margin, cash and time, and some overlap.

| # | Bottleneck | Cost | Type | Confidence |
|---|---|---|---|---|
| 1 | Late invoices and no reminders | **€1.9M overdue** incl. VAT; €668k never reminded | Cash, one-off | High |
| 2 | Quotes sent late | ceiling of about €2M a year of quotes; €0.4M to €0.6M margin at 20-30% | Potential | Medium |
| 3 | August collapse of urgent repairs | 679 urgent jobs in two Augusts; euros unknown | Service, churn risk | High on the wait |
| 4 | Repeat visits | about 7,300 hours a year in Paris, plus Lyon | Time | High |
| 5 | Contracts that lapse in silence | about €150k of yearly fees lost each year; €306k gone so far | Revenue | High |
| 6 | Replacement notes never quoted | 173 last year, up to €190k margin (35% assumed) | Potential | Medium, upper end |
| 7 | Legal leak checks never offered | up to €528k a year at list price | Potential | Medium, upper end |
| 8 | Work never invoiced | **€69k last year**, mostly Lyon | Result | Medium, cautious |
| 9 | Customers chasing for news | 11,600 calls last year | Time | High |
| 10 | Lyon charges contract customers | about €25k a year to refund; 421 disputes in two years | Result, trust | High |
| 11 | Missed manufacturer warranties | about €16k a year | Result | Medium |
| 12 | Shared technician initials in Lyon | unknown | Data quality | High |
| 13 | Installations start before the deposit is paid | **€223k** of deposits and balances still open (already counted in #1) | Cash, already inside #1 | Medium, one analysis |

### 1. Late invoices and no reminders
**How:** customers owe €1.9M past the due date. Measured on the ledgers, payment takes about 68 days of sales, not the 50 quoted by the CFO. Schools, hospitals and company canteens pay after about 74 days.
**Why:** one person chases two sites, one invoice at a time, largest first.

### 2. Quotes sent late
**How:** 42% are accepted when sent within 2 days, 28% after two weeks. This holds for small and large quotes. Only 17% leave within 2 days. 34 recent quotes (€528k) have not been sent at all.
**Why:** three assistants write every quote by hand; delays rise to 11 days in July and August. Speed may not be the only cause, so this is a ceiling.

### 3. August collapse of urgent repairs
**How:** see table B. Four percent or fewer of urgent August jobs were reached within 24 hours, against about 80% in a normal month.
**Why:** technician absence peaks in the same month as breakdowns.

### 4. Repeat visits
**How:** 69% of breakdowns are fixed first time in Paris, 68% in Lyon. Only 6% of the missing parts named in reports belong to the standard van kit.
**Why:** the kit dates from 2019; today's missing parts are control boards, valves, pumps and compressors. In 98% of cases a different technician comes back.
**Stock is bare too:** 76% of part references are at zero in the Paris warehouse and 97% in Lyon.
**Quick win:** about €9k of well-chosen parts, mostly water valves, could avoid up to 450 return visits a year, about 11% of those caused by a missing part. This fits under the €10k limit.
**Skills:** junior technicians leave 9.6% of breakdowns unresolved, against 2.3% for seniors.

### 5. Contracts that lapse in silence
**How:** 44% of contracts needing a signature were not renewed. 61% of those that lapsed have no renewal email. Many of these customers still call us, and now pay per visit, which offsets part of the loss.
**Why:** one person must remember each date.

### 6. Replacement notes never quoted
**How and why:** see A. The note sits in free text that no one is assigned to read.

### 7. Legal leak checks never offered
**How:** about 3,300 machines of active customers without a contract are due a check by law, with none in date. In Lyon 37% of machines concerned have no gas quantity on file.
**Why:** nobody owns the list. Real sales would be a fraction of the ceiling. Winter has the hours to do them.

### 8. Work never invoiced
**How:** Paris €22k and Lyon €47k last year. This is the story everyone tells, including the CEO, and **it is not the main problem**.
**Why:** Lyon is on paper. In Paris the June 2025 app cut the invoice delay from 17 days to 2, and the loss fell with it.
**Traps:** 326 Paris visits are duplicated, and 1,721 Lyon invoices lack a job number. Ignoring either inflates this figure several times.

### 9. Customers chasing for news
**How:** a quarter of calls ask about a visit under way. 15% of all calls are missed.
**Why:** the agent does not have the arrival time, and neither does the dispatcher.

### 10 and 11. Wrong charges and missed warranties
**How:** 328 of 612 Lyon invoices checked on contract machines charge more than the contract allows. 142 warranty claims were never filed in time.
**Why:** the contract and installation date are not in front of the person who needs them.

### 12. Two pairs of Lyon technicians share the same initials
**How:** 22% of Lyon visits are signed DDE or LMA, and each code covers two people. One LMA repairs refrigeration, the other kitchens.
**Why it matters:** nobody can say who did the job, whose van the part came from, or who to send back. Cost unknown; using the employee number costs nothing.

### 13. Installations start before the deposit is paid
**How:** of 87 completed installations where the deposit was already due but unpaid on the visit day, 81 had the final balance paid late or still overdue. When the deposit had been paid, it was 39 of 122. €223k (€222,708 incl. VAT) of those deposits and balances was still open on 30 November.
**Why:** our inference, not proven, is that nobody shows the installation team the payment status.
**Caveats:** this cash is already counted inside bottleneck 1. One analysis, not re-checked by a second. There is no evidence that paying first was a rule, and the savings from an alert are unknown.

## What people say, and what the data shows

| Claim | Data |
|---|---|
| "80%" or "9 out of 10" fixed first time | 69% |
| Lyon has "half as many return visits" | The same: 34 per 100 breakdowns in both |
| "Our quotes go out in 48 hours" | 17% do |
| "We bill everything" | Nearly true in Paris, not in Lyon |
| Lyon is "more profitable than Paris" | Not supported (see below) |
| "Half of calls ask when the technician is coming" | About a quarter, or a third of calls with a reason |
| "On Mondays we lose one call out of three" | True: 32% |

## Tested and not supported: do not pitch

- Skipped preventive visits cause more breakdowns.
- Late invoices make customers pay later.
- Return visits make customers drop their contract.
- Jobs are abandoned. Almost all get finished; the waste is in the chasing.
- Installations or equipment sales go uninvoiced. All 906 projects accepted up to 26 September 2026 were billed.
- A contract plan or restaurant chain loses money overall.

## Still unknown

- True profit per site is still unknown, but the available evidence does not support the claim that Lyon is more profitable. On repairs and contracts, after technician wages and parts, Paris keeps about 52% and Lyon about 34% (last year; excludes overhead and shared services).
- Whether the 48 planned visits are real duplicates or an export artefact. In practice: confirm with the customer before cancelling.
- The number of customers lost because of the August wait is unknown.

## Corrected since version 1

- Paris unbilled work was overstated (€92k a year); duplicates and contract cover are now removed.
- The example of a part "waiting on the shelf" was a job already done. Of 15 such jobs, 7 still hold.
