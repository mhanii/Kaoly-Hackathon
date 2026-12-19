"""Reproduce the review queue from the local synthetic export. No free-text notes or addresses."""
import datetime as dt
import json
import math
import os
import re
import sqlite3
from pathlib import Path

web = Path(__file__).resolve().parents[1]
db = sqlite3.connect(f"file:{os.getenv('BREVANE_DB', web.parent / 'data/brevane.db')}?mode=ro", uri=True)
q = db.execute
today = dt.date(2026, 12, 1)
names = dict(q('select id_client,raison_sociale from clients_idf_sellsy union all select Code,Nom from clients_lyon_ebp'))
rows = []


def add(group, key, client, date, amount=None, **extra):
    rows.append(dict(group=group, id=key, client=names[client], agency='Vénissieux' if client.startswith('411LY') else 'Gennevilliers',
                     date=date[:10], amount=amount, **extra))


linked = set(r[0] for r in q('select intervention_liee from devis'))
for table, query in [
    ('interventions_idf', "select intervention_id,client_ref,debut_intervention,compte_rendu from interventions_idf where type='preventive' and statut='terminee'"),
    ('interventions_lyon', "select [N° bon],[Code client],[Date interv_iso],Observations from interventions_lyon where Type='PREV' and Etat='TERMINEE'"),
]:
    notes = {key: (client, date, note) for key, client, date, note in q(query)}
    for key, (client, date, note) in notes.items():
        match = re.search(r'armoire ancienne, pr[ée]voir remplacement', note or '', re.I)
        if date and date < '2026-09-01' and match and key not in linked:
            add('quotes', key, client, date, source=table, excerpt=match.group())

parts = dict(q('''select intervention_id,sum(quantite*prix_vente_ht) from pieces_utilisees
                  join catalogue_pieces on ref=ref_piece group by intervention_id'''))
checked = 0
for key, client, date, charged, visit, kind, duration, equipment, contract, plan in q('''
  select f.[N° pièce],i.[Code client],f.Date_iso,f.[Total HT],i.[N° bon],i.Type,i.Durée,
         e.equipement_id,c.contrat_id,c.formule
  from interventions_lyon i join factures_lyon_ebp f on i.[N° bon]=f.[Réf. bon]
  join parc_equipements e on e.equipement_id=i.Matériel
  join contrats_maintenance c on c.contrat_id=e.contrat_id
  where i.Etat='TERMINEE' and i.Type in ('DEP','RETOUR','CTRL FLUIDE')
  and substr(i.[Date interv_iso],1,10) between c.date_debut and coalesce(c.date_fin,'2099-12-31')
'''):
    checked += 1
    minutes = int(duration) if 'h' not in duration else sum(int(n)*k for n,k in zip(duration.split('h'),(60,1)))
    labour = 43 * max(2, math.ceil(minutes/30)) if kind == 'DEP' and plan == 'Essentiel' else 0
    due = round(labour + (0 if plan == 'Premium' else parts.get(visit, 0)), 2)
    if charged - due > .02001:
        add('billing', key, client, date, round(charged-due,2), charged=charged, due=due,
            visit=visit, equipment=equipment, contract=contract, plan=plan, labour=labour)

# Verify the anniversary against lapsed express contracts with recorded renewals.
print('Matched ends / known renewals / all lapsed', q("""select sum(date(dernier_renouvellement,'+1 year','-1 day')=date_fin),
 count(dernier_renouvellement),count(*) from contrats_maintenance where statut='échu non renouvelé'""").fetchone())
notices = {}
for subject, date in q("select objet,date from courriels where objet like '%renouvel%'"):
    for ref in re.findall(r'CT-(?:IDF|LY)-\d+', subject):
        notices[ref] = max(notices.get(ref,''),date[:10])
for key, client, start, end, price, plan in q("""select contrat_id,client_ref,coalesce(dernier_renouvellement,date_debut),
 date(coalesce(dernier_renouvellement,date_debut),'+1 year','-1 day'),prix_annuel_ht,formule
 from contrats_maintenance where reconduction='expresse' and statut='actif' and date_fin is null"""):
    if end >= today.isoformat() and notices.get(key,'') < start:
        add('renewals', key, client, end, price, start=start, plan=plan)

for key, client, due, total in q("""select numero,client_ref,date_echeance,montant_ttc from factures_idf_sage
 where date_reglement is null and nb_relances=0 and date_echeance<'2026-12-01'
 union all select [N° pièce],[Code client],Echéance_iso,[Total TTC] from factures_lyon_ebp
 where [Réglée le_iso] is null and Relances='0' and Echéance_iso<'2026-12-01'"""):
    if not client:
        names[key] = 'Account to verify'
    add('reminders', key, client or key, due, total)

assert len({r['id'] for r in rows}) == len(rows)
print('Lyon checked', checked)
for group in ['quotes','billing','renewals','reminders']:
    selected = [r for r in rows if r['group']==group and (group!='renewals' or r['date']<'2027-01-30')]
    print(group,len(selected),round(sum(r['amount'] or 0 for r in selected),2))
(web / 'src/brevane/queue.json').write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':'))+'\n')
