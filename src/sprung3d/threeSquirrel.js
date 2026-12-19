// Das Eichhörnchen der Studie in three.js: dasselbe Hautnetz und dieselben Fellsträhnen
// (render/squirrel/*), dieselben Skelettrahmen, dieselbe Beleuchtung – nur mit einer
// frei beweglichen perspektivischen Kamera statt der festen Seitenansicht.
//
// Die Shader entsprechen assets/shaders/skin.* und fur.*. Geändert ist nur, was an der
// Seitenansicht hing:
//   – Projektion: Kamera von three.js (projectionMatrix · viewMatrix)
//   – Blickrichtung für Glanzlichter: aus der Kameraposition statt fest entlang +z
//   – Eigenschatten der abgewandten Körperseite: gemessen vom Knochen weg vom Licht
//     statt in +z (der Seite, die in der Studie vom Betrachter weg zeigt)
//   – Mindestbreite der Strähnen: Pixel je Meter aus der Tiefe jedes Punkts

import * as THREE from 'three';
import { FRAME, createBodyLofts } from '../render/squirrel/bodyShape.js';
import { createCoat, createSkinColors } from '../render/squirrel/coat.js';
import { buildSquirrelGeometry } from '../render/squirrel/geometryBuilder.js';
import { writeSkeletonFrames } from '../render/squirrel/skeletonFrames.js';

/** Zeitkonstante, mit der die Haarspitzen der Körperbewegung nachlaufen [s]. */
const FUR_LAG_TIME = 0.045;
/** Mindestbreite einer Strähne auf dem Bildschirm [Gerätepixel]. */
const MIN_STRAND_WIDTH_PX = 1.25;
/** Stützstellen je Strähne. */
const STRAND_SECTIONS = 4;
/** Verschiebt sich das Skelett in einem Bild weiter als dies, wird der Nachlauf verworfen [m]. */
const TELEPORT_DISTANCE = 0.25;

const FRAME_FETCH = /* glsl */ `
mat4 frameMatrix(highp sampler2D frames, float index) {
  int row = int(index + 0.5);
  return mat4(
    texelFetch(frames, ivec2(0, row), 0),
    texelFetch(frames, ivec2(1, row), 0),
    texelFetch(frames, ivec2(2, row), 0),
    texelFetch(frames, ivec2(3, row), 0));
}
`;

const LIGHT_UNIFORMS = /* glsl */ `
uniform vec3 uLightDirection;
uniform vec3 uLightColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform vec3 uRimColor;
`;

const SKIN_VERTEX = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec3 aPosition;
in vec3 aNormal;
in vec3 aColor;
in vec2 aFrameMaterial; // x: Rahmenindex, y: Material

uniform sampler2D uFrames;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vFarSide;
flat out int vMaterial;
${LIGHT_UNIFORMS}
${FRAME_FETCH}

