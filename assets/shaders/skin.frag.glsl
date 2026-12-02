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
  vec3 toViewer = vec3(0.0, 0.0, -1.0);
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
    float sheen = smoothstep(-0.15, 0.85, mirrored.y);
    color += uSkyColor * 0.016 * sheen;
    // Licht, das durch die Hornhaut fällt, hellt die Iris auf der lichtabgewandten Seite
    // braun auf.
    vec3 away = normalize(vec3(-uLightDirection.xy, uLightDirection.z));
    color += vec3(0.07, 0.028, 0.009) * pow(max(dot(normal, away), 0.0), 2.5);
    color += vec3(1.0) * 0.95 * pow(facing, 90.0);
  } else if (vMaterial == MATERIAL_HORN || vMaterial == MATERIAL_TOOTH) {
    color += vec3(0.22) * pow(facing, 30.0);
  } else if (vMaterial == MATERIAL_NUT) {
    color += vec3(0.18) * pow(facing, 24.0);
  }

  color = pow(color, vec3(1.0 / 2.2));
  color = mix(color, vec3(0.84), uGhost * 0.76);
  outColor = vec4(color, 1.0);
}
