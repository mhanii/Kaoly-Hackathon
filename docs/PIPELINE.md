# Pipeline

State at 12:00, 19 Dec 2026. "Works" means tested on the merged branch `build`; "next" is not built.

## 1. What happens inside the product

```mermaid
flowchart LR
  subgraph S["Sources: two branches that never merged"]
    P["Paris<br/>Sellsy, Sage, field app"]
    L["Lyon<br/>EBP, paper job sheets"]
  end
  S --> N["Clean and join<br/>dates, numbers, duplicates,<br/>missing job numbers"]
  N --> F["Find<br/>5 bottlenecks,<br/>each with its source rows"]
  V["Voice or text note"] --> R["AI reads<br/>facts only"]
  R --> G
  F --> G{"Company rules<br/>in code"}
  B["Company brain<br/>versioned settings"] --> G
  G -->|allowed| D["Agent drafts<br/>signed proposal"]
  G -->|not allowed| X["Blocked,<br/>with the reason"]
  D --> H{"Human<br/>approves?"}
  H -->|yes| A["Audit log"]
  H -->|no| A
  X --> A
  A -.->|next| O["Write a draft<br/>into the CRM (Odoo)"]
```

| Step | Works today | Limit |
|---|---|---|
| Clean and join | Scripts turn the 20 exports into small data files | Runs on our laptop, not on upload |
| Find | 48 visits that look done, 340 quote notes, 328 of 612 Lyon invoices, 32 renewals, 742 unpaid invoices never reminded | Fixed to Brévane's format |
| AI reads | French text, through rules; 30 of 30 on our own test sentences | Voice and the language model need a Gemini key; not tested live |
| Rules | Contract cover, price, warranty, duplicates, slots, stock | |
| Company brain | Plain sentence -> rule change -> effect on real cases -> approve or undo | Four settings; example values |
| Approve | Signed proposals; edited, forged or repeated ones are refused | No login: the approver's name is not verified |
| Audit log | Every reading, rule, decision and refusal | Stored in the visitor's browser, so it can be cleared |
| Write back | Nothing is sent or changed outside the app | |

## 2. How we built it

```mermaid
flowchart LR
  D["Brévane exports<br/>and 15 interviews"] --> I["4 independent analyses<br/>GPT Astra, Gemini Neon,<br/>Gemini, Claude Opus"]
  I --> C["Cross-check<br/>conflicts re-queried,<br/>our own errors corrected"]
  C --> S["Humans decide<br/>idea and spec"]
  S --> E["Engine<br/>Opus, then Astra"]
  S --> U["Interface<br/>Astra, Neon"]
  E --> M["Merge, 50+ tests,<br/>try to break it"]
  U --> M
  M -->|rejected by humans| U
  M --> W["Deploy<br/>kaoly.mhanii.com"]
```

Each agent has its own branch and folders. Humans chose the idea, changed the direction twice and rejected the first interface.

## 3. Backend, next

1. **Real CRM (Odoo).** An approved quote becomes a real draft in a private Odoo, carrying the audit reference.
2. **Shared, lasting state.** Database instead of the browser: several people on one queue, live updates, an audit log that shows any tampering.
3. **Bring your own export.** Drop a CSV, confirm how its columns map, see the first bottlenecks. This is Pablo's EUR 1 audit, working.
