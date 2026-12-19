"use server";

import { z } from "zod";
import { mask, newRun } from "@/lib/privacy";

/** This is the local document preview. Model calls have their own gateway
 * on the investigation server. No customer text goes in URLs or logs. */
export async function prepareDocument(
  sender: string,
  text: string,
  subject = "",
) {
  const fields = z
    .tuple([z.string().max(300), z.string().max(3000), z.string().max(300)])
    .parse([sender, text, subject]);
  const run = newRun();
  const name = mask(fields[0], run);
  const heading = mask(fields[2], run);
  const body = mask(fields[1], run);
  // Sender is a structured field, not free text: always remove the whole
  // field, even without the local dictionary or on a partial match.
  return {
    sender: fields[0] ? "[CUSTOMER_NAME]" : "",
    token:
      name.masked === 1 &&
      name.replacements[0].start === 0 &&
      name.replacements[0].end === sender.length
        ? name.text
        : "[CUSTOMER_NAME]",
    heading,
    body,
    count: Number(Boolean(fields[0])) + heading.masked + body.masked,
  };
}
