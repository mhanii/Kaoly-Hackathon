// Frozen before tuning. Score exact outcome, duration, quote and question presence.
import { readRules } from "../src/lib/rules.ts";
const groups = [
  ["fixed",90,false,false,[
    "Terminé, une heure trente sur site.",
    "Après 1h30 ça marche.",
    "Tout est réparé, quatre-vingt-dix minutes.",
    "Remis en service après 90 mn.",
    "Intervention finie en une heure et demie.",
  ]],
  ["part_needed",undefined,false,true,[
    "Il me manque la pièce pour finir.",
    "On n'a pas la pièce en stock.",
    "Pièce à commander, je reviens mardi.",
    "Pas la bonne référence dans le camion.",
    "En attente de la pièce.",
  ]],
  ["unknown",undefined,false,true,[
    "La machine date de 2001.",
    "Vieille vitrine, à surveiller.",
    "Un devis serait utile ?",
    "Je repasserai jeudi.",
    "Équipement fatigué, aucun changement prévu.",
  ]],
  ["fixed",undefined,true,true,[
    "Réparé mais prévoir le remplacement de la vitrine.",
    "Ça marche, je recommande de changer le frigo.",
    "Remis en route, il faudrait la changer.",
    "Essais OK, devis de remplacement à préparer.",
    "Tout refroidit, armoire à remplacer.",
  ]],
  ["fixed",undefined,false,true,[
    "Réparé, pas de devis à prévoir.",
    "Ça marche, rien à remplacer.",
    "Remis en service, vieux meuble mais on le garde.",
    "OK, le client refuse de changer le frigo.",
    "Réglé, pas besoin de changer la machine.",
  ]],
  ["not_fixed",undefined,false,false,[
    "Toujours en panne après essais.",
    "Ça ne fonctionne pas.",
    "La panne persiste malgré le reset.",
    "Pas encore réparé.",
    "La chambre ne refroidit toujours pas.",
  ]],
];
let correct = 0;
for (const [outcome, minutes, quote, question, notes] of groups) {
  for (const note of notes) {
    const f = readRules(note,{kind:"depannage"},[]);
    if (f.outcome===outcome && f.minutesOnSite===minutes && !!f.replacementAdvised===quote && !!f.missing.length===question) correct++;
    else console.log(note, f);
  }
}
console.log(correct + "/30");
