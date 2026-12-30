import * as THREE from 'three';
import type { GuitarStringNumber } from '../chart/types';
import type { JudgeGrade, LoopBounds, MeasureTickInfo, NoteRuntimeState } from '../game';
import type { GraphicsQuality, ThemeId } from '../storage/settings';

const STRING_COLORS_HEX: Record<GuitarStringNumber, number> = {
  6: 0xef4444, // Low E - Red
  5: 0xf59e0b, // A - Amber
  4: 0x38bdf8, // D - Sky
  3: 0x34d399, // G - Emerald
  2: 0xa78bfa, // B - Violet
  1: 0xf472b6, // High e - Pink
};

const STRING_COLORS_CSS: Record<GuitarStringNumber, string> = {
  6: '#ef4444',
  5: '#f59e0b',
  4: '#38bdf8',
  3: '#34d399',
  2: '#a78bfa',
  1: '#f472b6',
};

const GRADE_COLORS_HEX: Record<JudgeGrade, number> = {
  perfect: 0x34d399,
  great: 0x38bdf8,
  good: 0xf59e0b,
  miss: 0xf87171,
};

export interface Highway3DRenderParams {
  songTimeMs: number;
  speed: number;
  lookaheadMs: number;
  noteStates: readonly NoteRuntimeState[];
  measures: readonly MeasureTickInfo[];
  loopBounds: LoopBounds | null;
  livePitchString: GuitarStringNumber | null;
  activeTargetNoteId: string | null;
  isFrozen: boolean;
  nowMs: number;
}

interface PooledParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

const NECK_WIDTH = 6.2;
const NECK_LENGTH = 36;
const HIT_Z = 0;
const FAR_Z = -30;
const PAST_Z = 4.2;

function stringToX(stringNum: GuitarStringNumber): number {
  // 6E on left (-2.5) -> 1e on right (+2.5)
  const idx = 6 - stringNum;
  return -2.5 + idx * 1.0;
}

function createWoodFretboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#1c1512');
  grad.addColorStop(0.5, '#2b1e18');
  grad.addColorStop(1, '#1c1512');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle longitudinal wood grain lines
  for (let i = 0; i < 160; i += 1) {
    const x = Math.random() * 512;
    const w = 1 + Math.random() * 2.5;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(92, 61, 46, 0.16)' : 'rgba(12, 8, 6, 0.22)';
    ctx.fillRect(x, 0, w, 512);
  }

  // Pearl dot inlays along the center
  ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
  for (const y of [128, 256, 384]) {
    ctx.beginPath();
    ctx.arc(256, y, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  return tex;
}

function createLabelTexture(text: string, bgCss: string, fgCss = '#061018'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = bgCss;
  ctx.beginPath();
  ctx.roundRect(12, 20, 104, 88, 26);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = fgCss;
  ctx.font = text.length >= 3 ? 'bold 38px ui-monospace, monospace' : 'bold 54px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class Highway3DRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.PointLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hitBarMat: THREE.MeshStandardMaterial;
  private readonly fretboardTex: THREE.CanvasTexture;

  private readonly stringMeshes: THREE.Mesh[] = [];
  private readonly stringMats: THREE.MeshStandardMaterial[] = [];
  private readonly stringVib: number[] = [0, 0, 0, 0, 0, 0];
  private readonly targetRings: THREE.Mesh[] = [];

  private readonly dynamicGroup = new THREE.Group();
  private readonly fretBarPool: THREE.Mesh[] = [];
  private readonly noteGroupPool: Array<{
    group: THREE.Group;
    body: THREE.Mesh;
    bodyMat: THREE.MeshStandardMaterial;
    tail: THREE.Mesh;
    tailMat: THREE.MeshBasicMaterial;
    badge: THREE.Sprite;
  }> = [];
  private readonly chordGroupPool: Array<{
    group: THREE.Group;
    bar: THREE.Mesh;
    barMat: THREE.MeshStandardMaterial;
    label: THREE.Sprite;
  }> = [];
  private readonly labelTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly particles: PooledParticle[] = [];

  private readonly noteGeom: THREE.BoxGeometry;
  private readonly tailGeom: THREE.BoxGeometry;
  private readonly chordBarGeom: THREE.BoxGeometry;
  private readonly particleGeom: THREE.OctahedronGeometry;

  private quality: GraphicsQuality;
  private theme: ThemeId;
  private lastFrameMs = 0;

  constructor(
    canvas: HTMLCanvasElement,
    quality: GraphicsQuality = 'high',
    theme: ThemeId = 'frosted',
  ) {
    this.quality = quality;
    this.theme = theme;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality === 'high',
      alpha: true,
      powerPreference: quality === 'eco' ? 'low-power' : 'high-performance',
    });
    this.renderer.setPixelRatio(
      quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
    );
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0b1220, 0.028);

    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 100);
    this.camera.position.set(0, 6.2, 8.2);
    this.camera.lookAt(0, 0.2, -9.5);

    this.ambientLight = new THREE.AmbientLight(0xcbe8ff, 1.05);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    this.keyLight.position.set(3, 12, 8);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.PointLight(0x38bdf8, 18, 28);
    this.rimLight.position.set(0, 2.2, 1.5);
    this.scene.add(this.rimLight);

    // Fretboard deck with procedural rosewood/ebony grain
    this.fretboardTex = createWoodFretboardTexture();
    const deckGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.36, NECK_LENGTH);
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.fretboardTex,
      roughness: 0.58,
      metalness: 0.08,
    });
    const deck = new THREE.Mesh(deckGeom, deckMat);
    deck.position.set(0, -0.22, -NECK_LENGTH / 2 + PAST_Z);
    this.scene.add(deck);

    // Cream side bindings
    const bindGeom = new THREE.BoxGeometry(0.14, 0.4, NECK_LENGTH);
    const bindMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.2,
    });
    for (const side of [-1, 1]) {
      const bind = new THREE.Mesh(bindGeom, bindMat);
      bind.position.set(side * (NECK_WIDTH / 2 + 0.05), -0.2, -NECK_LENGTH / 2 + PAST_Z);
      this.scene.add(bind);
    }

    // Hit line glowing bar
    this.hitBarMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.5,
    });
    const hitBar = new THREE.Mesh(new THREE.BoxGeometry(NECK_WIDTH + 0.3, 0.08, 0.14), this.hitBarMat);
    hitBar.position.set(0, 0.02, HIT_Z);
    this.scene.add(hitBar);

    // 6 cylindrical strings (scaled gauge from low E to high e) & target rings
    for (let sIdx = 0; sIdx < 6; sIdx += 1) {
      const stringNum = (6 - sIdx) as GuitarStringNumber;
      const x = stringToX(stringNum);
      const radius = 0.048 - sIdx * 0.0055;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        emissive: STRING_COLORS_HEX[stringNum],
        emissiveIntensity: 0.28,
        roughness: 0.25,
        metalness: 0.85,
      });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, NECK_LENGTH, 8), mat);
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(x, 0.06, -NECK_LENGTH / 2 + PAST_Z);
      this.scene.add(cyl);
      this.stringMeshes.push(cyl);
      this.stringMats.push(mat);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.36, 0.045, 8, 24),
        new THREE.MeshBasicMaterial({
          color: STRING_COLORS_HEX[stringNum],
          transparent: true,
          opacity: 0.72,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.03, HIT_Z);
      this.scene.add(ring);
      this.targetRings.push(ring);
    }

    // Shared geometries
    this.noteGeom = new THREE.BoxGeometry(0.76, 0.28, 0.62);
    this.tailGeom = new THREE.BoxGeometry(0.28, 0.1, 1.0);
    this.chordBarGeom = new THREE.BoxGeometry(NECK_WIDTH - 0.35, 0.2, 0.56);
    this.particleGeom = new THREE.OctahedronGeometry(0.11, 0);

    // Preallocate scrolling metallic fret/measure bars
    const fretGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.055, 0.06);
    const fretMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.88,
      roughness: 0.22,
    });
    for (let i = 0; i < 16; i += 1) {
      const mesh = new THREE.Mesh(fretGeom, fretMat);
      mesh.visible = false;
      this.dynamicGroup.add(mesh);
      this.fretBarPool.push(mesh);
    }

    // Preallocate note mesh pool
    for (let i = 0; i < 48; i += 1) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.3,
        transparent: true,
        opacity: 1,
      });
      const body = new THREE.Mesh(this.noteGeom, bodyMat);
      body.position.y = 0.2;
      group.add(body);

      const tailMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.32,
      });
      const tail = new THREE.Mesh(this.tailGeom, tailMat);
      tail.position.y = 0.09;
      group.add(tail);

      const badge = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
      );
      badge.position.set(0, 0.62, 0);
      badge.scale.set(0.68, 0.68, 1);
      group.add(badge);

      group.visible = false;
      this.dynamicGroup.add(group);
      this.noteGroupPool.push({ group, body, bodyMat, tail, tailMat, badge });
    }

    // Preallocate chord bar pool
    for (let i = 0; i < 16; i += 1) {
      const group = new THREE.Group();
      const barMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.42,
        roughness: 0.3,
        metalness: 0.35,
        transparent: true,
        opacity: 0.9,
      });
      const bar = new THREE.Mesh(this.chordBarGeom, barMat);
      bar.position.y = 0.16;
      group.add(bar);

      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
      );
      label.position.set(0, 0.95, 0);
      label.scale.set(1.5, 1.5, 1);
      group.add(label);

      group.visible = false;
      this.dynamicGroup.add(group);
      this.chordGroupPool.push({ group, bar, barMat, label });
    }

    this.scene.add(this.dynamicGroup);

    // Preallocate spark particles
    const maxParticles = quality === 'high' ? 48 : 18;
    for (let i = 0; i < maxParticles; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(this.particleGeom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.45,
        active: false,
      });
    }

    this.setTheme(theme);
  }

  private getLabelTexture(key: string, text: string, bgCss: string): THREE.CanvasTexture {
    const existing = this.labelTexCache.get(key);
    if (existing) return existing;
    const tex = createLabelTexture(text, bgCss);
    this.labelTexCache.set(key, tex);
    return tex;
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.renderer.setPixelRatio(
      quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
    );
  }

  setTheme(theme: ThemeId): void {
    this.theme = theme;
    if (theme === 'neon') {
      this.ambientLight.color.setHex(0xd8b4fe);
      this.ambientLight.intensity = 1.05;
      this.rimLight.color.setHex(0xf472b6);
      this.rimLight.intensity = 24;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x130824);
    } else if (theme === 'acrylic') {
      this.ambientLight.color.setHex(0xe2e8f0);
      this.ambientLight.intensity = 1.25;
      this.rimLight.color.setHex(0x60a5fa);
      this.rimLight.intensity = 16;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x0f172a);
    } else if (theme === 'studio') {
      this.ambientLight.color.setHex(0xcbd5e1);
      this.ambientLight.intensity = 0.95;
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 12;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x090d14);
    } else {
      // frosted
      this.ambientLight.color.setHex(0xdcfce7);
      this.ambientLight.intensity = 1.15;
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 20;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x0b1524);
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(100, width);
    const safeH = Math.max(100, height);
    const aspect = safeW / safeH;
    this.camera.aspect = aspect;

    // Portrait mobile framing zooms out & pulls slightly higher so all 6 strings fit comfortably.
    if (aspect < 0.95) {
      this.camera.fov = 58;
      this.camera.position.set(0, 7.6, 10.6);
      this.camera.lookAt(0, -0.3, -10.5);
    } else {
      this.camera.fov = 46;
      this.camera.position.set(0, 5.8, 7.8);
      this.camera.lookAt(0, 0.25, -9.5);
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(safeW, safeH, false);
  }

  triggerHit(stringNum: GuitarStringNumber, grade: JudgeGrade): void {
    const idx = 6 - stringNum;
    if (idx >= 0 && idx < 6) {
      this.stringVib[idx] = 1.0;
    }
    if (grade === 'miss') return;

    const x = stringToX(stringNum);
    const colorHex = GRADE_COLORS_HEX[grade];
    const spawnCount = this.quality === 'high' ? 10 : 4;
    let spawned = 0;

    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + Math.random() * 0.2;
      p.mesh.visible = true;
      p.mesh.position.set(x + (Math.random() - 0.5) * 0.4, 0.22, HIT_Z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 3.8;
      p.vel.set(Math.cos(angle) * spd * 0.65, 2.5 + Math.random() * 3.2, Math.sin(angle) * spd * 0.4);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = 1;
      spawned += 1;
      if (spawned >= spawnCount) break;
    }
  }

  render(params: Highway3DRenderParams): void {
    const {
      songTimeMs,
      speed,
      lookaheadMs,
      noteStates,
      measures,
      livePitchString,
      activeTargetNoteId,
      isFrozen,
      nowMs,
    } = params;

    const dtSec = this.lastFrameMs > 0 ? Math.min(0.05, (nowMs - this.lastFrameMs) / 1000) : 0.016;
    this.lastFrameMs = nowMs;

    const safeLookaheadSongMs = lookaheadMs * Math.max(0.5, Math.min(1.5, speed));
    const timeToZ = (ms: number) => HIT_Z - ((ms - songTimeMs) / safeLookaheadSongMs) * Math.abs(FAR_Z);

    // Hit line color reflects Wait Mode freeze vs live theme
    const hitColor = isFrozen ? 0xf59e0b : this.theme === 'neon' ? 0xf472b6 : 0x38bdf8;
    this.hitBarMat.color.setHex(hitColor);
    this.hitBarMat.emissive.setHex(hitColor);
    this.hitBarMat.emissiveIntensity = isFrozen ? 2.1 : 1.5;

    // Vibrate strings & glow active live pitch string
    for (let i = 0; i < 6; i += 1) {
      const sNum = (6 - i) as GuitarStringNumber;
      const vib = this.stringVib[i];
      if (vib > 0.005) {
        this.stringMeshes[i].position.x = stringToX(sNum) + Math.sin(nowMs * 0.14) * vib * 0.075;
        this.stringVib[i] = Math.max(0, vib - dtSec * 3.4);
      } else {
        this.stringMeshes[i].position.x = stringToX(sNum);
      }

      const isLive = livePitchString === sNum;
      this.stringMats[i].emissiveIntensity = isLive ? 1.4 : vib > 0.05 ? 0.9 : 0.25;
      const ringMat = this.targetRings[i].material as THREE.MeshBasicMaterial;
      ringMat.opacity = isLive || vib > 0.05 ? 1.0 : 0.55;
      const s = isLive ? 1.18 : 1 + vib * 0.22;
      this.targetRings[i].scale.set(s, s, 1);
    }

    // Update scrolling measure fret bars
    let fretIdx = 0;
    for (const m of measures) {
      const z = timeToZ(m.startMs);
      if (z < FAR_Z || z > PAST_Z) continue;
      if (fretIdx >= this.fretBarPool.length) break;
      const bar = this.fretBarPool[fretIdx];
      bar.visible = true;
      bar.position.set(0, -0.01, z);
      fretIdx += 1;
    }
    for (let i = fretIdx; i < this.fretBarPool.length; i += 1) {
      this.fretBarPool[i].visible = false;
    }

    // Scroll subtle wood grain offset with song time for depth feel
    this.fretboardTex.offset.y = ((songTimeMs / safeLookaheadSongMs) * 1.5) % 1;

    // Reset pools
    for (const n of this.noteGroupPool) n.group.visible = false;
    for (const c of this.chordGroupPool) c.group.visible = false;

    let noteCursor = 0;
    let chordCursor = 0;

    for (const state of noteStates) {
      const n = state.note;
      const zStart = timeToZ(n.startMs);
      const zEnd = timeToZ(n.startMs + n.durationMs);
      if (zEnd > PAST_Z + 1) continue;
      if (zStart < FAR_Z - 2) break;

      const opacity = state.status === 'hit' ? 0.22 : state.status === 'missed' ? 0.35 : 1.0;

      if (n.kind === 'single') {
        if (noteCursor >= this.noteGroupPool.length) continue;
        const slot = this.noteGroupPool[noteCursor];
        noteCursor += 1;

        const colorHex = state.status === 'missed' ? 0xef4444 : STRING_COLORS_HEX[n.string];
        const colorCss = state.status === 'missed' ? '#ef4444' : STRING_COLORS_CSS[n.string];
        const isTarget = activeTargetNoteId === n.id;

        slot.group.visible = true;
        slot.group.position.set(stringToX(n.string), 0, zStart);
        slot.bodyMat.color.setHex(colorHex);
        slot.bodyMat.emissive.setHex(colorHex);
        slot.bodyMat.emissiveIntensity = isTarget ? 1.1 : 0.4;
        slot.bodyMat.opacity = opacity;
        const sc = isTarget ? 1.16 : 1.0;
        slot.body.scale.set(sc, sc, sc);

        const tailLen = Math.max(0, zStart - zEnd);
        if (tailLen > 0.7) {
          slot.tail.visible = true;
          slot.tail.scale.set(1, 1, tailLen);
          slot.tail.position.z = -tailLen / 2;
          slot.tailMat.color.setHex(colorHex);
          slot.tailMat.opacity = opacity * 0.32;
        } else {
          slot.tail.visible = false;
        }

        const tex = this.getLabelTexture(`n-${n.fret}-${colorCss}`, String(n.fret), colorCss);
        (slot.badge.material as THREE.SpriteMaterial).map = tex;
        (slot.badge.material as THREE.SpriteMaterial).opacity = opacity;
      } else {
        if (chordCursor >= this.chordGroupPool.length) continue;
        const slot = this.chordGroupPool[chordCursor];
        chordCursor += 1;

        const colorHex = state.status === 'missed' ? 0xef4444 : 0xf59e0b;
        const colorCss = state.status === 'missed' ? '#ef4444' : '#f59e0b';
        slot.group.visible = true;
        slot.group.position.set(0, 0, zStart);
        slot.barMat.color.setHex(colorHex);
        slot.barMat.emissive.setHex(colorHex);
        slot.barMat.opacity = opacity * 0.85;

        const tex = this.getLabelTexture(`c-${n.chordName}-${colorCss}`, n.chordName, colorCss);
        (slot.label.material as THREE.SpriteMaterial).map = tex;
        (slot.label.material as THREE.SpriteMaterial).opacity = opacity;
      }
    }

    // Update particles
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 9.8 * dtSec;
      p.mesh.position.addScaledVector(p.vel, dtSec);
      p.mesh.rotation.x += 5 * dtSec;
      p.mesh.rotation.y += 4 * dtSec;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - p.life / p.maxLife;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.fretboardTex.dispose();
    this.noteGeom.dispose();
    this.tailGeom.dispose();
    this.chordBarGeom.dispose();
    this.particleGeom.dispose();
    for (const tex of this.labelTexCache.values()) {
      tex.dispose();
    }
    this.labelTexCache.clear();
    this.renderer.dispose();
  }
}
