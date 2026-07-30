import { useEffect, useRef } from 'react';
import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import {
  PLATE, buildRoleLabels, calloutStyle, drawCalloutLeader, drawPlate, plateExit, plateFor,
  type LabelDef,
} from '../../engine/labels';
import {
  SCENE, SEGMENTS, SEGMENT_LIST, OUTLINES, GLOMERULUS, BLADDER_CENTER, HEART_CENTER,
  BODY_GRAPH, LUNGS, LUNG_ART, AIRWAY, DIAPHRAGM, RENAL_SHIFT,
} from './anatomy';
import { ParticleField } from '../../engine/particles';
import { clamp, clamp01 } from '../../engine/math';
import { UrinePath } from './urine';
import { Beaker } from './beaker';
import { NephronLens } from './lens';
import type { Collector } from './reservoir';
import { PALETTE, oxyTint } from './palette';
import { step, REST_STATE, type Inputs, type State } from './model';
import { ALL_VISIBLE, SEGMENT_LAYER, hiddenSegments, type LayerId, type LayerVisibility } from './layers';
import * as C from './constants';

const PARTICLE_COUNT = 2400;

// Anatomical heart artwork. Drop the PNG at public/heart.png and it replaces the
// drawn heart; if it's missing, we fall back to the vector heart so nothing breaks.
const HEART_ART = { url: '/heart.png', cx: HEART_CENTER.x, cy: HEART_CENTER.y, width: 172 };

// Kidney artwork sits BEHIND the nephron schematic (glomerulus, tubule, particles,
// callouts) so the filtration split stays legible on top of the realistic organ.
const KIDNEY_ART = { url: '/kidney.png', cx: 664, cy: 470 + RENAL_SHIFT.y, width: 200 };

// Body line-art figure — the anatomical ground. Sized so the torso aligns with the
// organ positions; head and legs run past the frame (torso-focused framing).
const BODY_ART = { url: '/body.png', cx: 517, cy: 452, width: 900 };

/** One sparkline point every 500 ms — a breath is ~5 s, so a breath is ~10 points. */
const SAMPLE_PERIOD = 0.5;
const CHEVRON_SPACING = 26;

