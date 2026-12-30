import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime; uniform float uIntensity; uniform vec3 uCoreColor; uniform vec3 uEdgeColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
${NOISE}
void main() {
  float n = vn(vec2(vUv.x * 7.0, vUv.y * 3.0 - uTime * 2.6)) * 0.65 + vn(vec2(vUv.x * 15.0 + 3.0, vUv.y * 6.0 - uTime * 4.1)) * 0.35;
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.1);
  float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.15) * (0.35 + 0.9 * n) * edge * uIntensity;
  a *= smoothstep(0.0, 0.04, vUv.y);
  vec3 col = mix(uCoreColor, uEdgeColor, clamp(vUv.y * 1.2 + (1.0 - n) * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(col * 1.6, clamp(a, 0.0, 1.0));
#ifndef TONE_MAPPING
  // HDR frame: let the core burn past white so bloom picks it up; deeper orange, since AgX fades hot colours
  gl_FragColor.rgb *= vec3(3.4, 2.3, 1.5);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const BEAM_FRAG = /* glsl */ `
uniform float uTime; uniform float uIntensity; uniform vec3 uColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
${NOISE}
void main() {
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
  float flow = 0.8 + 0.2 * sin(vUv.y * 40.0 - uTime * 6.0) + 0.1 * vn(vec2(vUv.x * 5.0, vUv.y * 30.0 - uTime * 3.0));
  float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 0.35) * edge * flow * uIntensity;
  gl_FragColor = vec4(uColor * 0.9, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function mk(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 }, ...uniforms },
    vertexShader: VERT,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function makeFlameMaterial(core = 0xfff0b0, edge = 0xff4a08): THREE.ShaderMaterial {
  return mk(FLAME_FRAG, { uCoreColor: { value: new THREE.Color(core) }, uEdgeColor: { value: new THREE.Color(edge) } });
}

export function makeBeamMaterial(color: number): THREE.ShaderMaterial {
  return mk(BEAM_FRAG, { uColor: { value: new THREE.Color(color) } });
}

const EMBER_FRAG = /* glsl */ `
uniform float uTime; uniform float uIntensity;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float rim = 0.8 + 0.12 * (vn(p * 3.0 + 7.0) - 0.5) * 2.0;
  float edge = 1.0 - smoothstep(rim - 0.12, rim + 0.12, r);
  float n = vn(p * 3.1 + 1.7) * 0.65 + vn(p * 7.3 + 4.0) * 0.35;
  float ridge = 1.0 - abs(n * 2.0 - 1.0);
  float crack = smoothstep(0.86, 0.985, ridge) * (1.0 - smoothstep(0.55, 0.9, r));
  float pulse = 0.7 + 0.3 * sin(uTime * 3.2 + n * 9.0);
  float glow = crack * uIntensity * pulse;
  float pool = uIntensity * 0.3 * (1.0 - smoothstep(0.0, 0.85, r)) * (0.6 + 0.4 * n);
  vec3 hot = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.85, 0.35), clamp(glow * 0.6, 0.0, 1.0));
  vec3 col = mix(vec3(0.025, 0.018, 0.014), hot * 1.5, clamp(glow * 1.6 + pool, 0.0, 1.0));
  float a = max(edge * 0.6, clamp(glow * 1.5 + pool * 0.8, 0.0, 1.0) * edge);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Ember pit: scorched disc with glowing fuel-seam cracks (uIntensity 0 dormant .. 1.5 active). Normal blending so it darkens ash. */
export function makeEmberPitMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0.4 } },
    vertexShader: VERT,
    fragmentShader: EMBER_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: false,
  });
}

/** Open, base-at-origin, unit-height cylinder (uv.y: 0 bottom -> 1 top). */
export function columnGeometry(radiusBottom: number, radiusTop: number, segs = 16, hsegs = 8): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radiusTop, radiusBottom, 1, segs, hsegs, true).translate(0, 0.5, 0);
}

// Sky dome: smoky gradient lit orange from the horizon.
export function makeSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uZone: { value: 0 }, uZTop: { value: new THREE.Color(0x0b0d14) }, uZHorizon: { value: new THREE.Color(0x4a4f5c) }, uStorm: { value: 0 }, uMelt: { value: 0 }, uHaze: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: new THREE.Color(0) }, uInside: { value: 0 }, uWasteMix: { value: 0 }, uSkyW: { value: new THREE.Vector4(1, 0, 0, 0) } },
    vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uZone; uniform float uStorm; uniform vec3 uZTop; uniform vec3 uZHorizon; varying vec3 vP;
      uniform float uMelt; uniform vec3 uHaze; uniform vec3 uSunDir; uniform vec3 uGlow;
      ${NOISE}
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 horizon = vec3(0.42, 0.17, 0.06);
        vec3 mid = vec3(0.10, 0.065, 0.05);
        vec3 top = vec3(0.025, 0.02, 0.022);
        // atmosphere zone blend (Cinder Flats): cold ash-grey sky instead of the refinery's orange smoke
        horizon = mix(horizon, uZHorizon, uZone);
        top = mix(top, uZTop, uZone);
        mid = mix(mid, mix(uZHorizon, uZTop, 0.55), uZone);
        horizon = mix(horizon, uZHorizon * 0.8, uStorm * 0.7);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.28, h));
        c = mix(c, top, smoothstep(0.2, 0.9, h));
        vec2 uv = d.xz / (d.y + 0.35) * 1.4;
        float sm = vn(uv * 1.3 + vec2(uTime * 0.01, 0.0)) * 0.6 + vn(uv * 3.1 - vec2(0.0, uTime * 0.015)) * 0.4;
        c *= 0.55 + 0.9 * sm;
        c += mix(vec3(0.5, 0.18, 0.05), uZHorizon * 0.7, uZone) * pow(max(0.0, 1.0 - h * 3.2), 2.0) * (0.4 + 0.6 * sm) * (1.0 - 0.45 * uZone);
        // HDR frame only (uMelt 0 otherwise): a soft bright patch behind the smoke toward the sun, and the dome
        // sinking into the fog above the horizon, with the same sun term the fogged geometry gets (sceneLight.ts)
        if (uMelt > 0.0) {
          float s = max(dot(d, uSunDir), 0.0);
          c += uGlow * (0.9 * pow(s, 48.0) + 0.45 * pow(s, 8.0)) * (0.25 + 1.3 * sm);
          vec3 haze = uHaze + uGlow * (0.35 * s * s + 0.65 * pow(s, 10.0));
          c = mix(c, haze, uMelt * (1.0 - smoothstep(0.03, 0.24 + 0.4 * uStorm, d.y)));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}
