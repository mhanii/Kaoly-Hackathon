#!/usr/bin/env python3
"""Run inside `odoo shell -d kaoly --no-http`.
Idempotently:
  1. Sets admin password from env ODOO_ADMIN_PASSWORD (never printed).
  2. Sets company name to Brevane (if still default My Company).
  3. Loads the 60 queue customers from env CUSTOMERS_JSON (no emails, no phones).
  4. Generates a JSON-2 API key named 'kaoly-app' if requested and writes it to API_KEY_OUT (never printed).
"""
import json
import os
import sys
from pathlib import Path

# Note: `env` is provided by `odoo shell`
admin = env.ref("base.user_admin")
adm_pw = os.environ.get("ODOO_ADMIN_PASSWORD", "").strip()
if adm_pw:
    admin.sudo().write({"password": adm_pw})
    print("Admin password updated (not printed).")

company = env.company.sudo()
if company.name in ("My Company", "YourCompany"):
    company.write({"name": "Brévane"})
    print("Company name set to Brévane.")

customers_path = os.environ.get("CUSTOMERS_JSON", "")
if customers_path and Path(customers_path).exists():
    customers = json.loads(Path(customers_path).read_text(encoding="utf-8"))
    Partner = env["res.partner"].sudo()
    created = 0
    existing = 0
    for c in customers:
        name = (c.get("name") or "").strip()
        ref = (c.get("ref") or "").strip()
        city = (c.get("city") or "").strip()
        agency = (c.get("agency") or "").strip()
        if not name:
            continue
        found = Partner.browse()
        if ref:
            found = Partner.search([("ref", "=", ref)], limit=1)
        if not found:
            found = Partner.search([("name", "=", name)], limit=1)
        if found:
            existing += 1
            continue
        vals = {
            "name": name,
            "is_company": True,
            "customer_rank": 1,
        }
        if ref:
            vals["ref"] = ref
        if city:
            vals["city"] = city
        branch = "Lyon (Vénissieux)" if agency == "Vénissieux" else "Paris (Gennevilliers)" if agency else ""
        if branch:
            vals["comment"] = f"Brévane branch: {branch}. Synthetic demo record — no email or phone stored."
        Partner.create(vals)
        created += 1
    print(f"Customers loaded: created={created}, existing={existing}, total_input={len(customers)}")

api_key_out = os.environ.get("API_KEY_OUT", "").strip()
if api_key_out:
    ApiKeys = env["res.users.apikeys"].with_user(admin).sudo()
    old = ApiKeys.search([("user_id", "=", admin.id), ("name", "=", "kaoly-app")])
    if not old:
        # Check signature of _generate in Odoo 20
        try:
            key = env["res.users.apikeys"].with_user(admin)._generate(
                scope="rpc",
                name="kaoly-app",
                expiration_date=False,
            )
        except TypeError:
            key = env["res.users.apikeys"].with_user(admin)._generate(
                None,
                "kaoly-app",
                False,
            )
        out = Path(api_key_out)
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(key)
        print("API key generated and written to API_KEY_OUT (not printed).")
    else:
        print("API key 'kaoly-app' already exists; skipping.")

env.cr.commit()
print("Committed.")
