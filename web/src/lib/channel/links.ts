// Part C without any key: build wa.me / mailto links in the browser. The typed number or address is NOT sent to our server;
// only a one-way hash goes to /api/channel/check to learn whether it belongs to a Brévane contact (those can never be messaged).
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
const K = Uint32Array.from("428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2".split(" ").map((h) => parseInt(h, 16)));
/** Small synchronous SHA-256 (crypto.subtle does not exist on plain http pages). */
export function sha256hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const l = bytes.length, total = (((l + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(total); buf.set(bytes); buf[l] = 0x80;
  const dv = new DataView(buf.buffer); dv.setUint32(total - 4, (l * 8) >>> 0); dv.setUint32(total - 8, Math.floor((l * 8) / 2 ** 32));
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = w[i - 15]!, b = w[i - 2]!; w[i] = (w[i - 16]! + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7]! + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H as unknown as number[] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0]! + a) >>> 0; H[1] = (H[1]! + b) >>> 0; H[2] = (H[2]! + c) >>> 0; H[3] = (H[3]! + d) >>> 0; H[4] = (H[4]! + e) >>> 0; H[5] = (H[5]! + f) >>> 0; H[6] = (H[6]! + g) >>> 0; H[7] = (H[7]! + h) >>> 0;
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}
/** Key used for the block list: lower-cased email, or "0"+last 9 digits for a phone. null if neither. */
export function contactKey(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(v)) return v;
  const d = v.replace(/\D/g, "");
  return d.length >= 9 && d.length <= 15 ? "0" + d.slice(-9) : null;
}
export const contactHash = (value: string): string | null => { const k = contactKey(value); return k ? sha256hex("kaoly-contact:" + k) : null; };
/** International digits for wa.me: French numbers (0X..., +33, 0033) -> 33X...; other countries must start with + or 00. */
export function waDigits(raw: string): string | null {
  const t = raw.trim(); const d = t.replace(/\D/g, "");
  let n: string;
  if (t.startsWith("+")) n = d; else if (d.startsWith("00")) n = d.slice(2); else if (d.startsWith("0") && d.length === 10) n = "33" + d.slice(1); else return null;
  return n.length >= 9 && n.length <= 15 ? n : null;
}
export const waLink = (number: string, text: string): string | null => { const n = waDigits(number); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null; };
export const mailtoLink = (to: string, subject: string, body: string): string | null =>
  /^[^\s@,;?&]+@[^\s@,;?&]+\.[A-Za-z]{2,}$/.test(to.trim()) ? `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
