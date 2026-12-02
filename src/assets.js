// Lädt Farbpalette, Felltabelle und Shader.

const SHADER_NAMES = ['room.vert', 'room.frag', 'skin.vert', 'skin.frag', 'fur.vert', 'fur.frag'];

async function loadText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} konnte nicht geladen werden (${response.status}).`);
  return response.text();
}

/** @param {string} base  Pfad zum Ordner `assets/`, mit abschließendem Schrägstrich */
export async function loadAssets(base = 'assets/') {
  const [palette, fur, ...sources] = await Promise.all([
    loadText(`${base}palette.json`).then(JSON.parse),
    loadText(`${base}fur.json`).then(JSON.parse),
    ...SHADER_NAMES.map((name) => loadText(`${base}shaders/${name}.glsl`)),
  ]);
  const shaders = Object.fromEntries(SHADER_NAMES.map((name, i) => [name, sources[i]]));
  return { palette, fur, shaders };
}
