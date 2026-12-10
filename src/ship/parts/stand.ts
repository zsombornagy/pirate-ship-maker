import * as THREE from 'three';
import type { BuildContext } from '../context';
import { boxAt, cylinderBetween } from '../geometry';

/** A display stand: a base plate with two posts and cradles under the keel. */
export function addStand(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.stand || p.waterlineModel) return;
  const standMat = k.mat(p.mastColor);
  const plateTop = -p.draft - 2.2;
  const plateT = Math.max(0.5, minT * 2);
  k.add(boxAt(new THREE.Vector3(0, plateTop - plateT / 2, 0), p.beam * 0.55, plateT, p.length * 0.6), standMat, 'stand-plate', { printColor: p.mastColor });
  for (const t of [0.3, 0.7]) {
    const st = hull.station(t);
    const top = new THREE.Vector3(0, st.keelY + 0.5, st.z);
    k.add(cylinderBetween(new THREE.Vector3(0, plateTop - 0.1, st.z), top, 0.35, 0.3, 12), standMat, 'stand-post');
    k.add(boxAt(new THREE.Vector3(0, st.keelY + 0.15, st.z), Math.min(2, p.beam * 0.25), 0.5, 0.8), standMat, 'stand-cradle', { printColor: p.mastColor });
  }
}
