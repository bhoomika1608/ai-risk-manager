'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { NetworkNode, RiskNetwork } from '@/types/network';
import type { RiskBand } from '@/types';

/**
 * The risk network, in three dimensions and under the pointer (Design.md §6a).
 *
 * Every node is a real entity and every colour is its computed band. The depth is here
 * because the thing being drawn *is* a network, and a flat projection of a cluster hides
 * exactly the structure an analyst is looking for.
 *
 * It is an instrument rather than a backdrop: hover reads a node out, drag turns the
 * network over, the wheel moves the camera, and a click opens that entity's investigation.
 * A picture you cannot interrogate is decoration, whatever it is made of.
 *
 * Three things this component is careful about:
 *
 *  - **It yields to `prefers-reduced-motion`**: idle rotation stops entirely, while hover,
 *    drag and click keep working. Motion is the enhancement; the interaction is the point.
 *  - **It disposes everything on unmount.** A WebGL context that outlives its component
 *    leaks until the tab is closed, and this mounts on the page people sign in on.
 *  - **It is never the only way to reach anything.** The canvas is `aria-hidden`; every
 *    entity in it is also in the tables and cards around it, which is what a keyboard or a
 *    screen reader uses.
 */

const BAND_COLOUR: Record<RiskBand, number> = {
  LOW: 0x3f6b8a,
  ELEVATED: 0xc98a2b,
  HIGH: 0xd4703a,
  CRITICAL: 0xd6524a,
};

const LINK_COLOUR = 0x2a3a4a;
const FOCUS_LINK_COLOUR = 0xd6524a;

const MIN_DISTANCE = 14;
const MAX_DISTANCE = 52;

export interface HoveredNode {
  node: NetworkNode;
  x: number;
  y: number;
}

export interface RiskNetworkProps {
  network: RiskNetwork;
  height: number;
  spin?: number;
  focusOffset?: [number, number, number];
  distance?: number;
  /** Called when a node is clicked. Omitted where there is nothing to open. */
  onSelect?: (node: NetworkNode) => void;
  className?: string;
}

interface Placed extends NetworkNode {
  position: THREE.Vector3;
}

/**
 * Deterministic placement: the same network draws the same way on every render.
 *
 * The focus cluster is placed deliberately rather than left to the general layout. An
 * earlier version scattered it by index and the ring — the entire point of the picture —
 * ended up behind the footer text. What the scene is *for* gets the good position.
 */
function place(
  nodes: NetworkNode[],
  focusGroup: number | null,
  focusOffset: [number, number, number],
): Placed[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const focus = nodes.filter((node) => focusGroup !== null && node.group === focusGroup);
  const rest = nodes.filter((node) => focusGroup === null || node.group !== focusGroup);
  const placed: Placed[] = [];

  rest.forEach((node, index) => {
    const y = rest.length === 1 ? 0 : 1 - (index / (rest.length - 1)) * 2;
    const radiusAt = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * index;
    const shell = 11 + (node.group % 3) * 1.6 + node.weight * 2.4;

    placed.push({
      ...node,
      position: new THREE.Vector3(
        Math.cos(theta) * radiusAt * shell,
        y * shell * 0.7,
        Math.sin(theta) * radiusAt * shell,
      ),
    });
  });

  const centre = new THREE.Vector3(...focusOffset);
  focus.forEach((node, index) => {
    const angle = (index / Math.max(1, focus.length)) * Math.PI * 2;
    const ring = 1.9;

    placed.push({
      ...node,
      position: new THREE.Vector3(
        centre.x + Math.cos(angle) * ring,
        centre.y + Math.sin(angle * 2) * 0.9,
        centre.z + Math.sin(angle) * ring,
      ),
    });
  });

  return placed;
}

