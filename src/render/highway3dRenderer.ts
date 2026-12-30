import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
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

interface NoteSlot {
  group: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  rim: THREE.Mesh | null;
  tail: THREE.Mesh;
  tailMat: THREE.MeshBasicMaterial;
  badge: THREE.Sprite;
}

interface ChordSlot {
  group: THREE.Group;
  bar: THREE.Mesh;
  barMat: THREE.MeshStandardMaterial;
  caps: THREE.Mesh[];
  label: THREE.Sprite;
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

function createWoodFretboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#1e1410');
  grad.addColorStop(0.5, '#33221a');
  grad.addColorStop(1, '#1e1410');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 180; i += 1) {
    const x = Math.random() * 512;
    const w = 1 + Math.random() * 2.5;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(110, 72, 52, 0.18)' : 'rgba(10, 6, 4, 0.24)';
    ctx.fillRect(x, 0, w, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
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

  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = fgCss;
  ctx.font = text.length >= 3 ? 'bold 38px ui-monospace, monospace' : 'bold 54px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);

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
  private readonly rimLight: THREE.PointLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hitBarMat: THREE.MeshStandardMaterial;
  private readonly fretboardTex: THREE.CanvasTexture;
  private readonly proceduralNeckGroup = new THREE.Group();
  private loadedNeckRoot: THREE.Object3D | null = null;

  private readonly stringMeshes: THREE.Mesh[] = [];
  private readonly stringMats: THREE.MeshStandardMaterial[] = [];
  private readonly stringVib: number[] = [0, 0, 0, 0, 0, 0];
  private readonly targetRings: THREE.Mesh[] = [];

  private readonly dynamicGroup = new THREE.Group();
  private readonly fretBarPool: THREE.Mesh[] = [];
  private readonly noteGroupPool: NoteSlot[] = [];
  private readonly chordGroupPool: ChordSlot[] = [];
  private readonly labelTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly particles: PooledParticle[] = [];

  private readonly noteGeom: THREE.BoxGeometry;
  private readonly tailGeom: THREE.BoxGeometry;
  private readonly chordBarGeom: THREE.BoxGeometry;
  private readonly particleGeom: THREE.OctahedronGeometry;
  private readonly sharedGemRimMat: THREE.MeshStandardMaterial;
  private readonly sharedChordCapMat: THREE.MeshStandardMaterial;
  private extraDisposables: Array<{ dispose(): void }> = [];

  private quality: GraphicsQuality;
  private theme: ThemeId;
  private lastFrameMs = 0;
  private disposed = false;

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
      alpha: false,
      powerPreference: quality === 'eco' ? 'low-power' : 'high-performance',
    });
    const dpr = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07111f);
    this.scene.fog = new THREE.FogExp2(0x07111f, 0.026);

    // Studio IBL environment map for metallic strings, chrome bridge & chamfered pick gems
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 100);
    this.camera.position.set(0, 6.2, 8.2);
    this.camera.lookAt(0, 0.2, -9.5);

    this.ambientLight = new THREE.AmbientLight(0xcbe8ff, 0.9);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    this.keyLight.position.set(3.5, 13, 8.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.PointLight(0x38bdf8, 22, 32);
    this.rimLight.position.set(0, 2.4, 1.8);
    this.scene.add(this.rimLight);

    // Post-processing RenderEffect pipeline (Bloom + ACES OutputPass in high quality)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.42, 0.35, 0.68);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Procedural fallback neck (hidden once Blender guitar_neck.glb loads)
    this.fretboardTex = createWoodFretboardTexture();
    const deckGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.36, NECK_LENGTH);
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.fretboardTex,
      roughness: 0.55,
      metalness: 0.08,
    });
    const deck = new THREE.Mesh(deckGeom, deckMat);
    deck.position.set(0, -0.22, -NECK_LENGTH / 2 + PAST_Z);
    this.proceduralNeckGroup.add(deck);

    const bindGeom = new THREE.BoxGeometry(0.14, 0.4, NECK_LENGTH);
    const bindMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.32,
      metalness: 0.18,
    });
    for (const side of [-1, 1]) {
      const bind = new THREE.Mesh(bindGeom, bindMat);
      bind.position.set(side * (NECK_WIDTH / 2 + 0.05), -0.2, -NECK_LENGTH / 2 + PAST_Z);
      this.proceduralNeckGroup.add(bind);
    }
    this.scene.add(this.proceduralNeckGroup);

    // Hit line glowing bar (triggers crisp bloom in high mode)
    this.hitBarMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.85,
      roughness: 0.18,
      metalness: 0.6,
    });
    const hitBar = new THREE.Mesh(new THREE.BoxGeometry(NECK_WIDTH + 0.32, 0.08, 0.13), this.hitBarMat);
    hitBar.position.set(0, 0.025, HIT_Z);
    this.scene.add(hitBar);

    // 6 cylindrical metallic strings & target rings
    for (let sIdx = 0; sIdx < 6; sIdx += 1) {
      const stringNum = (6 - sIdx) as GuitarStringNumber;
      const x = stringToX(stringNum);
      const radius = 0.048 - sIdx * 0.0055;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: STRING_COLORS_HEX[stringNum],
        emissiveIntensity: 0.28,
        roughness: 0.2,
        metalness: 0.92,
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
          emissiveIntensity: 0.85,
          transparent: true,
          opacity: 0.82,
          roughness: 0.2,
          metalness: 0.4,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.032, HIT_Z);
      this.scene.add(ring);
      this.targetRings.push(ring);
    }

    // Shared fallback geometries & PBR rim/cap materials
    this.noteGeom = new THREE.BoxGeometry(0.76, 0.28, 0.62);
    this.tailGeom = new THREE.BoxGeometry(0.28, 0.1, 1.0);
    this.chordBarGeom = new THREE.BoxGeometry(NECK_WIDTH - 0.35, 0.2, 0.56);
    this.particleGeom = new THREE.OctahedronGeometry(0.11, 0);
    this.sharedGemRimMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.92,
      roughness: 0.16,
      transparent: true,
      opacity: 0.92,
    });
    this.sharedChordCapMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.2,
    });

    // Preallocate scrolling metallic fret/measure bars
    const fretGeom = new THREE.BoxGeometry(NECK_WIDTH, 0.055, 0.06);
    const fretMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.92,
      roughness: 0.18,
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
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.32,
        transparent: true,
        opacity: 1,
      });
      const body = new THREE.Mesh(this.noteGeom, bodyMat);
      body.position.y = 0.2;
      group.add(body);

      const tailMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.34,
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
      this.noteGroupPool.push({ group, body, bodyMat, rim: null, tail, tailMat, badge });
    }

    // Preallocate chord bar pool
    for (let i = 0; i < 16; i += 1) {
      const group = new THREE.Group();
      const barMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
        roughness: 0.24,
        metalness: 0.35,
        transparent: true,
        opacity: 0.92,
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
      this.chordGroupPool.push({ group, bar, barMat, caps: [], label });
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
      neckRoot.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('FretboardDeck')) {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && 'map' in mat) {
              mat.map = this.fretboardTex;
              mat.roughness = 0.52;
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
      let bodyGeom: THREE.BufferGeometry | null = null;
      let rimGeom: THREE.BufferGeometry | null = null;
      gemGltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('NoteGemBody') && !bodyGeom) {
            bodyGeom = mesh.geometry;
          } else if (mesh.name.includes('NoteGemRim') && !rimGeom) {
            rimGeom = mesh.geometry;
          }
        }
      });
      if (bodyGeom) {
        this.extraDisposables.push(bodyGeom);
        for (const slot of this.noteGroupPool) {
          slot.body.geometry = bodyGeom;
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
      let barGeom: THREE.BufferGeometry | null = null;
      const capMeshes: THREE.Mesh[] = [];
      chordGltf.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('ChordBarBody') && !barGeom) {
            barGeom = mesh.geometry;
          } else if (mesh.name.includes('ChordCap')) {
            capMeshes.push(mesh);
          }
        }
      });
      if (barGeom) {
        this.extraDisposables.push(barGeom);
        for (const slot of this.chordGroupPool) {
          slot.bar.geometry = barGeom;
        }
      }
      if (capMeshes.length > 0) {
        for (const c of capMeshes) {
          this.extraDisposables.push(c.geometry);
        }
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

  private getLabelTexture(key: string, text: string, bgCss: string): THREE.CanvasTexture {
    const existing = this.labelTexCache.get(key);
    if (existing) return existing;
    const tex = createLabelTexture(text, bgCss);
    this.labelTexCache.set(key, tex);
    return tex;
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const dpr = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);
  }

  setTheme(theme: ThemeId): void {
    this.theme = theme;
    const fog = this.scene.fog as THREE.FogExp2;
    const bg = this.scene.background as THREE.Color;
    if (theme === 'neon') {
      this.ambientLight.color.setHex(0xd8b4fe);
      this.ambientLight.intensity = 0.92;
      this.rimLight.color.setHex(0xf472b6);
      this.rimLight.intensity = 28;
      fog.color.setHex(0x110722);
      bg.setHex(0x110722);
      this.bloomPass.strength = 0.56;
    } else if (theme === 'acrylic') {
      this.ambientLight.color.setHex(0xe2e8f0);
      this.ambientLight.intensity = 1.08;
      this.rimLight.color.setHex(0x60a5fa);
      this.rimLight.intensity = 20;
      fog.color.setHex(0x0f172a);
      bg.setHex(0x0f172a);
      this.bloomPass.strength = 0.36;
    } else if (theme === 'studio') {
      this.ambientLight.color.setHex(0xcbd5e1);
      this.ambientLight.intensity = 0.85;
      this.rimLight.color.setHex(0xf59e0b);
      this.rimLight.intensity = 15;
      fog.color.setHex(0x090d14);
      bg.setHex(0x090d14);
      this.bloomPass.strength = 0.24;
    } else {
      // frosted
      this.ambientLight.color.setHex(0xdcfce7);
      this.ambientLight.intensity = 1.0;
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 24;
      fog.color.setHex(0x081322);
      bg.setHex(0x081322);
      this.bloomPass.strength = 0.42;
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(100, width);
    const safeH = Math.max(100, height);
    const aspect = safeW / safeH;
    this.camera.aspect = aspect;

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
      livePitchString,
      activeTargetNoteId,
      isFrozen,
      nowMs,
    } = params;

    const dtSec = this.lastFrameMs > 0 ? Math.min(0.05, (nowMs - this.lastFrameMs) / 1000) : 0.016;
    this.lastFrameMs = nowMs;

    const safeLookaheadSongMs = lookaheadMs * Math.max(0.5, Math.min(1.5, speed));
    const timeToZ = (ms: number) => HIT_Z - ((ms - songTimeMs) / safeLookaheadSongMs) * Math.abs(FAR_Z);

    const hitColor = isFrozen
      ? 0xf59e0b
      : this.theme === 'neon'
        ? 0xf472b6
        : this.theme === 'studio'
          ? 0xf59e0b
          : 0x38bdf8;
    this.hitBarMat.color.setHex(hitColor);
    this.hitBarMat.emissive.setHex(hitColor);
    this.hitBarMat.emissiveIntensity = isFrozen ? 2.4 : 1.75;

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
      this.stringMats[i].emissiveIntensity = isLive ? 1.85 : vib > 0.05 ? 1.25 : 0.25;
      const ringMat = this.targetRings[i].material as THREE.MeshStandardMaterial;
      ringMat.opacity = isLive || vib > 0.05 ? 1.0 : 0.65;
      ringMat.emissiveIntensity = isLive ? 1.85 : vib > 0.05 ? 1.35 : 0.6;
      const s = isLive ? 1.18 : 1 + vib * 0.22;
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

    this.fretboardTex.offset.y = ((songTimeMs / safeLookaheadSongMs) * 1.5) % 1;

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
        slot.bodyMat.emissiveIntensity = isTarget ? 1.45 : 0.48;
        slot.bodyMat.opacity = opacity;
        const sc = isTarget ? 1.16 : 1.0;
        slot.body.scale.set(sc, sc, sc);
        if (slot.rim) {
          slot.rim.scale.set(sc, sc, sc);
          slot.rim.visible = opacity > 0.3;
        }

        const tailLen = Math.max(0, zStart - zEnd);
        if (tailLen > 0.7) {
          slot.tail.visible = true;
          slot.tail.scale.set(1, 1, tailLen);
          slot.tail.position.z = -tailLen / 2;
          slot.tailMat.color.setHex(colorHex);
          slot.tailMat.opacity = opacity * 0.36;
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
        slot.barMat.emissiveIntensity = state.status === 'upcoming' ? 0.65 : 0.25;
        slot.barMat.opacity = opacity * 0.9;

        const tex = this.getLabelTexture(`c-${n.chordName}-${colorCss}`, n.chordName, colorCss);
        (slot.label.material as THREE.SpriteMaterial).map = tex;
        (slot.label.material as THREE.SpriteMaterial).opacity = opacity;
      }
    }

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
    this.noteGeom.dispose();
    this.tailGeom.dispose();
    this.chordBarGeom.dispose();
    this.particleGeom.dispose();
    this.sharedGemRimMat.dispose();
    this.sharedChordCapMat.dispose();
    for (const d of this.extraDisposables) {
      d.dispose();
    }
    this.extraDisposables = [];
    for (const tex of this.labelTexCache.values()) {
      tex.dispose();
    }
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
