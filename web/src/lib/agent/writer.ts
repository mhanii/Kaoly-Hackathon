// No model call or customer values here. The gate resolves the placeholders and signs the reply.
export function replyTemplate(kind: "invoice" | "visit" | "general"): string {
  const body = {
    invoice: "Merci pour votre message au sujet de la facture {{invoice.number}}. Nous vérifions les frais facturés ainsi que les interventions précédentes. Toute régularisation reste soumise à validation.",
    visit: "Pouvez-vous nous confirmer par téléphone que votre équipement fonctionne à nouveau ? Nous maintenons le passage prévu dans l’attente de votre confirmation.",
    general: "Merci pour votre message. Nous vérifions votre dossier.",
  }[kind];
  return `Bonjour {{contact.name}},\n\n${body}\n\nBien cordialement,\n{{company.name}}`;
}
