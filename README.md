# Physiology simulators

A library of interactive, physiologically-grounded organ simulations. Each one is
a live model — pure, deterministic, unit-tested — driving a particle-flow diagram
you can drag around and break.

```bash
npm run dev     # dev server
npm test        # model + geometry tests
npm run lint    # oxlint
npm run build   # typecheck + production build
```

## What's in it

**One Body** — heart, lungs and kidney on a single circuit. Twelve controls
across four groups, and the interesting drags are the ones that cross a group
boundary.

It is one model, not three sharing a canvas. Four couplings do that work, and
each is a place where breaking one organ shows up in another:

1. **One cardiac output.** The heart's output *is* pulmonary blood flow and *is*
   what perfuses the kidney. Drop the heart rate and mixed venous blood darkens —
   the tissues extract more from slower blood — while renal flow and GFR fall at
   the same time.
2. **The kidney sets bicarbonate.** Renal compensation for a respiratory problem
   scales with surviving GFR, and a failing kidney additionally cannot excrete
   its daily acid load. So chronic kidney disease drops the pH with perfectly
   normal lungs, and a CKD patient handles a ventilation problem far worse than a
   healthy one.
3. **Chemoreceptors close the loop.** Because the kidney can now cause an
   acidosis, the lungs get to compensate for it — deep fast breathing driven by
   pH, not CO₂. That is Kussmaul respiration, and it only exists because both
   organs are in the same model.
4. **Saturation colours the whole circulation**, renal artery included. Hold your
   breath and the kidney's blood supply goes dusky on screen.

### Layers

The **Show** chips in the rail toggle what's drawn: figure, heart, lungs,
kidney, bladder, beaker, labels. Hiding an organ takes its vessels, its
particles, its labels and its live callouts with it, so you can strip the plate
down to one system — lungs only, or the systemic circuit alone — and turning
labels off on top of that gives you something clean enough to screenshot.

It is **view only**. A hidden kidney is still filtering, still setting your
bicarbonate, still in the readouts. Hiding a vessel never changes the
circulation: grains keep flowing through it, they just aren't drawn, so one
crossing a hidden organ reappears on the far side exactly where it should be.
(That distinction matters — "hide kidney" and "kidney health 0%" sit two inches
apart in the rail and do very different things.)

The great vessels have no chip. The aorta, vena cava and systemic bed belong to
no single organ and are the spine the rest hangs off; hiding them would leave
the remaining organs floating unconnected.

Some things to try:

- **Hold your breath** (space). CO₂ climbs and the urge bar fills long before
  saturation moves — then the dissociation curve falls off its shoulder and the
  whole circulation goes violet.
- **Drag kidney health to 10%.** Bicarbonate collapses, pH follows, and the lungs
  start breathing harder on their own to defend it. Nothing respiratory was
  touched.
- **Turn chemoreceptor drive off** and do it again, to see the uncompensated
  version.
- **Drop the heart rate to 45.** Watch it reach the lungs *through the kidney*:
  low pressure → renal hypoperfusion → acid retention → compensatory
  hyperventilation.
- **Exercise without raising the heart rate.** The arterial side stays perfect
  while the venous side goes dark.

## Structure

```
src/
  app/        the shell — owns which simulation is mounted, nothing else
  engine/     simulation-agnostic machinery, shared by every sim
    flow.ts       flow-graph contract: segments, routing, per-kind draw styles
    particles.ts  the particle field — one draw call, generic in sim state
    paths.ts      centrelines + arc-length lookup, so motion is even on curves
    labels.ts     anatomical label plates and leader lines
    palette.ts    the house palette; a hue means the same thing in every sim
    math.ts       clamp / lerp / smoothstep / relax
    units.ts      branded number types (an MmHg is not an MlPerMin)
    sim.ts        the SimModule contract
  ui/         shared chrome: layout, switcher, sliders, stat grid, sparklines
  sims/
    registry.ts   the library — one line per simulation
    body/         heart + lungs + kidney, one model, one circuit
```

Inside `sims/body/`, `model.ts` is the whole physiology and `coupling.test.ts` is
the file to read second: it holds only the tests that would be meaningless in
either half alone, so it doubles as the specification for what "connected"
means here.

The engine knows nothing about kidneys or lungs. A `FlowGraph<S>` is generic in
its simulation state, so `ParticleField` drives the whole-body circulation, a
single nephron under the magnifier, and the pulmonary circuit without knowing
what any of them are.

Each sim package owns its own `model.ts` (pure, DOM-free, deterministic — same
inputs always give the same result, which is what makes it testable headless),
`constants.ts` (every value carrying units and a textbook citation), an
`anatomy.ts` flow graph, a pixi scene, and its controls and readouts.

## Adding a simulation

1. Create `src/sims/<id>/`.
2. Write `model.ts` — pure functions, `step(state, dt, inputs) → state`, no clock
   reads and no randomness. Put the reference values in `constants.ts` with
   sources. Write the tests against textbook anchors before the scene exists.
3. Write `anatomy.ts` — a `FlowGraph<State>` in the shared 1040×840 design space,
   plus a `styles` table saying how each flow kind draws.
4. Write `scene.tsx`, `Controls.tsx`, `Readouts.tsx`, `LiveGraphs.tsx`, and a
   `Root.tsx` that composes them inside `<SimLayout/>`.
5. Export a `SimModule` from `index.ts` and add one line to `sims/registry.ts`.

## Artwork

Scenes draw vector fallbacks and swap in artwork when it exists, so a missing
file degrades quietly instead of breaking. Drop transparent PNGs in `public/`:

| File | Framing (1040×840 design space) |
| --- | --- |
| `body.png` | Torso figure, centred (517, 452), 900 wide |
| `heart.png` | Centred (524, 262), 172 wide |
| `lungs.png` | **Both lungs together**, centred (524, 254), 283 wide — apices at the top edge, bases at the bottom, cardiac notch roughly centred |
| `kidney.png` | Centred (664, 496), 200 wide |

Design-space coordinates are the 1040×840 authoring grid, scaled to fit the stage
at render time. `LUNG_ART` lives in `sims/body/anatomy.ts`;
`KIDNEY_ART`/`HEART_ART`/`BODY_ART` are at the top of `sims/body/scene.tsx` —
adjust `cx`/`cy`/`width` there if your crop differs. The capillary beds, alveolar
overlay, vessels and labels are drawn on top of the artwork, so they stay put
when you swap an image.

`LUNG_ART.includesAirway` tells the scene the artwork already draws a trachea and
bronchi, so it suppresses its own. The airflow chevrons keep running either way,
because those report live state and a painting can't.

If the lungs and the kidney ever need to move relative to each other, note
`RENAL_SHIFT` in `anatomy.ts`: everything renal was authored against a chest with
no lungs in it, so the whole renal block — vessels, tubule, ureter, bladder,
outlines — is defined at its original coordinates and shifted once.

## Time

Three clocks run at once, all deliberate and all labelled in the UI:

- **haemodynamics and the kidney** run in real time
- **gas exchange** runs at ×6, because a breath-hold in real time is 45 seconds of
  sitting still and a slider change takes minutes to settle — honest, and
  unwatchable
- the **collection beaker** fills at ×500
- the **breathing animation** stays in real time regardless, because a chest
  rising at ×6 reads as panic rather than breathing

Within each clock the *ratios* between quantities are the real ones: the
compression is a single uniform multiplier, never a per-quantity fudge. The one
place this matters physiologically is renal compensation, which must stay slower
than the CO₂ it is compensating for — see `TAU_RENAL` in `sims/body/constants.ts`.
