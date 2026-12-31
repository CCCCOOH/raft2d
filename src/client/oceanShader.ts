import * as THREE from 'three';
import { ECONOMY_CONFIG } from '../shared/constants';
import { PALETTE } from './palette';

export const MAX_RIPPLES = 12;

export interface OceanMaterialHandle {
  material: THREE.ShaderMaterial;
  ripples: THREE.Vector4[]; // x, z, startTime, strength
  addRipple: (x: number, z: number, time: number, strength?: number) => void;
}

export function createOceanMaterial(): OceanMaterialHandle {
  const ripples: THREE.Vector4[] = Array.from(
    { length: MAX_RIPPLES },
    () => new THREE.Vector4(999, 999, -100, 0)
  );
  let nextRippleIdx = 0;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDrift: { value: 0 },
      uDriftX: { value: 0 },
      uCamFocus: { value: new THREE.Vector2(0, 0) },
      uWaveAmp: { value: 1.0 },
      uNightDim: { value: 0.0 },
      uUnderwater: { value: 0.0 },
      uFogDensity: { value: 0.0 },
      uColorDeep: { value: new THREE.Color('#193a42') },
      uColorMid: { value: new THREE.Color('#244f58') },
      uColorCrest: { value: new THREE.Color('#346870') },
      uFoamLight: { value: new THREE.Color(PALETTE.foamLight) },
      uFoamMid: { value: new THREE.Color(PALETTE.foamMid) },
      uInk: { value: new THREE.Color(PALETTE.ink) },
      uFogColor: { value: new THREE.Color('#1d2e33') },
      uRipples: { value: ripples },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveAmp;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec2 p = worldPos.xz;
        float h = (sin(p.x * 0.28 + p.y * 0.14 + uTime * 1.15) * 0.18
                + sin(p.y * 0.42 - p.x * 0.18 + uTime * 0.88) * 0.12
                + cos((p.x + p.y) * 0.19 - uTime * 0.62) * 0.08) * uWaveAmp;
        worldPos.y += h;
        vWorldPos = worldPos.xyz;
        vWaveH = h;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDrift;
      uniform float uDriftX;
      uniform vec2 uCamFocus;
      uniform float uNightDim;
      uniform float uUnderwater;
      uniform float uFogDensity;
      uniform vec3 uColorDeep;
      uniform vec3 uColorMid;
      uniform vec3 uColorCrest;
      uniform vec3 uFoamLight;
      uniform vec3 uFoamMid;
      uniform vec3 uInk;
      uniform vec3 uFogColor;
      uniform vec4 uRipples[${MAX_RIPPLES}];

      varying vec3 vWorldPos;
      varying float vWaveH;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 dp = vec2(p.x + uDriftX, p.y - uDrift);

        float n1 = valueNoise(dp * 0.24);
        float n2 = valueNoise(dp * 0.62 + vec2(4.7, -2.3));
        float shade = vWaveH * 2.1 + (n1 - 0.5) * 0.65 + (n2 - 0.5) * 0.25;

        vec3 col = mix(uColorDeep, uColorMid, smoothstep(-0.55, 0.22, shade));
        col = mix(col, uColorCrest, smoothstep(0.25, 0.72, shade));

        // Hand-inked curved storybook wavelets
        vec2 tile = vec2(dp.x * 0.34, dp.y * 0.38);
        vec2 ci = floor(tile);
        vec2 cf = fract(tile);
        float rnd = hash21(ci);
        if (rnd > 0.38) {
          float ox = (hash21(ci + 11.3) - 0.5) * 0.36;
          float oy = (hash21(ci + 27.1) - 0.5) * 0.32;
          float anim = sin(uTime * 1.4 + rnd * 6.28) * 0.03;
          float dx = cf.x - 0.5 - ox;
          float arc = 0.08 * (1.0 - (dx / 0.28) * (dx / 0.28));
          float widthMask = smoothstep(0.29, 0.21, abs(dx));
          float dy = abs((cf.y - 0.5 - oy - anim) - arc);
          float inkLine = (1.0 - smoothstep(0.015, 0.042, dy)) * widthMask;
          float dyHi = abs((cf.y - 0.5 - oy - anim - 0.035) - arc);
          float hiLine = (1.0 - smoothstep(0.012, 0.036, dyHi)) * widthMask * step(0.62, rnd);
          col = mix(col, uInk, inkLine * 0.34);
          col = mix(col, uFoamMid, hiLine * 0.55);
        }

        float foamEdge = smoothstep(0.62, 0.78, shade) * smoothstep(0.32, 0.68, n2);
        col = mix(col, uFoamLight, foamEdge * 0.36);

        // Dynamic expanding ripple rings
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 rip = uRipples[i];
          if (rip.w <= 0.001) continue;
          float age = uTime - rip.z;
          if (age < 0.0 || age > 1.75) continue;
          float d = length(p - rip.xy);
          float radius = 0.28 + age * (1.75 + rip.w * 0.65);
          float ring = 1.0 - smoothstep(0.04, 0.17, abs(d - radius));
          float fade = (1.0 - age / 1.75) * rip.w;
          col = mix(col, uFoamLight, ring * fade * 0.78);
        }

        // Underwater teal scattering shift when diving
        if (uUnderwater > 0.01) {
          float caustic = smoothstep(0.45, 0.85, valueNoise(dp * 1.1 + uTime * 0.35));
          col = mix(col, vec3(0.11, 0.36, 0.42), uUnderwater * 0.65);
          col += vec3(0.08, 0.24, 0.26) * caustic * uUnderwater * 0.5;
        }

        // Day/night atmosphere dimming
        col *= mix(1.0, 0.42, clamp(uNightDim, 0.0, 1.0));

        float dist = length(p - uCamFocus);
        float fogStart = mix(20.0, 10.0, clamp(uFogDensity, 0.0, 1.0));
        float fogEnd = mix(60.0, 34.0, clamp(uFogDensity, 0.0, 1.0));
        float fogFactor = smoothstep(fogStart, fogEnd, dist);
        col = mix(col, uFogColor * mix(1.0, 0.35, uNightDim), fogFactor);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });

  function addRipple(x: number, z: number, time: number, strength = 1.0): void {
    ripples[nextRippleIdx].set(x, z, time, strength);
    nextRippleIdx = (nextRippleIdx + 1) % MAX_RIPPLES;
  }

  return { material, ripples, addRipple };
}

export function stepOceanDrift(
  mat: THREE.ShaderMaterial,
  time: number,
  raftX = 0,
  raftZ = 0,
  waveAmp = 1.0,
  nightDim = 0.0,
  underwater = 0.0,
  fogDensity = 0.0,
  camFocusX = 0,
  camFocusZ = 0
): void {
  mat.uniforms.uTime.value = time;
  mat.uniforms.uDrift.value = time * ECONOMY_CONFIG.OCEAN_DRIFT_SCROLL - raftZ * 0.35;
  mat.uniforms.uDriftX.value = raftX * 0.35;
  mat.uniforms.uCamFocus.value.set(camFocusX, camFocusZ);
  mat.uniforms.uWaveAmp.value = waveAmp;
  mat.uniforms.uNightDim.value = nightDim;
  mat.uniforms.uUnderwater.value = underwater;
  mat.uniforms.uFogDensity.value = fogDensity;
}
