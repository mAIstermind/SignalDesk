import { ArrowUpRight, Move } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Lead } from '../lib/types';

interface HeroSignalStage3DProps {
  leads: Lead[];
  onSelectLead: (leadId: string) => void;
  fallbackImagePath: string;
}

interface MarketNode {
  lead: Lead;
  shortCity: string;
  lat: number;
  lon: number;
}

const CITY_COORDS: Array<{ match: RegExp; shortCity: string; lat: number; lon: number }> = [
  { match: /austin|texas/i, shortCity: 'Austin, TX', lat: 30.27, lon: -97.74 },
  { match: /playa del carmen|mexico|cancun/i, shortCity: 'Playa del Carmen', lat: 20.63, lon: -87.07 },
  { match: /denver|colorado/i, shortCity: 'Denver, CO', lat: 39.74, lon: -104.99 },
  { match: /edinburgh|scotland/i, shortCity: 'Edinburgh, UK', lat: 55.95, lon: -3.19 },
  { match: /lyon|france|paris/i, shortCity: 'Lyon, FR', lat: 45.76, lon: 4.83 },
  { match: /ubud|bali|indonesia/i, shortCity: 'Ubud, Bali', lat: -8.51, lon: 115.26 },
  { match: /london/i, shortCity: 'London, UK', lat: 51.51, lon: -0.13 },
  { match: /new york|nyc/i, shortCity: 'New York, US', lat: 40.71, lon: -74.01 },
  { match: /san francisco|bay area/i, shortCity: 'San Francisco', lat: 37.77, lon: -122.42 },
  { match: /toronto|canada/i, shortCity: 'Toronto, CA', lat: 43.65, lon: -79.38 },
  { match: /sydney|australia/i, shortCity: 'Sydney, AU', lat: -33.87, lon: 151.21 },
];

const FALLBACK_COORDS: Array<{ lat: number; lon: number }> = [
  { lat: 34.05, lon: -118.24 },
  { lat: 52.52, lon: 13.4 },
  { lat: 35.68, lon: 139.69 },
  { lat: 1.35, lon: 103.82 },
  { lat: -23.55, lon: -46.63 },
  { lat: 25.2, lon: 55.27 },
];

function resolveMarketNode(lead: Lead, index: number): MarketNode {
  const loc = lead.location || '';
  const found = CITY_COORDS.find((entry) => entry.match.test(loc));
  if (found) {
    return { lead, shortCity: found.shortCity, lat: found.lat, lon: found.lon };
  }
  const fallback = FALLBACK_COORDS[index % FALLBACK_COORDS.length];
  const shortCity = loc.split('(')[0].trim().slice(0, 18) || 'Global Market';
  return { lead, shortCity, lat: fallback.lat, lon: fallback.lon };
}