void main() {
  mat4 frame = frameMatrix(uFrames, aFrameMaterial.x);
  vec4 world = frame * vec4(aPosition, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(frame) * aNormal;
  vColor = aColor;
  vMaterial = int(aFrameMaterial.y + 0.5);
  // Abstand vom Knochen in Richtung vom Licht weg: die abgewandte Körperseite.
  vFarSide = dot(world.xyz - frame[3].xyz, -uLightDirection);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SKIN_FRAGMENT = /* glsl */ `
precision highp float;

const int MATERIAL_EYE = 1;
const int MATERIAL_HORN = 2;
const int MATERIAL_TOOTH = 3;
const int MATERIAL_NUT = 4;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vFarSide;
flat in int vMaterial;

uniform vec3 cameraPosition;
${LIGHT_UNIFORMS}

out vec4 outColor;

void main() {
  vec3 normal = normalize(vNormal);
  vec3 toViewer = normalize(cameraPosition - vWorld);
  float wrap = clamp((dot(normal, uLightDirection) + 0.4) / 1.4, 0.0, 1.0);
  vec3 ambient = mix(uBounceColor, uSkyColor, 0.5 + 0.5 * normal.y);
  float depthShade = mix(1.0, 0.72, smoothstep(0.006, 0.04, vFarSide));
  vec3 color = vColor * (ambient + uLightColor * wrap * wrap) * depthShade;
  // Gegenlicht der Sonne saumt die Silhouette.
  float rim = pow(1.0 - max(dot(normal, toViewer), 0.0), 3.0) * max(dot(-toViewer, uLightDirection), 0.0);
  color += vColor * uRimColor * rim;

  vec3 halfway = normalize(uLightDirection + toViewer);
  float facing = max(dot(normal, halfway), 0.0);
  if (vMaterial == MATERIAL_EYE) {
    vec3 mirrored = reflect(-toViewer, normal);
    float sheen = smoothstep(-0.15, 0.85, mirrored.y);
    color += uSkyColor * 0.016 * sheen;
    vec3 away = normalize(vec3(-uLightDirection.xy, uLightDirection.z));
    color += vec3(0.07, 0.028, 0.009) * pow(max(dot(normal, away), 0.0), 2.5);
    color += vec3(1.0) * 0.95 * pow(facing, 90.0);
  } else if (vMaterial == MATERIAL_HORN || vMaterial == MATERIAL_TOOTH) {
    color += vec3(0.22) * pow(facing, 30.0);
  } else if (vMaterial == MATERIAL_NUT) {
    color += vec3(0.18) * pow(facing, 24.0);
  }
  outColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
}
`;

const FUR_VERTEX = /* glsl */ `
precision highp float;
precision highp sampler2D;

in vec2 aCorner;     // x: Lage entlang der Strähne 0…1, y: Seite -1/+1
in vec3 aFrames;     // zwei Rahmen und Mischgewicht
in vec3 aRootA;
in vec3 aRootB;
in vec3 aDirection;
in vec3 aNormal;
in vec3 aColorRoot;
in vec3 aColorTip;
in vec4 aParams;     // Länge [m], Breite [m], Nachschwingen 0…1, Zufallswert

uniform sampler2D uFrames;
uniform sampler2D uFramesLag;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
uniform vec2 uViewport;
uniform float uMinWidthPx;
${LIGHT_UNIFORMS}

out vec3 vColor;
out float vAlong;
out float vSide;
out float vOpacity;
${FRAME_FETCH}

void strand(sampler2D frames, out vec3 root, out vec3 direction, out vec3 normal, out vec3 axisPoint) {
  mat4 a = frameMatrix(frames, aFrames.x);
  mat4 b = frameMatrix(frames, aFrames.y);
  float w = aFrames.z;
  root = mix((a * vec4(aRootA, 1.0)).xyz, (b * vec4(aRootB, 1.0)).xyz, w);
  direction = normalize(mix(mat3(a) * aDirection, mat3(b) * aDirection, w));
  normal = normalize(mix(mat3(a) * aNormal, mat3(b) * aNormal, w));
  axisPoint = mix(a[3].xyz, b[3].xyz, w);
}

void main() {
  float len = aParams.x;
  vec3 root, direction, normal, axisPoint;
  strand(uFrames, root, direction, normal, axisPoint);
  vec3 rootLag, directionLag, normalLag, axisLag;
  strand(uFramesLag, rootLag, directionLag, normalLag, axisLag);

  vec3 sway = (rootLag + directionLag * len) - (root + direction * len);
  float swayLength = length(sway);
  sway *= aParams.z * min(1.0, 0.6 * len / max(swayLength, 1e-6));
  vec3 bend = sway + vec3(0.0, -0.1 * len, 0.0);

  float t = aCorner.x;
  vec3 position = root + direction * (len * t) + bend * (t * t);
  vec3 tangent = normalize(direction * len + 2.0 * bend * t);

  mat4 viewProjection = projectionMatrix * viewMatrix;
  vec4 clip = viewProjection * vec4(position, 1.0);
  vec4 ahead = viewProjection * vec4(position + tangent * 0.002, 1.0);
  vec2 screenDirection = (ahead.xy / ahead.w - clip.xy / clip.w) * uViewport;
  float screenLength = length(screenDirection);
  screenDirection = screenLength > 1e-5 ? screenDirection / screenLength : vec2(1.0, 0.0);
  vec2 across = vec2(-screenDirection.y, screenDirection.x);
  // Gerätepixel je Meter in der Tiefe dieses Punkts.
  float pixelsPerMeter = 0.5 * uViewport.y * projectionMatrix[1][1] / clip.w;
  float trueWidthPx = aParams.y * pixelsPerMeter;
  float widthPx = max(trueWidthPx, uMinWidthPx) * mix(1.0, 0.3, t * t);
  float fine = 1.0 - smoothstep(0.0004, 0.0008, aParams.y);
  vOpacity = mix(1.0, clamp(trueWidthPx / uMinWidthPx, 0.3, 1.0), fine);
  clip.xy += across * aCorner.y * widthPx / uViewport * clip.w;
  gl_Position = clip;

  vec3 shadingNormal = normalize(normal + 0.3 * direction);
  float wrap = clamp((dot(shadingNormal, uLightDirection) + 0.4) / 1.4, 0.0, 1.0);
  vec3 ambient = mix(uBounceColor, uSkyColor, 0.5 + 0.5 * shadingNormal.y);
  float farSide = dot(root - axisPoint, -uLightDirection);
  float depthShade = mix(1.0, 0.72, smoothstep(0.006, 0.04, farSide));
  vec3 albedo = mix(aColorRoot, aColorTip, smoothstep(0.0, 0.85, t)) * (0.88 + 0.24 * aParams.w);
  vec3 toViewer = normalize(cameraPosition - position);
  // Durchscheinende Haarspitzen im Gegenlicht.
  float rim = pow(1.0 - abs(dot(shadingNormal, toViewer)), 2.0) * max(dot(-toViewer, uLightDirection), 0.0) * t;
  vColor = albedo * (ambient + uLightColor * wrap * wrap) * depthShade + albedo * uRimColor * rim * 1.6;
  vAlong = t;
  vSide = aCorner.y;
}
`;

const FUR_FRAGMENT = /* glsl */ `
precision highp float;

in vec3 vColor;
in float vAlong;
in float vSide;
in float vOpacity;

out vec4 outColor;

void main() {
  vec3 color = pow(vColor, vec3(1.0 / 2.2));
  float alpha = (1.0 - smoothstep(0.72, 1.0, vAlong)) * (1.0 - 0.45 * vSide * vSide);
  outColor = vec4(color, alpha * vOpacity);
}
`;

function matrixTexture(rows) {
  const texture = new THREE.DataTexture(new Float32Array(rows * 16), 4, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Eine Nuss der Länge null: Die Studie zeichnet sie immer mit, die Szene braucht sie nicht. */
const HIDDEN_NUT = Object.freeze({ position: [0, 0, 0], axis: [1, 0, 0], up: [0, 1, 0], scale: 0 });

export class ThreeSquirrel {
  /**
   * @param {object} assets  palette und fur aus loadAssets()
   * @param {object} light   direction, color, sky, bounce, rim (lineare Werte)
   */
  constructor(assets, light) {
    const geometry = buildSquirrelGeometry(
      createBodyLofts(),
      assets.fur,
      createCoat(assets.palette.coat),
      createSkinColors(assets.palette),
    );

    this.frames = new Float32Array(FRAME.count * 16);
    this.laggedFrames = new Float32Array(FRAME.count * 16);
    this.frameTexture = matrixTexture(FRAME.count);
    this.lagTexture = matrixTexture(FRAME.count);
    this.lagValid = false;

    const lightUniforms = {
      uLightDirection: { value: new THREE.Vector3(...light.direction) },
      uLightColor: { value: new THREE.Vector3(...light.color) },
      uSkyColor: { value: new THREE.Vector3(...light.sky) },
      uBounceColor: { value: new THREE.Vector3(...light.bounce) },
      uRimColor: { value: new THREE.Vector3(...light.rim) },
    };
    this.lightUniforms = lightUniforms;

    // --- Haut ---------------------------------------------------------------------
    const skinGeometry = new THREE.BufferGeometry();
    const m = geometry.mesh;
    skinGeometry.setAttribute('aPosition', new THREE.BufferAttribute(m.positions, 3));
    skinGeometry.setAttribute('aNormal', new THREE.BufferAttribute(m.normals, 3));
    skinGeometry.setAttribute('aColor', new THREE.BufferAttribute(m.colors, 3));
    skinGeometry.setAttribute('aFrameMaterial', new THREE.BufferAttribute(m.frames, 2));
    skinGeometry.setIndex(new THREE.BufferAttribute(m.indices, 1));
    const skinMaterial = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SKIN_VERTEX,
      fragmentShader: SKIN_FRAGMENT,
      uniforms: { uFrames: { value: this.frameTexture }, ...lightUniforms },
    });
    this.skin = new THREE.Mesh(skinGeometry, skinMaterial);
    this.skin.frustumCulled = false;

    // --- Fell -----------------------------------------------------------------------
    const s = geometry.strands;
    const furGeometry = new THREE.InstancedBufferGeometry();
    const corners = [];
    for (let i = 0; i < STRAND_SECTIONS; i++) {
      const along = i / (STRAND_SECTIONS - 1);
      corners.push(along, -1, along, 1);
    }
    const index = [];
    for (let i = 0; i < STRAND_SECTIONS - 1; i++) {
      const a = 2 * i;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    furGeometry.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array(corners), 2));
    furGeometry.setIndex(index);
    const perInstance = (name, data, size) =>
      furGeometry.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
    perInstance('aFrames', s.frames, 3);
    perInstance('aRootA', s.rootA, 3);
    perInstance('aRootB', s.rootB, 3);
    perInstance('aDirection', s.direction, 3);
    perInstance('aNormal', s.normal, 3);
    perInstance('aColorRoot', s.colorRoot, 3);
    perInstance('aColorTip', s.colorTip, 3);
    perInstance('aParams', s.params, 4);
    furGeometry.instanceCount = s.count;
    this.viewport = new THREE.Vector2(1, 1);
    const furMaterial = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FUR_VERTEX,
      fragmentShader: FUR_FRAGMENT,
      uniforms: {
        uFrames: { value: this.frameTexture },
        uFramesLag: { value: this.lagTexture },
        uViewport: { value: this.viewport },
        uMinWidthPx: { value: MIN_STRAND_WIDTH_PX },
        ...lightUniforms,
      },
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    });
    this.fur = new THREE.Mesh(furGeometry, furMaterial);
    this.fur.frustumCulled = false;
    this.fur.renderOrder = 1;

    this.group = new THREE.Group();
    this.group.add(this.skin, this.fur);
    this.strandCount = s.count;
  }

  /** Nachlauf des Fells verwerfen (nach einem Neustart der Szene). */
  reset() {
    this.lagValid = false;
  }

  /** Zeichenfläche in Gerätepixeln (für die Mindestbreite der Strähnen). */
  setViewport(width, height) {
    this.viewport.set(width, height);
  }

  /**
   * Skelettrahmen aus Pose und Schwanzkette übernehmen.
   * @param {object} state  pose, tailFrames
   * @param {number} dt     simulierte Zeit seit dem letzten Bild [s]
   */
  update(state, dt) {
    writeSkeletonFrames(state.pose, state.tailFrames, HIDDEN_NUT, this.frames);
    const frames = this.frames;
    const lagged = this.laggedFrames;
    const pelvis = FRAME.spine(0) * 16 + 12;
    const jump = Math.hypot(frames[pelvis] - lagged[pelvis], frames[pelvis + 1] - lagged[pelvis + 1]);
    if (!this.lagValid || jump > TELEPORT_DISTANCE) {
      lagged.set(frames);
      this.lagValid = true;
    } else if (dt > 0) {
      const follow = 1 - Math.exp(-dt / FUR_LAG_TIME);
      for (let i = 0; i < frames.length; i++) lagged[i] += (frames[i] - lagged[i]) * follow;
    }
    this.frameTexture.image.data.set(frames);
    this.frameTexture.needsUpdate = true;
    this.lagTexture.image.data.set(lagged);
    this.lagTexture.needsUpdate = true;
  }
}
