#version 300 es
// Fellsträhne: läuft zur Spitze hin aus (über die Multisample-Abdeckung).

precision highp float;

in vec3 vColor;
in float vAlong;
in float vSide;
in float vOpacity;

uniform float uGhost;
uniform float uOver; // 1 = auf durchsichtigem Grund zeichnen

out vec4 outColor;

void main() {
  vec3 color = pow(vColor, vec3(1.0 / 2.2));
  color = mix(color, vec3(0.84), uGhost * 0.76);
  float alpha = (1.0 - smoothstep(mix(0.72, 0.55, uOver), 1.0, vAlong)) * (1.0 - 0.45 * vSide * vSide);
  alpha *= vOpacity * mix(1.0, 0.45, uGhost);
  if (uOver > 0.5) {
    // Der Deckungsgrad wirkt zweimal: über die Zahl der getroffenen Abtastpunkte und über
    // die Mischung in jedem davon. Mit der Wurzel in beiden Stufen ergibt sich im Mittel
    // genau "Farbe mal Deckung über dem Hintergrund", auch im Deckungsgrad des Bildes.
    float share = sqrt(alpha);
    outColor = vec4(color * share, share);
  } else {
    outColor = vec4(color, alpha);
  }
}
