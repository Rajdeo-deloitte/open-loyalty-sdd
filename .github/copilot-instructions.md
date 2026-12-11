# Repository instructions for GitHub Copilot

## Project constraints

- Read `README.md` and the relevant files in `.specify/` before making product changes. Treat `.specify/constitution.md` and `.specify/spec.md` as binding; follow `.specify/tasks.md` for scope and acceptance evidence.
- The repository is a local reference demo, not a production-ready system. Do not claim production readiness or invent unresolved security-, tenant-, privacy-, ledger-, or BPCL-specific behavior.
- Keep loyalty eligibility, campaign outcomes, authorization, and wallet effects server-authoritative. The browser must not choose outcomes or access the database.
- Make focused changes, preserve current API contracts and working demo journeys, and add tests for behavior changed.

## Customer portal design source

- Figma file: [BPCL B2C Rewards](https://www.figma.com/design/EQZf5PoLkP4OeNxF0sNn0P/BPCL-B2C-Rewards?node-id=1687-10287)
- Implement the mobile customer portal frames named **Before spin V2** (360×991), **Spin overlay**, and **Spin - card** (360×787). No desktop Before spin frame is available; preserve the existing desktop portal unchanged.
- Before coding, inspect the accessible frames, supplied design board, component states, typography, spacing, colors, assets, and motion. The Figma file is view-only; do not assume unavailable Dev Mode details.
- If the Figma file or any required frame cannot be accessed, stop and request an accessible link, export, or screenshots. Do not guess missing visual details or substitute the existing demo appearance for the design.

## Implementation and verification

- Use TypeScript and the existing Next.js App Router, CSS, API client, and authentication patterns. Do not add a dependency unless the design cannot be implemented with existing tools and the reason is stated.
- Keep screen visuals separate from API/business behavior. Continue using the authenticated backend for campaign state and play outcomes; preserve idempotency and error/retry behavior.
- Match the supplied mobile frames at their viewport sizes. Verify keyboard navigation, visible focus, reduced-motion behavior, and no horizontal overflow; confirm the existing desktop portal remains unchanged at a desktop width.
- Run the narrowest applicable tests and typecheck/build. Report commands and results, note any inaccessible Figma references, and do not mark acceptance criteria done without their checks.