function latLonToVec3(lat: number, lon: number, radius: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  out.set(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
  return out;
}

function detectWebGlCapabilities(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { supported: false, isSoftwareGl: false };
  }
  const probe = document.createElement('canvas');
  const gl =
    probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
    probe.getContext('webgl', { failIfMajorPerformanceCaveat: false });
  if (!gl) {
    return { supported: false, isSoftwareGl: false };
  }
  let rendererStr = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    }
  } catch {
    rendererStr = '';
  }
  const isSoftwareGl =
    /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render|warp/i.test(rendererStr);
  try {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // Ignore context loss errors on probe
  }
  return { supported: true, isSoftwareGl };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.06,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(3, 7, 18, 0.85)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.35)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function HeroSignalStage3D({
  leads,
  onSelectLead,
  fallbackImagePath,
}: HeroSignalStage3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [fallbackActive, setFallbackActive] = useState(false);
  const [fallbackImgFailed, setFallbackImgFailed] = useState(false);

  const marketNodes = useMemo<MarketNode[]>(() => {
    const sliced = leads.slice(0, 6);
    return sliced.map((lead, idx) => resolveMarketNode(lead, idx));
  }, [leads]);

  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  useEffect(() => {
    if (activeIndex >= marketNodes.length && marketNodes.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, marketNodes.length]);

  useEffect(() => {
    const container = mountRef.current;
    const stageEl = stageRef.current;
    if (!container || !stageEl) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setFallbackActive(true);
      return;
    }

    const { supported, isSoftwareGl } = detectWebGlCapabilities();
    if (!supported) {
      setFallbackActive(true);
      return;
    }

    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
      });
    } catch {
      setFallbackActive(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive 3D global B2B signal network'
    );
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.FogExp2(0x0b1220, 0.055);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 0.45, 5.15);
    camera.lookAt(0, -0.05, 0);
    renderer.setSize(width, height, false);

    // Studio IBL via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.8;
    pmremGenerator.dispose();
    envScene.dispose();

    // 3-point architectural lighting (warm key + cool sky/ground + cobalt rim)
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.1);
    keyLight.position.set(4.5, 5.5, 4.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3b82f6, 1.75);
    rimLight.position.set(-4.8, 2.2, -4.2);
    scene.add(rimLight);

    // Track disposable resources
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    // Root stage group for gentle hover parallax
    const rigGroup = new THREE.Group();
    rigGroup.position.set(0, 0.06, 0);
    scene.add(rigGroup);

    // Grounded architectural pedestal ring & contact shadow
    const shadowTex = createContactShadowTexture();
    textures.push(shadowTex);
    const shadowPlaneGeo = trackGeo(new THREE.PlaneGeometry(3.5, 3.5));
    const shadowPlaneMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.66;
    scene.add(shadowPlane);

    const plinthRingGeo = trackGeo(new THREE.TorusGeometry(1.16, 0.014, 12, 84));
    const plinthRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.88,
        roughness: 0.24,
      })
    );
    const plinthRing = new THREE.Mesh(plinthRingGeo, plinthRingMat);
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = -1.63;
    scene.add(plinthRing);

    // Composite Multi-Part Global Signal Orrery
    const globeGroup = new THREE.Group();
    rigGroup.add(globeGroup);

    // Part 1: Matte sculpted faceted geodesic core
    const coreRadius = 1.15;
    const coreGeo = trackGeo(new THREE.IcosahedronGeometry(coreRadius, 3));
    const coreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x13223b,
        roughness: 0.78,
        metalness: 0.2,
        flatShading: true,
      })
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    globeGroup.add(coreMesh);

    // Part 2: Architectural survey wireframe meridian shell
    const wireBaseGeo = new THREE.IcosahedronGeometry(coreRadius + 0.045, 2);
    const wireEdgesGeo = trackGeo(new THREE.EdgesGeometry(wireBaseGeo));
    wireBaseGeo.dispose();
    const wireMat = trackMat(
      new THREE.LineBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.26,
      })
    );
    const wireLines = new THREE.LineSegments(wireEdgesGeo, wireMat);
    globeGroup.add(wireLines);

    // Part 3: Precision equatorial brushed-steel calibration collar
    const equatorGeo = trackGeo(new THREE.TorusGeometry(coreRadius + 0.16, 0.009, 12, 96));
    const brushedMetalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.92,
        roughness: 0.18,
      })
    );
    const equatorRing = new THREE.Mesh(equatorGeo, brushedMetalMat);
    equatorRing.rotation.x = Math.PI / 2;
    globeGroup.add(equatorRing);

    // Part 4 & 5: Dual tilted orbital signal tracks with counterweights
    const orbitGroupA = new THREE.Group();
    orbitGroupA.rotation.set(0.46, 0.2, 0.32);
    rigGroup.add(orbitGroupA);

    const orbitRingAGeo = trackGeo(new THREE.TorusGeometry(1.56, 0.017, 16, 96));
    const cobaltMetalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        metalness: 0.85,
        roughness: 0.22,
      })
    );
    const orbitRingA = new THREE.Mesh(orbitRingAGeo, cobaltMetalMat);
    orbitGroupA.add(orbitRingA);

    const nodeGemGeo = trackGeo(new THREE.OctahedronGeometry(0.052, 0));
    const nodeGemMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.9,
        roughness: 0.14,
      })
    );
    const counterWeightA = new THREE.Mesh(nodeGemGeo, nodeGemMat);
    counterWeightA.position.set(1.56, 0, 0);
    orbitGroupA.add(counterWeightA);

    const orbitGroupB = new THREE.Group();
    orbitGroupB.rotation.set(-0.62, -0.4, -0.25);
    rigGroup.add(orbitGroupB);

    const orbitRingBGeo = trackGeo(new THREE.TorusGeometry(1.78, 0.011, 14, 96));
    const orbitRingB = new THREE.Mesh(orbitRingBGeo, brushedMetalMat);
    orbitGroupB.add(orbitRingB);

    const counterWeightB = new THREE.Mesh(nodeGemGeo, cobaltMetalMat);
    counterWeightB.position.set(-1.78, 0, 0);
    orbitGroupB.add(counterWeightB);

    // Part 6: InstancedMesh Fibonacci global market lattice (200 precision nodes)
    const latticeCount = 200;
    const latticeGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.022));
    const latticeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.35,
        metalness: 0.72,
      })
    );
    const latticeInstanced = new THREE.InstancedMesh(latticeGeo, latticeMat, latticeCount);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const dummyObj = new THREE.Object3D();
    for (let i = 0; i < latticeCount; i += 1) {
      const y = 1 - (i / (latticeCount - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      const r = coreRadius + 0.032;
      dummyObj.position.set(Math.cos(theta) * rAtY * r, y * r, Math.sin(theta) * rAtY * r);
      dummyObj.lookAt(0, 0, 0);
      dummyObj.updateMatrix();
      latticeInstanced.setMatrixAt(i, dummyObj.matrix);
    }
    latticeInstanced.instanceMatrix.needsUpdate = true;
    latticeInstanced.computeBoundingSphere();
    latticeInstanced.frustumCulled = false;
    globeGroup.add(latticeInstanced);

    // Part 7: Active Market Beacon Pins
    const upAxis = new THREE.Vector3(0, 1, 0);
    const pinBaseGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 0.026, 12));
    const pinMastGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.2, 8));
    const pinTipGeo = trackGeo(new THREE.OctahedronGeometry(0.056, 0));

    const pinBaseMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.88,
        roughness: 0.22,
      })
    );

    interface BeaconRef {
      tipMesh: THREE.Mesh;
      tipMat: THREE.MeshStandardMaterial;
      isSample: boolean;
      targetYaw: number;
      targetPitch: number;
      worldPos: THREE.Vector3;
    }

    const beacons: BeaconRef[] = [];
    const surfaceVec = new THREE.Vector3();
    const normalVec = new THREE.Vector3();

    marketNodes.forEach((node) => {
      latLonToVec3(node.lat, node.lon, coreRadius + 0.018, surfaceVec);
      normalVec.copy(surfaceVec).normalize();

      const pinGroup = new THREE.Group();
      pinGroup.position.copy(surfaceVec);
      pinGroup.quaternion.setFromUnitVectors(upAxis, normalVec);

      const base = new THREE.Mesh(pinBaseGeo, pinBaseMat);
      base.position.y = 0.013;
      pinGroup.add(base);

      const mast = new THREE.Mesh(pinMastGeo, pinBaseMat);
      mast.position.y = 0.11;
      pinGroup.add(mast);

      const isSample = Boolean(node.lead.is_free_sample);
      const tipMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: isSample ? 0x34d399 : 0x60a5fa,
          emissive: isSample ? 0x059669 : 0x1d4ed8,
          emissiveIntensity: 0.45,
          roughness: 0.2,
          metalness: 0.65,
        })
      );
      const tipMesh = new THREE.Mesh(pinTipGeo, tipMat);
      tipMesh.position.y = 0.235;
      pinGroup.add(tipMesh);

      globeGroup.add(pinGroup);

      // Compute yaw/pitch that brings this surface vector to face +Z camera
      const targetYaw = -Math.atan2(normalVec.x, normalVec.z);
      const targetPitch = THREE.MathUtils.clamp(Math.asin(normalVec.y) * 0.68, -0.55, 0.55);

      beacons.push({
        tipMesh,
        tipMat,
        isSample,
        targetYaw,
        targetPitch,
        worldPos: surfaceVec.clone(),
      });
    });

    // Part 8 & 9: Curved Signal Arcs (TubeGeometry) + Traveling Signal Pulses
    interface SignalPulse {
      curve: THREE.QuadraticBezierCurve3;
      mesh: THREE.Mesh;
      progress: number;
      speed: number;
    }

    const signalPulses: SignalPulse[] = [];
    const arcMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.4,
        transparent: true,
        opacity: 0.48,
      })
    );
    const pulseGeo = trackGeo(new THREE.SphereGeometry(0.026, 10, 10));
    const pulseMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x60a5fa,
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.2,
      })
    );

    if (beacons.length >= 2) {
      const arcCount = Math.min(beacons.length, 6);
      for (let i = 0; i < arcCount; i += 1) {
        const start = beacons[i].worldPos;
        const end = beacons[(i + 1) % beacons.length].worldPos;
        const mid = start.clone().add(end).multiplyScalar(0.5);
        const dist = start.distanceTo(end);
        mid.normalize().multiplyScalar(coreRadius + 0.38 + dist * 0.18);

        const curve = new THREE.QuadraticBezierCurve3(start.clone(), mid, end.clone());
        const tubeGeo = trackGeo(new THREE.TubeGeometry(curve, 32, 0.008, 6, false));
        const tubeMesh = new THREE.Mesh(tubeGeo, arcMat);
        globeGroup.add(tubeMesh);

        const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
        globeGroup.add(pulseMesh);

        signalPulses.push({
          curve,
          mesh: pulseMesh,
          progress: i / arcCount,
          speed: 0.16 + (i % 3) * 0.035,
        });
      }
    }

    // Pointer interaction state (hover parallax + drag spin)
    let pointerX = 0;
    let pointerY = 0;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOffsetYaw = 0;
    let dragOffsetPitch = 0;
    let lastInteractionTime = 0;
    let isVisible = true;
    let contextLost = false;

    // Set initial rotation to face beacon 0 smoothly
    let currentYaw = beacons[0] ? beacons[0].targetYaw : 0;
    let currentPitch = beacons[0] ? beacons[0].targetPitch : 0.18;
    let currentRigTiltX = 0;
    let currentRigTiltY = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      pointerX = THREE.MathUtils.clamp(nx, -1, 1);
      pointerY = THREE.MathUtils.clamp(ny, -1, 1);

      if (isDragging) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragOffsetYaw += dx * 0.0085;
        dragOffsetPitch = THREE.MathUtils.clamp(dragOffsetPitch + dy * 0.006, -0.7, 0.7);
        lastInteractionTime = performance.now();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      // Only start globe drag when clicking directly on the canvas surface
      if (e.target !== renderer.domElement) return;
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      lastInteractionTime = performance.now();
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release failure
      }
    };

    const handlePointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
      isDragging = false;
    };

    stageEl.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    stageEl.addEventListener('pointerleave', handlePointerLeave);

    // WebGL context loss resilience
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const handleContextRestored = () => {
      contextLost = false;
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored, false);

    // ResizeObserver for crisp responsive viewport
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 280);
        const h = Math.max(Math.floor(entry.contentRect.height), 240);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    // Pause animation when scrolled out of view
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisible = entries.some((entry) => entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(stageEl);

    // Software WebGL GPU-finish pacer (avoids choking SwiftShader main thread)
    const glCtx = renderer.getContext();
    let activeRafId = 0;
    let activeTimeoutId = 0;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        activeRafId = window.requestAnimationFrame(cb);
        return;
      }
      if (glCtx instanceof WebGL2RenderingContext) {
        const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          glCtx.flush();
          const poll = () => {
            if (disposed) {
              glCtx.deleteSync(sync);
              return;
            }
            const status = glCtx.clientWaitSync(sync, 0, 0);
            if (status === glCtx.WAIT_FAILED || status !== glCtx.TIMEOUT_EXPIRED) {
              glCtx.deleteSync(sync);
              activeTimeoutId = window.setTimeout(cb, 80);
            } else {
              activeRafId = window.requestAnimationFrame(poll);
            }
          };
          activeRafId = window.requestAnimationFrame(poll);
          return;
        }
      }
      activeTimeoutId = window.setTimeout(cb, 80);
    };

    // Pre-allocated scratch vectors for zero GC inside render loop
    const tmpPulsePos = new THREE.Vector3();
    let prevTime = performance.now();
    let elapsed = 0;
    let lastBeaconIdx = activeIndexRef.current;

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min((now - prevTime) / 1000, 0.05);
      prevTime = now;

      if (!isVisible || contextLost) {
        activeTimeoutId = window.setTimeout(tick, 180);
        return;
      }

      elapsed += dt;

      // Reset manual drag offset when user explicitly switches active city
      const idx = activeIndexRef.current;
      if (idx !== lastBeaconIdx) {
        lastBeaconIdx = idx;
        dragOffsetYaw = 0;
        dragOffsetPitch = 0;
      }

      // Gently decay drag offset after 6s of inactivity so selected node stays framed
      if (!isDragging && now - lastInteractionTime > 6000) {
        dragOffsetYaw = THREE.MathUtils.damp(dragOffsetYaw, 0, 1.4, dt);
        dragOffsetPitch = THREE.MathUtils.damp(dragOffsetPitch, 0, 1.4, dt);
      }

      const activeBeacon = beacons[idx];
      const idleDrift = Math.sin(elapsed * 0.35) * 0.14;
      const desiredYaw =
        (activeBeacon ? activeBeacon.targetYaw : elapsed * 0.15) + dragOffsetYaw + idleDrift;
      const desiredPitch =
        (activeBeacon ? activeBeacon.targetPitch : 0.16) + dragOffsetPitch;

      // Shortest angular path for smooth yaw transitions between cities
      const yawDelta = Math.atan2(
        Math.sin(desiredYaw - currentYaw),
        Math.cos(desiredYaw - currentYaw)
      );
      currentYaw += yawDelta * (1 - Math.exp(-4.2 * dt));
      currentPitch = THREE.MathUtils.damp(currentPitch, desiredPitch, 4.2, dt);

      globeGroup.rotation.y = currentYaw;
      globeGroup.rotation.x = currentPitch;

      // Subtle MotionSites-style hover parallax tilt on the whole instrument
      currentRigTiltY = THREE.MathUtils.damp(currentRigTiltY, pointerX * 0.16, 4.5, dt);
      currentRigTiltX = THREE.MathUtils.damp(currentRigTiltX, pointerY * 0.11, 4.5, dt);
      rigGroup.rotation.y = currentRigTiltY;
      rigGroup.rotation.x = currentRigTiltX;
      rigGroup.position.y = 0.06 + Math.sin(elapsed * 1.1) * 0.032;

      // Orbital mechanical rings glide smoothly
      orbitGroupA.rotation.z += dt * 0.22;
      orbitGroupB.rotation.z -= dt * 0.15;

      // Highlight focused city beacon smoothly
      for (let i = 0; i < beacons.length; i += 1) {
        const b = beacons[i];
        const isFocused = i === idx;
        const targetScale = isFocused ? 1.48 : 0.92;
        const nextScale = THREE.MathUtils.damp(b.tipMesh.scale.x, targetScale, 6.5, dt);
        b.tipMesh.scale.setScalar(nextScale);
        b.tipMesh.rotation.y += dt * (isFocused ? 1.9 : 0.55);
        b.tipMat.emissiveIntensity = THREE.MathUtils.damp(
          b.tipMat.emissiveIntensity,
          isFocused ? 1.15 : 0.32,
          6.0,
          dt
        );
      }

      // Move data pulses along quadratic Bezier signal arcs (zero GC)
      for (let i = 0; i < signalPulses.length; i += 1) {
        const p = signalPulses[i];
        p.progress = (p.progress + dt * p.speed) % 1;
        p.curve.getPointAt(p.progress, tmpPulsePos);
        p.mesh.position.copy(tmpPulsePos);
      }

      renderer.render(scene, camera);
      afterDraw(tick);
    };

    tick();

    return () => {
      disposed = true;
      if (activeRafId) window.cancelAnimationFrame(activeRafId);
      if (activeTimeoutId) window.clearTimeout(activeTimeoutId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      stageEl.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      stageEl.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [marketNodes]);

  const activeNode = marketNodes[activeIndex] || marketNodes[0];

  return (
    <div
      ref={stageRef}
      className="relative w-full aspect-[16/11] lg:aspect-auto lg:h-full min-h-[340px] lg:min-h-[430px] rounded-lg overflow-hidden border border-slate-800 bg-[#0B1220] select-none"
    >
      {/* Dedicated WebGL Mount Container (never mixes sibling React UI inside it) */}
      {!fallbackActive ? (
        <div
          ref={mountRef}
          className="w-full h-full cursor-grab active:cursor-grabbing"
        />
      ) : !fallbackImgFailed ? (
        <img
          src={fallbackImagePath}
          alt="Agency strategy desk with architectural RFP briefs and laptop in bright studio light"
          referrerPolicy="no-referrer"
          onError={() => setFallbackImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex flex-col justify-between p-8 bg-[#0B1220] text-white">
          <span className="font-mono text-xs text-slate-400">SIGNALDESK DIRECTORY</span>
          <div>
            <p className="font-display text-2xl font-bold">
              Curated Briefs &amp; 3-Mode AI Proposals
            </p>
            <p className="mt-2 text-sm text-slate-300">
              Built for independent consultants, trades, local services, and agencies.
            </p>
          </div>
        </div>
      )}

      {/* Top Corner Minimal Telemetry Label (no backdrop-blur over WebGL, no pulsing dots) */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
        <span className="px-2.5 py-1 rounded bg-slate-950/90 border border-slate-800 whitespace-nowrap">
          PUBLISHED SIGNALS · {marketNodes.length} FEATURED LISTINGS
        </span>
        {!fallbackActive && (
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-950/90 border border-slate-800 text-slate-400 whitespace-nowrap">
            <Move className="w-3 h-3" />
            Drag to orbit
          </span>
        )}
      </div>

      {/* Bottom Interactive Market Selector & Live Signal Bar (solid dark slate, zero backdrop-blur) */}
      {activeNode && (
        <div className="absolute bottom-3 left-3 right-3 rounded-md bg-slate-950/92 border border-slate-800 p-3 text-white">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pb-2.5 border-b border-slate-800/90">
            {marketNodes.map((node, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={node.lead.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500 rounded px-1 py-0.5 ${
                    selected
                      ? 'text-white font-semibold underline decoration-blue-500 decoration-2 underline-offset-4'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {node.shortCity}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                <span className="text-emerald-400 font-semibold tabular-nums">
                  {activeNode.lead.opportunity_score}/100
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{activeNode.lead.source_type}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-200 tabular-nums whitespace-nowrap">
                  {activeNode.lead.budget_range}
                </span>
              </div>
              <p className="mt-0.5 text-xs font-medium text-white truncate">
                {activeNode.lead.title}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectLead(activeNode.lead.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-700 hover:bg-blue-600 text-[11px] font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
