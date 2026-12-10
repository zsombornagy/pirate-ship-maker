import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { tags } from '../ship/tags';

const SKY_TOP = new THREE.Color('#2f86d6');
const HORIZON = new THREE.Color('#bfe6f2');

/** Renderer, camera, lights and an animated sea. Knows nothing about ships. */
export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  /** The object that bobs on the waves (the ship goes in here). */
  readonly float = new THREE.Group();

  private sea: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private seaBase: Float32Array;
  private timer = new THREE.Timer();
  private frameCount = 0;
  showSea = true;
  animateSea = true;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
    this.camera.position.set(46, 24, 42);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 9, 0);
    this.controls.maxPolarAngle = Math.PI * 0.53;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 260;

    // Lighting: image-based fill + a warm sun that casts shadows.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.background = makeSkyTexture();
    this.scene.fog = new THREE.Fog(HORIZON, 160, 520);

    const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
    sun.position.set(40, 70, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 10; sc.far = 200;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight(SKY_TOP, '#1d6f78', 0.7));

    // Sea: a displaced grid, cheap enough to animate on the CPU.
    const seaGeom = new THREE.PlaneGeometry(900, 900, 140, 140);
    seaGeom.rotateX(-Math.PI / 2);
    this.seaBase = (seaGeom.getAttribute('position').array as Float32Array).slice();
    this.sea = new THREE.Mesh(
      seaGeom,
      new THREE.MeshStandardMaterial({
        color: '#1592a6',
        roughness: 0.32,
        metalness: 0.05,
        transparent: true,
        opacity: 0.86,
        flatShading: true,
      }),
    );
    this.sea.receiveShadow = true;
    tags(this.sea).printable = false;
    this.scene.add(this.sea);

    this.scene.add(this.float);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop((time) => this.tick(time));
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Frame an object: keep the viewing direction, adjust distance and target. */
  frame(obj: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = (sphere.radius / Math.sin(fov / 2)) * (this.camera.aspect < 1 ? 1.35 : 0.9);
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
  }

  /** Reset to the default three-quarter view. */
  resetView(obj: THREE.Object3D) {
    this.camera.position.set(46, 24, 42);
    this.controls.target.set(0, 9, 0);
    this.frame(obj);
  }

  private wave(x: number, z: number, t: number): number {
    return (
      0.35 * Math.sin(x * 0.05 + t * 0.9) +
      0.25 * Math.sin(z * 0.07 - t * 1.1) +
      0.12 * Math.sin((x + z) * 0.13 + t * 1.7)
    );
  }

  private tick(timestamp?: number) {
    this.timer.update(timestamp);
    const t = this.timer.getElapsed();
    this.sea.visible = this.showSea;

    if (this.showSea && this.animateSea) {
      // Update the sea every other frame: plenty smooth, half the cost.
      if (this.frameCount++ % 2 === 0) {
        const pos = this.sea.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] = this.seaBase[i + 1] + this.wave(arr[i], arr[i + 2], t);
        }
        pos.needsUpdate = true;
        this.sea.geometry.computeVertexNormals();
      }
      this.float.position.y = this.wave(0, 0, t) * 0.8;
      this.float.rotation.x = 0.012 * Math.sin(t * 0.8);
      this.float.rotation.z = 0.02 * Math.sin(t * 0.6 + 1);
    } else {
      this.float.position.y = 0;
      this.float.rotation.set(0, 0, 0);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** PNG snapshot of the current view. */
  snapshot(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }
}

function makeSkyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, `#${SKY_TOP.getHexString()}`);
  g.addColorStop(0.75, `#${HORIZON.getHexString()}`);
  g.addColorStop(1, `#${HORIZON.getHexString()}`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
