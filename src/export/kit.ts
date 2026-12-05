import * as THREE from 'three';
import type { BuiltShip } from '../ship/buildShip';

/**
 * Lay a kit-mode ship out as a print plate: the hull stays where it is, and
 * every separate piece (masts, jib) is turned to lie flat and packed into
 * columns on both sides of it (the most compact arrangement found), all resting on the same floor. Used for the preview and the export.
 *
 * Pieces are tagged in buildShip with `userData.kitPiece` and
 * `userData.kitRotation` (the Euler angles that lay them down).
 * Geometry and materials are shared with the ship, not copied.
 */
export function layoutKit(ship: BuiltShip): THREE.Group {
  const plate = new THREE.Group();
  plate.name = 'kit-plate';
  const hullPiece = new THREE.Group();
  hullPiece.name = 'kit-hull';
  plate.add(hullPiece);

  const pieces: THREE.Object3D[] = [];
  for (const child of ship.group.children) {
    if (child.userData.printable === false) continue;
    if (child.userData.kitPiece) pieces.push(child);
    else hullPiece.add(copyTree(child));
  }

  const hullBox = new THREE.Box3().setFromObject(hullPiece);
  const floor = hullBox.min.y;
  const gap = 6 / ship.mmPerUnit; // 6 mm between pieces on the plate
  // Pieces go in columns on either side of the hull; a column is never deeper
  // than the hull is long. There are at most four pieces (three masts and a
  // jib), so simply try every side × orientation combination and keep the
  // layout whose largest dimension is smallest: the best chance to fit a bed.
  const depth = hullBox.max.z - hullBox.min.z;
  const hullWidth = hullBox.max.x - hullBox.min.x;
  const copies = pieces.map((piece) => {
    const copy = copyTree(piece);
    copy.name = `kit-${piece.userData.kitPiece}`;
    plate.add(copy);
    const lay = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(piece.userData.kitRotation as [number, number, number])));
    const orient = (yaw: number) => {
      copy.position.set(0, 0, 0);
      copy.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(lay));
      copy.updateMatrixWorld(true);
    };
    const options = [0, Math.PI / 2].map((yaw) => {
      orient(yaw);
      return { yaw, box: new THREE.Box3().setFromObject(copy) };
    });
    return { copy, orient, options };
  });

  type Spot = { side: 1 | -1; offset: number; z: number };
  const simulate = (choice: number[]) => {
    const state = { 1: { offset: gap, width: 0, z: 0 }, [-1]: { offset: gap, width: 0, z: 0 } };
    const extent = { 1: 0, [-1]: 0 };
    let maxZ = depth;
    const spots: Spot[] = copies.map((c, i) => {
      const side: 1 | -1 = choice[i] & 1 ? -1 : 1;
      const { box } = c.options[choice[i] >> 1];
      const w = box.max.x - box.min.x, d = box.max.z - box.min.z;
      const st = state[side];
      if (st.z > 0 && st.z + d > depth) {
        st.offset += st.width + gap;
        st.width = 0;
        st.z = 0;
      }
      const spot = { side, offset: st.offset, z: st.z };
      st.width = Math.max(st.width, w);
      st.z += d + gap;
      maxZ = Math.max(maxZ, st.z - gap);
      extent[side] = Math.max(extent[side], st.offset + st.width);
      return spot;
    });
    const width = extent[1] + hullWidth + extent[-1];
    return { spots, score: Math.max(width, maxZ) * 1e6 + width * maxZ };
  };

  let best: { spots: Spot[]; choice: number[]; score: number } | null = null;
  for (let code = 0; code < 4 ** copies.length; code++) {
    const choice = copies.map((_, i) => (code >> (2 * i)) & 3);
    const r = simulate(choice);
    if (!best || r.score < best.score) best = { ...r, choice };
  }
  copies.forEach((c, i) => {
    const { spots, choice } = best!;
    const { yaw, box } = c.options[choice[i] >> 1];
    const { side, offset, z } = spots[i];
    c.orient(yaw);
    const x = side > 0 ? hullBox.max.x + offset - box.min.x : hullBox.min.x - offset - box.max.x;
    c.copy.position.set(x, floor - box.min.y, hullBox.min.z + z - box.min.z);
  });
  plate.updateMatrixWorld(true);
  return plate;
}

/** Copy the printable part of a subtree, sharing geometry and materials. */
function copyTree(src: THREE.Object3D): THREE.Object3D {
  const mesh = src as THREE.Mesh;
  const copy: THREE.Object3D = mesh.isMesh ? new THREE.Mesh(mesh.geometry, mesh.material) : new THREE.Group();
  copy.name = src.name;
  copy.position.copy(src.position);
  copy.quaternion.copy(src.quaternion);
  copy.scale.copy(src.scale);
  copy.castShadow = src.castShadow;
  copy.receiveShadow = src.receiveShadow;
  // Skip the heavy `solid` reference; keep print colours and kit tags.
  const { solid: _solid, ...userData } = src.userData;
  copy.userData = userData;
  for (const child of src.children) {
    if (child.userData.printable !== false) copy.add(copyTree(child));
  }
  return copy;
}