export function Scene({
  inputs, collector, layers = ALL_VISIBLE,
  nephronOpen = false, onNephronOpenChange, onState, onBeat, onSample,
}: {
  inputs: Inputs;
  /** The specimen beaker, owned by App so the controls can drive it. */
  collector: Collector;
  /** Which parts of the body to draw. View only — the model runs regardless. */
  layers?: LayerVisibility;
  /** Whether the nephron magnifier is showing. Owned by App. */
  nephronOpen?: boolean;
  /** Fired when the scene itself opens or closes the lens (kidney tap, scrim, ×). */
  onNephronOpenChange?: (open: boolean) => void;
  onState?: (s: State) => void;
  onBeat?: (s: State) => void;
  /** Fired on a fixed cadence for the sparklines, independent of heart rate. */
  onSample?: (s: State) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const inputsRef = useRef(inputs); inputsRef.current = inputs;
  const collectorRef = useRef(collector); collectorRef.current = collector;
  const layersRef = useRef(layers); layersRef.current = layers;
  const nephronOpenRef = useRef(nephronOpen); nephronOpenRef.current = nephronOpen;
  const onNephronRef = useRef(onNephronOpenChange); onNephronRef.current = onNephronOpenChange;
  const onStateRef = useRef(onState); onStateRef.current = onState;
  const onBeatRef = useRef(onBeat); onBeatRef.current = onBeat;
  const onSampleRef = useRef(onSample); onSampleRef.current = onSample;

  useEffect(() => {
    const host = hostRef.current!;
    let disposed = false;
    let cleanup: (() => void) | undefined;

    (async () => {
      const app = new Application();
      await app.init({
        background: PALETTE.paper,
        antialias: true,
        resizeTo: host,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (disposed) { app.destroy(true); return; }
      host.appendChild(app.canvas);
      try { await document.fonts.ready; } catch { /* fonts optional */ }
      if (disposed) { app.destroy(true); return; }

      const world = new Container();
      app.stage.addChild(world);

      // Anything registered here is shown or hidden with its layer chip.
      // Everything else — the great vessels, the body's tissue bed, the callouts
      // that report whole-body numbers — is always drawn.
      const layerNodes = new Map<LayerId, Container[]>();
      const register = (id: LayerId, ...nodes: Container[]) => {
        const list = layerNodes.get(id) ?? [];
        list.push(...nodes);
        layerNodes.set(id, list);
      };

      const bodyArt = new Container();       // line-art figure, lowest layer
      const bodyFallback = new Graphics();   // vector silhouette until the PNG loads
      const tissue = new Graphics();
      const kidneyBean = new Graphics();     // fallback until the PNG loads
      const kidneyArt = new Container();     // realistic kidney, behind the schematic
      world.addChild(bodyArt, bodyFallback, tissue, kidneyBean, kidneyArt);
      drawVectorBody(bodyFallback);
      drawTissue(tissue);
      drawKidneyBean(kidneyBean);
      register('body', bodyArt, bodyFallback);
      register('kidney', kidneyBean, kidneyArt);
      register('urinary', tissue);

      // ── thorax ───────────────────────────────────────────────────────────
      // Each lung is its own container pivoted at the hilum, so inflating it
      // expands the tissue down and outward from its root — the way a lung
      // fills. The alveolar overlay is a sibling of the tissue, not a child, so
      // artwork can replace the tissue without taking the sacs with it.
      const lungLayer = new Container();
      const lungs = ([LUNGS.right, LUNGS.left] as const).map((def) => {
        const c = new Container();
        c.pivot.set(def.pivot.x, def.pivot.y);
        c.position.set(def.pivot.x, def.pivot.y);
        const lungTissue = new Graphics();
        const alveoli = new Graphics();
        drawLungTissue(lungTissue, def.outline.pts, def.fissures);
        c.addChild(lungTissue, alveoli);
        lungLayer.addChild(c);
        return { def, container: c, tissue: lungTissue, alveoli };
      });
      const lungArt = new Container();
      lungArt.pivot.set(LUNG_ART.pivot.x, LUNG_ART.pivot.y);
      lungArt.position.set(LUNG_ART.pivot.x, LUNG_ART.pivot.y);
      lungLayer.addChildAt(lungArt, 0);
      world.addChild(lungLayer);

      const diaphragm = new Graphics();
      const airway = new Graphics();
      const airflow = new Graphics();
      drawAirway(airway);
      world.addChild(diaphragm, airway, airflow);
      register('lungs', lungLayer, diaphragm, airway, airflow);

      // Vessels are drawn per layer rather than into one Graphics, so a hidden
      // organ takes its own plumbing with it instead of leaving a stub.
      const vesselGroup = new Container();
      const glowGroup = new Container();     // brightens on the beat
      world.addChild(vesselGroup, glowGroup);
      const glows: Graphics[] = [];
      for (const [layer, segs] of segmentsByLayer()) {
        const v = new Graphics();
        const g = new Graphics();
        drawVessels(v, segs);
        drawArterialGlow(g, segs);
        vesselGroup.addChild(v);
        glowGroup.addChild(g);
        glows.push(g);
        if (layer) register(layer, v, g);
      }
      // Landmarks that sit on top of the artwork rather than inside a vessel.
      const glomerulus = new Graphics();
      drawGlomerulus(glomerulus);
      const bladderPool = new Graphics();
      bladderPool.circle(BLADDER_CENTER.x, BLADDER_CENTER.y, 24)
        .fill({ color: PALETTE.urineDilute, alpha: 0.18 });
      vesselGroup.addChild(glomerulus, bladderPool);
      register('kidney', glomerulus);
      register('urinary', bladderPool);

      // Same fallback contract as the heart and kidney: no PNG, no problem. What
      // the artwork already draws, we stop drawing — but only the static parts.
      // The alveolar overlay and the airflow chevrons stay, because those are
      // reporting live state, and a painting can't do that.
      Assets.load(LUNG_ART.url)
        .then((tex) => {
          if (disposed || !tex) return;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.width = LUNG_ART.width;
          sprite.height = LUNG_ART.width * (tex.height / tex.width);
          sprite.position.set(LUNG_ART.cx, LUNG_ART.cy);
          lungArt.addChild(sprite);
          for (const l of lungs) l.tissue.clear();
          if (LUNG_ART.includesAirway) airway.clear();
        })
        .catch(() => { /* vector lungs remain */ });

      Assets.load(BODY_ART.url)
        .then((tex) => {
          if (disposed || !tex) return;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.width = BODY_ART.width;
          sprite.height = BODY_ART.width * (tex.height / tex.width);
          sprite.position.set(BODY_ART.cx, BODY_ART.cy);
          sprite.alpha = 0.9;
          bodyArt.addChild(sprite);
          bodyFallback.clear();
        })
        .catch(() => { /* vector silhouette remains */ });

      Assets.load(KIDNEY_ART.url)
        .then((tex) => {
          if (disposed || !tex) return;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.width = KIDNEY_ART.width;
          sprite.height = KIDNEY_ART.width * (tex.height / tex.width);
          sprite.position.set(KIDNEY_ART.cx, KIDNEY_ART.cy);
          kidneyArt.addChild(sprite);
          kidneyBean.clear(); // photo replaces the schematic bean
        })
        .catch(() => { /* schematic bean remains */ });

      // The excretory path is drawn as its own layer, straddling the particles:
      // the duct under them (grains ride inside the lumen), the flow cues and the
      // bladder over them.
      const urine = new UrinePath();
      world.addChild(urine.under);

      const field = new ParticleField(app.renderer, PARTICLE_COUNT, BODY_GRAPH, REST_STATE);
      world.addChild(field.container);
      world.addChild(urine.over);
      register('urinary', urine.under, urine.over);

      // Heart layer sits above the vessels/particles so the artwork stays crisp and
      // the great vessels appear to emerge from behind it. Its pivot is the heart
      // centre, so the beat scales it in place.
      const heart = new Container();
      heart.pivot.set(HEART_CENTER.x, HEART_CENTER.y);
      heart.position.set(HEART_CENTER.x, HEART_CENTER.y);
      world.addChild(heart);
      const vectorHeart = new Graphics();
      drawVectorHeart(vectorHeart);
      heart.addChild(vectorHeart); // fallback until the PNG loads
      Assets.load(HEART_ART.url)
        .then((tex) => {
          if (disposed || !tex) return;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.width = HEART_ART.width;
          sprite.height = HEART_ART.width * (tex.height / tex.width);
          sprite.position.set(HEART_ART.cx, HEART_ART.cy);
          heart.removeChild(vectorHeart);
          vectorHeart.destroy();
          heart.addChild(sprite);
        })
        .catch(() => { /* keep the vector heart */ });

      register('heart', heart);

      const beaker = new Beaker();
      world.addChild(beaker.container);
      register('beaker', beaker.container);

      const labels = buildLabels();
      world.addChild(labels.container);
      register('labels', labels.container);

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Tapping the kidney opens the nephron magnifier. The canvas is aria-hidden,
      // so this is a convenience on top of the real control — the button in App.
      const kidneyHit = new Graphics()
        .circle(KIDNEY_ART.cx, KIDNEY_ART.cy, 96)
        .fill({ color: 0xffffff, alpha: 0.001 });
      kidneyHit.eventMode = 'static';
      kidneyHit.cursor = 'zoom-in';
      kidneyHit.on('pointertap', () => onNephronRef.current?.(true));
      world.addChild(kidneyHit);

      const lens = new NephronLens(app.renderer, reduceMotion);
      lens.onRequestClose = () => onNephronRef.current?.(false);
      world.addChild(lens.container);

      const PAD = 0.98; // fill most of the stage; labels still clear the edges
      const fit = () => {
        const s = Math.min(
          (app.screen.width * PAD) / SCENE.width,
          (app.screen.height * PAD) / SCENE.height,
        );
        world.scale.set(s);
        world.x = (app.screen.width - SCENE.width * s) / 2;
        world.y = (app.screen.height - SCENE.height * s) / 2;
      };
      // Resize the renderer to the host, then re-fit. `resizeTo` alone only tracks
      // window resizes, so this catches layout changes (responsive, panel reflow).
      const onResize = () => {
        app.renderer.resize(host.clientWidth, host.clientHeight);
        fit();
      };
      onResize();
      const ro = new ResizeObserver(onResize); ro.observe(host);

      let state = REST_STATE;
      let beatPhase = 0;
      let lastBeat = 0;
      let lastInflation = state.inflation;
      let airPhase = 0;
      let sampleClock = 0;

      // Layer visibility is applied only when it actually changes: the label
      // plates have to be re-drawn, which is far too much to do per frame.
      let appliedLayers: LayerVisibility | null = null;
      const applyLayers = (vis: LayerVisibility) => {
        for (const [id, nodes] of layerNodes) {
          for (const node of nodes) node.visible = vis[id];
        }
        field.setHiddenSegments(hiddenSegments(vis));
        labels.setVisibility(vis);
        // A hidden kidney should not still be a zoom target.
        kidneyHit.eventMode = vis.kidney ? 'static' : 'none';
        appliedLayers = vis;
      };
      applyLayers(layersRef.current);

      app.ticker.add((t) => {
        const dt = Math.min(t.deltaMS / 1000, 0.05);
        if (layersRef.current !== appliedLayers) applyLayers(layersRef.current);
        state = step(state, dt, inputsRef.current);
        field.update(dt, state);
        urine.update(dt, state);

        const collector = collectorRef.current;
        collector.step(dt, state.urineFlow);
        beaker.update(dt, collector, state.urineConcentration, state.urineFlow);

        // ── the beat ──────────────────────────────────────────────────────
        // One cycle per beat, a quick systolic spike that decays.
        beatPhase += dt * (state.heartRate / 60);
        if (Math.floor(beatPhase) > lastBeat) {
          lastBeat = Math.floor(beatPhase);
          onBeatRef.current?.(state);
        }
        const s = beatPhase - Math.floor(beatPhase);
        const pulse = reduceMotion ? 0 : Math.pow(1 - s, 3); // 1 at beat → 0
        heart.scale.set(1 + pulse * 0.06); // pivot is the heart centre → scales in place
        // The arterial glow takes its colour from saturation, so the pulse that
        // runs the aorta dulls when the blood in it is not carrying much.
        const glowAlpha = (0.15 + pulse * 0.55) * (0.45 + 0.55 * state.sao2);
        const glowTint = oxyTint(state.sao2);
        for (const g of glows) { g.alpha = glowAlpha; g.tint = glowTint; }

        // ── the breath ────────────────────────────────────────────────────
        // Excursion scales with tidal volume: a 900 mL breath visibly moves more
        // chest than a 250 mL one, which is the point of that slider.
        const excursion = reduceMotion
          ? 0
          : 0.05 * clamp(inputsRef.current.tidalVolume / C.TIDAL_VOLUME_REST, 0.4, 1.9);
        const lungScale = 1 + state.inflation * excursion;
        lungArt.scale.set(lungScale);
        for (const l of lungs) {
          l.container.scale.set(lungScale);
          drawAlveoli(l.alveoli, l.def.alveoli, state.inflation, state.sao2);
        }
        drawDiaphragm(diaphragm, state.inflation);

        // Airflow direction and strength come from how fast the chest is
        // actually moving, so a breath-hold silences the airway for free.
        const rate = dt > 0 ? (state.inflation - lastInflation) / dt : 0;
        lastInflation = state.inflation;
        airPhase = (airPhase + rate * 260 * dt + CHEVRON_SPACING * 4) % CHEVRON_SPACING;
        drawAirflow(airflow, airPhase, rate);

        labels.update(state);

        lens.setOpen(nephronOpenRef.current);
        lens.update(dt, state);

        sampleClock += dt;
        if (sampleClock >= SAMPLE_PERIOD) {
          sampleClock -= SAMPLE_PERIOD;
          onSampleRef.current?.(state);
        }
        onStateRef.current?.(state);
      });

      cleanup = () => {
        ro.disconnect(); field.destroy(); urine.destroy(); beaker.destroy(); lens.destroy();
        app.destroy(true, { children: true });
      };
    })();

    return () => { disposed = true; cleanup?.(); };
  }, []);

  return <div ref={hostRef} className="scene-host" aria-hidden="true" />;
}

// ── static drawing ───────────────────────────────────────────────────────────
function fillClosed(g: Graphics, pts: { x: number; y: number }[]) {
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.closePath();
}

function organ(g: Graphics, pts: { x: number; y: number }[], fill: number, edge: number, fa = 0.5) {
  fillClosed(g, pts); g.fill({ color: fill, alpha: fa });
  fillClosed(g, pts); g.stroke({ color: edge, width: 1.5, alpha: 0.5 });
}

function drawTissue(tissue: Graphics) {
  organ(tissue, OUTLINES.bladder.pts, 0xefe0b8, 0xcbb066, 0.7);
}

/** Vector body silhouette, used only until the PNG figure loads. */
function drawVectorBody(g: Graphics) {
  fillClosed(g, OUTLINES.body.pts);
  g.fill({ color: 0xf3e7ea, alpha: 0.5 });
  fillClosed(g, OUTLINES.body.pts);
  g.stroke({ color: PALETTE.tissueEdge, width: 1.5, alpha: 0.45 });
}

/** Schematic kidney bean, used only until the PNG artwork loads. */
function drawKidneyBean(g: Graphics) {
  organ(g, OUTLINES.kidney.pts, PALETTE.tissue, PALETTE.tissueEdge, 0.62);
}

/** Vector heart, used only until the PNG artwork loads. */
function drawVectorHeart(heart: Graphics) {
  organ(heart, OUTLINES.heart.pts, PALETTE.tissue, PALETTE.tissueEdge, 0.6);
}

/** Lung parenchyma: pale, slightly warm, with a soft edge — spongy, not solid. */
function drawLungTissue(
  g: Graphics,
  pts: { x: number; y: number }[],
  fissures: readonly { x: number; y: number }[][],
) {
  fillClosed(g, pts);
  g.fill({ color: 0xf7dfe4, alpha: 0.9 });
  fillClosed(g, pts);
  g.stroke({ color: PALETTE.tissueEdge, width: 2, alpha: 0.6 });
  for (const f of fissures) strokePath(g, f, PALETTE.tissueEdge, 1.6, 0.45);
}

function drawAirway(g: Graphics) {
  for (const twig of AIRWAY.twigs) {
    strokePath(g, twig.pts, 0xffffff, 9, 0.9);
    strokePath(g, twig.pts, PALETTE.air, 6, 0.75);
  }
  for (const b of AIRWAY.bronchi) {
    strokePath(g, b.pts, 0xffffff, 17, 0.95);
    strokePath(g, b.pts, PALETTE.air, 13, 0.8);
  }
  strokePath(g, AIRWAY.trachea.pts, 0xffffff, 25, 0.95);
  strokePath(g, AIRWAY.trachea.pts, PALETTE.air, 20, 0.8);
  // tracheal rings — the detail that makes it read as a trachea and not a tube
  for (let s = 8; s < AIRWAY.trachea.length - 4; s += 11) {
    const p = AIRWAY.trachea.at(s);
    g.moveTo(p.x - 9, p.y).lineTo(p.x + 9, p.y)
      .stroke({ color: 0xffffff, width: 2.4, alpha: 0.75 });
  }
}

type Seg = (typeof SEGMENT_LIST)[number];

/**
 * Group the segments by the layer that owns them, so each group can be drawn
 * into its own Graphics and hidden as a unit. The `undefined` group is the
 * always-drawn spine: aorta, vena cava, the systemic bed and the heart stubs.
 */
function segmentsByLayer(): [LayerId | undefined, Seg[]][] {
  const groups = new Map<LayerId | undefined, Seg[]>();
  for (const seg of SEGMENT_LIST) {
    const layer = SEGMENT_LAYER[seg.id];
    const list = groups.get(layer) ?? [];
    list.push(seg);
    groups.set(layer, list);
  }
  return [...groups];
}

function drawVessels(g: Graphics, segs: readonly Seg[]) {
  for (const seg of segs) {
    const visualBoost = seg.kind === 'arterial' || seg.kind === 'venous' ? 1.35 : 1;
    strokePath(g, seg.path.pts, BODY_GRAPH.styles[seg.kind].lumen, (4 * seg.width + 3) * visualBoost, 0.96);
  }
}

/** The glomerular knot, drawn on top so it reads against the kidney artwork. */
function drawGlomerulus(g: Graphics) {
  g.circle(GLOMERULUS.x, GLOMERULUS.y, GLOMERULUS.r).fill({ color: PALETTE.arterial, alpha: 0.9 });
  g.circle(GLOMERULUS.x, GLOMERULUS.y, GLOMERULUS.r + 3).stroke({ color: 0xffffff, width: 2, alpha: 0.8 });
}

// ── per-frame drawing ────────────────────────────────────────────────────────

/**
 * Alveoli inflate with the breath and take their rim colour from the blood
 * leaving them — so at a glance the sacs themselves report whether the exchange
 * is working.
 */
function drawAlveoli(
  g: Graphics,
  defs: readonly { x: number; y: number; r: number }[],
  inflation: number,
  sao2: number,
) {
  g.clear();
  const rim = oxyTint(sao2);
  const scale = 0.86 + inflation * 0.24;
  for (const a of defs) {
    const r = a.r * scale;
    g.circle(a.x, a.y, r).fill({ color: 0xfffdfd, alpha: 0.9 });
    g.circle(a.x, a.y, r).stroke({ color: rim, width: 1.8, alpha: 0.5 });
  }
}

function drawDiaphragm(g: Graphics, inflation: number) {
  g.clear();
  const cy = DIAPHRAGM.domeY + (DIAPHRAGM.flatY - DIAPHRAGM.domeY) * inflation;
  const mid = (DIAPHRAGM.left.x + DIAPHRAGM.right.x) / 2;
  for (const [color, width, alpha] of [[0xffffff, 11, 0.85], [PALETTE.tissueEdge, 6, 0.8]] as const) {
    g.moveTo(DIAPHRAGM.left.x, DIAPHRAGM.left.y)
      .quadraticCurveTo(mid, cy, DIAPHRAGM.right.x, DIAPHRAGM.right.y)
      .stroke({ color, width, alpha });
  }
}

/**
 * Chevrons in the airway, marching with the air. Direction and opacity both come
 * from the chest's actual velocity, so they reverse on expiration and vanish
 * entirely during a breath-hold without anyone having to ask them to.
 */
function drawAirflow(g: Graphics, phase: number, rate: number) {
  g.clear();
  const alpha = clamp01(Math.abs(rate) * 0.85) * 0.8;
  if (alpha < 0.02) return;
  const dir = rate > 0 ? 1 : -1;
  for (const path of [AIRWAY.trachea, ...AIRWAY.bronchi]) {
    for (let s = phase; s < path.length; s += CHEVRON_SPACING) {
      const p = path.at(s);
      const edge = Math.min(s, path.length - s);
      const a = alpha * clamp01(edge / 18);
      if (a <= 0.01) continue;
      chevron(g, p.x, p.y, dir > 0 ? p.angle : p.angle + Math.PI, 6, 0xffffff, a);
    }
  }
}

/** A ">" pointing along `angle`, apex at (x, y). */
function chevron(g: Graphics, x: number, y: number, angle: number, size: number, color: number, alpha: number) {
  const spread = 0.72;
  g.moveTo(x + Math.cos(angle + Math.PI - spread) * size, y + Math.sin(angle + Math.PI - spread) * size)
    .lineTo(x, y)
    .lineTo(x + Math.cos(angle + Math.PI + spread) * size, y + Math.sin(angle + Math.PI + spread) * size)
    .stroke({ color, width: 2.6, alpha, cap: 'round', join: 'round' });
}

function drawArterialGlow(g: Graphics, segs: readonly Seg[]) {
  for (const seg of segs) {
    if (seg.kind !== 'arterial') continue;
    strokePath(g, seg.path.pts, PALETTE.arterial, 4 * seg.width + 8, 0.56);
  }
}

function strokePath(g: Graphics, pts: { x: number; y: number }[], color: number, width: number, alpha: number) {
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke({ color, width, cap: 'round', join: 'round', alpha });
}

// ── labels ───────────────────────────────────────────────────────────────────
// role labels: what each structure IS
// There are three organs on this plate now, so the label set is pruned to the
// structures the controls actually act on. The rest of the teaching has moved
// into the live callouts, which say more per pixel because they change.
const ROLE_LABELS: LabelDef[] = [
  // thorax
  { text: 'Trachea', at: { x: 524, y: 118 }, to: { x: 660, y: 96 }, align: 'left', group: 'lungs' },
  { text: 'Right lung', at: { x: 412, y: 236 }, to: { x: 288, y: 200 }, align: 'right', group: 'lungs' },
  { text: 'Alveoli', at: { x: 424, y: 300 }, to: { x: 262, y: 300 }, align: 'right', group: 'lungs' },
  { text: 'Left lung', at: { x: 640, y: 244 }, to: { x: 770, y: 206 }, align: 'left', group: 'lungs' },
  { text: 'Pulmonary artery', at: { x: 546, y: 202 }, to: { x: 748, y: 132 }, align: 'left', group: 'lungs' },
  { text: 'Heart', at: { x: 524, y: 268 }, to: { x: 300, y: 384 }, align: 'right', group: 'heart' },
  { text: 'Diaphragm', at: { x: 524, y: 424 }, to: { x: 768, y: 400 }, align: 'left', group: 'lungs' },
  // abdomen
  { text: 'Aorta', at: { x: 576, y: 400 }, to: { x: 700, y: 470 }, align: 'left' },
  { text: 'Renal artery', at: { x: 588, y: 496 }, to: { x: 470, y: 560 }, align: 'right', group: 'kidney' },
  { text: 'Kidney', at: { x: 716, y: 470 }, to: { x: 806, y: 446 }, align: 'left', group: 'kidney' },
  { text: 'Glomerulus', at: { x: 660, y: 470 }, to: { x: 800, y: 512 }, align: 'left', group: 'kidney' },
  { text: 'Loop of Henle', at: { x: 668, y: 582 }, to: { x: 800, y: 578 }, align: 'left', group: 'kidney' },
  { text: 'Collecting duct', at: { x: 706, y: 592 }, to: { x: 800, y: 620 }, align: 'left', group: 'kidney' },
  { text: 'Vena cava', at: { x: 420, y: 452 }, to: { x: 286, y: 470 }, align: 'right' },
  { text: 'Renal vein', at: { x: 438, y: 526 }, to: { x: 300, y: 556 }, align: 'right', group: 'kidney' },
  { text: 'Ureter', at: { x: 604, y: 676 }, to: { x: 664, y: 700 }, align: 'left', group: 'urinary' },
  { text: 'Bladder', at: { x: 546, y: 752 }, to: { x: 612, y: 766 }, align: 'left', group: 'urinary' },
];

// The urine callout is the punchline of the whole diagram, so it gets its own
// weight — everything else on the plate is a step on the way to this number.
const urineStyle = new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: 21, fontWeight: '900', fill: PALETTE.urineConc, letterSpacing: 0.4,
});

const bigStyle = (color: number) => new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: 22, fontWeight: '900', fill: color, letterSpacing: 0.4,
});

