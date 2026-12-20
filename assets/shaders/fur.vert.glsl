#version 300 es
// Fellsträhnen als schmale, zum Betrachter gedrehte Bänder.
//
// Jede Strähne wurzelt zwischen zwei Skelettrahmen (aFrames.xy, Mischgewicht aFrames.z).
// Ihre Spitze hängt einem zeitlich verzögerten Skelett (uFramesLag) nach: Bewegt sich der
// Körper, biegt sich das Haar gegen die Bewegungsrichtung und schwingt aus.

layout(location = 0) in vec2 aCorner;     // x: Lage entlang der Strähne 0…1, y: Seite -1/+1
layout(location = 1) in vec3 aFrames;
layout(location = 2) in vec3 aRootA;      // Fußpunkt im ersten Rahmen [m]
layout(location = 3) in vec3 aRootB;      // Fußpunkt im zweiten Rahmen [m]
layout(location = 4) in vec3 aDirection;  // Wuchsrichtung im Rahmen
layout(location = 5) in vec3 aNormal;     // Hautnormale im Rahmen
layout(location = 6) in vec3 aColorRoot;
layout(location = 7) in vec3 aColorTip;
layout(location = 8) in vec4 aParams;     // Länge [m], Breite [m], Nachschwingen 0…1, Zufallswert

uniform sampler2D uFrames;
uniform sampler2D uFramesLag;
uniform mat4 uProjection;
uniform vec2 uViewport;        // Zeichenfläche in Gerätepixeln
uniform float uPixelsPerMeter; // Gerätepixel je Meter
uniform float uOver;
uniform float uSitting;
uniform float uMinWidthPx;     // Mindestbreite einer Strähne, damit sie nicht flimmert
uniform vec3 uLightDirection;
uniform vec3 uLightColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;

out vec3 vColor;
out float vAlong;
out float vSide;
out float vOpacity;

mat4 frameMatrix(sampler2D frames, float index) {
  int row = int(index + 0.5);
  return mat4(
    texelFetch(frames, ivec2(0, row), 0),
    texelFetch(frames, ivec2(1, row), 0),
    texelFetch(frames, ivec2(2, row), 0),
    texelFetch(frames, ivec2(3, row), 0));
}

void strand(sampler2D frames, out vec3 root, out vec3 direction, out vec3 normal) {
  mat4 a = frameMatrix(frames, aFrames.x);
  mat4 b = frameMatrix(frames, aFrames.y);
  float w = aFrames.z;
  root = mix((a * vec4(aRootA, 1.0)).xyz, (b * vec4(aRootB, 1.0)).xyz, w);
  // Hinter dem Rücken liegt die Schwanzfahne an. Deckhaare zur Spitze
  // kämmen, ohne die Kette oder die Länge der einzelnen Haare zu kürzen.
  vec3 lay = aDirection;
  if (aParams.z > 0.45) {
    lay.yz *= 1.0 - (0.28 + 0.53 * (aParams.w - 0.5)) * uSitting;
    lay.y += uSitting * (fract(aParams.w * 27.3) - 0.5) * 0.34;
  }
  direction = normalize(mix(mat3(a) * lay, mat3(b) * lay, w));
  normal = normalize(mix(mat3(a) * aNormal, mat3(b) * aNormal, w));
}

