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
  6: '#dc5252',
  5: '#d9942c',
  4: '#3ba6dc',
  3: '#36b989',
  2: '#8f74e8',
  1: '#d86aa6',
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
  // standard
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

function createLabelTexture(text: string, bgCss: string, fgCss = '#071018'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = bgCss;
  ctx.beginPath();
  ctx.roundRect(12, 20, 104, 88, 26);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 3;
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
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.PointLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hitBarMat: THREE.MeshStandardMaterial;
  private readonly fretboardTex: THREE.CanvasTexture;
  private bakedDeckTextures: THREE.Texture[] = [];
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
    this.scene.fog = new THREE.FogExp2(0x07111f, 0.025);

    // Restrained studio IBL environment map so brushed metals & rosewood feel warm, never blinding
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

    // Soft, anti-glare 3-point studio lighting
    this.ambientLight = new THREE.AmbientLight(0xd4e2f4, 0.5);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xfff4e6, 0.78);
    this.keyLight.position.set(4, 11, 6);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.3);
    this.fillLight.position.set(-5, 6, -4);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.PointLight(0x38bdf8, 5.2, 22, 2);
    this.rimLight.position.set(0, 3.6, 3.2);
    this.scene.add(this.rimLight);

    // Restrained selective bloom (only bright hit sparks & active targets gently glow)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.2, 0.45, 0.9);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Procedural fallback neck (hidden once Blender PBR guitar_neck.glb loads)
    this.fretboardTex = createWoodFretboardTexture();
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

    // Hit line bar — crisp & readable without harsh neon wash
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

    // 6 satin metallic strings & calm target rings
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
    }

    // Shared fallback geometries & satin rim/cap materials
    this.noteGeom = new THREE.BoxGeometry(0.76, 0.28, 0.62);
    this.tailGeom = new THREE.BoxGeometry(0.28, 0.1, 1.0);
    this.chordBarGeom = new THREE.BoxGeometry(NECK_WIDTH - 0.35, 0.2, 0.56);
    this.particleGeom = new THREE.OctahedronGeometry(0.11, 0);
    this.sharedGemRimMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.76,
      roughness: 0.34,
      transparent: true,
      opacity: 0.9,
    });
    this.sharedChordCapMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd6,
      metalness: 0.74,
      roughness: 0.36,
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

    // Preallocate note mesh pool
    for (let i = 0; i < 48; i += 1) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x3ba6dc,
        emissive: 0x3ba6dc,
        emissiveIntensity: 0.22,
        roughness: 0.34,
        metalness: 0.2,
        transparent: true,
        opacity: 1,
      });
      const body = new THREE.Mesh(this.noteGeom, bodyMat);
      body.position.y = 0.2;
      group.add(body);

      const tailMat = new THREE.MeshBasicMaterial({
        color: 0x3ba6dc,
        transparent: true,
        opacity: 0.28,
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
        color: 0xd9942c,
        emissive: 0xd9942c,
        emissiveIntensity: 0.28,
        roughness: 0.36,
        metalness: 0.24,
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
      this.bakedDeckTextures = [];
      neckRoot.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.name.includes('FretboardDeck')) {
            // Preserve Blender's baked rosewood albedo/roughness/normal maps and enable smooth scrolling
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
      // frosted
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

    // Smoothly interpolate camera position, lookAt, and FOV when switching presets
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

    const scrollOffset = ((songTimeMs / safeLookaheadSongMs) * 1.5) % 1;
    if (this.bakedDeckTextures.length > 0) {
      for (const tex of this.bakedDeckTextures) {
        tex.offset.y = scrollOffset;
      }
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
        const colorCss = state.status === 'missed' ? '#dc5252' : STRING_COLORS_CSS[n.string];
        const isTarget = activeTargetNoteId === n.id;

        slot.group.visible = true;
        slot.group.position.set(stringToX(n.string), 0, zStart);
        slot.bodyMat.color.setHex(colorHex);
        slot.bodyMat.emissive.setHex(colorHex);
        slot.bodyMat.emissiveIntensity = isTarget ? 0.72 : 0.22;
        slot.bodyMat.opacity = opacity;
        const sc = isTarget ? 1.15 : 1.0;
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
          slot.tailMat.opacity = opacity * 0.28;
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

        const colorHex = state.status === 'missed' ? 0xdc5252 : 0xd9942c;
        const colorCss = state.status === 'missed' ? '#dc5252' : '#d9942c';
        slot.group.visible = true;
        slot.group.position.set(0, 0, zStart);
        slot.barMat.color.setHex(colorHex);
        slot.barMat.emissive.setHex(colorHex);
        slot.barMat.emissiveIntensity = state.status === 'upcoming' ? 0.28 : 0.14;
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
