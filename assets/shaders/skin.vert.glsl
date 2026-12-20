#version 300 es
// Hautnetz des Tiers und der Nuss: Jeder Punkt hängt starr an einem Skelettrahmen.

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aFrameMaterial; // x: Rahmenindex, y: Material

uniform sampler2D uFrames; // je Zeile eine 4×4-Matrix Rahmen → Welt
uniform mat4 uProjection;
uniform float uEyeOpen;
uniform float uEyeCenter;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
flat out int vMaterial;

mat4 frameMatrix(float index) {
  int row = int(index + 0.5);
  return mat4(
    texelFetch(uFrames, ivec2(0, row), 0),
    texelFetch(uFrames, ivec2(1, row), 0),
    texelFetch(uFrames, ivec2(2, row), 0),
    texelFetch(uFrames, ivec2(3, row), 0));
}

void main() {
  mat4 frame = frameMatrix(aFrameMaterial.x);
  vec3 position = aPosition;
  if (aFrameMaterial.y == 1.0) {
    // Die Lidspalte schließt sich zur Augenmitte hin.
    position.y = mix(uEyeCenter, position.y, uEyeOpen);
  }
  vec4 world = frame * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(frame) * aNormal;
  vColor = aColor;
  vMaterial = int(aFrameMaterial.y + 0.5);
  gl_Position = uProjection * world;
}