export function RiskNetwork({
  network,
  height,
  spin = 0.05,
  focusOffset = [0, 0, 6],
  distance = 30,
  onSelect,
  className,
}: RiskNetworkProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<HoveredNode | null>(null);

  // Held in a ref so the animation loop reads the current handler without being torn down
  // and rebuilt — rebuilding the scene on every parent render would restart the rotation.
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  const clearHover = useCallback(() => setHovered(null), []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || network.nodes.length === 0) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      setFailed(true);
      return;
    }

    const width = mount.clientWidth || 640;
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = `${height}px`;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0a0d12, 26, 68);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 200);
    const world = new THREE.Group();
    scene.add(world);

    scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    const key = new THREE.PointLight(0xffffff, 260, 120);
    key.position.set(18, 22, 26);
    scene.add(key);

    const placed = place(network.nodes, network.focusGroup, focusOffset);
    const byId = new Map(placed.map((node) => [node.id, node]));
    const disposables: Array<{ dispose(): void }> = [];

    const sphere = new THREE.SphereGeometry(1, 20, 20);
    disposables.push(sphere);

    /** The pickable meshes. Haloes are excluded so a glow never swallows a click. */
    const pickable: THREE.Mesh[] = [];
    const baseScale = new Map<string, number>();

    for (const node of placed) {
      const focused = network.focusGroup !== null && node.group === network.focusGroup;
      const material = new THREE.MeshStandardMaterial({
        color: BAND_COLOUR[node.band],
        emissive: BAND_COLOUR[node.band],
        emissiveIntensity: focused ? 0.55 : 0.14,
        roughness: 0.45,
        metalness: 0.1,
      });
      disposables.push(material);

      const mesh = new THREE.Mesh(sphere, material);
      const scale = 0.26 + node.weight * 0.5 + (focused ? 0.22 : 0);
      mesh.scale.setScalar(scale);
      mesh.position.copy(node.position);
      mesh.userData = { node };
      world.add(mesh);
      pickable.push(mesh);
      baseScale.set(node.id, scale);

      if (focused) {
        const halo = new THREE.MeshBasicMaterial({
          color: BAND_COLOUR[node.band],
          transparent: true,
          opacity: 0.16,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        disposables.push(halo);

        const glow = new THREE.Mesh(sphere, halo);
        glow.scale.setScalar(scale * 2.6);
        glow.position.copy(node.position);
        world.add(glow);
      }
    }

    const points: number[] = [];
    const colours: number[] = [];
    const linkColour = new THREE.Color(LINK_COLOUR);
    const focusColour = new THREE.Color(FOCUS_LINK_COLOUR);

    for (const link of network.links) {
      const from = byId.get(link.source);
      const to = byId.get(link.target);
      if (!from || !to) continue;

      const focused =
        network.focusGroup !== null &&
        from.group === network.focusGroup &&
        to.group === network.focusGroup;
      const colour = focused ? focusColour : linkColour;

      points.push(from.position.x, from.position.y, from.position.z);
      points.push(to.position.x, to.position.y, to.position.z);
      colours.push(colour.r, colour.g, colour.b, colour.r, colour.g, colour.b);
    }

    if (points.length > 0) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      const material = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
      });
      disposables.push(geometry, material);
      world.add(new THREE.LineSegments(geometry, material));
    }

    // ---- interaction state -------------------------------------------------

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerInside = false;

    const orbit = { yaw: 0, pitch: 0 };
    const drag = { active: false, moved: 0, lastX: 0, lastY: 0 };
    let radius = distance;
    let hoveredId: string | null = null;

    const setPointerFrom = (event: PointerEvent) => {
      const bounds = mount.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
    };

    const onPointerDown = (event: PointerEvent) => {
      drag.active = true;
      drag.moved = 0;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      pointerInside = true;
      setPointerFrom(event);

      if (!drag.active) return;
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);

      orbit.yaw += dx * 0.005;
      // Clamped so the network can never be turned fully upside down and lost.
      orbit.pitch = Math.max(-0.9, Math.min(0.9, orbit.pitch + dy * 0.004));
    };

    const onPointerUp = (event: PointerEvent) => {
      const wasDrag = drag.moved > 6;
      drag.active = false;
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
      }

      // A drag that happens to end over a node is not a click on it.
      if (wasDrag || !hoveredId) return;
      const node = byId.get(hoveredId);
      if (node) selectRef.current?.(node);
    };

    const onPointerLeave = () => {
      pointerInside = false;
      drag.active = false;
      hoveredId = null;
      renderer.domElement.style.cursor = 'grab';
      clearHover();
    };

    const onWheel = (event: WheelEvent) => {
      // Only when the pointer is over the canvas, so the page still scrolls past it.
      if (!pointerInside) return;
      event.preventDefault();
      radius = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, radius + event.deltaY * 0.02));
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const onResize = () => {
      const next = mount.clientWidth || width;
      camera.aspect = next / height;
      camera.updateProjectionMatrix();
      renderer.setSize(next, height, false);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(mount);

    // ---- frame -------------------------------------------------------------

    let frame = 0;
    let previous = performance.now();

    const updateHover = () => {
      if (!pointerInside || drag.active) return;

      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickable, false)[0];
      const node = hit ? (hit.object.userData as { node: NetworkNode }).node : null;

      if (node?.id === hoveredId) return;

      // Restore the previous node, lift the new one.
      for (const mesh of pickable) {
        const meshNode = (mesh.userData as { node: NetworkNode }).node;
        const base = baseScale.get(meshNode.id) ?? 0.3;
        mesh.scale.setScalar(meshNode.id === node?.id ? base * 1.7 : base);
      }

      hoveredId = node?.id ?? null;
      renderer.domElement.style.cursor = node ? (onSelect ? 'pointer' : 'default') : 'grab';

      if (node && hit) {
        const bounds = mount.getBoundingClientRect();
        const projected = hit.point.clone().project(camera);
        setHovered({
          node,
          x: ((projected.x + 1) / 2) * bounds.width,
          y: ((-projected.y + 1) / 2) * bounds.height,
        });
      } else {
        clearHover();
      }
    };

    const render = () => {
      const now = performance.now();
      const delta = Math.min(0.1, (now - previous) / 1000);
      previous = now;

      // Idle rotation only when the pointer is away and motion is welcome. Dragging always
      // works — the interaction is not an animation.
      if (!reduceMotion && !pointerInside && !drag.active) orbit.yaw += spin * delta;

      world.rotation.y = orbit.yaw;
      world.rotation.x = orbit.pitch;
      camera.position.set(0, 2.5, radius);
      camera.lookAt(0, 0, 0);

      updateHover();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };

    frame = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('wheel', onWheel);
      for (const item of disposables) item.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [network, height, spin, distance, focusOffset, clearHover, onSelect]);

  if (failed) return null;

  return (
    <div ref={mountRef} className={className} style={{ height, position: 'relative' }}>
      {hovered ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-sm border border-line bg-raised px-2 py-1.5 shadow-none"
          style={{ left: hovered.x, top: hovered.y }}
          role="status"
        >
          <p className="font-mono text-mono-sm text-fg">{hovered.node.id}</p>
          <p className="text-micro uppercase text-fg-3">
            {hovered.node.kind.toLowerCase()} · {hovered.node.band.toLowerCase()}
            {onSelect ? ' · click to investigate' : ''}
          </p>
        </div>
      ) : null}
    </div>
  );
}
