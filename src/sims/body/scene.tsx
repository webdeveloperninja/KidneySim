import { useEffect, useRef } from 'react';
import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import {
  SCENE, SEGMENTS, SEGMENT_LIST, OUTLINES, GLOMERULUS, BLADDER_CENTER, HEART_CENTER, BODY_GRAPH,
} from './anatomy';
import { ParticleField } from './particles';
import { UrinePath } from './urine';
import { Beaker } from './beaker';
import { NephronLens } from './lens';
import type { Collector } from './reservoir';
import { PALETTE, LUMEN } from './palette';
import { step, REST_STATE, type Inputs, type State } from '../sim/model';

const PARTICLE_COUNT = 2400;

// Anatomical heart artwork. Drop the PNG at public/heart.png and it replaces the
// drawn heart; if it's missing, we fall back to the vector heart so nothing breaks.
const HEART_ART = { url: '/heart.png', cx: 517, cy: 236, width: 220 };

// Kidney artwork sits BEHIND the nephron schematic (glomerulus, tubule, particles,
// callouts) so the filtration split stays legible on top of the realistic organ.
const KIDNEY_ART = { url: '/kidney.png', cx: 664, cy: 470, width: 210 };

// Body line-art figure — the anatomical ground. Sized so the torso aligns with the
// organ positions; head and legs run past the frame (torso-focused framing).
const BODY_ART = { url: '/body.png', cx: 517, cy: 452, width: 900 };

