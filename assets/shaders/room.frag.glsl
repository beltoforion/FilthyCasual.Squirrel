#version 300 es
// Matter, neutralgrauer Raum mit weichem Seitenlicht.
// Schatten: Die festen Quader werden entlang des Lichtstrahls über ihr Abstandsfeld
// abgetastet (weiche Halbschatten), das Tier wirft Schatten als Folge von Kugeln.

precision highp float;

const int MATERIAL_FLOOR = 0;
const int MATERIAL_WALL = 1;
const int MATERIAL_POST = 2;
const int MATERIAL_PODEST = 3;
const int BOX_COUNT = 3;
const int MAX_SPHERES = 48;

in vec3 vWorld;
in vec3 vNormal;
flat in int vMaterial;

uniform vec3 uAlbedo[4];        // lineare Reflexionsgrade je Material
uniform vec3 uLightDirection;   // Richtung zur Lichtquelle (normiert)
uniform vec3 uLightColor;
uniform vec3 uSkyColor;         // Streulicht von oben
uniform vec3 uBounceColor;      // Streulicht vom Boden
uniform float uPenumbra;        // Schärfe der Halbschatten (größer = härter)
uniform vec3 uBoxMin[BOX_COUNT];
uniform vec3 uBoxMax[BOX_COUNT];
uniform vec4 uSpheres[MAX_SPHERES]; // xyz Mittelpunkt [m], w Radius [m]
uniform int uSphereCount;
uniform float uWallZ;
uniform vec2 uResolution;

out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float boxesDistance(vec3 p) {
  float nearest = 1e6;
  for (int i = 0; i < BOX_COUNT; i++) {
    vec3 centre = 0.5 * (uBoxMin[i] + uBoxMax[i]);
    vec3 halfSize = 0.5 * (uBoxMax[i] - uBoxMin[i]);
    vec3 q = abs(p - centre) - halfSize;
    nearest = min(nearest, length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0));
  }
  return nearest;
}

float boxShadow(vec3 origin, vec3 direction) {
  float light = 1.0;
  float t = 0.012;
  for (int i = 0; i < 30; i++) {
    float d = boxesDistance(origin + direction * t);
    light = min(light, uPenumbra * d / t);
    t += clamp(d, 0.008, 0.14);
    if (light < 0.004 || t > 3.2) break;
  }
  return clamp(light, 0.0, 1.0);
}

// Weicher Kugelschatten nach I. Quilez: Halbschatten wächst mit dem Abstand zum Schattenwerfer.
float sphereShadow(vec3 origin, vec3 direction, vec4 sphere) {
  vec3 oc = origin - sphere.xyz;
  float b = dot(oc, direction);
  float c = dot(oc, oc) - sphere.w * sphere.w;
  float h = b * b - c;
  float d = sqrt(max(0.0, sphere.w * sphere.w - h)) - sphere.w;
  float t = -b - sqrt(max(h, 0.0));
  return t < 0.0 ? 1.0 : smoothstep(0.0, 1.0, 2.0 * uPenumbra * d / t + 0.5);
}

// Abschattung des Streulichts durch eine Kugel (Kontaktschatten unter dem Tier).
float sphereOcclusion(vec3 position, vec3 normal, vec4 sphere) {
  vec3 r = sphere.xyz - position;
  float l = length(r);
  return max(dot(normal, r), 0.0) * sphere.w * sphere.w / (l * l * l);
}

void main() {
  vec3 normal = normalize(vNormal);
  vec3 position = vWorld;
  vec3 albedo = uAlbedo[vMaterial];

  // Griffige Oberfläche des Pfostens: dicht gewickelte Rillen an den Seitenflächen.
  if (vMaterial == MATERIAL_POST && abs(normal.y) < 0.5) {
    float winding = position.y / 0.0125;
    float groove = cos(6.2832 * winding);
    normal = normalize(normal + vec3(0.0, 0.11 * sin(6.2832 * winding), 0.0));
    albedo *= 0.98 + 0.02 * groove;
    albedo *= 0.975 + 0.05 * hash(floor(vec2(position.x * 900.0 + position.z * 700.0, winding)));
  }

  // Direktes Licht mit weichen Schatten.
  float lambert = max(dot(normal, uLightDirection), 0.0);
  vec3 shadowOrigin = position + normal * 0.003;
  float shadow = lambert > 0.0 ? boxShadow(shadowOrigin, uLightDirection) : 0.0;
  float occlusion = 0.0;
  for (int i = 0; i < MAX_SPHERES; i++) {
    if (i >= uSphereCount) break;
    shadow *= mix(0.5, 1.0, sphereShadow(shadowOrigin, uLightDirection, uSpheres[i]));
    occlusion += sphereOcclusion(position, normal, uSpheres[i]);
  }

  // Streulicht, abgedunkelt in Kehlen und unter dem Tier.
  float contact = clamp(boxesDistance(position + normal * 0.07) / 0.07, 0.0, 1.0);
  float ambientOcclusion = mix(0.7, 1.0, contact) * (1.0 - clamp(occlusion * 0.75, 0.0, 0.6));
  if (vMaterial == MATERIAL_FLOOR) ambientOcclusion *= mix(0.84, 1.0, smoothstep(0.0, 0.3, uWallZ - position.z));
  if (vMaterial == MATERIAL_WALL) ambientOcclusion *= mix(0.84, 1.0, smoothstep(0.0, 0.3, position.y));
  vec3 ambient = mix(uBounceColor, uSkyColor, 0.5 + 0.5 * normal.y) * ambientOcclusion;

  // Das Seitenlicht fällt von links ein und verliert nach rechts an Kraft.
  float falloff = mix(1.08, 0.8, smoothstep(-0.4, 3.4, position.x));
  vec3 color = albedo * (ambient + uLightColor * lambert * shadow * falloff);

  // Feines Raster an der Wand als Maßstab: Linien alle 10 cm, betont alle 50 cm.
  if (vMaterial == MATERIAL_WALL) {
    vec2 cell = position.xy / 0.1;
    vec2 line = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
    float fine = 1.0 - min(min(line.x, line.y), 1.0);
    vec2 coarseCell = position.xy / 0.5;
    vec2 coarseLine = abs(fract(coarseCell - 0.5) - 0.5) / fwidth(coarseCell);
    float coarse = 1.0 - min(min(coarseLine.x, coarseLine.y), 1.0);
    color *= 1.0 - 0.022 * fine - 0.03 * coarse;
  }

  // Leichte Randabdunklung und Körnung wie auf mattem Papier.
  vec2 uv = gl_FragCoord.xy / uResolution;
  float vignette = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.0, 0.82)));
  color *= mix(0.86, 1.0, vignette);
  color = pow(color, vec3(1.0 / 2.2));
  color += (hash(gl_FragCoord.xy) - 0.5) * 0.012;
  outColor = vec4(color, 1.0);
}
