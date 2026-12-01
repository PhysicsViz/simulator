# Physics Simulator

Interactive physics simulations for first-year civil-engineering students
(Physics 1, BAC1), built with plain HTML, CSS, and JavaScript.

## Available simulations

All exercise pages share the same layout (one screen on tablets and desktops):
a fixed-view scene with the forces, a free-body diagram and energy bars drawn
in the free space of the canvas; a side column with the transport (loop
replay), the parameters with arrow toggles and one tabbed time graph; the
formulas with their substituted values and the assumptions just below the
fold.

- [Projectile motion](src/mechanics/projectile-motion/index.html) — point mass
  (m = 1 kg) launched from height h₀ with speed ‖v₀‖ at angle θ, air neglected:
  horizontal MRU, vertical MRUA, u₀ = ‖v₀‖ cos(θ), v₀ = ‖v₀‖ sin(θ), flight
  time, maximum height, range, energy conservation. The view is fitted to the
  trajectory. Arrows P, ΣF, v, a and the components u, v. Experimental
  basketball game (random hoop, provably reachable).
- [Pendulum](src/mechanics/pendulum/index.html) — point mass on a rigid massless
  rod of length L, frictionless pivot: α = −(g/L) sin(θ) integrated with RK4
  (no small-angle approximation), v = L ω, a_θ = −g sin(θ), a_r = −L ω²,
  tension T = m (g cos(θ) + L ω²), energy conservation, small-angle period. The
  view follows L. Arrows P, T, ΣF, v, a and the components P_t / P_n and
  a_θ / a_r. Experimental wall-breaker game.
- [Loop-the-loop (wagon)](src/mechanics/loop-wagon/index.html) — roller-coaster
  wagon (point mass, default m = 200 kg) released from rest at height h ≤ 3R on
  a frictionless rail (60° ramp from 3R, fillet of radius R, run-in R, loop of
  height 2R: circle of radius R or clothoid with κ ∝ s, default R = 2 m,
  h = 5,5 m); not held on the rail, it leaves it when N = 0 (circle:
  cos(θ_d) = 2 (R − h)/(3 R)) and falls freely (MRUA) back onto the loop.
  h_min = 5R/2 for the circle, ≈ 2.32 R for the clothoid (max of
  y − r cos(φ)/2 over the loop). Energy, N = m (v²/r + g cos(φ)), speed and
  reaction at the top, load factor, RK4 motion along the rail. Arrows P, N, ΣF,
  v, a and the components P_t / P_n and a_θ / a_r.
- [Water bucket](src/fluids/simple/fluid-simulation_8/index.html) — the water
  modelled as equal balls under gravity (semi-implicit Euler, ball–ball and
  ball–wall collisions with one coefficient of restitution e) inside a
  container that can be moved, resized, tilted, opened, or swung on a rope in
  a vertical circle (ω² R / g set at the top). Work in progress; the build
  steps are browsable in [src/fluids/progression/](src/fluids/progression/index.html)
  (temporary).

Each simulation includes editable parameters, animated canvas rendering,
free-body diagrams, formula panels, playback controls, and French/English UI.

## Getting started

Open `index.html` directly, or run a local static server:

```bash
npx serve .
```

Then open the URL printed by `serve` (normally `http://localhost:3000`).

See [TESTING.md](TESTING.md) for what each test suite checks, how it works and how to write new tests.

Run the unit tests with Node.js 20 or newer:

```bash
npm test
```

Run the integration tests (Playwright, every page opened over `file://` on
PC, tablet and phone profiles, portrait and landscape, Chromium/WebKit/Firefox):

```bash
npm install
npx playwright install chromium webkit firefox
npm run test:integration
```

To watch the key tests run (visible PC, iPad and iPhone windows, slowed down,
recorded on video, HTML report at the end), or to pick tests interactively:

```bash
npm run test:integration:visual
npm run test:integration:ui
```

## Project structure

```
index.html
styles.css
package.json
playwright.config.js               # integration test device profiles
playwright.visual.config.js        # watchable run of the @important tests
src/
  assets/
    css/exercise_page.css            # shared one-screen exercise layout
    js/                              # shared drawing, overlay cards and graph helpers
  mechanics/
    projectile-motion/               # Tir parabolique
      index.html                     # simulation page
      calcul.js                      # physics calculations
      main.js                        # UI, rendering, and controls
      game.js                        # experimental game mode
    pendulum/                        # Pendule
    loop-wagon/                      # Looping (wagon)
    water-bucket/                    # Seau d'eau (placeholder, index.html only)
test/mechanics/
  projectile-motion/                 # main and game tests per simulation
  pendulum/
  loop-wagon/
integration/
  exercise_suite.js                  # shared page checks for every device
  home.spec.js                       # root page
  mechanics/<exercise>/main.spec.js  # one spec per simulation
.github/workflows/ci.yml
```

Physics calculations remain self-contained within each simulation. Shared
visual helpers live in `src/assets/js/` and the shared page layout in
`src/assets/css/`. Classic scripts are used so the site
works both through a static server and directly over `file://`.

## License

Educational project — Arnaud Gheysens.
