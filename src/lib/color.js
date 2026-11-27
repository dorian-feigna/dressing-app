// Outils couleur : conversion, clarté perceptive (L*), neutres, sous-tons, nommage approché.
// Seuils alignés sur styling_skill.xml (règles R1 à R3).

export const NEUTRES = ['blanc', 'ecru', 'noir', 'gris', 'bleu marine'];

// Palette de référence pour nommer une couleur extraite d'une photo (identique au script Python).
export const PALETTE_NOMS = {
  'Blanc': [245, 245, 242], 'Écru': [234, 227, 210], 'Beige': [215, 196, 164], 'Sable': [200, 183, 154],
  'Camel': [182, 138, 90], 'Cognac': [150, 90, 50], 'Brun': [107, 74, 51], 'Chocolat': [70, 45, 30],
  'Noir': [20, 20, 20], 'Gris anthracite': [58, 58, 60], 'Gris': [138, 138, 136], 'Gris clair': [200, 200, 198],
  'Bleu marine': [27, 38, 59], 'Indigo': [31, 42, 68], 'Bleu': [60, 100, 170], 'Bleu ciel': [169, 196, 224],
  'Vert olive': [91, 91, 60], 'Vert sapin': [30, 70, 50], 'Kaki': [120, 115, 80], 'Vert sauge': [150, 165, 140],
  'Bordeaux': [109, 31, 43], 'Rouge': [180, 40, 40], 'Rose': [220, 160, 170], 'Terracotta': [190, 100, 70],
  'Moutarde': [200, 160, 50], 'Jaune': [235, 210, 90], 'Orange': [220, 120, 50], 'Violet': [100, 60, 120],
};

/** Minuscules sans accents : « Écru » → « ecru ». */
export function normalize(str = '') {
  return String(str).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function hexToRgb(hex = '#808080') {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

/** Clarté perceptive CIELAB L* (0 = noir, 100 = blanc). */
export function lightness(hex) {
  const lin = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

/** Neutre si le nom contient un neutre de référence, ou si la saturation HSL < 12 %. */
export function isNeutral(garment) {
  const nom = normalize(garment?.couleur_principale);
  if (NEUTRES.some((n) => nom.includes(n))) return true;
  if (!garment?.code_hex) return false;
  const [, s] = rgbToHsl(hexToRgb(garment.code_hex));
  return s < 0.12;
}

/** Sous-ton déduit de la teinte (même logique que le script Python). */
export function undertoneFromHex(hex) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  if (s < 0.12 || l < 0.08 || l > 0.94) return 'neutre';
  if (h < 70 || h >= 330) return 'chaud';
  if (h >= 160 && h < 290) return 'froid';
  return 'neutre';
}

export function nameFromHex(hex) {
  const rgb = hexToRgb(hex);
  let best = 'Gris', dist = Infinity;
  for (const [nom, ref] of Object.entries(PALETTE_NOMS)) {
    const d = (ref[0] - rgb[0]) ** 2 + (ref[1] - rgb[1]) ** 2 + (ref[2] - rgb[2]) ** 2;
    if (d < dist) { dist = d; best = nom; }
  }
  return best;
}

/** Couleur de texte lisible sur un fond donné. */
export function readableOn(hex) {
  return lightness(hex) > 60 ? '#1A1A1A' : '#FFFFFF';
}
