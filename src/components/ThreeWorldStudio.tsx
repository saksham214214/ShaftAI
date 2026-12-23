import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Box, ChevronDown, ChevronUp, RotateCcw, Sparkles, Sun, X } from 'lucide-react';

export type WorldPresetId = 'alpine' | 'orbital' | 'lighthouse' | 'observatory';

interface ThreeWorldStudioProps {
  isOpen: boolean;
  onClose: () => void;
  initialPrompt?: string;
}

const PRESETS: Array<{ id: WorldPresetId; label: string; subtitle: string }> = [
  { id: 'alpine', label: 'Alpine Railway', subtitle: 'Viaduct train & pine valley' },
  { id: 'orbital', label: 'Orbital Station', subtitle: 'Solar truss & asteroid belt' },
  { id: 'lighthouse', label: 'Coastal Beacon', subtitle: 'Sunlit cove & anchored skiff' },
  { id: 'observatory', label: 'Clockwork Dome', subtitle: 'Brass telescope & colonnade' },
];

function createCanvasStripeTexture(c1: string, c2: string, stripes = 6) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const h = canvas.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect(0, i * h, canvas.width, h + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createTerrainNoiseTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5c7c48';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 4 + Math.random() * 14;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(104, 140, 74, 0.25)' : 'rgba(66, 94, 48, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function isSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  if (!ext) return false;
  const str = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  return /SwiftShader|llvmpipe|Software/i.test(str);
}