export function Scene({
  inputs, collector, nephronOpen = false, onNephronOpenChange, onState, onBeat,
}: {
  inputs: Inputs;
  /** The specimen beaker, owned by App so the controls can drive it. */
  collector: Collector;
  /** Whether the nephron magnifier is showing. Owned by App. */
  nephronOpen?: boolean;
  /** Fired when the scene itself opens or closes the lens (kidney tap, scrim, ×). */
  onNephronOpenChange?: (open: boolean) => void;
  onState?: (s: State) => void;
  onBeat?: (s: State) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const inputsRef = useRef(inputs); inputsRef.current = inputs;
  const collectorRef = useRef(collector); collectorRef.current = collector;
  const nephronOpenRef = useRef(nephronOpen); nephronOpenRef.current = nephronOpen;
  const onNephronRef = useRef(onNephronOpenChange); onNephronRef.current = onNephronOpenChange;
  const onStateRef = useRef(onState); onStateRef.current = onState;
  const onBeatRef = useRef(onBeat); onBeatRef.current = onBeat;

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

      const bodyArt = new Container();       // line-art figure, lowest layer
      const bodyFallback = new Graphics();   // vector silhouette until the PNG loads
      const tissue = new Graphics();
      const kidneyBean = new Graphics();     // fallback until the PNG loads
      const kidneyArt = new Container();     // realistic kidney, behind the schematic
      const vessels = new Graphics();
      const arterialGlow = new Graphics();   // brightens on the beat
      world.addChild(bodyArt, bodyFallback, tissue, kidneyBean, kidneyArt, vessels, arterialGlow);
      drawVectorBody(bodyFallback);
      drawTissue(tissue);
      drawKidneyBean(kidneyBean);
      drawVessels(vessels);
      drawArterialGlow(arterialGlow);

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

      const field = new ParticleField(app.renderer, PARTICLE_COUNT, BODY_GRAPH);
      world.addChild(field.container);
      world.addChild(urine.over);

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

      const beaker = new Beaker();
      world.addChild(beaker.container);

      const labels = buildLabels();
      world.addChild(labels.container);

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

      app.ticker.add((t) => {
        const dt = Math.min(t.deltaMS / 1000, 0.05);
        state = step(state, dt, inputsRef.current);
        field.update(dt, state);
        urine.update(dt, state);

        const collector = collectorRef.current;
        collector.step(dt, state.urineFlow);
        beaker.update(dt, collector, state.urineConcentration, state.urineFlow);

        // heartbeat: one cycle per beat, a quick systolic spike that decays
        beatPhase += dt * (state.heartRate / 60);
        if (Math.floor(beatPhase) > lastBeat) {
          lastBeat = Math.floor(beatPhase);
          onBeatRef.current?.(state);
        }
        const s = beatPhase - Math.floor(beatPhase);
        const pulse = reduceMotion ? 0 : Math.pow(1 - s, 3); // 1 at beat → 0
        heart.scale.set(1 + pulse * 0.06); // pivot is the heart centre → scales in place
        arterialGlow.alpha = 0.15 + pulse * 0.55;

        labels.update(state);

        lens.setOpen(nephronOpenRef.current);
        lens.update(dt, state);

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

function drawVessels(g: Graphics) {
  for (const seg of SEGMENT_LIST) {
    const visualBoost = seg.kind === 'arterial' || seg.kind === 'venous' ? 1.35 : 1;
    strokePath(g, seg.path.pts, LUMEN[seg.kind], (4 * seg.width + 3) * visualBoost, 0.96);
  }
  g.circle(BLADDER_CENTER.x, BLADDER_CENTER.y, 24).fill({ color: PALETTE.urineDilute, alpha: 0.18 });
  // glomerulus knot — drawn here so it sits ON TOP of the kidney artwork
  g.circle(GLOMERULUS.x, GLOMERULUS.y, GLOMERULUS.r).fill({ color: PALETTE.arterial, alpha: 0.9 });
  g.circle(GLOMERULUS.x, GLOMERULUS.y, GLOMERULUS.r + 3).stroke({ color: 0xffffff, width: 2, alpha: 0.8 });
}

function drawArterialGlow(g: Graphics) {
  for (const seg of SEGMENT_LIST) {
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
interface LabelDef {
  text: string;
  at: { x: number; y: number };      // anatomical anchor (dot)
  to: { x: number; y: number };      // text position
  align?: 'left' | 'right' | 'center';
}

// role labels: what each structure IS
const ROLE_LABELS: LabelDef[] = [
  { text: 'Heart', at: { x: 500, y: 268 }, to: { x: 392, y: 236 }, align: 'right' },
  { text: 'Aorta', at: { x: 566, y: 372 }, to: { x: 470, y: 372 }, align: 'right' },
  { text: 'Renal artery', at: { x: 588, y: 470 }, to: { x: 500, y: 536 }, align: 'right' },
  { text: 'Kidney', at: { x: 714, y: 430 }, to: { x: 792, y: 416 }, align: 'left' },
  { text: 'Afferent arteriole', at: { x: 632, y: 466 }, to: { x: 548, y: 426 }, align: 'right' },
  { text: 'Efferent arteriole', at: { x: 688, y: 478 }, to: { x: 778, y: 472 }, align: 'left' },
  { text: 'Loop of Henle', at: { x: 668, y: 556 }, to: { x: 786, y: 560 }, align: 'left' },
  { text: 'Collecting duct', at: { x: 706, y: 566 }, to: { x: 786, y: 596 }, align: 'left' },
  { text: 'Renal vein', at: { x: 438, y: 500 }, to: { x: 328, y: 538 }, align: 'right' },
  { text: 'Vena cava', at: { x: 384, y: 384 }, to: { x: 306, y: 376 }, align: 'right' },
  { text: 'Ureter', at: { x: 604, y: 650 }, to: { x: 650, y: 680 }, align: 'left' },
  { text: 'Bladder', at: { x: 546, y: 726 }, to: { x: 602, y: 742 }, align: 'left' },
];

const roleStyle = new TextStyle({
  fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
  fontSize: 16, fontWeight: '800', fill: PALETTE.ink, letterSpacing: 0.2,
});
const calloutStyle = (color: number) => new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: 16, fontWeight: '800', fill: color, letterSpacing: 0.1, align: 'center',
});
// The urine callout is the punchline of the whole diagram, so it gets its own
// weight — everything else on the plate is a step on the way to this number.
const urineStyle = new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: 21, fontWeight: '900', fill: PALETTE.urineConc, letterSpacing: 0.4,
});

/** Midpoint of the ureter — where the urine callout's leader lands. */
const URETER_MID = SEGMENTS.ureter.path.at(SEGMENTS.ureter.path.length / 2);

// Every label sits on an opaque plate: the artwork underneath it is busy (body
// lines, kidney photo, vessels), and a halo stroke alone left the type muddy.
const PLATE = { padX: 9, padY: 5, radius: 5, fill: 0xffffff, alpha: 0.98 };

interface Rect { x: number; y: number; w: number; h: number }

function plateFor(t: Text): Rect {
  return {
    x: t.x - t.anchor.x * t.width - PLATE.padX,
    y: t.y - t.anchor.y * t.height - PLATE.padY,
    w: t.width + PLATE.padX * 2,
    h: t.height + PLATE.padY * 2,
  };
}

function drawPlate(g: Graphics, r: Rect, edge: number, edgeAlpha: number) {
  g.roundRect(r.x, r.y, r.w, r.h, PLATE.radius).fill({ color: PLATE.fill, alpha: PLATE.alpha });
  g.roundRect(r.x, r.y, r.w, r.h, PLATE.radius).stroke({ color: edge, width: 1.4, alpha: edgeAlpha });
}

/** Where a ray from the plate's centre toward `target` crosses the plate edge. */
function plateExit(r: Rect, target: { x: number; y: number }, gap: number) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = target.x - cx, dy = target.y - cy;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: cx, y: cy };
  const s = Math.min(
    dx === 0 ? Infinity : (r.w / 2) / Math.abs(dx),
    dy === 0 ? Infinity : (r.h / 2) / Math.abs(dy),
  );
  const t = s + gap / len;
  return { x: cx + dx * t, y: cy + dy * t };
}

