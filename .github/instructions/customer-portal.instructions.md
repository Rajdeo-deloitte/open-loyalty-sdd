---
applyTo: "apps/web/src/app/portal/**"
---

# Customer portal: Figma implementation and Atomic Design

Use the repository's [Copilot instructions](../copilot-instructions.md) and the binding product requirements in `.specify/`.

## Figma scope

- Source: [BPCL B2C Rewards](https://www.figma.com/design/EQZf5PoLkP4OeNxF0sNn0P/BPCL-B2C-Rewards?node-id=1687-10287)
- Target frames: **Before spin V2**, **Spin overlay**, and **Spin - card**.
- The accessible target frames are the mobile screens **Before spin V2** (360×991), **Spin overlay**, and **Spin - card** (360×787). No desktop variant of **Before spin V2** was available; preserve the existing desktop portal unchanged.
- Inspect the supplied mobile frame dimensions, component states, spacing, typography, colors, imagery, and motion before implementation. Use actual Figma assets when available.
- If a required frame or responsive detail is unavailable, request it rather than making visual assumptions. Do not invent a desktop design.

## Atomic Design

Build the portal from a small, composable hierarchy:

1. **Tokens:** centralize repeated color, typography, spacing, radius, shadow, and motion values as CSS custom properties. Prefer existing project tokens where they match Figma.
2. **Atoms:** reusable primitives such as buttons, labels, badges, icons, and progress indicators.
3. **Molecules:** cohesive combinations such as a campaign summary, eligibility/progress row, prize indicator, or play action.
4. **Organisms:** larger functional sections such as the pre-spin campaign view, spin overlay, and scratch-card play surface.
5. **Templates/pages:** compose the screen states using the existing portal route and data flow.

Keep components at meaningful UI boundaries; do not create wrappers for every HTML element. Keep data fetching, API calls, and state transitions out of presentational atoms and molecules. Reuse shared components when their behavior and visual treatment genuinely match.

## Behavior and accessibility

- Preserve the current authenticated API integration and server-authoritative eligibility/outcome behavior. Never calculate prize odds, choose a result, or fabricate campaign state in the browser.
- Make the pre-play, active overlay, loading, result, error, and retry states clear and consistent with the designs and existing API behavior.
- Use semantic HTML, accessible names, keyboard-operable controls, visible focus, sufficient contrast, and reduced-motion support. Animation is presentation only and must not control or delay the backend result.
- Preserve unrelated portal journeys and avoid changing API contracts or admin screens for a customer-portal design task.

## Acceptance checks

- Compare the implemented mobile target frames against Figma at the supplied mobile sizes; verify the existing desktop portal remains unchanged.
- Verify overlay open/close and keyboard behavior, responsive layout, reduced motion, and no horizontal overflow.
- Run the relevant web typecheck/build and existing end-to-end demo flow; report the exact checks and any Figma access limitations.
