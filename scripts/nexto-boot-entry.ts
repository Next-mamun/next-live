import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  buildRiggedNextoRobot,
  DEFAULT_ROBOT_BRIGHTNESS,
  evaluateNextoEmote,
  setupNextoLightingAndEnv,
  tuneNextoMaterials,
} from '../src/lib/nextoModel';

interface BootMountOptions {
  container: HTMLElement;
  glbUrl: string;
  size?: number;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}

const BOOT_EMOTES = ['wave', 'bounce', 'wink', 'spark', 'tilt'] as const;

export function mountNextoGlbBoot(options: BootMountOptions): () => void {
  const { container, glbUrl, onReady, onError } = options;
  const width = Math.max(120, Math.min(480, options.size || container.clientWidth || 220));

  let disposed = false;
  let rafId = 0;
  let renderer: THREE.WebGLRenderer | null = null;
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;

  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    onError?.(err);
    return () => {};
  }

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, width, false);

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.pointerEvents = 'none';
  container.innerHTML = '';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0.14, 5.25);

  const rig = setupNextoLightingAndEnv(renderer, scene, DEFAULT_ROBOT_BRIGHTNESS);
  envRenderTarget = rig.envRenderTarget;

  const modelPivot = new THREE.Group();
  scene.add(modelPivot);

  let rigged: ReturnType<typeof buildRiggedNextoRobot> | null = null;

  const loader = new GLTFLoader();
  loader.load(
    glbUrl,
    (gltf) => {
      if (disposed) return;
      const root = gltf.scene;
      const rawBox = new THREE.Box3().setFromObject(root);
      const rawCenter = rawBox.getCenter(new THREE.Vector3());
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
      const normScale = 2.15 / maxDim;

      rigged = buildRiggedNextoRobot(root);
      root.scale.setScalar(normScale);
      root.position.set(
        -rawCenter.x * normScale,
        -rawCenter.y * normScale,
        -rawCenter.z * normScale
      );

      tuneNextoMaterials(root, DEFAULT_ROBOT_BRIGHTNESS);
      modelPivot.add(root);

      try {
        renderer?.render(scene, camera);
      } catch {}

      onReady?.();
    },
    undefined,
    (err) => {
      if (!disposed) onError?.(err);
    }
  );

  // Silence unused RoomEnvironment warning when tree-shaken cleanly via setupNextoLightingAndEnv
  void RoomEnvironment;

  const clock = new THREE.Clock();
  let elapsed = 0;
  let emoteIdx = 0;
  let emoteStartAt = 0.15;
  let nextBlinkAt = 0.7;
  let blinkStartAt = -1;

  const tick = () => {
    if (disposed || !renderer) return;
    const delta = Math.min(clock.getDelta(), 0.05);
    elapsed += delta;

    // Blink
    let blinkClose = 0;
    if (blinkStartAt < 0 && elapsed >= nextBlinkAt && rigged) {
      blinkStartAt = elapsed;
    }
    if (blinkStartAt >= 0) {
      const bp = (elapsed - blinkStartAt) / 0.16;
      if (bp >= 1) {
        blinkStartAt = -1;
        nextBlinkAt = elapsed + 2.2 + Math.random() * 1.4;
      } else {
        blinkClose =
          bp < 0.42
            ? Math.sin((bp / 0.42) * (Math.PI / 2))
            : Math.cos(((bp - 0.42) / 0.58) * (Math.PI / 2));
      }
    }

    // Continuous lively boot emotes (wave -> bounce -> wink -> spark -> tilt)
    const activeEmoteId = BOOT_EMOTES[emoteIdx % BOOT_EMOTES.length];
    const emoteDur = 1.25;
    let pose = null;
    if (rigged && elapsed >= emoteStartAt) {
      const p = (elapsed - emoteStartAt) / emoteDur;
      if (p >= 1) {
        emoteIdx = (emoteIdx + 1) % BOOT_EMOTES.length;
        emoteStartAt = elapsed + 0.25;
      } else {
        pose = evaluateNextoEmote(activeEmoteId, p);
      }
    }

    if (rigged) {
      const targetHeadX = Math.sin(elapsed * 1.8) * 0.03 + (pose ? pose.headRotX : 0);
      const targetHeadY = Math.sin(elapsed * 1.2) * 0.07 + (pose ? pose.headRotY : 0);
      const targetHeadZ = pose ? pose.headRotZ : 0;

      const targetLeftArmX = pose ? pose.leftArmRotX : 0;
      const targetLeftArmZ = pose ? pose.leftArmRotZ : -Math.abs(Math.sin(elapsed * 2.2) * 0.05);
      const targetRightArmX = pose ? pose.rightArmRotX : 0;
      const targetRightArmZ = pose ? pose.rightArmRotZ : Math.abs(Math.sin(elapsed * 2.2) * 0.05);

      const dampSpeed = pose ? 18 : 10;
      rigged.headGroup.rotation.x = THREE.MathUtils.damp(rigged.headGroup.rotation.x, targetHeadX, dampSpeed, delta);
      rigged.headGroup.rotation.y = THREE.MathUtils.damp(rigged.headGroup.rotation.y, targetHeadY, dampSpeed, delta);
      rigged.headGroup.rotation.z = THREE.MathUtils.damp(rigged.headGroup.rotation.z, targetHeadZ, dampSpeed, delta);

      rigged.leftArmGroup.rotation.x = THREE.MathUtils.damp(rigged.leftArmGroup.rotation.x, targetLeftArmX, dampSpeed, delta);
      rigged.leftArmGroup.rotation.z = THREE.MathUtils.damp(rigged.leftArmGroup.rotation.z, targetLeftArmZ, dampSpeed, delta);
      rigged.rightArmGroup.rotation.x = THREE.MathUtils.damp(rigged.rightArmGroup.rotation.x, targetRightArmX, dampSpeed, delta);
      rigged.rightArmGroup.rotation.z = THREE.MathUtils.damp(rigged.rightArmGroup.rotation.z, targetRightArmZ, dampSpeed, delta);

      rigged.leftAntennaGroup.rotation.z = THREE.MathUtils.damp(
        rigged.leftAntennaGroup.rotation.z,
        Math.sin(elapsed * 2.3) * 0.05 + (pose ? pose.leftEarRotZ : 0),
        dampSpeed,
        delta
      );
      rigged.rightAntennaGroup.rotation.z = THREE.MathUtils.damp(
        rigged.rightAntennaGroup.rotation.z,
        -Math.sin(elapsed * 2.3) * 0.05 + (pose ? pose.rightEarRotZ : 0),
        dampSpeed,
        delta
      );

      const blinkFactor = 1 - 0.9 * blinkClose;
      const lEyeY = (pose ? pose.leftEyeScaleY : 1) * blinkFactor;
      const rEyeY = (pose ? pose.rightEyeScaleY : 1) * blinkFactor;
      rigged.leftEyeGroup.scale.y = THREE.MathUtils.damp(rigged.leftEyeGroup.scale.y, lEyeY, 24, delta);
      rigged.rightEyeGroup.scale.y = THREE.MathUtils.damp(rigged.rightEyeGroup.scale.y, rEyeY, 24, delta);
    }

    modelPivot.position.set(
      pose ? pose.bodyPosX : 0,
      Math.sin(elapsed * 2.2) * 0.055 + (pose ? pose.bodyPosY : 0),
      pose ? pose.bodyPosZ : 0
    );
    modelPivot.rotation.set(
      pose ? pose.bodyRotX : 0,
      Math.sin(elapsed * 1.1) * 0.08 + (pose ? pose.bodyRotY : 0),
      pose ? pose.bodyRotZ : 0
    );

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    try { envRenderTarget?.dispose(); } catch {}
    try { renderer?.dispose(); } catch {}
  };
}

(window as any).mountNextoGlbBoot = mountNextoGlbBoot;