/** Leader line from the label plate to the structure, tipped with a filled arrowhead. */
function drawLeader(g: Graphics, from: { x: number; y: number }, to: LabelDef['at']) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 13, spread = 0.42;
  // stop the shaft short so the arrowhead, not the line, lands on the target
  const bx = to.x - Math.cos(ang) * head * 0.8;
  const by = to.y - Math.sin(ang) * head * 0.8;
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: 0xffffff, width: 5.2, alpha: 0.92, cap: 'round' });
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: PALETTE.ink, width: 2.8, alpha: 0.96, cap: 'round' });
  g.circle(to.x, to.y, 5).fill({ color: 0xffffff, alpha: 0.95 });
  g.circle(to.x, to.y, 3).fill({ color: PALETTE.ink, alpha: 0.9 });
  g.moveTo(to.x, to.y)
    .lineTo(to.x + Math.cos(ang + Math.PI - spread) * head, to.y + Math.sin(ang + Math.PI - spread) * head)
    .lineTo(to.x + Math.cos(ang + Math.PI + spread) * head, to.y + Math.sin(ang + Math.PI + spread) * head)
    .closePath()
    .fill({ color: PALETTE.ink, alpha: 0.98 });
}

function drawCalloutLeader(g: Graphics, from: { x: number; y: number }, to: { x: number; y: number }, color: number) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 13, spread = 0.42;
  const bx = to.x - Math.cos(ang) * head * 0.8;
  const by = to.y - Math.sin(ang) * head * 0.8;
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: 0xffffff, width: 5.5, alpha: 0.94, cap: 'round' });
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color, width: 3, alpha: 0.98, cap: 'round' });
  g.moveTo(to.x, to.y)
    .lineTo(to.x + Math.cos(ang + Math.PI - spread) * head, to.y + Math.sin(ang + Math.PI - spread) * head)
    .lineTo(to.x + Math.cos(ang + Math.PI + spread) * head, to.y + Math.sin(ang + Math.PI + spread) * head)
    .closePath()
    .fill({ color, alpha: 0.98 });
}

function buildLabels() {
  const container = new Container();
  const leaders = new Graphics();
  const plates = new Graphics();
  container.addChild(leaders, plates); // leaders under the plates they emerge from

  for (const d of ROLE_LABELS) {
    const t = new Text({ text: d.text, style: roleStyle });
    t.anchor.set(d.align === 'right' ? 1 : d.align === 'center' ? 0.5 : 0, 0.5);
    t.position.set(d.to.x, d.to.y);
    const rect = plateFor(t);
    drawPlate(plates, rect, PALETTE.ink, 0.28);
    drawLeader(leaders, plateExit(rect, d.at, 1), d.at);
    container.addChild(t);
  }

  // live teaching callouts — the lesson, in place, updating as you drag
  const calloutPlates = new Graphics();
  container.addChild(calloutPlates);
  const filtered = new Text({ text: '', style: calloutStyle(PALETTE.filtrate) });
  filtered.anchor.set(0, 0.5); filtered.position.set(756, 350);
  const reabsorbed = new Text({ text: '', style: calloutStyle(PALETTE.venous) });
  reabsorbed.anchor.set(1, 0.5); reabsorbed.position.set(598, 584);
  const urine = new Text({ text: '', style: urineStyle });
  urine.anchor.set(0, 0.5); urine.position.set(802, 654);
  container.addChild(filtered, reabsorbed, urine);

  const tinted: [Text, number][] = [
    [filtered, PALETTE.filtrate], [reabsorbed, PALETTE.venous],
  ];

  const update = (s: State) => {
    const ff = Math.round(s.filtrationFraction * 100);
    const reabs = s.gfr > 0 ? Math.round((1 - s.urineFlow / s.gfr) * 100) : 0;
    filtered.text = `≈ ${ff}% of plasma filtered`;
    reabsorbed.text = `≈ ${reabs}% reabsorbed → blood`;
    urine.text = `URINE ${s.urineFlow.toFixed(1)} mL/min`;
    // the text width changes with the numbers, so the plates are redrawn each frame
    calloutPlates.clear();
    const filteredRect = plateFor(filtered);
    drawCalloutLeader(calloutPlates, plateExit(filteredRect, GLOMERULUS, 1), GLOMERULUS, PALETTE.filtrate);
    for (const [t, color] of tinted) drawPlate(calloutPlates, plateFor(t), color, 0.5);

    // urine gets a heavier plate and a leader onto the ureter itself, so the
    // number is tied to the pipe it comes out of rather than floating nearby
    const urineRect = plateFor(urine);
    drawCalloutLeader(
      calloutPlates, plateExit(urineRect, URETER_MID, 1), URETER_MID, PALETTE.urineConc,
    );
    drawPlate(calloutPlates, urineRect, PALETTE.urineConc, 1);
    calloutPlates
      .roundRect(urineRect.x, urineRect.y, urineRect.w, urineRect.h, PLATE.radius)
      .stroke({ color: PALETTE.urineConc, width: 2.6, alpha: 0.9 });
  };
  update(REST_STATE);

  return { container, update };
}