/** Midpoint of the ureter — where the urine callout's leader lands. */
const URETER_MID = SEGMENTS.ureter.path.at(SEGMENTS.ureter.path.length / 2);
// The SaO₂ callout points at the pulmonary vein: blood that has just finished
// being oxygenated. That is the number's actual meaning, and it doubles as that
// vessel's label.
const SAT_ANCHOR = SEGMENTS.pulmVeinL.path.at(SEGMENTS.pulmVeinL.path.length * 0.45);
const TISSUE_ANCHOR = SEGMENTS.body.path.at(SEGMENTS.body.path.length * 0.55);

function buildLabels() {
  const container = new Container();
  const roles = buildRoleLabels(ROLE_LABELS);
  container.addChild(roles.leaders, roles.plates); // leaders under the plates
  container.addChild(...roles.texts);

  // live teaching callouts — the lesson, in place, updating as you drag
  const calloutPlates = new Graphics();
  container.addChild(calloutPlates);

  // The two punchlines, one per organ, both heavy: what the lung loaded, and
  // what the kidney passed. Everything else on the plate is a step toward one
  // of them.
  const sat = new Text({ text: '', style: bigStyle(PALETTE.arterial) });
  sat.anchor.set(0, 0.5); sat.position.set(752, 292);
  const urine = new Text({ text: '', style: urineStyle });
  urine.anchor.set(0, 0.5); urine.position.set(796, 688);

  const filtered = new Text({ text: '', style: calloutStyle(PALETTE.filtrate) });
  filtered.anchor.set(0, 0.5); filtered.position.set(790, 506);
  const reabsorbed = new Text({ text: '', style: calloutStyle(PALETTE.venous) });
  reabsorbed.anchor.set(1, 0.5); reabsorbed.position.set(592, 616);
  const venous = new Text({ text: '', style: calloutStyle(PALETTE.venous) });
  venous.anchor.set(1, 0.5); venous.position.set(408, 690);
  const gas = new Text({ text: '', style: calloutStyle(PALETTE.ink) });
  gas.anchor.set(0.5, 0.5); gas.position.set(524, 806);
  container.addChild(sat, urine, filtered, reabsorbed, venous, gas);

  // Which layer each live callout belongs to. `venous` and `gas` report
  // whole-body numbers and belong to no organ, so they always show.
  const calloutLayer: [Text, LayerId][] = [
    [sat, 'lungs'], [urine, 'urinary'], [filtered, 'kidney'], [reabsorbed, 'kidney'],
  ];
  let vis: LayerVisibility = ALL_VISIBLE;
  const shown = (t: Text) => t.visible;

  /** Toggle layers. Redraws the label plates, so only call this on change. */
  const setVisibility = (next: LayerVisibility) => {
    vis = next;
    roles.setVisibility((group) => !group || next[group as LayerId]);
    for (const [text, layer] of calloutLayer) text.visible = next[layer];
    container.visible = next.labels;
  };

  const update = (s: State) => {
    const ff = Math.round(s.filtrationFraction * 100);
    const reabs = s.gfr > 0 ? Math.round((1 - s.urineFlow / s.gfr) * 100) : 0;
    const satTint = oxyTint(s.sao2);
    const venousTint = oxyTint(s.svo2);

    sat.text = `SaO₂ ${(s.sao2 * 100).toFixed(0)}%`;
    sat.style.fill = satTint;
    venous.text = `mixed venous ${(s.svo2 * 100).toFixed(0)}%`;
    venous.style.fill = venousTint;
    filtered.text = `≈ ${ff}% of plasma filtered`;
    reabsorbed.text = `≈ ${reabs}% reabsorbed → blood`;
    urine.text = `URINE ${s.urineFlow.toFixed(1)} mL/min`;
    // One line tying the two organs together: the lung sets the CO₂, the kidney
    // sets the bicarbonate, and the pH is the argument between them.
    gas.text =
      `PaCO₂ ${Math.round(s.paco2)} mmHg  ·  HCO₃⁻ ${s.hco3.toFixed(1)} mEq/L  ·  pH ${s.ph.toFixed(2)}`;

    // the text width changes with the numbers, so the plates are redrawn each
    // frame — and a callout whose organ is hidden draws nothing at all
    calloutPlates.clear();

    if (shown(sat)) {
      const satRect = plateFor(sat);
      drawCalloutLeader(calloutPlates, plateExit(satRect, SAT_ANCHOR, 1), SAT_ANCHOR, satTint);
      drawPlate(calloutPlates, satRect, satTint, 1);
      calloutPlates
        .roundRect(satRect.x, satRect.y, satRect.w, satRect.h, PLATE.radius)
        .stroke({ color: satTint, width: 2.6, alpha: 0.9 });
    }

    if (shown(filtered)) {
      const filteredRect = plateFor(filtered);
      drawCalloutLeader(calloutPlates, plateExit(filteredRect, GLOMERULUS, 1), GLOMERULUS, PALETTE.filtrate);
      drawPlate(calloutPlates, filteredRect, PALETTE.filtrate, 0.5);
    }
    if (shown(reabsorbed)) drawPlate(calloutPlates, plateFor(reabsorbed), PALETTE.venous, 0.5);

    const venousRect = plateFor(venous);
    drawCalloutLeader(calloutPlates, plateExit(venousRect, TISSUE_ANCHOR, 1), TISSUE_ANCHOR, venousTint);
    drawPlate(calloutPlates, venousRect, venousTint, 0.6);

    drawPlate(calloutPlates, plateFor(gas), PALETTE.ink, 0.4);

    // urine gets a heavier plate and a leader onto the ureter itself, so the
    // number is tied to the pipe it comes out of rather than floating nearby
    if (shown(urine)) {
      const urineRect = plateFor(urine);
      drawCalloutLeader(
        calloutPlates, plateExit(urineRect, URETER_MID, 1), URETER_MID, PALETTE.urineConc,
      );
      drawPlate(calloutPlates, urineRect, PALETTE.urineConc, 1);
      calloutPlates
        .roundRect(urineRect.x, urineRect.y, urineRect.w, urineRect.h, PLATE.radius)
        .stroke({ color: PALETTE.urineConc, width: 2.6, alpha: 0.9 });
    }
  };
  setVisibility(vis);
  update(REST_STATE);

  return { container, update, setVisibility };
}
