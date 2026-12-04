const BOT_PALETTES = [
  ["#E85D3F", "#F4B942", "#2F8F6B"],
  ["#D94E4E", "#FF9F43", "#6C5CE7"],
  ["#2F8F6B", "#F4B942", "#E17055"],
  ["#E84393", "#FDCB6E", "#00B894"],
  ["#0984E3", "#F4B942", "#E85D3F"],
  ["#6C5CE7", "#00CEC9", "#FAB1A0"]
];

const DISH_PREFIXES = [
  "Sup",
  "Tumis",
  "Sate",
  "Gulai",
  "Seblak",
  "Nasi Goreng",
  "Salad",
  "Es Campur",
  "Bakar",
  "Kari"
];

const DISH_SUFFIXES = [
  "Kacau",
  "Meledak",
  "Sultan",
  "Tanggal Tua",
  "Ajaib",
  "Bintang Lima",
  "Anti Ngantuk",
  "Rahasia",
  "Ekstrem",
  "Nusantara"
];

function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRng(seedValue) {
  let state = seedValue >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function createBotDrawingDataUrl(prompt, seed = 1) {
  const hash = hashString(`${prompt}:${seed}`);
  const rand = createRng(hash);
  const [primary, secondary, accent] = BOT_PALETTES[hash % BOT_PALETTES.length];
  const shapeKind = hash % 4;
  const tilt = Math.round((rand() - 0.5) * 24);
  const label = escapeXml(String(prompt || "Bahan").slice(0, 14));

  let bodySvg = "";
  if (shapeKind === 0) {
    bodySvg = `
      <ellipse cx="100" cy="102" rx="64" ry="52" fill="${primary}" stroke="#2A1E17" stroke-width="6"/>
      <ellipse cx="94" cy="96" rx="34" ry="26" fill="${secondary}" stroke="#2A1E17" stroke-width="4"/>
      <circle cx="82" cy="88" r="7" fill="#2A1E17"/>
      <circle cx="114" cy="88" r="7" fill="#2A1E17"/>
      <path d="M 84 112 Q 98 124 112 112" fill="none" stroke="#2A1E17" stroke-width="5" stroke-linecap="round"/>
    `;
  } else if (shapeKind === 1) {
    bodySvg = `
      <rect x="40" y="48" width="120" height="104" rx="28" fill="${primary}" stroke="#2A1E17" stroke-width="6"/>
      <path d="M 48 82 Q 100 62 152 82" fill="none" stroke="${secondary}" stroke-width="12" stroke-linecap="round"/>
      <circle cx="78" cy="106" r="7" fill="#2A1E17"/>
      <circle cx="122" cy="106" r="7" fill="#2A1E17"/>
      <path d="M 88 124 Q 100 134 112 124" fill="none" stroke="#2A1E17" stroke-width="5" stroke-linecap="round"/>
    `;
  } else if (shapeKind === 2) {
    bodySvg = `
      <polygon points="100,32 166,148 34,148" fill="${primary}" stroke="#2A1E17" stroke-width="6" stroke-linejoin="round"/>
      <circle cx="100" cy="96" r="22" fill="${secondary}" stroke="#2A1E17" stroke-width="4"/>
      <circle cx="92" cy="94" r="5" fill="#2A1E17"/>
      <circle cx="108" cy="94" r="5" fill="#2A1E17"/>
      <path d="M 92 108 Q 100 115 108 108" fill="none" stroke="#2A1E17" stroke-width="4" stroke-linecap="round"/>
    `;
  } else {
    bodySvg = `
      <path d="M 42 116 C 36 62, 82 34, 118 46 C 160 58, 174 108, 144 142 C 118 168, 48 162, 42 116 Z" fill="${primary}" stroke="#2A1E17" stroke-width="6"/>
      <circle cx="76" cy="86" r="14" fill="${secondary}" stroke="#2A1E17" stroke-width="4"/>
      <circle cx="122" cy="94" r="10" fill="${accent}" stroke="#2A1E17" stroke-width="4"/>
      <path d="M 78 122 Q 102 138 126 118" fill="none" stroke="#2A1E17" stroke-width="5" stroke-linecap="round"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
    <g transform="rotate(${tilt} 100 100)">
      ${bodySvg}
      <circle cx="156" cy="52" r="10" fill="${accent}" stroke="#2A1E17" stroke-width="4"/>
      <circle cx="44" cy="56" r="7" fill="${secondary}" stroke="#2A1E17" stroke-width="3"/>
    </g>
    <rect x="26" y="164" width="148" height="26" rx="13" fill="#FFF8EE" stroke="#2A1E17" stroke-width="3"/>
    <text x="100" y="182" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="700" fill="#2A1E17">${label}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createBotDish(botPlayer, ingredients, orderPrompt) {
  const seed = hashString(`${botPlayer.id}:${orderPrompt}:${ingredients.length}`);
  const rand = createRng(seed);
  const pool = [...ingredients];
  const itemCount = Math.min(pool.length, 2 + Math.floor(rand() * 3));
  const items = [];

  for (let i = 0; i < itemCount; i += 1) {
    const idx = Math.floor(rand() * pool.length);
    const chosen = pool.splice(idx, 1)[0];
    items.push({
      ingredientId: chosen.id,
      x: Number((0.25 + rand() * 0.5).toFixed(3)),
      y: Number((0.25 + rand() * 0.5).toFixed(3)),
      scale: Number((0.7 + rand() * 0.5).toFixed(2)),
      rotation: Math.round(-35 + rand() * 70),
      zIndex: i + 1
    });
  }

  const prefix = DISH_PREFIXES[Math.floor(rand() * DISH_PREFIXES.length)];
  const suffix = DISH_SUFFIXES[Math.floor(rand() * DISH_SUFFIXES.length)];
  const mainIngredient = ingredients.find((ing) => ing.id === items[0]?.ingredientId)?.prompt || "Misterius";
  const shortIngredient = mainIngredient.split(" ").slice(0, 2).join(" ");
  const name = `${prefix} ${shortIngredient} ${suffix}`.slice(0, 60);

  return { name, items };
}

const BOT_STAR_WEIGHTS = [1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5];

export function pickBotRatings(botPlayerId, dishes) {
  const ratings = new Map();
  for (const dish of dishes) {
    if (dish.chefId === botPlayerId) continue;
    const stars = BOT_STAR_WEIGHTS[Math.floor(Math.random() * BOT_STAR_WEIGHTS.length)];
    ratings.set(dish.chefId, stars);
  }
  return ratings;
}

export function pickBotVote(botPlayerId, dishes) {
  const candidates = dishes.filter((dish) => dish.chefId !== botPlayerId);
  if (candidates.length === 0) return null;
  const index = Math.floor(Math.random() * candidates.length);
  return candidates[index].chefId;
}
