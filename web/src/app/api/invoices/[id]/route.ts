import { getInvoice } from "@/lib/approved-files";
import { fail, guard } from "../../_util";

const check = guard(60);
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const error = check();
  if (error) return error;
  const file = getInvoice((await params).id);
  if (!file) return fail("Projet introuvable ou expiré.", 404);
  const { invoicePdf } = await import("@/lib/invoice-pdf");
  const pdf = await invoicePdf(file.proposal, file.at);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="projet-facture.pdf"',
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
