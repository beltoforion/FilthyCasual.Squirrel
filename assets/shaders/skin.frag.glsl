#version 300 es
// Matte Haut unter dem Fell; Auge, Nase, Krallen, Zähne und Nussschale mit Glanzlicht.

precision highp float;

const int MATERIAL_EYE = 1;
const int MATERIAL_HORN = 2;
const int MATERIAL_TOOTH = 3;
const int MATERIAL_NUT = 4;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
flat in int vMaterial;

uniform vec3 uLightDirection;
uniform vec3 uLightColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform float uGhost; // 0 = Fellansicht, 1 = aufgehellt für die Skelettansicht

out vec4 outColor;

void main() {
  vec3 normal = normalize(vNormal);
  // Leichte Aufsicht wie in der Schrägprojektion der Kamera.
  vec3 toViewer = normalize(vec3(0.0, 0.16, -1.0));
  // Weiches Seitenlicht: Das Licht greift etwas um die Form herum.
  float wrap = clamp((dot(normal, uLightDirection) + 0.4) / 1.4, 0.0, 1.0);
  vec3 ambient = mix(uBounceColor, uSkyColor, 0.5 + 0.5 * normal.y);
  // Die dem Betrachter abgewandte Körperseite liegt im Eigenschatten.
  float depthShade = mix(1.0, 0.72, smoothstep(0.006, 0.04, vWorld.z));
  vec3 color = vColor * (ambient + uLightColor * wrap * wrap) * depthShade;

  vec3 halfway = normalize(uLightDirection + toViewer);
  float facing = max(dot(normal, halfway), 0.0);
  if (vMaterial == MATERIAL_EYE) {
    // Feuchtes, fast schwarzes Auge: In der oberen Hälfte spiegelt sich matt der helle Raum,
    // das Seitenlicht setzt einen kleinen, harten Glanzpunkt.
    vec3 mirrored = reflect(-toViewer, normal);
    float sheen = smoothstep(0.04, 0.49, mirrored.y);
    // Breiter Himmelsreflex über dem Horizont. Beim Wenden wandert
    // der schmale Reflex über die Hornhaut und verschwindet am Lid.
    float sky = smoothstep(0.07, 0.32, mirrored.y) * (1.0 - smoothstep(0.49, 0.83, mirrored.y));
    float dome = pow(max(0.0, -mirrored.z), 2.0);
    color += vec3(0.195, 0.238, 0.315) * sky * dome;
    // Gedämpfter Bodenreflex unter der dunklen Horizontlinie.
    float ground = smoothstep(0.06, 0.4, -mirrored.y);
    color += vec3(0.057, 0.069, 0.1) * ground * dome;
    color += uSkyColor * vec3(0.038, 0.045, 0.068) * sheen;
    color += uLightColor * (0.028 * pow(facing, 30.0) + 0.84 * pow(facing, 82.0));
  } else if (vMaterial == MATERIAL_HORN) {
    color += uLightColor * (0.036 * pow(facing, 14.0) + 0.068 * pow(facing, 48.0));
  } else if (vMaterial == MATERIAL_TOOTH) {
    color += vec3(0.15) * pow(facing, 30.0);
  } else if (vMaterial == MATERIAL_NUT) {
    color += vec3(0.18) * pow(facing, 24.0);
  }

  if (vMaterial == 0) {
    color += 0.030 * sqrt(vColor) * vec3(0.78, 0.87, 1.0);
    color += smoothstep(0.22, 0.48, vColor.b) * vec3(0.17, 0.145, 0.098);
  }
  color = pow(color, vec3(1.0 / 2.2));
  color = mix(color, vec3(0.84), uGhost * 0.76);
  outColor = vec4(color, 1.0);
}
