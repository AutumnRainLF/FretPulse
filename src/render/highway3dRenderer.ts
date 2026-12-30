import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GuitarStringNumber, NoteTechnique, StrumDirection } from '../chart/types';
import type { JudgeGrade, LoopBounds, MeasureTickInfo, NoteRuntimeState } from '../game';
import type { GraphicsQuality, ThemeId } from '../storage/settings';

export type CameraAnglePreset = 'standard' | 'overhead' | 'pov';

const STRING_COLORS_HEX: Record<GuitarStringNumber, number> = {
  6: 0xdc5252, // Low E - Warm muted red
  5: 0xd9942c, // A - Warm amber
  4: 0x3ba6dc, // D - Balanced sky
  3: 0x36b989, // G - Soft emerald
  2: 0x8f74e8, // B - Soft violet
  1: 0xd86aa6, // High e - Muted rose
};

const STRING_COLORS_CSS: Record<GuitarStringNumber, string> = {
  6: '#e06060',
  5: '#e3a23d',
  4: '#48b5e8',
  3: '#3cc996',
  2: '#9c83ef',
  1: '#e078b1',
};

const GRADE_COLORS_HEX: Record<JudgeGrade, number> = {
  perfect: 0x34d399,
  great: 0x38bdf8,
  good: 0xf59e0b,
  miss: 0xf87171,
};

const TECHNIQUE_SHORT: Partial<Record<NoteTechnique, { text: string; bg: string }>> = {
  hammer: { text: 'H', bg: '#38bdf8' },
  pull: { text: 'P', bg: '#a78bfa' },
  slide: { text: 'S', bg: '#34d399' },
  bend: { text: 'B', bg: '#f59e0b' },
  mute: { text: 'PM', bg: '#94a3b8' },
};

const DEFAULT_STRING_LABELS = ['6E', '5A', '4D', '3G', '2B', '1e'] as const;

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

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  active: boolean;
}

interface NoteSlot {
  group: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  base: THREE.Mesh | null;
  rim: THREE.Mesh | null;
  tail: THREE.Mesh;
  tailMat: THREE.MeshBasicMaterial;
  badge: THREE.Sprite;
}

interface ChordSlot {
  group: THREE.Group;
  bar: THREE.Mesh;
  barMat: THREE.MeshStandardMaterial;
  base: THREE.Mesh | null;
  caps: THREE.Mesh[];
  pips: THREE.Mesh[];
  label: THREE.Sprite;
}

interface CameraFraming {
  fov: number;
  pos: THREE.Vector3;
  lookAt: THREE.Vector3;
}

const NECK_WIDTH = 6.2;
const NECK_LENGTH = 36;
const HIT_Z = 0;
const FAR_Z = -30;
const PAST_Z = 4.2;

function stringToX(stringNum: GuitarStringNumber): number {
  const idx = 6 - stringNum;
  return -2.5 + idx * 1.0;
}

function computeCameraFraming(preset: CameraAnglePreset, isPortrait: boolean): CameraFraming {
  if (preset === 'overhead') {
    return isPortrait
      ? { fov: 56, pos: new THREE.Vector3(0, 11.4, 7.6), lookAt: new THREE.Vector3(0, -0.4, -7.2) }
      : { fov: 48, pos: new THREE.Vector3(0, 9.6, 6.0), lookAt: new THREE.Vector3(0, -0.2, -6.8) };
  }
  if (preset === 'pov') {
    return isPortrait
      ? { fov: 62, pos: new THREE.Vector3(0, 4.2, 8.2), lookAt: new THREE.Vector3(0, 0.0, -13.5) }
      : { fov: 56, pos: new THREE.Vector3(0, 3.4, 6.2), lookAt: new THREE.Vector3(0, 0.25, -13.5) };
  }
  return isPortrait
    ? { fov: 58, pos: new THREE.Vector3(0, 7.6, 10.6), lookAt: new THREE.Vector3(0, -0.3, -10.5) }
    : { fov: 46, pos: new THREE.Vector3(0, 5.8, 7.8), lookAt: new THREE.Vector3(0, 0.25, -9.5) };
}

function createWoodFretboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#1e130e');
  grad.addColorStop(0.5, '#332118');
  grad.addColorStop(1, '#1e130e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 180; i += 1) {
    const x = Math.random() * 512;
    const w = 1 + Math.random() * 2.5;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(98, 62, 44, 0.16)' : 'rgba(10, 6, 4, 0.22)';
    ctx.fillRect(x, 0, w, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Smooth glowing gradient ribbon texture for sustain tails (fades cleanly to edges & tip). */
function createSustainTailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const gradY = ctx.createLinearGradient(0, 0, 0, 256);
  gradY.addColorStop(0, 'rgba(255,255,255,0.0)');
  gradY.addColorStop(0.22, 'rgba(255,255,255,0.38)');
  gradY.addColorStop(0.88, 'rgba(255,255,255,0.95)');
  gradY.addColorStop(1, 'rgba(255,255,255,1.0)');
  ctx.fillStyle = gradY;
  ctx.fillRect(0, 0, 64, 256);

  // Soft horizontal falloff mask so the center reads like a sleek energy beam
  ctx.globalCompositeOperation = 'destination-in';
  const gradX = ctx.createLinearGradient(0, 0, 64, 0);
  gradX.addColorStop(0, 'rgba(255,255,255,0)');
  gradX.addColorStop(0.32, 'rgba(255,255,255,0.82)');
  gradX.addColorStop(0.5, 'rgba(255,255,255,1)');
  gradX.addColorStop(0.68, 'rgba(255,255,255,0.82)');
  gradX.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradX;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** High-DPI frosted dark squircle badge with glowing string-colored border & white fret text. */
function createNoteBadgeTexture(
  fretText: string,
  accentCss: string,
  technique?: NoteTechnique,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Subtle outer drop halo
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = 'rgba(9, 16, 28, 0.88)';
  ctx.beginPath();
  ctx.roundRect(30, 38, 196, 176, 46);
  ctx.fill();
  ctx.restore();

  // Frosted subtle top specular sheen
  const sheen = ctx.createLinearGradient(0, 38, 0, 130);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.roundRect(34, 42, 188, 92, 42);
  ctx.fill();

  // Crisp string-colored border ring
  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(30, 38, 196, 176, 46);
  ctx.stroke();

  // Crisp white fret number
  ctx.save();
  ctx.fillStyle = '#f8fafc';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 8;
  ctx.font =
    fretText.length >= 2
      ? '800 94px "Inter", "Segoe UI", ui-monospace, sans-serif'
      : '800 108px "Inter", "Segoe UI", ui-monospace, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fretText, 128, 130);
  ctx.restore();

  // Optional technique micro-pill badge in top-right corner (H / P / S / B / PM)
  const tech = technique ? TECHNIQUE_SHORT[technique] : undefined;
  if (tech) {
    const pw = tech.text.length >= 2 ? 78 : 58;
    const px = 242 - pw;
    const py = 14;
    ctx.fillStyle = tech.bg;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, 54, 27);
    ctx.fill();
    ctx.strokeStyle = '#07101c';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = '#06111c';
    ctx.font = '800 32px "Inter", ui-monospace, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tech.text, px + pw / 2, py + 29);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** High-DPI wide dark frosted chord banner with chord name + strum arrow. */
function createChordBannerTexture(
  chordName: string,
  accentCss: string,
  strumDir?: StrumDirection,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 384, 160);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = 'rgba(10, 16, 28, 0.9)';
  ctx.beginPath();
  ctx.roundRect(14, 18, 356, 124, 62);
  ctx.fill();
  ctx.restore();

  const sheen = ctx.createLinearGradient(0, 18, 0, 82);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.roundRect(18, 22, 348, 60, 56);
  ctx.fill();

  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(14, 18, 356, 124, 62);
  ctx.stroke();

  const arrow = strumDir === 'up' ? '↑' : strumDir === 'down' ? '↓' : '↕';
  const nameSize = chordName.length >= 4 ? 64 : 74;

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${nameSize}px "Inter", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(chordName, 162, 82);

  // Subtle vertical divider + strum direction chip on right
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(276, 44);
  ctx.lineTo(276, 116);
  ctx.stroke();

  ctx.fillStyle = accentCss;
  ctx.font = '800 58px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(arrow, 320, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Crisp dark metallic floor plaque for each string's live open tuning (6E / 6D / 6D#, etc.). */
function createStringPlaqueTexture(label: string, accentCss: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 96);

  ctx.fillStyle = 'rgba(8, 14, 24, 0.88)';
  ctx.beginPath();
  ctx.roundRect(8, 10, 112, 76, 18);
  ctx.fill();

  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#f1f5f9';
  ctx.font = label.length >= 3 ? '800 38px "Inter", ui-monospace, sans-serif' : '800 44px "Inter", ui-monospace, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class Highway3DRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.PointLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hitBarMat: THREE.MeshStandardMaterial;
  private readonly fretboardTex: THREE.CanvasTexture;
  private readonly sustainTailTex: THREE.CanvasTexture;
  private bakedDeckTextures: THREE.Texture[] = [];
  private readonly proceduralNeckGroup = new THREE.Group();
  private loadedNeckRoot: THREE.Object3D | null = null;

  private readonly stringMeshes: THREE.Mesh[] = [];
  private readonly stringMats: THREE.MeshStandardMaterial[] = [];
  private readonly stringVib: number[] = [0, 0, 0, 0, 0, 0];
  private readonly targetRings: THREE.Mesh[] = [];
  private readonly stringPlaques: THREE.Mesh[] = [];
  private currentStringLabels: string[] = [...DEFAULT_STRING_LABELS];

  private readonly dynamicGroup = new THREE.Group();
  private readonly fretBarPool: THREE.Mesh[] = [];
  private readonly loopGatePool: THREE.Mesh[] = [];
  private readonly loopRails: THREE.Mesh[] = [];
  private readonly noteGroupPool: NoteSlot[] = [];
  private readonly chordGroupPool: ChordSlot[] = [];
  private readonly labelTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly particles: PooledParticle[] = [];
  private readonly shockwaves: ShockwaveRing[] = [];

  private readonly noteGeom: THREE.BoxGeometry;
  private readonly tailGeom: THREE.PlaneGeometry;
  private readonly chordBarGeom: THREE.BoxGeometry;
  private readonly particleGeom: THREE.OctahedronGeometry;
  private readonly shockwaveGeom: THREE.RingGeometry;
  private readonly pipGeom: THREE.SphereGeometry;
  private readonly sharedGemBaseMat: THREE.MeshStandardMaterial;
  private readonly sharedGemRimMat: THREE.MeshStandardMaterial;
  private readonly sharedChordBaseMat: THREE.MeshStandardMaterial;
  private readonly sharedChordCapMat: THREE.MeshStandardMaterial;
  private readonly sharedPipMat: THREE.MeshStandardMaterial;
  private extraDisposables: Array<{ dispose(): void }> = [];

  private quality: GraphicsQuality;
  private theme: ThemeId;
  private cameraPreset: CameraAnglePreset = 'standard';
  private isPortrait = false;
  private currentLookAt = new THREE.Vector3(0, 0.25, -9.5);
  private targetCamera = computeCameraFraming('standard', false);
  private lastFrameMs = 0;
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    quality: GraphicsQuality = 'high',
    theme: ThemeId = 'frosted',
    initialCameraPreset: CameraAnglePreset = 'standard',
  ) {
    this.quality = quality;
    this.theme = theme;
    this.cameraPreset = initialCameraPreset;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality === 'high',
      alpha: false,
      powerPreference: quality === 'eco' ? 'low-power' : 'high-performance',
    });
    const dpr = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07111f);
    this.scene.fog = new THREE.FogExp2(0x07111f, 0.024);

    // Restrained studio IBL environment map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    if ('environmentIntensity' in this.scene) {
      (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.34;
    }
    pmrem.dispose();

    const startFraming = computeCameraFraming(initialCameraPreset, false);
    this.targetCamera = startFraming;
    this.currentLookAt.copy(startFraming.lookAt);
    this.camera = new THREE.PerspectiveCamera(startFraming.fov, 16 / 9, 0.1, 100);
    this.camera.position.copy(startFraming.pos);
    this.camera.lookAt(startFraming.lookAt);

    // Soft anti-glare 3-point studio lighting
    this.ambientLight = new THREE.AmbientLight(0xd4e2f4, 0.52);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xfff4e6, 0.82);
    this.keyLight.position.set(4, 11, 6);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.32);
    this.fillLight.position.set(-5, 6, -4);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.PointLight(0x38bdf8, 5.2, 22, 2);
    this.rimLight.position.set(0, 3.6, 3.2);
    this.scene.add(this.rimLight);

    // Restrained selective bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.2, 0.45, 0.9);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Procedural fallback neck (hidden once Blender PBR guitar_neck.glb loads)
    this.fretboardTex = createWoodFretboardTexture();
    this.sustainTailTex = createSustainTailTexture();

    const deckGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.36, NECK_LENGTH);
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.fretboardTex,
      roughness: 0.68,
      metalness: 0.04,
    });
    const deck = new THREE.Mesh(deckGeom, deckMat);
    deck.position.set(0, -0.22, -NECK_LENGTH / 2 + PAST_Z);
    this.proceduralNeckGroup.add(deck);

    const bindGeom = new THREE.BoxGeometry(0.14, 0.4, NECK_LENGTH);
    const bindMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.48,
      metalness: 0.08,
    });
    for (const side of [-1, 1]) {
      const bind = new THREE.Mesh(bindGeom, bindMat);
      bind.position.set(side * (NECK_WIDTH / 2 + 0.05), -0.2, -NECK_LENGTH / 2 + PAST_Z);
      this.proceduralNeckGroup.add(bind);
    }
    this.scene.add(this.proceduralNeckGroup);

    // Hit line bar
    this.hitBarMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.85,
      roughness: 0.32,
      metalness: 0.45,
    });
    const hitBar = new THREE.Mesh(new THREE.BoxGeometry(NECK_WIDTH + 0.32, 0.08, 0.13), this.hitBarMat);
    hitBar.position.set(0, 0.025, HIT_Z);
    this.scene.add(hitBar);

    // 6 satin metallic strings, target rings & dynamic floor string nameplates
    const plaqueGeom = new THREE.PlaneGeometry(0.76, 0.56);
    for (let sIdx = 0; sIdx < 6; sIdx += 1) {
      const stringNum = (6 - sIdx) as GuitarStringNumber;
      const x = stringToX(stringNum);
      const radius = 0.048 - sIdx * 0.0055;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        emissive: STRING_COLORS_HEX[stringNum],
        emissiveIntensity: 0.12,
        roughness: 0.36,
        metalness: 0.78,
      });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, NECK_LENGTH, 10), mat);
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(x, 0.065, -NECK_LENGTH / 2 + PAST_Z);
      this.scene.add(cyl);
      this.stringMeshes.push(cyl);
      this.stringMats.push(mat);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.36, 0.045, 10, 28),
        new THREE.MeshStandardMaterial({
          color: STRING_COLORS_HEX[stringNum],
          emissive: STRING_COLORS_HEX[stringNum],
          emissiveIntensity: 0.38,
          transparent: true,
          opacity: 0.76,
          roughness: 0.36,
          metalness: 0.3,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.032, HIT_Z);
      this.scene.add(ring);
      this.targetRings.push(ring);

      const pTex = createStringPlaqueTexture(
        DEFAULT_STRING_LABELS[sIdx],
        STRING_COLORS_CSS[stringNum],
      );
      const plaque = new THREE.Mesh(
        plaqueGeom,
        new THREE.MeshBasicMaterial({ map: pTex, transparent: true }),
      );
      plaque.rotation.x = -Math.PI / 2.6;
      plaque.position.set(x, 0.09, HIT_Z + 0.92);
      this.scene.add(plaque);
      this.stringPlaques.push(plaque);
    }
    this.extraDisposables.push(plaqueGeom);

    // Shared geometries & materials
    this.noteGeom = new THREE.BoxGeometry(0.76, 0.28, 0.62);
    this.tailGeom = new THREE.PlaneGeometry(0.46, 1.0);
    this.tailGeom.rotateX(-Math.PI / 2);
    this.chordBarGeom = new THREE.BoxGeometry(NECK_WIDTH - 0.35, 0.2, 0.56);
    this.particleGeom = new THREE.OctahedronGeometry(0.1, 0);
    this.shockwaveGeom = new THREE.RingGeometry(0.32, 0.44, 28);
    this.shockwaveGeom.rotateX(-Math.PI / 2);
    this.pipGeom = new THREE.SphereGeometry(0.115, 10, 8);

    this.sharedGemBaseMat = new THREE.MeshStandardMaterial({
      color: 0x111722,
      metalness: 0.72,
      roughness: 0.44,
    });
    this.sharedGemRimMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.82,
      roughness: 0.24,
      transparent: true,
      opacity: 0.92,
    });
    this.sharedChordBaseMat = new THREE.MeshStandardMaterial({
      color: 0x101621,
      metalness: 0.72,
      roughness: 0.44,
    });
    this.sharedChordCapMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd6,
      metalness: 0.78,
      roughness: 0.32,
    });
    this.sharedPipMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.2,
    });

    // Preallocate scrolling satin fret/measure bars
    const fretGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.055, 0.06);
    const fretMat = new THREE.MeshStandardMaterial({
      color: 0xadb8c6,
      metalness: 0.74,
      roughness: 0.36,
    });
    for (let i = 0; i < 16; i += 1) {
      const mesh = new THREE.Mesh(fretGeom, fretMat);
      mesh.visible = false;
      this.dynamicGroup.add(mesh);
      this.fretBarPool.push(mesh);
    }

    // Preallocate glowing cyan A-B loop boundary gate bars and side rails
    const loopGateGeom = new THREE.BoxGeometry(NECK_WIDTH + 0.16, 0.055, 0.11);
    const loopGateMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.95,
      transparent: true,
      opacity: 0.9,
      roughness: 0.28,
      metalness: 0.35,
    });
    for (let i = 0; i < 6; i += 1) {
      const gate = new THREE.Mesh(loopGateGeom, loopGateMat);
      gate.visible = false;
      this.dynamicGroup.add(gate);
      this.loopGatePool.push(gate);
    }
    const loopRailGeom = new THREE.BoxGeometry(0.11, 0.09, NECK_LENGTH);
    const loopRailMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(loopRailGeom, loopRailMat);
      rail.position.set(side * (NECK_WIDTH / 2 + 0.06), 0.04, -NECK_LENGTH / 2 + PAST_Z);
      rail.visible = false;
      this.scene.add(rail);
      this.loopRails.push(rail);
    }
    this.extraDisposables.push(loopGateGeom, loopGateMat, loopRailGeom, loopRailMat);

    // Preallocate note mesh pool (with gradient sustain ribbon + crisp frosted badge)
    for (let i = 0; i < 48; i += 1) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x3ba6dc,
        emissive: 0x3ba6dc,
        emissiveIntensity: 0.26,
        roughness: 0.26,
        metalness: 0.18,
        transparent: true,
        opacity: 1,
      });
      const body = new THREE.Mesh(this.noteGeom, bodyMat);
      body.position.y = 0.2;
      group.add(body);

      const tailMat = new THREE.MeshBasicMaterial({
        color: 0x3ba6dc,
        map: this.sustainTailTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const tail = new THREE.Mesh(this.tailGeom, tailMat);
      tail.position.y = 0.08;
      group.add(tail);

      const badge = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
      );
      badge.position.set(0, 0.66, 0);
      badge.scale.set(0.84, 0.84, 1);
      group.add(badge);

      group.visible = false;
      this.dynamicGroup.add(group);
      this.noteGroupPool.push({
        group,
        body,
        bodyMat,
        base: null,
        rim: null,
        tail,
        tailMat,
        badge,
      });
    }

    // Preallocate chord bar pool (with 6 string-position indicator pips + wide chord banner)
    for (let i = 0; i < 16; i += 1) {
      const group = new THREE.Group();
      const barMat = new THREE.MeshStandardMaterial({
        color: 0xd9942c,
        emissive: 0xd9942c,
        emissiveIntensity: 0.3,
        roughness: 0.3,
        metalness: 0.22,
        transparent: true,
        opacity: 0.92,
      });
      const bar = new THREE.Mesh(this.chordBarGeom, barMat);
      bar.position.y = 0.16;
      group.add(bar);

      const pips: THREE.Mesh[] = [];
      for (let s = 0; s < 6; s += 1) {
        const sNum = (6 - s) as GuitarStringNumber;
        const pip = new THREE.Mesh(this.pipGeom, this.sharedPipMat);
        pip.position.set(stringToX(sNum), 0.33, 0);
        pip.visible = false;
        group.add(pip);
        pips.push(pip);
      }

      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false }),
      );
      label.position.set(0, 0.92, 0);
      label.scale.set(2.15, 0.9, 1);
      group.add(label);

      group.visible = false;
      this.dynamicGroup.add(group);
      this.chordGroupPool.push({ group, bar, barMat, base: null, caps: [], pips, label });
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

    // Preallocate 12 hit shockwave expanding rings
    for (let i = 0; i < 12; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.shockwaveGeom, mat);
      mesh.visible = false;
      mesh.position.y = 0.048;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        life: 0,
        maxLife: 0.36,
        active: false,
      });
    }

    this.setTheme(theme);
    void this.loadBlenderModels();
  }

  private async loadBlenderModels(): Promise<void> {
    const loader = new GLTFLoader();
    const base = `${import.meta.env.BASE_URL}models/`;

    const loadSafe = async (file: string) => {
      try {
        return await loader.loadAsync(`${base}${file}`);
      } catch (err) {
        console.warn(`Optional GLB asset "${file}" failed to load, keeping procedural fallback:`, err);
        return null;
      }
    };

    const [neckGltf, gemGltf, chordGltf] = await Promise.all([
      loadSafe('guitar_neck.glb'),
      loadSafe('note_gem.glb'),
      loadSafe('chord_bar.glb'),
    ]);

    if (this.disposed) return;

    if (neckGltf) {
      const neckRoot = neckGltf.scene;
      this.bakedDeckTextures = [];
      neckRoot.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('FretboardDeck')) {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat) {
              const maps = [mat.map, mat.roughnessMap, mat.normalMap];
              for (const tex of maps) {
                if (!tex) continue;
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                this.bakedDeckTextures.push(tex);
              }
              mat.needsUpdate = true;
            }
          }
        }
      });
      this.loadedNeckRoot = neckRoot;
      this.scene.add(neckRoot);
      this.proceduralNeckGroup.visible = false;
    }

    if (gemGltf) {
      let baseGeom: THREE.BufferGeometry | null = null;
      let bodyGeom: THREE.BufferGeometry | null = null;
      let rimGeom: THREE.BufferGeometry | null = null;
      gemGltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('NoteGemBase') && !baseGeom) baseGeom = mesh.geometry;
          else if (mesh.name.includes('NoteGemBody') && !bodyGeom) bodyGeom = mesh.geometry;
          else if (mesh.name.includes('NoteGemRim') && !rimGeom) rimGeom = mesh.geometry;
        }
      });
      if (bodyGeom) {
        this.extraDisposables.push(bodyGeom);
        for (const slot of this.noteGroupPool) {
          slot.body.geometry = bodyGeom;
        }
      }
      if (baseGeom) {
        this.extraDisposables.push(baseGeom);
        for (const slot of this.noteGroupPool) {
          const baseMesh = new THREE.Mesh(baseGeom, this.sharedGemBaseMat);
          baseMesh.position.y = 0.2;
          slot.group.add(baseMesh);
          slot.base = baseMesh;
        }
      }
      if (rimGeom) {
        this.extraDisposables.push(rimGeom);
        for (const slot of this.noteGroupPool) {
          const rim = new THREE.Mesh(rimGeom, this.sharedGemRimMat);
          rim.position.y = 0.2;
          slot.group.add(rim);
          slot.rim = rim;
        }
      }
    }

    if (chordGltf) {
      let baseGeom: THREE.BufferGeometry | null = null;
      let barGeom: THREE.BufferGeometry | null = null;
      const capMeshes: THREE.Mesh[] = [];
      chordGltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('ChordBarBase') && !baseGeom) baseGeom = mesh.geometry;
          else if (mesh.name.includes('ChordBarBody') && !barGeom) barGeom = mesh.geometry;
          else if (mesh.name.includes('ChordCap')) capMeshes.push(mesh);
        }
      });
      if (barGeom) {
        this.extraDisposables.push(barGeom);
        for (const slot of this.chordGroupPool) {
          slot.bar.geometry = barGeom;
        }
      }
      if (baseGeom) {
        this.extraDisposables.push(baseGeom);
        for (const slot of this.chordGroupPool) {
          const baseMesh = new THREE.Mesh(baseGeom, this.sharedChordBaseMat);
          baseMesh.position.y = 0.16;
          slot.group.add(baseMesh);
          slot.base = baseMesh;
        }
      }
      if (capMeshes.length > 0) {
        for (const c of capMeshes) this.extraDisposables.push(c.geometry);
        for (const slot of this.chordGroupPool) {
          for (const srcCap of capMeshes) {
            const cap = new THREE.Mesh(srcCap.geometry, this.sharedChordCapMat);
            cap.position.set(srcCap.position.x, 0.16 + srcCap.position.y, srcCap.position.z);
            slot.group.add(cap);
            slot.caps.push(cap);
          }
        }
      }
    }
  }

  private getNoteBadgeTexture(
    fret: number,
    accentCss: string,
    technique?: NoteTechnique,
  ): THREE.CanvasTexture {
    const key = `nb-${fret}-${accentCss}-${technique ?? 'none'}`;
    const existing = this.labelTexCache.get(key);
    if (existing) return existing;
    const tex = createNoteBadgeTexture(String(fret), accentCss, technique);
    this.labelTexCache.set(key, tex);
    return tex;
  }

  private getChordBannerTexture(
    chordName: string,
    accentCss: string,
    strumDir?: StrumDirection,
  ): THREE.CanvasTexture {
    const key = `cb-${chordName}-${accentCss}-${strumDir ?? 'auto'}`;
    const existing = this.labelTexCache.get(key);
    if (existing) return existing;
    const tex = createChordBannerTexture(chordName, accentCss, strumDir);
    this.labelTexCache.set(key, tex);
    return tex;
  }

  setStringLabels(labels: readonly string[]): void {
    if (labels.length !== 6) return;
    for (let i = 0; i < 6; i += 1) {
      const next = labels[i];
      if (next === this.currentStringLabels[i]) continue;
      this.currentStringLabels[i] = next;
      const stringNum = (6 - i) as GuitarStringNumber;
      const mat = this.stringPlaques[i].material as THREE.MeshBasicMaterial;
      const oldMap = mat.map;
      mat.map = createStringPlaqueTexture(next, STRING_COLORS_CSS[stringNum]);
      mat.needsUpdate = true;
      oldMap?.dispose();
    }
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const dpr = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);
  }

  setCameraPreset(preset: CameraAnglePreset): void {
    this.cameraPreset = preset;
    this.targetCamera = computeCameraFraming(preset, this.isPortrait);
  }

  setTheme(theme: ThemeId): void {
    this.theme = theme;
    const fog = this.scene.fog as THREE.FogExp2;
    const bg = this.scene.background as THREE.Color;
    if (theme === 'neon') {
      this.ambientLight.color.setHex(0xcab6e8);
      this.ambientLight.intensity = 0.48;
      this.rimLight.color.setHex(0xe879b9);
      this.rimLight.intensity = 6.5;
      fog.color.setHex(0x100820);
      bg.setHex(0x100820);
      this.bloomPass.strength = 0.28;
    } else if (theme === 'acrylic') {
      this.ambientLight.color.setHex(0xd8e2f0);
      this.ambientLight.intensity = 0.54;
      this.rimLight.color.setHex(0x60a5fa);
      this.rimLight.intensity = 4.8;
      fog.color.setHex(0x0f1726);
      bg.setHex(0x0f1726);
      this.bloomPass.strength = 0.16;
    } else if (theme === 'studio') {
      this.ambientLight.color.setHex(0xcbd5e1);
      this.ambientLight.intensity = 0.46;
      this.rimLight.color.setHex(0xd9942c);
      this.rimLight.intensity = 4.5;
      fog.color.setHex(0x0a0e14);
      bg.setHex(0x0a0e14);
      this.bloomPass.strength = 0.12;
    } else {
      this.ambientLight.color.setHex(0xcce4ee);
      this.ambientLight.intensity = 0.52;
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 5.4;
      fog.color.setHex(0x081322);
      bg.setHex(0x081322);
      this.bloomPass.strength = 0.2;
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(100, width);
    const safeH = Math.max(100, height);
    const aspect = safeW / safeH;
    this.isPortrait = aspect < 0.95;
    this.targetCamera = computeCameraFraming(this.cameraPreset, this.isPortrait);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(safeW, safeH, false);
    this.composer.setSize(safeW, safeH);
    this.bloomPass.resolution.set(safeW, safeH);
  }

  triggerHit(stringNum: GuitarStringNumber, grade: JudgeGrade): void {
    const idx = 6 - stringNum;
    if (idx >= 0 && idx < 6) {
      this.stringVib[idx] = 1.0;
    }
    if (grade === 'miss') return;

    const x = stringToX(stringNum);
    const colorHex = GRADE_COLORS_HEX[grade];

    // Spawn expanding shockwave ring on hit line
    const wave = this.shockwaves.find((w) => !w.active);
    if (wave) {
      wave.active = true;
      wave.life = 0;
      wave.maxLife = 0.36;
      wave.mesh.visible = true;
      wave.mesh.position.set(x, 0.048, HIT_Z);
      wave.mesh.scale.set(1, 1, 1);
      wave.mat.color.setHex(colorHex);
      wave.mat.opacity = 0.92;
    }

    const spawnCount = this.quality === 'high' ? 12 : 4;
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
      loopBounds,
      livePitchString,
      activeTargetNoteId,
      isFrozen,
      nowMs,
    } = params;

    const dtSec = this.lastFrameMs > 0 ? Math.min(0.05, (nowMs - this.lastFrameMs) / 1000) : 0.016;
    this.lastFrameMs = nowMs;

    // Smooth camera preset interpolation
    const camLerp = 1 - Math.exp(-7.5 * dtSec);
    this.camera.position.lerp(this.targetCamera.pos, camLerp);
    this.currentLookAt.lerp(this.targetCamera.lookAt, camLerp);
    if (Math.abs(this.camera.fov - this.targetCamera.fov) > 0.05) {
      this.camera.fov += (this.targetCamera.fov - this.camera.fov) * camLerp;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.currentLookAt);

    const safeLookaheadSongMs = lookaheadMs * Math.max(0.5, Math.min(1.5, speed));
    const timeToZ = (ms: number) => HIT_Z - ((ms - songTimeMs) / safeLookaheadSongMs) * Math.abs(FAR_Z);

    const hitColor = isFrozen
      ? 0xd9942c
      : this.theme === 'neon'
        ? 0xe879b9
        : this.theme === 'studio'
          ? 0xd9942c
          : 0x38bdf8;
    this.hitBarMat.color.setHex(hitColor);
    this.hitBarMat.emissive.setHex(hitColor);
    this.hitBarMat.emissiveIntensity = isFrozen ? 1.25 : 0.85;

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
      this.stringMats[i].emissiveIntensity = isLive ? 0.95 : vib > 0.05 ? 0.65 : 0.12;
      const ringMat = this.targetRings[i].material as THREE.MeshStandardMaterial;
      ringMat.opacity = isLive || vib > 0.05 ? 0.95 : 0.68;
      ringMat.emissiveIntensity = isLive ? 1.15 : vib > 0.05 ? 0.85 : 0.38;
      const s = isLive ? 1.16 : 1 + vib * 0.2;
      this.targetRings[i].scale.set(s, s, 1);
    }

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

    // Update A-B loop boundary gate bars and side rails
    const hasLoop = Boolean(
      loopBounds && loopBounds.enabled && loopBounds.endMs > loopBounds.startMs + 50,
    );
    for (const rail of this.loopRails) {
      rail.visible = hasLoop;
    }
    let gateIdx = 0;
    if (hasLoop && loopBounds) {
      const loopLen = loopBounds.endMs - loopBounds.startMs;
      for (let k = 0; k < this.loopGatePool.length; k += 1) {
        const z = timeToZ(loopBounds.startMs + k * loopLen);
        if (z < FAR_Z || z > PAST_Z) continue;
        const gate = this.loopGatePool[gateIdx];
        gate.visible = true;
        gate.position.set(0, 0.018, z);
        gateIdx += 1;
        if (gateIdx >= this.loopGatePool.length) break;
      }
    }
    for (let i = gateIdx; i < this.loopGatePool.length; i += 1) {
      this.loopGatePool[i].visible = false;
    }

    const scrollOffset = ((songTimeMs / safeLookaheadSongMs) * 1.5) % 1;
    if (this.bakedDeckTextures.length > 0) {
      for (const tex of this.bakedDeckTextures) tex.offset.y = scrollOffset;
    } else {
      this.fretboardTex.offset.y = scrollOffset;
    }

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

        const colorHex = state.status === 'missed' ? 0xdc5252 : STRING_COLORS_HEX[n.string];
        const colorCss = state.status === 'missed' ? '#e06060' : STRING_COLORS_CSS[n.string];
        const isTarget = activeTargetNoteId === n.id;

        slot.group.visible = true;
        slot.group.position.set(stringToX(n.string), 0, zStart);
        slot.bodyMat.color.setHex(colorHex);
        slot.bodyMat.emissive.setHex(colorHex);
        slot.bodyMat.emissiveIntensity = isTarget ? 0.78 : 0.26;
        slot.bodyMat.opacity = opacity;
        const sc = isTarget ? 1.16 : 1.0;
        slot.body.scale.set(sc, sc, sc);
        if (slot.base) {
          slot.base.scale.set(sc, sc, sc);
          slot.base.visible = opacity > 0.3;
        }
        if (slot.rim) {
          slot.rim.scale.set(sc, sc, sc);
          slot.rim.visible = opacity > 0.3;
        }

        const tailLen = Math.max(0, zStart - zEnd);
        if (tailLen > 0.65) {
          slot.tail.visible = true;
          slot.tail.scale.set(1, 1, tailLen);
          slot.tail.position.z = -tailLen / 2;
          slot.tailMat.color.setHex(colorHex);
          slot.tailMat.opacity = opacity * 0.72;
        } else {
          slot.tail.visible = false;
        }

        const tex = this.getNoteBadgeTexture(n.fret, colorCss, n.technique);
        const sMat = slot.badge.material as THREE.SpriteMaterial;
        sMat.map = tex;
        sMat.opacity = opacity;
        slot.badge.scale.set(isTarget ? 0.94 : 0.84, isTarget ? 0.94 : 0.84, 1);
      } else {
        if (chordCursor >= this.chordGroupPool.length) continue;
        const slot = this.chordGroupPool[chordCursor];
        chordCursor += 1;

        const colorHex = state.status === 'missed' ? 0xdc5252 : 0xd9942c;
        const colorCss = state.status === 'missed' ? '#e06060' : '#e3a23d';
        slot.group.visible = true;
        slot.group.position.set(0, 0, zStart);
        slot.barMat.color.setHex(colorHex);
        slot.barMat.emissive.setHex(colorHex);
        slot.barMat.emissiveIntensity = state.status === 'upcoming' ? 0.32 : 0.14;
        slot.barMat.opacity = opacity * 0.92;
        if (slot.base) slot.base.visible = opacity > 0.3;

        // Highlight exact strings played in the chord's active voicing
        for (let s = 0; s < 6; s += 1) {
          const played = n.voicing ? n.voicing[s] !== null && n.voicing[s] !== undefined : true;
          slot.pips[s].visible = played && opacity > 0.3;
        }

        const tex = this.getChordBannerTexture(n.chordName, colorCss, n.strumDir);
        const lMat = slot.label.material as THREE.SpriteMaterial;
        lMat.map = tex;
        lMat.opacity = opacity;
      }
    }

    // Update shockwave expanding rings
    for (const w of this.shockwaves) {
      if (!w.active) continue;
      w.life += dtSec;
      if (w.life >= w.maxLife) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      const t = w.life / w.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      const scale = 1.0 + eased * 1.65;
      w.mesh.scale.set(scale, 1, scale);
      w.mat.opacity = (1 - t) * 0.85;
    }

    // Update spark particles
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

    if (this.quality === 'high') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.fretboardTex.dispose();
    this.sustainTailTex.dispose();
    this.noteGeom.dispose();
    this.tailGeom.dispose();
    this.chordBarGeom.dispose();
    this.particleGeom.dispose();
    this.shockwaveGeom.dispose();
    this.pipGeom.dispose();
    this.sharedGemBaseMat.dispose();
    this.sharedGemRimMat.dispose();
    this.sharedChordBaseMat.dispose();
    this.sharedChordCapMat.dispose();
    this.sharedPipMat.dispose();
    for (const p of this.stringPlaques) {
      const m = p.material as THREE.MeshBasicMaterial;
      m.map?.dispose();
      m.dispose();
    }
    for (const d of this.extraDisposables) d.dispose();
    this.extraDisposables = [];
    for (const tex of this.labelTexCache.values()) tex.dispose();
    this.labelTexCache.clear();
    if (this.loadedNeckRoot) {
      this.scene.remove(this.loadedNeckRoot);
      this.loadedNeckRoot = null;
    }
    this.envRT.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
