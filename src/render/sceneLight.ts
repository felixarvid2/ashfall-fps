import * as THREE from 'three';

/**
 * Scene-wide lighting terms added to three's built-in materials: height fog, a brighter haze toward the sun, and the
 * baked light volume (sky visibility + bounced lamp light, see scripts/assets/light-volume.mjs).
 *
 * The code goes into three's own shader chunks, because every material hook (surface, grow light, dunes, enemies) is
 * already taken. The uniform values are typed arrays: three clones vectors and textures per material but keeps typed
 * arrays by reference, so one write here reaches every material. All terms are off while their amount is 0, which is
 * how 'low' quality keeps the original picture.
 */
export const sceneLight = {
  /** x: extra fog density (1/m) at `baseY`, y: falloff with height (1/m), z: baseY, w: unused. */
  heightFog: new Float32Array([0, 0.25, 0, 0]),
  /** xyz: unit vector toward the sun (world), w: strength 0..1 of the glow in the haze. */
  sunFog: new Float32Array([0, 1, 0, 0]),
  /** Linear colour of that glow. */
  sunFogColor: new Float32Array([1, 0.6, 0.3]),
  /** xyz: min corner of the volume, w: strength 0..1. */
  volumeMin: new Float32Array([0, 0, 0, 0]),
  /** xyz: 1 / size of the volume, w: scale of the stored lamp light. */
  volumeInv: new Float32Array([1, 1, 1, 0]),
  /** w = 1: sample everything at xyz instead of the surface position (the weapon is drawn in its own space). */
  volumeAt: new Float32Array([0, 0, 0, 0]),
};

/** One texture object for the whole session, refilled when the data arrives. Not flagged as a texture, or three would clone it per material. */
const volumeTex = new THREE.Data3DTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, 1);
volumeTex.minFilter = volumeTex.magFilter = THREE.LinearFilter;
volumeTex.unpackAlignment = 1;
volumeTex.needsUpdate = true;
(volumeTex as { isTexture: boolean }).isTexture = false;

/** RGBA8 voxels, x fastest, then y, then z. rgb: square root of lamp light, a: visible share of the sky. */
export function setLightVolumeData(data: Uint8Array<ArrayBuffer>, w: number, h: number, d: number): void {
  volumeTex.dispose();
  volumeTex.image = { data, width: w, height: h, depth: d };
  volumeTex.needsUpdate = true;
}

const FOG_PARS_FRAG = /* glsl */ `
#ifdef USE_FOG
  uniform vec4 uHeightFog; uniform vec4 uSunFog; uniform vec3 uSunFogColor;
  varying vec3 vFogRay;
#endif`;

const FOG_FRAG = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 fogTint = fogColor;
  if ( uHeightFog.x > 0.0 || uSunFog.w > 0.0 ) {
    float fogDist = length( vFogRay );
    // optical depth of a layer that thins out exponentially with height, along the whole view ray
    float fogDy = uHeightFog.y * vFogRay.y;
    float fogAvg = abs( fogDy ) > 1e-3 ? ( 1.0 - exp( - fogDy ) ) / fogDy : 1.0;
    float fogLow = uHeightFog.x * exp( - uHeightFog.y * max( cameraPosition.y - uHeightFog.z, -2.0 ) ) * fogAvg * fogDist;
    fogFactor = 1.0 - ( 1.0 - fogFactor ) * exp( - min( fogLow, 20.0 ) );
    float fogSun = max( dot( vFogRay / max( fogDist, 1e-3 ), uSunFog.xyz ), 0.0 );
    fogTint += uSunFogColor * uSunFog.w * ( 0.35 * fogSun * fogSun + 0.65 * pow( fogSun, 10.0 ) );
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
#endif`;

const VOLUME_PARS = /* glsl */ `
#ifdef STANDARD
  uniform highp sampler3D tLightVolume; uniform vec4 uVolMin; uniform vec4 uVolInv; uniform vec4 uVolAt;
#endif`;

/** Runs after all indirect light is summed: darkens it where little sky is visible, then adds lamp light. */
const VOLUME_APPLY = /* glsl */ `
#if defined( STANDARD ) && defined( RE_IndirectDiffuse )
  if ( uVolMin.w > 0.0 ) {
    vec3 volP = uVolAt.xyz;
    if ( uVolAt.w < 0.5 ) {
      // a step along the normal keeps samples out of the wall the surface belongs to
      volP = cameraPosition + ( vec4( geometryPosition + geometryNormal * 1.1, 0.0 ) * viewMatrix ).xyz;
    }
    vec3 volUv = ( volP - uVolMin.xyz ) * uVolInv.xyz;
    vec3 volEdge = smoothstep( vec3( 0.0 ), vec3( 0.02 ), volUv ) * smoothstep( vec3( 0.0 ), vec3( 0.02 ), 1.0 - volUv );
    float volK = uVolMin.w * volEdge.x * volEdge.z * step( 0.0, 1.0 - volUv.y );
    vec4 vol = texture( tLightVolume, volUv );
    float volSky = mix( 1.0, vol.a, volK );
    irradiance *= volSky;
    iblIrradiance *= volSky;
    #if defined( RE_IndirectSpecular )
      radiance *= mix( 1.0, volSky, 0.85 );
    #endif
    // stored as a square root to keep dim light smooth in 8 bits
    irradiance += vol.rgb * vol.rgb * uVolInv.w * volK;
  }
#endif
`;

let installed = false;

/** Patches three's shader chunks and uniform libraries. Call once, before the first material is compiled. */
export function installSceneLight(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n  varying vec3 vFogRay;\n#endif';
  C.fog_vertex += '\n#ifdef USE_FOG\n  vFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif';
  C.fog_pars_fragment += FOG_PARS_FRAG;
  C.fog_fragment = FOG_FRAG;
  C.lights_pars_begin = VOLUME_PARS + '\n' + C.lights_pars_begin;
  C.lights_fragment_end = VOLUME_APPLY + C.lights_fragment_end;
  const fog = { uHeightFog: { value: sceneLight.heightFog }, uSunFog: { value: sceneLight.sunFog }, uSunFogColor: { value: sceneLight.sunFogColor } };
  const lib = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>;
  for (const def of Object.values(lib)) if (def.uniforms.fogColor) Object.assign(def.uniforms, fog);
  for (const name of ['standard', 'physical']) {
    Object.assign(lib[name].uniforms, {
      tLightVolume: { value: volumeTex },
      uVolMin: { value: sceneLight.volumeMin },
      uVolInv: { value: sceneLight.volumeInv },
      uVolAt: { value: sceneLight.volumeAt },
    });
  }
}
