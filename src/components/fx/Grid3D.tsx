/**
 * A perspective grid floor receding into fog, with slow drifting points and a
 * camera that circles gently (adapted from the 21st.dev three.js grid). The
 * colours come from the theme: lines and points in the accent, fog in the
 * canvas colour. The original's light beams and point light are left out (no
 * glow). It renders only while on screen; with reduced motion it draws one
 * still frame. Import it lazily (it pulls in three.js).
 */
'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { resolveColor, rgbHex, useReducedMotion, useThemeName } from './env';

const VERTEX = /* glsl */ `
  varying vec3 vPosition;
  void main() {
    vPosition = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec3 vPosition;
  void main() {
    vec2 grid = abs(fract(vPosition.xy * 0.5 - 0.5) - 0.5) / fwidth(vPosition.xy * 0.5);
    float line = 1.0 - min(min(grid.x, grid.y), 1.0);
    float fade = 1.0 - smoothstep(0.0, 1.0, length(vPosition.xy) / 46.0);
    float pulse = sin(uTime * 1.2 - length(vPosition.xy) * 0.3) * 0.15 + 0.85;
    gl_FragColor = vec4(uColor, line * fade * pulse * uStrength);
  }
`;

function Floor({ color, strength }: { color: string; strength: number }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uStrength: { value: strength } }), [color, strength]);
  useFrame((state) => {
    if (material.current) material.current.uniforms.uTime.value = state.clock.elapsedTime;
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2, 0]}>
      <planeGeometry args={[100, 100, 1, 1]} />
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={VERTEX} fragmentShader={FRAGMENT} transparent depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Points({ color, count = 90 }: { color: string; count?: number }) {
  const points = useRef<THREE.Points>(null);
  const { positions, baseY } = useMemo(() => {
    // Seeded so the scatter is the same on every visit.
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const positions = new Float32Array(count * 3);
    const baseY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rnd() - 0.5) * 40;
      positions[i * 3 + 1] = rnd() * 14 - 2;
      positions[i * 3 + 2] = (rnd() - 0.5) * 40;
      baseY[i] = positions[i * 3 + 1];
    }
    return { positions, baseY };
  }, [count]);
  useFrame((state) => {
    const p = points.current;
    if (!p) return;
    const t = state.clock.elapsedTime;
    p.rotation.y = t * 0.02;
    const attr = p.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i++) arr[i * 3 + 1] = baseY[i] + Math.sin(t + i * 0.1) * 0.4;
    attr.needsUpdate = true;
  });
  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color={color} size={0.06} transparent opacity={0.7} sizeAttenuation depthWrite={false} />
    </points>
  );
}

const TARGET = new THREE.Vector3(0, 0, 0);

/** Circles the camera slowly round the origin (the frame state's camera, which three.js expects to be moved in place). */
function Orbit() {
  useFrame((state) => {
    const t = state.clock.elapsedTime * 0.1;
    state.camera.position.set(Math.sin(t) * 2, state.camera.position.y, 10 + Math.cos(t) * 2);
    state.camera.lookAt(TARGET);
  });
  return null;
}

export default function Grid3D({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const theme = useThemeName();
  const [visible, setVisible] = useState(false);
  // Loaded only in the browser, so the document is available while rendering.
  const colors = useMemo(() => {
    const root = document.body;
    return { key: theme, line: rgbHex(resolveColor(root, 'var(--accent)')), fog: rgbHex(resolveColor(root, 'var(--canvas)')) };
  }, [theme]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={host} aria-hidden className={className}>
      <Canvas
          frameloop={reduce ? 'demand' : visible ? 'always' : 'never'}
          camera={{ fov: 60, position: [0, 5, 10] }}
          gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
          dpr={[1, 2]}
          style={{ background: 'transparent', pointerEvents: 'none' }}
          fallback={null}
        >
          <fog attach="fog" args={[colors.fog, 10, 46]} />
          {reduce ? null : <Orbit />}
          <Floor color={colors.line} strength={theme === 'light' ? 0.5 : 0.42} />
          <Points color={colors.line} />
      </Canvas>
    </div>
  );
}