void main() {
  float len = aParams.x;
  vec3 root, direction, normal;
  strand(uFrames, root, direction, normal);
  vec3 rootLag, directionLag, normalLag;
  strand(uFramesLag, rootLag, directionLag, normalLag);

  // Auslenkung der Spitze: Nachlauf gegenüber dem Körper (begrenzt auf einen Teil der
  // Haarlänge) und ein leichtes Durchhängen unter dem Eigengewicht.
  vec3 sway = (rootLag + directionLag * len) - (root + direction * len);
  float swayLength = length(sway);
  sway *= aParams.z * min(1.0, 0.6 * len / max(swayLength, 1e-6));
  vec3 bend = sway + vec3(0.0, -0.1 * len, 0.0);

  float t = aCorner.x;
  // Gleicher Bogen wie im Blender-Groom. Am Ansatz steht das Haar ab,
  // zur Spitze legt es sich an. Nur die Desktop-Fassung lädt diesen Export.
  float archWeight = aParams.z > 0.45 ? 0.47 - 0.21 * uSitting : 0.47;
  vec3 arch = normal * (archWeight * len * uOver);
  vec3 position = root + direction * (len * t) + bend * (t * t) + arch * t * (1.0 - t);
  vec3 tangent = normalize(direction * len + 2.0 * bend * t + arch * (1.0 - 2.0 * t));

  if (uOver > 0.5 && aParams.z > 0.45 && position.y < 0.006) {
    // Der lange Schwanzbesatz legt sich am Boden an. Unterhalb von 6 mm
    // geht die Steigung stetig von eins gegen null.
    float compress = exp(position.y / 0.006 - 1.0);
    position.y = 0.006 * compress;
    tangent.y *= compress;
    tangent = normalize(tangent);
  }
  vec4 clip = uProjection * vec4(position, 1.0);
  vec4 ahead = uProjection * vec4(position + tangent * 0.002, 1.0);
  vec2 screenDirection = (ahead.xy - clip.xy) * uViewport;
  float screenLength = length(screenDirection);
  screenDirection = screenLength > 1e-5 ? screenDirection / screenLength : vec2(1.0, 0.0);
  vec2 across = vec2(-screenDirection.y, screenDirection.x);
  float trueWidthPx = aParams.y * uPixelsPerMeter;
  float widthPx = max(trueWidthPx, uMinWidthPx) * mix(1.0, 0.3, t * t);
  // Tasthaare sind viel feiner als die Mindestbreite. Statt sie zu dicken Strichen
  // aufzublähen, werden sie im selben Maß durchscheinend.
  float fine = 1.0 - smoothstep(0.0004, 0.0008, aParams.y);
  vOpacity = mix(1.0, clamp(trueWidthPx / uMinWidthPx, 0.30, 1.0), fine);
  // Die Schichten der dichten Unterwolle sollen alle MSAA-Proben abdecken.
  // Andernfalls scheint die dunkle Schwanzachse durch dieselben Lücken.
  if (uOver > 0.5) {
    float cover = aParams.z > 0.45 ? 1.0 : 0.38 * smoothstep(0.00010, 0.00020, aParams.y);
    vOpacity = mix(vOpacity, 1.0, cover * (1.0 - smoothstep(0.35, 0.9, t)));
  }
  clip.xy += across * aCorner.y * widthPx / uViewport;
  gl_Position = clip;

  // Beleuchtung an der Haarwurzel; die Wuchsrichtung geht leicht in die Normale ein.
  vec3 shadingNormal = normalize(normal + 0.3 * direction);
  float wrap = clamp((dot(shadingNormal, uLightDirection) + 0.4) / 1.4, 0.0, 1.0);
  vec3 ambient = mix(uBounceColor, uSkyColor, 0.5 + 0.5 * shadingNormal.y);
  float depthShade = mix(1.0, 0.72, smoothstep(0.006, 0.04, root.z));
  vec3 albedo = mix(aColorRoot, aColorTip, smoothstep(0.0, 0.85, t)) * (1.0 + mix(0.24, 0.12, uOver) * (aParams.w - 0.5));
  vColor = albedo * (ambient + uLightColor * wrap * wrap) * depthShade;
  // Weicher Lichtsaum an der Silhouette und weniger Aufhellung an der Wurzel.
  float rim = pow(1.0 - abs(normal.z), 3.0) * max(normal.y, 0.0);
  if (uOver > 0.5) {
    // Gerichteter Glanz auf der Faser, abgestuft vom dunklen Ansatz bis
    // zur freien Spitze. Die Lichtkante wandert mit der Fellrichtung.
    vec3 halfVector = normalize(uLightDirection + vec3(0.0, 0.0, -1.0));
    float angle = dot(tangent, halfVector);
    float sheen = pow(max(0.0, 1.0 - angle * angle), 12.0);
    float exposed = smoothstep(0.06, 0.93, t);
    vColor *= 0.88 + 0.29 * exposed + 0.44 * rim;
    vColor += (0.008 + 0.032 * sqrt(albedo)) * uLightColor * sheen * exposed * wrap * depthShade;
    // Diffuse Himmelsreflexe und Glanz einzelner Grannen.
    float lit = smoothstep(-0.88, 0.83, shadingNormal.y);
    float guard = smoothstep(0.76, 1.0, aParams.w);
    vec3 skylight = vec3(0.68, 0.83, 1.0);
    vColor += (0.053 + 0.125 * lit) * sqrt(albedo) * skylight * (0.36 + guard);
    vColor *= 1.0 + 0.15 * (aParams.w - 0.5);
    float lightTip = smoothstep(0.42, 0.84, t) * guard;
    vColor += (0.04 + 0.39 * sqrt(albedo)) * lightTip;
    float cream = smoothstep(0.22, 0.48, albedo.b);
    vColor += cream * vec3(0.22, 0.18, 0.12) * (0.7 + 0.6 * aParams.w);
    if (aParams.z > 0.45) {
      float tipFade = smoothstep(40.0, 45.0, aFrames.x + aFrames.z);
      vOpacity *= 1.0 - 0.32 * uSitting * tipFade * (1.0 - guard);
      vOpacity *= 1.0 - uSitting * smoothstep(0.09, 0.85, t) * (0.96 - 0.37 * guard);
    }
  }
  vAlong = t;
  vSide = aCorner.y;
}
