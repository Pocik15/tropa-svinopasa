import * as THREE from 'three';
import { G, refs, addFloat } from './state';
import { sfx } from '../core/audio';

export const SAYINGS: Record<string, string> = {
  ride: '«Терпение и труд всё перетрут»',
  city: '«Не имей сто рублей, а имей сто друзей»',
  market: '«Обещанного три года ждут»',
  escape: '«Тише едешь — дальше будешь»'
};

export const SAYINGS_TOTAL = 4;

export function placeSaying(key: string, x: number, z: number): void {
  if (G.sayingsGot[key]) return;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.07),
    new THREE.MeshStandardMaterial({ color: 0xe8d090, emissive: 0xffb040, emissiveIntensity: 0.7 }));
  m.position.set(x, 1.05, z);
  m.castShadow = true;
  refs.world!.add(m);
  const ud = refs.world!.userData;
  ud.sayings = ud.sayings || [];
  ud.sayings.push({ m, key, text: SAYINGS[key] });
}

export function checkSayings(px: number, pz: number): void {
  const arr = refs.world?.userData.sayings as
    | { m: THREE.Mesh; key: string; text: string }[]
    | undefined;
  if (!arr || !arr.length) return;
  for (let i = arr.length - 1; i >= 0; i--) {
    const s = arr[i];
    if (Math.hypot(s.m.position.x - px, s.m.position.z - pz) < 1.6) {
      G.sayingsGot[s.key] = true;
      G.sayings++;
      sfx.coin();
      addFloat('Поговорка: ' + s.text, '#ffe08a');
      refs.world!.remove(s.m);
      arr.splice(i, 1);
    }
  }
}

export function takePig(): void {
  const cart = refs.cart;
  if (cart) {
    const arr = cart.userData.pigs as THREE.Group[];
    if (arr.length) cart.remove(arr.pop()!);
  }
}
