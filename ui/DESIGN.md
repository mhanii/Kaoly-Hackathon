# DESIGN.md — Clean Hackathon UI (Zero Slop)

> Mandatory reading before creating or editing any file in `ui/`.

## 1. Visual Direction (Commit 100% to ONE, never mix)

- **Direction A — Soft Operational Precision (Default for B2B / CEO Operational Cockpit):**
  - Off-white canvas (`#FAFAFA`), pure-white elevated cards (`#FFFFFF`) with crisp `1px solid rgba(0, 0, 0, 0.06)` hairline borders, tactile pill controls, generous whitespace, high-density readable tables/diffs.
  - Reference craft: **Cal.com (`coss ui`), Linear, Stripe, Apple, Minimal Gallery**.
- **Direction B — Editorial Hero (Only if landing/hero view exists):**
  - Full-bleed WebGL fluid shader (`@paper-design/shaders-react` / `@shadergradient/react`), tight-tracked condensed display headline (`-0.04em`), subtle `backdrop-blur-md bg-white/75` chrome, micro monospace metadata (`11px` uppercase).
  - Reference craft: **Godly, Framer**.

## 2. Strict Color Tokens

- **Canvas:** `#FAFAFA`
- **Surface:** `#FFFFFF` with `1px solid rgba(0, 0, 0, 0.06)` (no heavy shadows)
- **Ink Primary:** `#0A0A0A`
- **Ink Secondary:** `#525252`
- **Ink Muted:** `#8A8A8A`
- **Accent:** **ONE** intentional accent color max (max 2 focal spots per viewport) + semantic status pills only (`emerald` for verified/pass, `amber` for human review, `red` for deterministic block/trap).
- **HARD BANS:**
  - NO purple/indigo/cyan "AI SaaS" gradients (`from-purple-500`, `to-indigo-600`, etc.).
  - NO dark-mode neon glows or blurred background blobs.
  - NO gradient text on headings.
  - NO default Tailwind `blue-500` buttons.

## 3. Typography & Spacing

- **Fonts:** Expressive clean sans (`Plus Jakarta Sans` / `Geist` / `Instrument Serif` for display) + `JetBrains Mono` for IDs, EUR leaks, rule diffs, latency, and audit hashes.
- **Hierarchy:** Tight headline tracking (`-0.03em` to `-0.04em`), body `15px–16px` (`max-w-[65ch]`), micro-labels `11px` mono uppercase (`tracking-wider`).
- **Spacing:** `4px` base grid. Generous breathing room — never cram cards.

## 4. Preferred Component & Motion Arsenal

- **Base UI / Blocks:** `coss ui` (`coss.com/ui`, Base UI + Tailwind, `npx skills add cosscom/ui`), `shadcn/ui`, `Fragments UI` (`usefragments.com`, +MCP), `ReUI`, `Tailark`, `21st MCP`.
- **Micro-interactions:** `Motion Primitives` (`motion-primitives.com`), `Animate UI`, `Cult UI` — animate **state transitions only** (rule diff approval, deterministic trap halt, live agent step), never gratuitous scroll-reveals on every block.
- **Hero Shaders (optional, landing only):** `@paper-design/shaders-react` (`<MeshGradient />`, `<DotOrbit />`, `<Dithering />`), `@shadergradient/react`, `Unicorn Studio`.
- **Anti-Slop References:** `voltagent/awesome-design-md`, `pbakaus/impeccable`, `Leonxlnx/taste-skill`, `nextlevelbuilder/ui-ux-pro-max-skill`.
- **Icons:** `lucide-react` or `@phosphor-icons/react` (`1.5px` stroke). **ZERO emojis as UI icons.**

## 5. Hard Anti-Slop Rules (Instant Fail if Violated)

1. **NO** eyebrow pill badges above every section heading.
2. **NO** generic 3-column bento of identical cards (icon box + title + 2 lines).
3. **NO** fake stats (`"10,000+ users"`), invented testimonials, or meaningless pulsing dots. Every EUR / hour metric shown **must** trace to the real Brévane dataset (with file/row provenance).
4. **NO** corporate buzzwords (`"revolutionary"`, `"seamless"`, `"unlock"`, `"supercharge"`, `"next-gen"`). Use concrete operational verbs (`"Blocked: missing part reservation"`, `"Approve Rule Diff"`, `"Recovered €160k/yr"`).
5. **NO** raw JSON dumps or developer debug clutter on stage views — render structured human-readable diffs and source citations.
6. **NO** login wall on the hosted demo URL (hard submission rule).
7. **Visual Verification Loop:** Inspect rendered desktop (`1440x900`) and mobile (`390x844`) viewports in a real browser (e.g. Playwright MCP) before marking any UI task done.
