// No model call or customer values here. The gate resolves the placeholders and signs the reply.
export function replyTemplate(kind: "invoice" | "visit" | "general"): string {
  const body = {
    invoice: "Thank you for getting in touch about invoice {{invoice.number}}. We’ll review the charges and check earlier visits for the same issue. Any adjustment needs approval.",
    visit: "Could you confirm by phone whether your equipment is working again? We’ll keep your visit on the schedule until we hear from you.",
    general: "Thank you for your message. We’ll review your case and get back to you.",
  }[kind];
  return `Hello {{contact.name}},\n\n${body}\n\nKind regards,\n{{company.name}}`;
}