export const ThreeWorldStudio: React.FC<ThreeWorldStudioProps> = ({
  isOpen,
  onClose,
  initialPrompt = '',
}) => {
  const [preset, setPreset] = useState<WorldPresetId>('alpine');
  const [timeOfDay, setTimeOfDay] = useState<'morning' | 'noon' | 'golden'>('golden');
  const [customPrompt, setCustomPrompt] = useState(initialPrompt);
  const [hudCollapsed, setHudCollapsed] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const keysPressedRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (!initialPrompt) return;
    const lower = initialPrompt.toLowerCase();
    if (/space|orbit|station|planet|asteroid/.test(lower)) setPreset('orbital');
    else if (/sea|ocean|coast|lighthouse|boat|island/.test(lower)) setPreset('lighthouse');
    else if (/clock|telescope|star|observatory|brass/.test(lower)) setPreset('observatory');
    else setPreset('alpine');
    setCustomPrompt(initialPrompt);
  }, [initialPrompt]);

  const handleResetCamera = () => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    cam.position.set(16, 11, 18);
    ctrl.target.set(0, 2, 0);
    ctrl.update();
  };

  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const container = containerRef.current;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const softGl = isSoftwareWebGL(renderer);
    renderer.setPixelRatio(softGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !softGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const palette =
      preset === 'orbital'
        ? { bg: 0x0b1020, fog: 0x0b1020, fogDensity: 0.012, sunColor: 0xfff1d6, sky: 0x4b6896, ground: 0x1e293b }
        : timeOfDay === 'morning'
        ? { bg: 0xd9ecff, fog: 0xd9ecff, fogDensity: 0.016, sunColor: 0xfff5e4, sky: 0xbae6fd, ground: 0x64748b }
        : timeOfDay === 'noon'
        ? { bg: 0xcbe4ff, fog: 0xcbe4ff, fogDensity: 0.014, sunColor: 0xffffff, sky: 0x7dd3fc, ground: 0x475569 }
        : { bg: 0xfde2c8, fog: 0xfde2c8, fogDensity: 0.015, sunColor: 0xffcf96, sky: 0xfed7aa, ground: 0x57534e };

    scene.background = new THREE.Color(palette.bg);
    scene.fog = new THREE.FogExp2(palette.fog, palette.fogDensity);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.2, 220);
    camera.position.set(16, 11, 18);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = preset === 'orbital' ? Math.PI * 0.92 : Math.PI * 0.48;
    controls.minDistance = 5;
    controls.maxDistance = 55;
    controls.target.set(0, 2, 0);
    controlsRef.current = controls;

    // Three-Point / Atmospheric Lighting
    const hemi = new THREE.HemisphereLight(palette.sky, palette.ground, 0.9);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(palette.sunColor, 2.2);
    sun.position.set(18, 26, 14);
    if (!softGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 80;
      const d = 22;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
    }
    scene.add(sun);

    const fill = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fill.position.set(-16, 8, -12);
    scene.add(fill);

    // Dynamic world animated references
    let heroSpinner: THREE.Object3D | null = null;
    let trainGroup: THREE.Group | null = null;
    let boatGroup: THREE.Group | null = null;
    let waveGeo: THREE.PlaneGeometry | null = null;
    let baseWavePos: Float32Array | null = null;

    if (preset === 'alpine') {
      // Sculpted valley terrain
      const terrainTex = createTerrainNoiseTexture();
      const terrainGeo = new THREE.PlaneGeometry(90, 90, 64, 64);
      terrainGeo.rotateX(-Math.PI / 2);
      const pos = terrainGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const ridge = Math.max(0, Math.abs(z) - 8) * 0.28;
        const undulate = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 1.4;
        pos.setY(i, ridge + undulate - 1.2);
      }
      terrainGeo.computeVertexNormals();
      const terrainMat = new THREE.MeshStandardMaterial({ map: terrainTex, roughness: 0.9 });
      const terrain = new THREE.Mesh(terrainGeo, terrainMat);
      terrain.receiveShadow = true;
      scene.add(terrain);

      // Composite Stone Viaduct (Multi-part Group)
      const bridgeGroup = new THREE.Group();
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(36, 0.8, 3.2), stoneMat);
      deck.position.set(0, 3.8, 0);
      deck.castShadow = true;
      deck.receiveShadow = true;
      bridgeGroup.add(deck);

      for (let x = -14; x <= 14; x += 5.6) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.2, 2.8), stoneMat);
        pier.position.set(x, 1.1, 0);
        pier.castShadow = true;
        bridgeGroup.add(pier);
      }
      const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
      for (const rz of [-0.65, 0.65]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(36, 0.12, 0.12), railMat);
        rail.position.set(0, 4.25, rz);
        bridgeGroup.add(rail);
      }
      scene.add(bridgeGroup);

      // Composite Locomotive (9-part Group: chassis, boiler, cab, funnel, headlight, 4 wheels)
      trainGroup = new THREE.Group();
      const redBody = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
      const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.7 });
      const brass = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.85 });

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.45, 1.5), darkSteel);
      chassis.position.y = 0.45;
      chassis.castShadow = true;
      trainGroup.add(chassis);

      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.5, 16), redBody);
      boiler.rotation.z = Math.PI / 2;
      boiler.position.set(0.6, 1.1, 0);
      boiler.castShadow = true;
      trainGroup.add(boiler);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.5, 1.4), redBody);
      cab.position.set(-1.3, 1.35, 0);
      cab.castShadow = true;
      trainGroup.add(cab);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.14, 1.6), darkSteel);
      roof.position.set(-1.3, 2.15, 0);
      trainGroup.add(roof);

      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.85, 12), darkSteel);
      funnel.position.set(1.35, 1.85, 0);
      trainGroup.add(funnel);

      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 12), brass);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(1.9, 1.2, 0);
      trainGroup.add(lamp);

      for (const wx of [-1.4, 0, 1.2]) {
        for (const wz of [-0.72, 0.72]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 12), brass);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.32, wz);
          trainGroup.add(wheel);
        }
      }
      trainGroup.position.set(-10, 4.3, 0);
      scene.add(trainGroup);

      // Instanced Pine Trees
      const treeCount = 85;
      const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.2, 7);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
      const foliageGeo = new THREE.ConeGeometry(1.05, 3.0, 8);
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.82 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
      const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
      crowns.castShadow = !softGl;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < treeCount; i++) {
        const tx = (Math.random() - 0.5) * 62;
        const tz = (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 24);
        const s = 0.75 + Math.random() * 0.9;
        const groundY = Math.max(0, Math.abs(tz) - 8) * 0.28 + Math.sin(tx * 0.14) * Math.cos(tz * 0.14) * 1.4 - 1.2;
        dummy.position.set(tx, groundY + 0.5 * s, tz);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        dummy.position.set(tx, groundY + 2.1 * s, tz);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);
      }
      scene.add(trunks, crowns);
    } else if (preset === 'orbital') {
      // Planet Sphere below
      const planetGeo = new THREE.SphereGeometry(24, 48, 32);
      const planetMat = new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        roughness: 0.65,
        emissive: 0x0f172a,
      });
      const planet = new THREE.Mesh(planetGeo, planetMat);
      planet.position.set(0, -28, -8);
      scene.add(planet);

      // Composite Space Station Group (8+ parts)
      const station = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.3 });
      const goldFoil = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.25 });
      const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.5, roughness: 0.2 });

      const core = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 7.5, 16), hullMat);
      core.rotation.z = Math.PI / 2;
      station.add(core);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.42, 14, 36), hullMat);
      ring.rotation.y = Math.PI / 2;
      station.add(ring);

      for (let a = 0; a < 4; a++) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 6.8, 8), goldFoil);
        spoke.rotation.z = (Math.PI / 2) * (a % 2);
        spoke.rotation.x = (a * Math.PI) / 4;
        station.add(spoke);
      }

      for (const side of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 6.2), solarMat);
        panel.position.set(side * 4.4, 0, 0);
        station.add(panel);
      }

      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.55, 16, 1, true), goldFoil);
      dish.position.set(0, 1.9, 0);
      dish.rotation.x = Math.PI;
      station.add(dish);

      station.position.set(0, 3, 0);
      heroSpinner = station;
      scene.add(station);

      // Instanced Asteroid Belt
      const count = 140;
      const rockGeo = new THREE.DodecahedronGeometry(0.45, 0);
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.88 });
      const belt = new THREE.InstancedMesh(rockGeo, rockMat, count);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const rad = 12 + Math.random() * 18;
        dummy.position.set(
          Math.cos(angle) * rad,
          (Math.random() - 0.5) * 6 + 2,
          Math.sin(angle) * rad
        );
        dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        const s = 0.4 + Math.random() * 1.4;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        belt.setMatrixAt(i, dummy.matrix);
      }
      scene.add(belt);
    } else if (preset === 'lighthouse') {
      // Animated Wave Sea
      waveGeo = new THREE.PlaneGeometry(110, 110, 52, 52);
      waveGeo.rotateX(-Math.PI / 2);
      baseWavePos = new Float32Array(waveGeo.attributes.position.array);
      const seaMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        roughness: 0.25,
        metalness: 0.2,
      });
      const sea = new THREE.Mesh(waveGeo, seaMat);
      sea.receiveShadow = true;
      scene.add(sea);

      // Rocky Island + Composite Lighthouse
      const island = new THREE.Mesh(
        new THREE.CylinderGeometry(5.5, 8.2, 2.6, 12),
        new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.92 })
      );
      island.position.set(-2, 0.8, -2);
      island.receiveShadow = true;
      scene.add(island);

      const towerGroup = new THREE.Group();
      const stripeTex = createCanvasStripeTexture('#f8fafc', '#dc2626', 6);
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.45, 7.2, 16),
        new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.6 })
      );
      tower.position.set(0, 5.4, 0);
      tower.castShadow = true;
      towerGroup.add(tower);

      const lanternGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.82, 0.82, 1.2, 12),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xf59e0b,
          emissiveIntensity: 1.4,
        })
      );
      lanternGlass.position.set(0, 9.5, 0);
      towerGroup.add(lanternGlass);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(1.1, 1.1, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
      );
      cap.position.set(0, 10.6, 0);
      towerGroup.add(cap);

      const beaconRig = new THREE.Group();
      beaconRig.position.set(0, 9.5, 0);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 13, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beam.rotation.z = Math.PI / 2;
      beam.position.x = 6.5;
      beaconRig.add(beam);
      towerGroup.add(beaconRig);
      heroSpinner = beaconRig;

      const cottage = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 1.6, 2.2),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 })
      );
      cottage.position.set(2.2, 2.7, 0.8);
      towerGroup.add(cottage);

      towerGroup.position.set(-2, 0, -2);
      scene.add(towerGroup);

      // Composite Wooden Skiff Boat
      boatGroup = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.8 });
      const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.6, 1.3), wood);
      boatGroup.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.8, 8), wood);
      mast.position.set(0.2, 1.5, 0);
      boatGroup.add(mast);
      const sail = new THREE.Mesh(
        new THREE.ConeGeometry(1.1, 2.2, 3),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
      );
      sail.position.set(0.4, 1.5, 0);
      boatGroup.add(sail);
      boatGroup.position.set(6, 0.25, 5);
      scene.add(boatGroup);
    } else {
      // Clockwork Observatory
      const plaza = new THREE.Mesh(
        new THREE.CylinderGeometry(14, 15, 1.2, 32),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 })
      );
      plaza.position.y = -0.6;
      plaza.receiveShadow = true;
      scene.add(plaza);

      // Instanced Colonnade Pillars
      const pillarCount = 12;
      const pillars = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.35, 0.42, 4.5, 12),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 }),
        pillarCount
      );
      pillars.castShadow = !softGl;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < pillarCount; i++) {
        const a = (i / pillarCount) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * 10.5, 2.2, Math.sin(a) * 10.5);
        dummy.updateMatrix();
        pillars.setMatrixAt(i, dummy.matrix);
      }
      scene.add(pillars);

      const obs = new THREE.Group();
      const brass = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.82, roughness: 0.28 });
      const domeMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });

      const baseCyl = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 3.6, 24), domeMat);
      baseCyl.position.y = 1.8;
      baseCyl.castShadow = true;
      obs.add(baseCyl);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(4.2, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2),
        domeMat
      );
      dome.position.y = 3.6;
      obs.add(dome);

      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 6.2, 16), brass);
      tube.rotation.z = -Math.PI / 4;
      tube.position.set(2.2, 5.4, 0);
      obs.add(tube);

      const astrolabe = new THREE.Group();
      astrolabe.position.set(0, 7.6, 0);
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.08, 10, 32), brass);
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.07, 10, 32), brass);
      r2.rotation.y = Math.PI / 2;
      astrolabe.add(r1, r2);
      obs.add(astrolabe);
      heroSpinner = astrolabe;

      scene.add(obs);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      keysPressedRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const elapsed = now * 0.001;

      // Damped WASD navigation
      const speed = 12 * dt;
      const keys = keysPressedRef.current;
      if (keys.KeyW || keys.ArrowUp) {
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        camera.position.addScaledVector(forward, speed);
        controls.target.addScaledVector(forward, speed);
      }
      if (keys.KeyS || keys.ArrowDown) {
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        camera.position.addScaledVector(forward, -speed);
        controls.target.addScaledVector(forward, -speed);
      }
      if (keys.KeyA || keys.ArrowLeft) {
        camera.getWorldDirection(forward);
        right.crossVectors(forward, camera.up).normalize();
        camera.position.addScaledVector(right, -speed);
        controls.target.addScaledVector(right, -speed);
      }
      if (keys.KeyD || keys.ArrowRight) {
        camera.getWorldDirection(forward);
        right.crossVectors(forward, camera.up).normalize();
        camera.position.addScaledVector(right, speed);
        controls.target.addScaledVector(right, speed);
      }

      if (trainGroup) {
        const span = 32;
        const x = ((elapsed * 4.5) % span) - span / 2;
        trainGroup.position.x = x;
      }
      if (heroSpinner) {
        heroSpinner.rotation.y += dt * (preset === 'lighthouse' ? 0.9 : 0.35);
      }
      if (waveGeo && baseWavePos) {
        const pos = waveGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const bx = baseWavePos[i * 3];
          const bz = baseWavePos[i * 3 + 2];
          pos.setY(i, Math.sin(bx * 0.3 + elapsed * 1.8) * 0.25 + Math.cos(bz * 0.25 + elapsed * 1.4) * 0.2);
        }
        pos.needsUpdate = true;
      }
      if (boatGroup) {
        boatGroup.position.y = 0.28 + Math.sin(elapsed * 1.8) * 0.16;
        boatGroup.rotation.z = Math.sin(elapsed * 1.4) * 0.08;
      }

      controls.update();
      renderer.render(scene, camera);
      (window as any).__sceneReady = true;
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controls.dispose();
      pmrem.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [isOpen, preset, timeOfDay]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-6xl h-[90dvh] bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
        {/* Top bar */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Box className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
              3D Worlds Studio
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetCamera}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset View</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close 3D Studio"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Full Canvas Stage + Collapsible Bottom Dock (solid background, NO backdrop-filter over WebGL) */}
        <div className="relative flex-1 min-h-0 bg-slate-100">
          <div ref={containerRef} className="w-full h-full" />

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[94%] max-w-3xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
            <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      preset === p.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setHudCollapsed((c) => !c)}
                aria-label="Toggle controls"
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                {hudCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>

            {!hudCollapsed && (
              <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                  <span className="text-slate-600 font-medium">Lighting:</span>
                  {(['morning', 'noon', 'golden'] as const).map((tod) => (
                    <button
                      key={tod}
                      type="button"
                      onClick={() => setTimeOfDay(tod)}
                      className={`px-2 py-0.5 rounded capitalize cursor-pointer ${
                        timeOfDay === tod
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {tod}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <input
                    type="text"
                    value={customPrompt}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomPrompt(val);
                      const lower = val.toLowerCase();
                      if (/space|orbit|planet|asteroid/.test(lower)) setPreset('orbital');
                      else if (/sea|coast|lighthouse|boat/.test(lower)) setPreset('lighthouse');
                      else if (/clock|telescope|observatory/.test(lower)) setPreset('observatory');
                      else if (/train|alpine|valley|bridge/.test(lower)) setPreset('alpine');
                    }}
                    placeholder="Type a scene theme (e.g. orbital station, coastal lighthouse, alpine)..."
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  Drag to orbit · Scroll to zoom · WASD to fly
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
