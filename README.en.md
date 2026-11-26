<div align="center">

# Boids Lake

**Swallows and fish flocking over a sunset lake: a boids demo where even the art is drawn in code**

[**▶ Play in your browser (GitHub Pages)**](https://kumi0708.github.io/boids-lake/?lang=en) &nbsp;·&nbsp; [日本語](README.md)

[![Deploy to GitHub Pages](https://github.com/kumi0708/boids-lake/actions/workflows/pages.yml/badge.svg)](https://github.com/kumi0708/boids-lake/actions/workflows/pages.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Canvas 2D](https://img.shields.io/badge/rendering-Canvas%202D-ff7ca8)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

![A lake at sunset. A flock of swallows flies; one skims the water and the school of fish scatters](docs/images/hero.gif)

</div>

This project re-implements the ideas of the SpriteCook article [“How to add flocks of birds and schools of fish to a 2D game with boids”](https://www.spritecook.ai/blog/boids-flocking-birds-fish-2d-game) in TypeScript and Canvas 2D, with rich, hand-coded visuals.

- **The flocking logic follows the article.** It has the three rules (separation, alignment, cohesion). A **swinging, pendulum-like goal** replaces walls. Each agent has its own **lag, slack and wobble**. **Soft walls** sit only where needed. A **threat** scares the fish. **Facing and pitch hysteresis** suit small sprites.
- **Every pixel is drawn in code**, with no image files at all: the sunset sky, three mountain ranges, a Japanese black pine, the swallow and fish sprites, the water reflection, caustics, light shafts, waterweeds, fireflies…
- **You can see what is going on.** A debug view shows force arrows, neighbour circles, the goal path and the spatial grid. Switches recreate each of the article's pitfalls in one click.
- **It runs in the browser** as a static site deployed to GitHub Pages, on phones too.

---

## Contents

- [How to play](#how-to-play)
- [Architecture](#architecture)
- [How it works](#how-it-works)
  1. [The three rules and Reynolds steering](#1-the-three-rules-and-reynolds-steering)
  2. [A swinging goal instead of walls](#2-a-swinging-goal-instead-of-walls)
  3. [Per-agent lag, slack and wobble](#3-per-agent-lag-slack-and-wobble)
  4. [Soft walls only where needed](#4-soft-walls-only-where-needed)
  5. [Scaring the fish (threat and flee)](#5-scaring-the-fish-threat-and-flee)
  6. [Two-phase update, speed limits and the minimum-speed U-turn](#6-two-phase-update-speed-limits-and-the-minimum-speed-u-turn)
  7. [Spatial grid (counting sort)](#7-spatial-grid-counting-sort)
  8. [Facing and pitch hysteresis](#8-facing-and-pitch-hysteresis)
  9. [Rendering pipeline (all Canvas 2D)](#9-rendering-pipeline-all-canvas-2d)
  10. [Recreating the common pitfalls](#10-recreating-the-common-pitfalls)
  11. [Debug view and UI](#11-debug-view-and-ui)
- [Comparison with the article’s numbers (tests)](#comparison-with-the-articles-numbers-tests)
- [Parameters](#parameters)
- [Development](#development)
- [Credits and license](#credits-and-license)

---

## How to play

| Input | What happens |
|---|---|
| Hold / drag in the water | That spot becomes a threat; the fish flee diagonally downwards |
| Hold in the sky | The swallows scatter (an extension, not in the article) |
| <kbd>S</kbd> / “Send a swallow to skim” | One swallow leaves the flock, skims across the lake drinking on the wing, and returns (the fish get scared) |
| <kbd>Space</kbd> | Debug view: one agent’s neighbours, personal space, force arrows and goal copy |
| Click while debugging / <kbd>Tab</kbd> | Pick the focus agent / next one |
| <kbd>1</kbd> / <kbd>2</kbd> | Focus on swallows / fish |
| <kbd>G</kbd> <kbd>C</kbd> <kbd>H</kbd> <kbd>V</kbd> <kbd>W</kbd> | Goal path / goal copies / spatial grid / velocity vectors / soft walls |
| <kbd>F</kbd> | Follow the focus agent with the camera (3× zoom) |
| <kbd>P</kbd> / <kbd>.</kbd> / <kbd>[</kbd> <kbd>]</kbd> | Pause / step one tick / slower or faster time |
| <kbd>R</kbd> | Reset with a new random seed |

The settings button (top right) opens sliders for the flock sizes, rule weights, speeds and more. The “Try the common pitfalls” switches recreate the failure modes described in the article on the spot.

![The settings panel](docs/images/ui-en.jpg)

---

## Architecture

The simulation (`src/sim`) is plain TypeScript with no DOM dependency, so the same code runs in the browser and in Node. The tests and the charts in this README run that code directly in Node.

```mermaid
flowchart LR
  subgraph sim["src/sim (no DOM)"]
    W[LakeWorld<br/>fixed 60 Hz step] --> B[Flock: swallows]
    W --> F[Flock: fish]
    W --> K[Skimmer<br/>the skimming swallow]
    B & F --> G[GoalPath<br/>swinging goal]
    B & F --> SG[SpatialGrid<br/>neighbour search]
    B & F --> FC[facing.ts<br/>facing and pitch]
  end
  subgraph render["src/render (Canvas 2D)"]
    R[Renderer] --> BD[Backdrop<br/>cached static layers]
    R --> SP[sprites.ts<br/>procedural atlases]
    R --> WA[WaterFx<br/>reflection, caustics, ripples]
    R --> LI[Life<br/>grass, weeds, bubbles, fireflies]
    R --> DB[debug.ts<br/>force arrows, grid]
  end
  subgraph ui["src/ui"]
    P[Panel / i18n / input]
  end
  W -->|positions, velocities, facing| R
  P -->|parameters, toggles| W
  P --> R
```

Each frame, `requestAnimationFrame` accumulates elapsed time. The simulation advances in **fixed 1/60 s steps**, and the leftover time (α) **interpolates** positions between the last two steps for drawing. Motion stays smooth on 120 Hz displays and at a 0.1× time scale.

```mermaid
flowchart TD
  A[requestAnimationFrame] --> B{"accumulated ≥ 1/60 s?"}
  B -- yes --> C[world.step]
  C --> C1[keep previous positions for interpolation]
  C1 --> C2[move the skimming swallow along its script]
  C2 --> C3[collect threats: pointer / skimming swallow]
  C3 --> C4["birds.step() / fish.step()<br/>① forces for everyone → ② move everyone"]
  C4 --> B
  B -- no --> D["render(α = leftover / (1/60))"]
  D --> A
```

---

## How it works

### 1. The three rules and Reynolds steering

![Debug view of one swallow: neighbour circle, personal space, and the separation, alignment, cohesion and goal arrows](docs/images/rules-en.jpg)

For the focus bird (centre), the dashed white circle is the **neighbour radius** (30 px for swallows, 34 px for fish), and the dashed red circle is its **personal space**. White rings mark neighbours; red rings mark neighbours inside personal space. Each arrow is one force, scaled so the largest has a fixed length. The yellow diamond is the bird’s own **goal copy** (see [section 3](#3-per-agent-lag-slack-and-wobble)).

| Rule | What it does | Implementation |
|---|---|---|
| Separation | Move away from anyone too close | Sum of “unit vector away ÷ distance” over neighbours inside personal space (a 1/d weight: closer pushes harder); steer that way at top speed |
| Alignment | Match the neighbours | Match the neighbours’ **mean velocity** (Reynolds’ velocity matching) |
| Cohesion | Move towards the neighbours’ centre | Turn towards their centroid **at the current speed** |

Every force is **Reynolds steering**: the velocity you want, minus the velocity you have, capped.

```text
steer = clamp( (desired − velocity) × gain , maxAccel )    ← each force
total = clamp( Σ weight_k × steer_k , 2 × maxAccel )        ← the weighted sum is capped too
accel = total + walls                                      ← walls are added outside the cap
```

**What implementing it taught me (differences from the article)**

- **The gain matters.** The classic per-frame update `velocity += steer` is a gain of 1/dt (60) in per-second units, so the force usually saturates at the cap (`maxAccel`). Write the same formula per second with gain 1 and agents react on a one-second time constant; the flock can never keep up with its goal. This implementation uses a gain of 20 for swallows and 10 for fish. With it, the speed profile lands next to the article’s “mean 108, 53 at a turn, 151 at the fastest” (see the [comparison](#comparison-with-the-articles-numbers-tests)).
- **Alignment matches the mean velocity**, not “the mean heading at top speed”. The common shortcut keeps pushing everyone to top speed, which fights a goal that slows down at the ends.

### 2. A swinging goal instead of walls

![The goal path (dots every 1/8 s) and each agent’s goal copy](docs/images/goal-en.jpg)

Walls that keep the flock on screen press it flat against them ([section 10](#10-recreating-the-common-pitfalls)). The article’s answer is **a moving goal to follow** along this closed curve:

```text
x(θ) = cx + A·cos θ
y(θ) = cy + B·sin θ − C·cos² θ        (screen y points down)
```

- **Swing** (the article’s fix): θ = ωt. Because x follows a cosine, the goal is fast through the middle and nearly stops at the ends. In the image, the white dots are 1/8 s apart: **they bunch at the ends and spread out in the middle.**
- The **−C·cos²θ** term lifts both ends, so the flock **climbs into each turn** and swoops down through the middle, much like real swallows.
- The **lap** (the pitfall) traverses the same curve at constant speed, using a 2048-point arc-length table and a binary search.

![How the goal’s motion shapes the flock’s x speed: constant-speed lap vs pendulum swing](docs/images/chart-speed-en.svg)

With the lap, the speed **flips abruptly** between about ±110 px/s. With the swing, it **slows down and speeds up smoothly**, the same pattern as the article’s two charts.

### 3. Per-agent lag, slack and wobble

If everyone follows the same point, everyone moves the same way and forms rows. So each agent follows **its own copy of the goal**:

```text
spot_i(t) = goal(t − lag_i) + wobble_i(t)
lag_i     = min(r^1.6, 0.8) × L          (r: a per-agent uniform random number; L = 1.34 s for swallows)
```

- **Lag:** the copy runs the same path up to 0.8·L ≈ 1.07 s behind the real goal, which is why the flock **strings out along the path** (the yellow diamonds in the image above are the copies). Because of r^1.6, most lags are small, and about 13% of agents sit at the cap.
- **Slack:** within the slack (22 px for swallows, 16 px for fish), an agent mostly **just copies its spot’s velocity**, with only a weak 0.6/s spring. Outside it, it gets pulled back hard.
- **Wobble:** a small wobble (4 px / 1.5 px) is added to the copy’s **position only**, never to its velocity.
- **Top speed ×(0.8–1.2)** and **personal space ×(0.7–1.3)** vary per agent too.

![Lag distribution: mostly small, 12.8% at the 0.8·L cap](docs/images/chart-lag-en.svg)

With these settings, swallows stay a mean 14.8 px from their own copies and spend only 12% of the time outside the slack.

### 4. Soft walls only where needed

![Soft walls: the swallows’ floor (8 px above the water) and the fish’s water box](docs/images/walls.jpg)

Walls go **only where the scene needs them**, never at the screen edges: a **floor** 8 px above the water for the swallows, and a **water box** for the fish (x 172–398, y 184–230). The push starts `margin` px before the wall:

```text
push = wallWeight × maxAccel × clamp((margin − distance to wall) / margin, 0, 3)
       → 0 at `margin` before the wall, 1× on the wall, up to 3× past it
```

The push is added **after** the total is capped at 2 × maxAccel, so no other force can overrule it. As safety nets, fish also have a hard floor that follows the lake bed polyline, and swallows have a ceiling over the water.

### 5. Scaring the fish (threat and flee)

![Fish fleeing a threat in the water (pink oval); the flee force (pink arrow) dominates](docs/images/scare-en.jpg)

Fish near a threat (the pointer, or the skimming swallow) flee. The trigger area is a **wide oval**:

```text
dx² + (0.75·dy)² < 40²       → scared (reaches 40 / 0.75 ≈ 53 px vertically)
flee dir = normalize( normalize(fish − threat) + (0, +0.6) )   ← biased downwards
desired  = flee dir × top speed × 1.5, weight 3.5, top speed ×1.4 while scared
```

The scared state (`fear`) fades over 0.35 s. While it lasts, the tail beats faster too.

**The skimming swallow** is one bird taken out of the flock and moved by a script in three segments:

1. A Hermite curve swoops from its current position and velocity down to the water.
2. It glides across the lake in 1.5 s, touching the surface mid-way to drink, which leaves ripples and splash drops.
3. A second Hermite curve climbs back to its own goal copy.

It only threatens the fish while it is within 24 px of the surface.

![A swallow skims the lake and the school scatters (close-up)](docs/images/skim.gif)

The article’s test (a threat crossing the lake in 1.5 s), recreated under the same conditions:

![The school sinks while the threat passes, and is back on its path within 5 s](docs/images/chart-scare-en.svg)

### 6. Two-phase update, speed limits and the minimum-speed U-turn

- **Two-phase update:** first compute **every agent’s force from the current state**, then **move everyone**. If each agent computed its force and moved at once, agents later in the array would react to a newer world than earlier ones, and update order would bias the flock’s shape.
- **Speed limits:** speed is clamped between the minimum, 25 px/s, and a per-agent top speed (×1.4 while scared). In the article’s words, **the minimum speed is what lets birds slow into the turns.**
- **The minimum-speed U-turn**, a pitfall I hit while implementing this: when steering points **almost exactly backwards**, the agent brakes, gets re-scaled up to the minimum speed, brakes again… and keeps swimming the wrong way forever. With strong alignment, the whole school locked up like this. Here, when the speed would drop below the minimum, the agent **turns** towards the steering direction at `ω = |a| / v` instead of braking.

### 7. Spatial grid (counting sort)

![Spatial grid: agents per cell, and the 3×3 block the focus agent searches](docs/images/grid-en.jpg)

Checking every agent against every other is O(n²). Rebuild a uniform grid every tick with **cells as large as the neighbour radius**, and each agent only needs to look at **its 3×3 block of cells**. The rebuild is an allocation-free **counting sort**, O(n):

```ts
// 1. Find each agent's cell and count
for (i) { cellOf[i] = cy * cols + cx; cellCount[cellOf[i]]++; }
// 2. Prefix sums give each cell's start
for (c) cellStart[c + 1] = cellStart[c] + cellCount[c];
// 3. Scatter → agents of cell c are items[cellStart[c] .. cellStart[c+1])
for (i) items[cursor[cellOf[i]]++] = i;
```

![Distance checks per tick: brute force, this lake, constant density](docs/images/chart-grid-en.svg)

The honest result: in this lake **the whole flock crowds one goal path**, so even with the grid, 768 birds only get 1.4× fewer checks. Neighbours that are close really are close, and you cannot skip them. When agents **spread at a constant density** over a large world, the saving is 36× and the cost approaches O(n). At 768 birds a tick takes 6.1 ms brute force and 3.8 ms with the grid (Node on Apple Silicon). A test checks that the grid and brute force give **the same result**.

### 8. Facing and pitch hysteresis

![Sprites drawn in code: 8 flap frames + glide, facing × 3 pitch looks, 8 fish frames and the flash](docs/images/sprites-en.jpg)

Small side-view sprites look wrong when rotated freely. Following the article, each agent picks a **facing** (mirrored left/right) and **one of three pitch looks** (−15° / 0° / +15°), both with **hysteresis**:

- **Facing:** flip only once x speed is **6 px/s in the other direction**, then keep the new facing for **at least 12 ticks**.
- **Pitch:** switch once the heading passes the halfway point to the next look **by 4°**. For example, 0° → +15° above 11.5°, and back below 3.5°.
- On screen, a flip plays as a quick ~0.1 s “turn” squash, and the tilt eases between looks. This is cosmetic and never feeds back into the simulation.

![Facing from the sign of x speed alone flickers mid-turn](docs/images/chart-facing-en.svg)

Over 12 s, the sign alone flips each bird 6.9 times on average; with hysteresis, 4.0 times (exactly the four turns).

### 9. Rendering pipeline (all Canvas 2D)

![Render layers stacked one at a time](docs/images/layers-en.jpg)

There is no WebGL; everything is **Canvas 2D**. Heavy layers are cached, and only what moves is drawn every frame.

| Layer | What and how |
|---|---|
| Sky (static) | 11-stop vertical gradient; stars fading towards the horizon (big ones get a cross glint); layered additive sun glow; faint crepuscular rays; a sun slightly squashed by the atmosphere |
| Clouds (moving) | Radial-gradient “puffs” build up a density mask, then `source-in` paints it **purple in the shaded tops and orange in the sunlit undersides**. Padded sprites so soft edges never clip; each drifts at its own speed |
| Mountains (static) | Three ranges from 1-D value-noise fBm and ridged noise (1 − \|n\|), lighter and hazier with distance (**aerial perspective**), with a saddle where the sun sets |
| Rim light | **Shift the silhouette towards the light and subtract it**: only the lit edge remains (`rimLight()`). Used on the ridgelines and the right side of the pine |
| Earth (static) | Topsoil, clay and rock bands that follow the ground line, noisy strata, angular pebbles, pine roots |
| Swallows and fish | See *Sprites* below. Positions are interpolated between steps; facing and tilt are eased |
| Water (per frame) | Everything is clipped to the lake-bed polyline plus the **live, wavy surface** |
| └ Reflection | Copy the **strip of the frame just above the water**, flip it, squash it to 0.72× and draw it back **one pixel row at a time**, each row shifted by a wave. Rows never overlap, so there is no banding, and the skimming swallow is reflected too |
| └ Caustics | A tileable, domain-warped **Worley F2 − F1** web, built once, scrolled at two scales and angles and **added** together, then masked to a band along the bed |
| └ Light shafts | Additive quads slanting away from the sun, slowly flickering |
| └ Weeds, reeds, lilies | Ribbons swaying with a sine whose amplitude grows from root to tip; underwater and above-water parts drawn with separate clips |
| └ Depth fog | A gradient that gets darker and bluer with depth, drawn over the fish and weeds |
| Surface | Three sines plus **ripple wave packets** (`sin(1.25·d − 9·t)` damped with distance and time), sun glitter, ripple rings, splash drops on ballistic arcs (each makes a small ripple where it lands) |
| Foreground | The black pine (twisted trunk, cloud-like pads of needles). About 800 grass blades are quadratic Béziers batched into two `Path2D`s (dark blade + sunlit tip), swaying with layered sines and a slow travelling gust |
| Finish | Fireflies (additive glows blinking with `sin⁶`), vignette |

**Sprites** are not image files either; they are **atlases** drawn with paths and gradients and rebuilt at the current resolution whenever the camera zoom changes by more than 18%, so they stay crisp.

- **Swallow:** 8 flap frames plus a glide frame. The wing is a planform rotated about the body axis and projected to the side view, so it shows when raised and goes thin when level. A slight top-down perspective keeps level wings from vanishing. **A raised near wing shows its pale underside**, with the colour interpolated by angle. It has a sunset rim on the leading edge, a rufous throat, a dark breast band and a glossy back. Flapping and gliding switch on per-bird timers: gliding is likelier while descending, and a climbing or frightened bird always flaps.
- **Fish:** 8 tail frames. Seen from the side, the tail’s sideways sweep shows as **the fin narrowing and widening**, so that is how it is drawn. Scale arcs, an iridescent lateral stripe, golden eyes. **A turning fish flashes** as its silver flank catches the light: a white silhouette added on top, with strength from its turn rate.

**Resolution:** follows `devicePixelRatio` (up to 2) but caps the total at about 3.8 megapixels to protect fill rate. Portrait phones get a tighter crop of the lake so everything stays large.

### 10. Recreating the common pitfalls

![Common pitfalls: identical agents, walls at the edges, too much cohesion](docs/images/pitfalls-en.jpg)

Every pitfall the article mentions is a switch in the panel:

| Switch | What you see | Why |
|---|---|---|
| Identical agents | A lattice of rows | All goal copies collapse onto one point; only separation is left, so they crystallise |
| Even-speed goal | Hard braking and sharp reversals at the ends | The goal’s velocity flips instantly at the ends ([chart in section 2](#2-a-swinging-goal-instead-of-walls)) |
| Walls at the edges | Pressed along the walls | With nowhere to go, the flock piles up along them |
| Too much cohesion | A tight ball | Pull towards the centre beats separation (cohesion ×8) |
| Min speed too high | Wide turns | Birds can’t slow into the turns (min 150 px/s) |
| No facing hold | Flicker mid-turn | Facing from the sign of x speed only ([chart in section 8](#8-facing-and-pitch-hysteresis)) |

### 11. Debug view and UI

![Following one bird with the camera to watch its forces change](docs/images/debug-en.gif)

- **Debug view:** during the tick, the simulation records the focus agent’s **force breakdown** (separation, alignment, cohesion, goal, flee, wall, total) and its neighbour list in a `ForceProbe`; the renderer draws them as arrows. A card in the lower left shows speed, neighbour count, lag, top speed, facing, pitch and fear.
- **Follow camera:** zooms 3× onto the focus agent. Static layers are drawn from a sub-rectangle of their cached image, so the background blurs pleasantly, like a photo’s depth of field.
- **Panel:** a small declarative component (sections of toggles, sliders, segments and buttons) with Japanese/English UI. The first visit uses the browser language; later visits remember the choice.
- **Reproducible:** all randomness comes from a seeded PRNG (mulberry32). `?seed=7` pins the scene, and every image in this README was made from that seed. Like the article, the scene **simulates 18 s of warm-up** before the first frame.

---

## Comparison with the article’s numbers (tests)

The article lists checks to verify the behaviour. They are recreated under the same conditions in [Vitest](tests/sim.test.ts) and [`scripts/charts.ts`](scripts/charts.ts); the numbers are in [docs/images/metrics.json](docs/images/metrics.json).

| Check | Article (Godot) | This implementation |
|---|---|---|
| Swallow speed: mean / at a turn / fastest | ≈ 108 / 53 / 151 px/s | **106 / 55 / 153 px/s** |
| Two birds stay a few px apart over 12 s | ✓ | ✓ (test) |
| All three rule weights at 0 → they pile up within 0.1 px | ✓ | ✓ (test) |
| Fish scared by a threat crossing the lake in 1.5 s | 17 of 20 | **18 of 20** |
| How far the school sinks | ≈ 15 px | up to **11.9 px** (0.7 s in) |
| Back on its path 5 s after the skim starts | within ≈ 7 px | **1.2 px** |
| Facing flips per bird per 12 s | ≈ 4 | **4.0** (6.9 with the sign alone) |
| Grid and brute force agree | — | ✓ (test: < 1e−9 px after one tick) |
| Same seed, same result | — | ✓ (test) |

The article’s Godot code is not used here; everything was re-implemented in TypeScript from the article’s description. Some details are this project’s own choices: the steering gain, the definition of alignment, the weak spring inside the slack, and the minimum-speed U-turn. As the table shows, the numbers are close but not identical.

---

## Parameters

Units are “scene pixels” (a 10 px swallow and an 11 px fish, as in the article). The whole scene is scaled to the window, so the values mean the same at any screen size.

| | Swallows | Fish |
|---|---|---|
| Count | 24 | 20 |
| Neighbour radius | 30 px | 34 px |
| Personal space | 12 px ×(0.7–1.3) | 12 px ×(0.7–1.3) |
| Separation / alignment / cohesion | 1.5 / 0.9 / 0.4 | 1.8 / 2.5 / 0.7 |
| Speed | 25–200 px/s (top ×0.8–1.2) | 25–56 px/s (top ×0.8–1.2) |
| Steering cap / gain | 500 px/s² / 20 | 200 px/s² / 10 |
| Goal: weight / slack | 2.4 / 22 px | 1.3 / 16 px |
| Goal: centre / amplitude A / period | (255, 106) / 160 px / 6 s | (285, 206) / 95 px / 12 s |
| Goal: B / C / wobble | 28 / 20 / 4 px | 9 / 0 / 1.5 px |
| Lag L | 1.34 s | 1.5 s |
| Walls | floor at y = 165 (margin 6, weight 2.6) | box x 172–398, y 184–230 (margin 9, weight 3.0) |
| Threat | hold in the sky (extension: radius 46, upwards) | radius 40, oval 0.75, +0.6 down, 1.5×, weight 3.5, top speed ×1.4 |

---

## Development

```bash
npm install
```

```bash
npm run dev          # dev server (http://localhost:5173)
```

```bash
npm run check        # typecheck + tests + build
```

```bash
npm run docs:charts  # regenerate the README charts (SVG) and metrics.json
```

```bash
FFMPEG_PATH=/path/to/ffmpeg npm run docs:capture   # regenerate the README images and GIFs (uses Google Chrome)
```

| Path | Role |
|---|---|
| `src/sim/` | Simulation (no DOM): `flock.ts` (rules, goal, walls, threats, two-phase update), `goal.ts`, `grid.ts`, `facing.ts`, `skim.ts`, `world.ts`, `lake.ts`, `params.ts`, `rng.ts` |
| `src/render/` | Rendering: `renderer.ts` (layer order), `backdrop.ts` (static layers), `sprites.ts`, `water.ts`, `life.ts`, `agents.ts`, `debug.ts`, `camera.ts` |
| `src/ui/` | Panel, i18n |
| `src/app.ts` | Loop, input, URL parameters, `window.__boids` (API for captures) |
| `tests/` | Vitest (14 tests, including the article’s checks) |
| `scripts/` | Chart generation (runs the simulation in Node) and image/GIF capture (Vite dev server + Playwright driving Chrome) |

**URL parameters** (for captures and shareable links): `seed`, `birds`, `fish`, `debug`, `goalPath`, `spots`, `grid`, `vectors`, `walls`, `follow`, `kind=fish`, `focus`, `ts` (time scale), `pitfall=identical,lap,edgeWalls,cohesion,minSpeed,facing`, `lang=en`, `panel=1`, `ui=0`. Example: [`?debug=1&follow=1&focus=3&lang=en`](https://kumi0708.github.io/boids-lake/?debug=1&follow=1&focus=3&lang=en)

**Deployment:** every push to `main` runs GitHub Actions ([`.github/workflows/pages.yml`](.github/workflows/pages.yml)). It typechecks, tests and builds, then publishes `dist/` to GitHub Pages. Vite’s `base: './'` keeps the build working under any path.

---

## Credits and license

- The flocking design comes from SpriteCook, “[How to add flocks of birds and schools of fish to a 2D game with boids](https://www.spritecook.ai/blog/boids-flocking-birds-fish-2d-game)” (November 2026). This repository is an independent implementation based on the article’s description; it contains none of the article’s code or art.
- Boids: Craig W. Reynolds, “Flocks, Herds, and Schools: A Distributed Behavioral Model”, SIGGRAPH 1987. Steering: “Steering Behaviors For Autonomous Characters”, GDC 1999.
- Code and images: [MIT License](LICENSE).
