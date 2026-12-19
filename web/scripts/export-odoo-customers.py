#!/usr/bin/env python3
"""Select ~60 real customers from the queue (dispatch + quotes + billing + renewals + reminders).
Outputs JSON array with NO emails and NO phone numbers."""
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
queue = json.loads((ROOT / "src" / "brevane" / "queue.json").read_text(encoding="utf-8"))
plan = json.loads((ROOT / "src" / "brevane" / "plan.json").read_text(encoding="utf-8"))

customers: dict[str, dict] = {}

def add(name: str, agency: str | None = None, ref: str | None = None, city: str | None = None):
    name = (name or "").strip()
    if not name or name.lower() == "account to verify":
        return
    if name not in customers:
        customers[name] = {
            "name": name,
            "agency": agency or "",
            "ref": ref or "",
            "city": city or "",
        }
    else:
        if ref and not customers[name]["ref"]:
            customers[name]["ref"] = ref
        if city and not customers[name]["city"]:
            customers[name]["city"] = city
        if agency and not customers[name]["agency"]:
            customers[name]["agency"] = agency

# 1. Put PLAN-2026-0008 (Fratelli demo case) first, then top already_done dispatch visits
dispatch = [j for j in plan["jobs"] if any(c["kind"] == "already_done" for c in j["checks"])]
dispatch.sort(key=lambda j: (0 if j["id"] == "PLAN-2026-0008" else 1, j["id"]))
for j in dispatch[:15]:
    add(j["client"]["name"], j.get("agency"), j["client"].get("ref"), j["client"].get("city"))

# 2. Top quotes (most recent first, matching queue.ts sort)
quotes = sorted([r for r in queue if r["group"] == "quotes"], key=lambda r: r["date"], reverse=True)
for r in quotes:
    if len(customers) >= 27:
        break
    add(r["client"], r.get("agency"))

# 3. Top billing (highest amount first)
billing = sorted([r for r in queue if r["group"] == "billing"], key=lambda r: r["amount"] or 0, reverse=True)
for r in billing:
    if len(customers) >= 38:
        break
    add(r["client"], r.get("agency"))

# 4. Top renewals (soonest expiry first)
renewals = sorted([r for r in queue if r["group"] == "renewals"], key=lambda r: r["date"])
for r in renewals:
    if len(customers) >= 49:
        break
    add(r["client"], r.get("agency"))

# 5. Top reminders (highest overdue total first)
totals = Counter()
for r in queue:
    if r["group"] == "reminders":
        totals[r["client"]] += r["amount"] or 0
reminders = sorted([r for r in queue if r["group"] == "reminders"], key=lambda r: (-totals[r["client"]], r["client"]))
for r in reminders:
    if len(customers) >= 60:
        break
    add(r["client"], r.get("agency"))

print(json.dumps(list(customers.values()), ensure_ascii=False, indent=2))
