import type { Proposal } from "@/lib/types";
// Only display labels change language. Original source rows, customer letters
// and the proposal passed for verification are never translated or modified.
export function equipment(name: string) {
  return (
    (
      {
        "Chambre froide positive": "Chilled room",
        "Machine à glaçons": "Ice machine",
        "Armoire réfrigérée": "Refrigerated cabinet",
        "Vitrine réfrigérée": "Display fridge",
        "Saladette / table réfrigérée": "Refrigerated prep table",
        "Lave-vaisselle à capot": "Hood dishwasher",
        "Chambre froide négative": "Walk-in freezer",
        "Groupe de condensation": "Condensing unit",
        "Hotte d'extraction": "Extractor hood",
        "Four mixte": "Combi oven",
        "Cellule de refroidissement": "Blast chiller",
        "Fourneau / plaque": "Stove",
      } as Record<string, string>
    )[name] ?? name
  );
}

const parts: Record<string, string> = {
  "Compresseur hermétique": "Hermetic compressor",
  "Électrovanne d'arrivée d'eau": "Water inlet valve",
  "Recharge fluide frigorigène (kg)": "Refrigerant refill (kg)",
  "Ventilateur condenseur": "Condenser fan",
  "Détendeur thermostatique": "Thermostatic expansion valve",
  "Régulateur électronique / carte de commande": "Controller / control board",
  "Pompe de vidange": "Drain pump",
  "Condensateur de démarrage": "Start capacitor",
  "Contacteur / relais": "Contactor / relay",
  "Générateur de vapeur / résistance four": "Steam generator / oven heater",
  "Joint de porte magnétique": "Magnetic door seal",
  "Moteur d'extraction": "Extractor motor",
  "Ventilateur évaporateur EC": "EC evaporator fan",
  "Surchauffeur / chaudière": "Booster heater / boiler",
  "Filtre déshydrateur": "Filter drier",
  "Résistance de dégivrage": "Defrost heater",
};
export function part(label: string) {
  const prefix = Object.keys(parts).find((k) => label.startsWith(k));
  return prefix ? (parts[prefix] + label.slice(prefix.length)).trim() : label;
}
export function fieldRule(p: Proposal) {
  const rules: Record<string, string> = {
    "R-PIECE-ABSENTE":
      "No stock at the branch or in the van. Order before scheduling a return.",
    "R-PIECE-EN-STOCK":
      "The local warehouse has the part. A return can be scheduled.",
    "R-CONTRAT-ECHU":
      "Confirm the visit or agree a price before dispatching without an active contract.",
    "R-FACTURE-2026":
      "2026 rates: fixed travel, labour in half hours (one hour minimum), parts at catalogue price. No extra travel charge on a return.",
    "R-CONTRAT-COUVERTURE":
      "Travel is covered. Confort and Premium cover labour. Premium covers parts. Never bill travel twice.",
    "R-CLOTURE":
      "The technician reports the fault resolved. The job can be closed.",
    "R-DEVIS-REMPLACEMENT":
      "A replacement recommendation triggers a draft. Sales must set the price.",
    "R-COMMANDE-PIECE":
      "Reserve a known part locally or order it if unavailable.",
    "R-GARANTIE":
      "File within 60 days of replacement. Purchase cost plus €65 labour, excluding tax. Consumables excluded.",
    "R-CLIENT-ABSENT":
      "If the customer is absent, charge travel only when there is no contract.",
  };
  return rules[p.rule.id] ?? p.rule.text;
}
