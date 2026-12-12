import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// ============================================================
// Реестр glTF-моделей (CC0-паки Quaternius: nature + animals).
// Модели грузятся один раз при старте; дальше — клоны сцен.
// ============================================================

interface Entry {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  height: number;
  minY: number;
}

export const MODEL_FILES: Record<string, string> = {
  tree1: 'models/nature/CommonTree_1.gltf',
  tree2: 'models/nature/CommonTree_2.gltf',
  tree3: 'models/nature/CommonTree_3.gltf',
  pine1: 'models/nature/Pine_1.gltf',
  pine2: 'models/nature/Pine_2.gltf',
  deadTree: 'models/nature/DeadTree_1.gltf',
  twistedTree: 'models/nature/TwistedTree_1.gltf',
  bush: 'models/nature/Bush_Common.gltf',
  bushFlowers: 'models/nature/Bush_Common_Flowers.gltf',
  fern: 'models/nature/Fern_1.gltf',
  flowers: 'models/nature/Flower_3_Group.gltf',
  grassTuft: 'models/nature/Grass_Common_Tall.gltf',
  rock: 'models/nature/Rock_Medium_1.gltf',
  mushroom: 'models/nature/Mushroom_Common.gltf',
  horse: 'models/animals/Horse.gltf',
  cow: 'models/animals/Cow.gltf',
  deer: 'models/animals/Deer.gltf',
  fox: 'models/animals/Fox.gltf'
};

const cache = new Map<string, Entry>();

export async function preloadModels(): Promise<void> {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODEL_FILES);
  const jobs = keys.map(key => new Promise<void>((resolve, reject) => {
    loader.load(MODEL_FILES[key], gltf => {
      const scene = gltf.scene;
      scene.updateMatrixWorld(true);
      const bbox = new THREE.Box3().setFromObject(scene);
      cache.set(key, {
        scene,
        animations: gltf.animations || [],
        height: Math.max(0.01, bbox.max.y - bbox.min.y),
        minY: bbox.min.y
      });
      resolve();
    }, undefined, reject);
  }));
  const rs = await Promise.allSettled(jobs);
  rs.forEach((r, i) => {
    if (r.status === 'rejected') console.warn('CONSOLE model not loaded:', keys[i], String(r.reason));
  });
}

export function hasModel(key: string): boolean {
  return cache.has(key);
}

/** Клон модели, приведённый к высоте targetHeight, низ на y=0. */
export function spawnModel(key: string, targetHeight: number, shadow = true): THREE.Group | null {
  const e = cache.get(key);
  if (!e) return null;
  const g = new THREE.Group();
  const inner = skeletonClone(e.scene) as THREE.Group;
  const s = targetHeight / e.height;
  inner.scale.setScalar(s);
  inner.position.y = -e.minY * s;
  g.add(inner);
  if (shadow) g.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
  });
  return g;
}

// ------------------------------------------------------------
// Анимированные модели (лошадь, корова, олень, лиса)
// ------------------------------------------------------------
export interface AnimHandle {
  group: THREE.Group;
  update: (dt: number) => void;
  play: (name: string, fade?: number) => void;
  has: (name: string) => boolean;
}

export function makeAnimated(key: string, targetHeight: number): AnimHandle | null {
  const e = cache.get(key);
  if (!e || e.animations.length === 0) return null;
  const group = spawnModel(key, targetHeight);
  if (!group) return null;
  const mixer = new THREE.AnimationMixer(group);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of e.animations) actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
  let cur: THREE.AnimationAction | null = null;
  return {
    group,
    update(dt: number) { mixer.update(dt); },
    has(name: string) { return actions.has(name.toLowerCase()); },
    play(name: string, fade = 0.25) {
      const a = actions.get(name.toLowerCase());
      if (!a || a === cur) return;
      a.reset().fadeIn(fade).play();
      if (cur) cur.fadeOut(fade);
      cur = a;
    }
  };
}
