# Bottlenecks found at Brévane

**Version 1, 19 Dec 2026, 10:40. First pass: one analyst's queries. Four independent analyses are running to confirm or correct these numbers.**

Source: the Brévane data room, 1 Dec 2024 to 30 Nov 2026 (24 months). Yearly figures are annualised. The data is synthetic.
The target set by the court process is about **€1M a year of better net result**, with no hiring, no firing and no spend above €10k.

## The bigger picture

**Brévane does the work, then loses track of the job at each handoff.** One breakdown becomes a call, a visit, a part, a return
visit, a quote and an invoice, in up to six tools. Nothing carries the job from one step to the next, so people do it by phone and memory.

Three facts point to handoffs, not to lack of effort or staff:

1. **A part already in the warehouse takes as long as a part ordered from a supplier: 5.3 days to the return visit in both cases.**
   The wait is not for the part. Dispatcher: "I never know when the part arrives."
2. **When Paris jobs became digital (2 June 2025), unbilled out-of-contract work fell from about 10-12% to about 3% at once.**
   Time from visit to invoice fell from 17 days to 1.5. Lyon is still on paper, at 17 days.
3. **A visit that ends with "part to order" is followed by about 4 times more calls from that customer in 14 days** (1.07 against 0.26
   for a fixed visit; Jan-Mar 2026 sample). One failure upstream becomes work for the phones and the dispatchers.

```mermaid
flowchart LR
  A[Breakdown] --> B[Visit without the right part<br/>31% not fixed first time]
  B --> C[Part ordered or in stock<br/>nobody tells the dispatcher]
  C --> D[Return visit 5.3 days later]
  C --> E[Customer calls: when are you coming?]
  E --> F[Phones saturated<br/>about 1 call in 3 missed Monday 8-10h]
  F --> E
  D --> G[Fewer hours for paid work,<br/>preventive visits and checks]
  B --> H[Quote needed, sent late]
  D --> I[Report late or lost: not invoiced]
```

## The bottlenecks

Do not add this column up: some lines overlap, and they mix revenue, cost and cash.

| # | Bottleneck | Cost | Type | Confidence |
|---|---|---|---|---|
| 1 | Quotes sent late | about €2.0M a year of quotes that might have been accepted; €0.4-0.6M margin if 20-30% | Revenue, potential | Medium: correlation |
| 2 | Overdue invoices | **€1.9M overdue incl. VAT**, €0.94M of it over 60 days | Cash, one-off | High |
| 3 | Repeat visits | about 9,500 hours a year, roughly €270k of wages | Capacity, not cash | High on hours |
| 4 | Contracts that lapse in silence | €306k a year of contracts lost, about €170k net | Revenue | High on count |
| 5 | Work done, never invoiced | about €160k a year (Paris €92k, Lyon €67k) | Result | Medium-high |
| 6 | Legal leak checks never offered | up to €476k a year at list price | Revenue, potential | Medium: upper bound |
| 7 | Customers chasing for news | at least 7,600 answered calls a year | Capacity | High |
| 8 | Premium response time not met | risk on about €625k a year of Premium contracts | Risk | Medium-high |
| 9 | Missed manufacturer warranties | at most about €20k a year in what can be traced | Result | Low: many parts untraceable |

### 1. Quotes sent late
- **What:** quotes sent within 2 days are accepted 42% of the time. After 12 days, 26%.
- **How it shows:** the pattern holds for small, medium and large quotes. The sales rep still says "48 hours"; only about 17% go out within 2 days.
- **Why:** three assistants type every quote. Requests arrive "on a scrap of paper or a note in the report". Delays jump to 11 days in July-August.
- **Cost method:** bring later quotes to the 0-2 day acceptance rate for the same type of job. Speed may not be the only cause, so treat it as a ceiling.

### 2. Overdue invoices
- **What:** €1.49M overdue in Paris and €0.42M in Lyon at 30 November.
- **How it shows:** 734 overdue Paris invoices worth €643k have **never had a reminder**.
- **Why:** one person chases both sites, one invoice at a time, largest first. Public and collective catering pays after about 75 days, others after about 43.

### 3. Repeat visits
- **What:** 69% of Paris breakdowns and 68% of Lyon ones are fixed on the first visit.
- **How it shows:** one visit in five is a return. Only 6% of the missing parts named in reports are in the standard van kit, and 11 of its 36 references are almost never used.
- **Why:** the kit dates from 2019. Today's failures are control boards, solenoid valves, pumps and compressors.
- **Cost method:** return hours (travel and work) at about €28 an hour. With no layoffs this is time to sell, not cash saved.

### 4. Contracts that lapse in silence
- **What:** 223 contracts signed since 2023 expired without renewal. 185 of those customers still had visits from us afterwards.
- **How it shows:** about 75% renew when the renewal email goes out, about 7% when it does not. No timely email was found for 173 of the 223.
- **Why:** since 2023 the customer must sign again. One person has to remember, and no tool warns them.
- **Cost method:** lost contract price, minus the extra visits those customers then pay for (about 45%).

### 5. Work done, never invoiced
- **What:** out-of-contract visits with no invoice after six weeks, which the accounting rule then writes off for good.
- **How it shows:** the CEO says "I'm sure we bill everything we do". Paris still misses about 3% with the app, and 18% of leak checks over the period.
- **Why:** lost or late paper in Lyon; in Paris, nothing compares finished visits with invoices.
- **Trap in the data:** 1,721 Lyon invoices have no job number. Without matching them by customer and date, Lyon's loss looks several times larger than it is.

### 6. Legal leak checks never offered
- **What:** about 3,300 machines without a contract hold enough refrigerant to need a yearly check and show none in date.
- **Why:** nobody owns the list. The quality manager rebuilds it by hand, two days every quarter. About 1,850 Lyon machines have no refrigerant charge recorded.
- **Limit:** €145 (Paris) or €135 (Lyon) for each machine. Real sales would be a fraction, and they need technician hours freed by bottleneck 3.

### 7. Customers chasing for news
- **What:** of answered calls with a useful reason, following up on a visit is the largest group. 30% have no reason recorded.
- **How it shows:** 15% of all calls are missed, about 31% on Monday between 8 and 10.
- **Why:** agents do not have the arrival time, so they call the dispatcher, who does not have it either.

### 8. Premium response time not met
- **What:** Premium promises 4 hours on urgent breakdowns. 37% get it. Customers with **no contract** get 34%.
- **Why:** the dispatcher assigns "by eye". Contract level plays no visible part.

### 9. Missed manufacturer warranties
- **What:** 224 parts fitted under warranty could be traced, and 69 were claimed.
- **Why:** "when I think of it". Small in euros, despite what several people suspect.

## Visible this week

Of 43 live jobs marked "waiting for part" for 1-5 December, **15 have that part in their own warehouse** according to the stock file.
Example: PLAN-2026-0007, an urgent job waiting for a fan, with 13 in stock in Gennevilliers. Stock may be reserved for other jobs; the file does not say.

## What people believe, and what the data shows

| Claim | Data |
|---|---|
| "80% fixed first time" (operations), "9 out of 10" (dispatcher) | 69% |
| Lyon: "half as many return visits as Paris" | The same: 34 returns per 100 breakdowns in both |
| "Our quotes go out in 48 hours" | About 17% do |
| "We bill everything we do" | No: see bottleneck 5 |

## Not settled yet

- Whether Lyon is more profitable than Paris: no cost split by branch exists.
- Lyon customers under contract billed by mistake: seen, not yet costed.
- Effect of skipped summer preventive visits on later breakdowns.
