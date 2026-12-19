// Privacy gateway: pseudonymisation + data minimisation. Everything an AI model sees goes through here.
// Wording: this supports GDPR steps. It is NOT "GDPR compliant" and NOT "anonymous". The data set is synthetic.
export type TokenKind = "PERSON" | "CLIENT" | "EMAIL" | "PHONE" | "ADDRESS" | "SIRET" | "IBAN";

/** One run = one map real<->token, kept in server memory only. Never log it, never send it. */
export type Run = { readonly id: string };
/** One replacement, in text order. start/end index the ORIGINAL text, outStart/outEnd the masked text. For the scramble animation. */
export type Replacement = { start: number; end: number; type: TokenKind; token: string; outStart: number; outEnd: number };
export type MaskResult = { text: string; masked: number; kinds: Partial<Record<TokenKind, number>>; replacements: Replacement[] };
/** For the UI: what the AI saw next to what the human sees, plus counts. */
export type PrivacyView = { seen: string; shown: string; masked: number; kinds: Partial<Record<TokenKind, number>>; note: string };

import * as impl from "./engine.ts";

/** Start a run (one investigation or one conversation). */
export const newRun = (): Run => impl.newRun();
/** Real text -> text with typed tokens (CLIENT_1, PERSON_2, EMAIL_1...). Same real value gives the same token in a run. */
export const mask = (text: string, run: Run): MaskResult => impl.mask(text, run);
/** Mask every string inside any JSON value (tool results). */
export const maskDeep = <T>(value: T, run: Run): T => impl.maskDeep(value, run);
/** Tokens -> real values, for the human's screen only. Tokens the model invented are removed. */
export const unmask = (text: string, run: Run): string => impl.unmask(text, run);
/** Data minimisation: keep only the columns a tool's question needs. */
export const minimise = <T extends Record<string, unknown>>(rows: T[], columns: readonly (keyof T & string)[]): Partial<T>[] => impl.minimise(rows, columns);
/** Data for GET /api/privacy/view. */
export const view = (real: string, run: Run): PrivacyView => impl.view(real, run);
/** The only door to a model: masks the prompt, calls `send`, unmasks the answer for the screen. */
export const throughGateway = (prompt: string, run: Run, send: (maskedPrompt: string) => Promise<string>): Promise<{ answer: string; answerMasked: string; masked: number }> => impl.throughGateway(prompt, run, send);
/** True if this phone number or email belongs to a contact in the Brévane data (can never be messaged). */
export const isBlockedContact = (value: string): boolean => impl.isBlockedContact(value);
export { exchanges, knownLoaded } from "./engine.ts";
export { fill, VARIABLES, listVariables } from "./fill.ts";
export type { FillResult, FillSegment, VariableName } from "./fill.ts";
export const isBlockedHash = (hash: string): boolean => impl.isBlockedHash(hash);
export const privacyReady = (): boolean => impl.privacyReady();
export { PrivacyUnavailable } from "./engine.ts";
