import { INGREDIENT_PROMPTS, ORDER_PROMPTS, pickRandomUnique } from "./prompts.js";
import { createBotDrawingDataUrl, createBotDish, pickBotRatings } from "./bot.js";

export const RoomPhase = Object.freeze({
  LOBBY: "LOBBY",
  DRAWING: "DRAWING",
  ORDER_REVEAL: "ORDER_REVEAL",
  PLATING: "PLATING",
  VOTING: "VOTING",
  RESULTS: "RESULTS",
  GAME_OVER: "GAME_OVER"
});

export const DRAWINGS_PER_PLAYER = 2;

export const PHASE_DURATIONS_MS = Object.freeze({
  [RoomPhase.DRAWING]: 180000,
  [RoomPhase.ORDER_REVEAL]: 5000,
  [RoomPhase.PLATING]: 100000,
  [RoomPhase.VOTING]: 60000,
  [RoomPhase.RESULTS]: 0
});

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PLAYERS = 20;
const MAX_DRAWING_CHARS = 500_000;
const BOT_NAMES = [
  "Chef Robo",
  "Koki Kilat",
  "Bang Wajan",
  "Mbak Spatula",
  "Chef Sambal",
  "Koki Panci",
  "Juragan Micin"
];

function clamp(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

function sanitizeName(name, fallback = "Koki") {
  const cleaned = String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 24);
  return cleaned || fallback;
}

function sanitizeDishName(name) {
  const cleaned = String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  return cleaned || "Hidangan Misterius";
}

function sanitizeIngredientName(name) {
  const cleaned = String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
  return cleaned || "Bahan Rahasia";
}

function normalizeCode(code) {
  return String(code ?? "").trim().toUpperCase();
}

export class GameManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.playerToRoom = new Map();
    this.durations = { ...PHASE_DURATIONS_MS, ...(options.durations || {}) };
    this.onStateChange = typeof options.onStateChange === "function" ? options.onStateChange : null;
    this.botCounter = 0;
  }

  _generateCode() {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      let code = "";
      for (let i = 0; i < 4; i += 1) {
        const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("Gagal membuat kode ruangan unik.");
  }

  _clearTimer(room) {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
    room.phaseEndsAt = null;
  }

  _schedulePhaseTimer(room, phase) {
    this._clearTimer(room);
    const duration = Number(this.durations[phase] ?? 0);
    if (duration > 0) {
      room.phaseEndsAt = Date.now() + duration;
      room.timer = setTimeout(() => {
        this.advancePhase(room.code, phase);
      }, duration);
    }
  }

  _notify(room) {
    if (this.onStateChange) {
      this.onStateChange(room.code);
    }
  }

  _getRoomOrThrow(code) {
    const normalized = normalizeCode(code);
    const room = this.rooms.get(normalized);
    if (!room) {
      throw new Error("Ruangan tidak ditemukan.");
    }
    return room;
  }

  _requireHost(room, requesterId) {
    if (room.hostId !== requesterId) {
      throw new Error("Hanya host yang dapat melakukan aksi ini.");
    }
  }

  createRoom(hostId, hostName) {
    if (!hostId) throw new Error("ID pemain tidak valid.");
    if (this.playerToRoom.has(hostId)) {
      this.handleDisconnect(hostId);
    }

    const code = this._generateCode();
    const hostPlayer = {
      id: hostId,
      name: sanitizeName(hostName, "Chef Host"),
      isBot: false,
      score: 0,
      submitted: false
    };

    const room = {
      code,
      hostId,
      phase: RoomPhase.LOBBY,
      round: 0,
      maxRounds: 3,
      phaseEndsAt: null,
      timer: null,
      players: [hostPlayer],
      usedOrders: new Set(),
      ingredients: [],
      currentOrder: "",
      dishesByChef: new Map(),
      ratingsByVoter: new Map(),
      roundSummary: null
    };

    this.rooms.set(code, room);
    this.playerToRoom.set(hostId, code);
    this._notify(room);
    return room;
  }

  joinRoom(code, playerId, playerName) {
    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.LOBBY) {
      throw new Error("Permainan sudah dimulai.");
    }
    if (room.players.some((p) => p.id === playerId)) {
      return room;
    }
    if (room.players.length >= MAX_PLAYERS) {
      throw new Error(`Ruangan sudah penuh (maksimal ${MAX_PLAYERS} pemain).`);
    }
    if (this.playerToRoom.has(playerId)) {
      this.handleDisconnect(playerId);
    }

    room.players.push({
      id: playerId,
      name: sanitizeName(playerName, `Koki ${room.players.length + 1}`),
      isBot: false,
      score: 0,
      submitted: false
    });
    this.playerToRoom.set(playerId, room.code);
    this._notify(room);
    return room;
  }

  addBot(code, requesterId) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.LOBBY) {
      throw new Error("Bot hanya bisa ditambah di lobi.");
    }
    if (room.players.length >= MAX_PLAYERS) {
      throw new Error(`Ruangan sudah penuh (maksimal ${MAX_PLAYERS} pemain).`);
    }

    this.botCounter += 1;
    const usedNames = new Set(room.players.map((p) => p.name));
    const baseName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot Koki ${this.botCounter}`;
    const bot = {
      id: `bot-${this.botCounter}`,
      name: baseName,
      isBot: true,
      score: 0,
      submitted: false
    };
    room.players.push(bot);
    this._notify(room);
    return bot;
  }

  removeBot(code, requesterId, botId) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.LOBBY) {
      throw new Error("Bot hanya bisa dihapus di lobi.");
    }
    const index = room.players.findIndex((p) => p.id === botId && p.isBot);
    if (index === -1) {
      throw new Error("Bot tidak ditemukan.");
    }
    room.players.splice(index, 1);
    this._notify(room);
    return room;
  }

  setMaxRounds(code, requesterId, maxRounds) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.LOBBY) {
      throw new Error("Jumlah ronde hanya bisa diubah di lobi.");
    }
    const parsed = Math.round(clamp(maxRounds, 1, 5));
    room.maxRounds = parsed;
    this._notify(room);
    return room;
  }

  startGame(code, requesterId) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.LOBBY) {
      throw new Error("Permainan sudah berjalan.");
    }
    if (room.players.length < 2) {
      throw new Error("Minimal 2 pemain untuk memulai permainan.");
    }

    for (const player of room.players) {
      player.score = 0;
    }
    room.round = 0;
    room.usedOrders.clear();
    this._startNextRound(room);
    return room;
  }

  _playerDrawingCount(room, playerId) {
    return room.ingredients.filter((ing) => ing.authorId === playerId).length;
  }

  _startNextRound(room) {
    room.round += 1;
    room.phase = RoomPhase.DRAWING;
    room.ingredients = [];
    room.currentOrder = "";
    room.dishesByChef = new Map();
    room.ratingsByVoter = new Map();
    room.roundSummary = null;

    for (const player of room.players) {
      player.submitted = false;
    }

    this._schedulePhaseTimer(room, RoomPhase.DRAWING);

    for (const player of room.players) {
      if (player.isBot) {
        const botPrompts = pickRandomUnique(INGREDIENT_PROMPTS, DRAWINGS_PER_PLAYER);
        for (let i = 0; i < DRAWINGS_PER_PLAYER; i += 1) {
          const prompt = botPrompts[i] || INGREDIENT_PROMPTS[i % INGREDIENT_PROMPTS.length];
          const dataUrl = createBotDrawingDataUrl(prompt, `${room.code}:${room.round}:${player.id}:${i + 1}`);
          this._recordDrawing(room, player.id, dataUrl, prompt);
        }
      }
    }

    this._notify(room);
  }

  _recordDrawing(room, playerId, imageData, name) {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;
    const count = this._playerDrawingCount(room, playerId);
    if (count >= DRAWINGS_PER_PLAYER) return;

    const sanitizedName = sanitizeIngredientName(name);
    const ingredient = {
      id: `ing-r${room.round}-${playerId}-${count + 1}`,
      authorId: playerId,
      authorName: player.name,
      name: sanitizedName,
      prompt: sanitizedName,
      imageData
    };
    room.ingredients.push(ingredient);

    if (count + 1 >= DRAWINGS_PER_PLAYER) {
      player.submitted = true;
    }
  }

  submitDrawing(code, playerId, payload) {
    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.DRAWING) {
      throw new Error("Sekarang bukan fase menggambar.");
    }
    if (!room.players.some((p) => p.id === playerId)) {
      throw new Error("Pemain tidak berada di ruangan ini.");
    }
    if (this._playerDrawingCount(room, playerId) >= DRAWINGS_PER_PLAYER) {
      throw new Error("Kamu sudah mengirim semua bahan untuk ronde ini.");
    }

    const isStringPayload = typeof payload === "string";
    const imageData = isStringPayload ? payload : (payload?.imageData ?? payload?.dataUrl);
    const rawName = isStringPayload ? "" : payload?.name;

    if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
      throw new Error("Format gambar tidak valid.");
    }
    if (imageData.length > MAX_DRAWING_CHARS) {
      throw new Error("Ukuran gambar terlalu besar.");
    }

    this._recordDrawing(room, playerId, imageData, rawName);

    const allDone = room.players.every((p) => p.submitted);
    if (allDone) {
      this._enterOrderReveal(room);
    } else {
      this._notify(room);
    }
    return room;
  }

  _fillMissingDrawings(room) {
    for (const player of room.players) {
      const existingCount = this._playerDrawingCount(room, player.id);
      const missing = DRAWINGS_PER_PLAYER - existingCount;
      if (missing > 0) {
        const fallbackNames = pickRandomUnique(INGREDIENT_PROMPTS, missing);
        for (let i = 0; i < missing; i += 1) {
          const fallbackName = fallbackNames[i] || "Bahan Rahasia";
          const fallback = createBotDrawingDataUrl(
            fallbackName,
            `fallback:${room.round}:${player.id}:${existingCount + i + 1}`
          );
          this._recordDrawing(room, player.id, fallback, fallbackName);
        }
      }
    }
  }

  _pickOrderPrompt(room) {
    const unused = ORDER_PROMPTS.filter((order) => !room.usedOrders.has(order));
    const pool = unused.length > 0 ? unused : ORDER_PROMPTS;
    const chosen = pickRandomUnique(pool, 1)[0];
    room.usedOrders.add(chosen);
    return chosen;
  }

  _enterOrderReveal(room) {
    this._fillMissingDrawings(room);
    room.phase = RoomPhase.ORDER_REVEAL;
    room.currentOrder = this._pickOrderPrompt(room);
    this._schedulePhaseTimer(room, RoomPhase.ORDER_REVEAL);
    this._notify(room);
  }

  _enterPlating(room) {
    room.phase = RoomPhase.PLATING;
    room.dishesByChef = new Map();
    this._schedulePhaseTimer(room, RoomPhase.PLATING);

    for (const player of room.players) {
      if (player.isBot) {
        const botDish = createBotDish(player, room.ingredients, room.currentOrder);
        this._recordDish(room, player.id, botDish);
      }
    }

    this._notify(room);
  }

  _recordDish(room, playerId, payload) {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;
    const validIngredientIds = new Set(room.ingredients.map((ing) => ing.id));
    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const items = [];

    for (const raw of rawItems) {
      if (items.length >= 12) break;
      if (!raw || typeof raw.ingredientId !== "string" || !validIngredientIds.has(raw.ingredientId)) {
        continue;
      }
      items.push({
        ingredientId: raw.ingredientId,
        x: clamp(raw.x, 0.05, 0.95),
        y: clamp(raw.y, 0.05, 0.95),
        scale: clamp(raw.scale ?? 1, 0.3, 2.0),
        rotation: clamp(raw.rotation ?? 0, -180, 180),
        zIndex: Math.round(clamp(raw.zIndex ?? items.length + 1, 0, 100))
      });
    }

    room.dishesByChef.set(playerId, {
      chefId: playerId,
      chefName: player.name,
      name: sanitizeDishName(payload?.name),
      items
    });
  }

  submitDish(code, playerId, payload) {
    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.PLATING) {
      throw new Error("Sekarang bukan fase menata hidangan.");
    }
    if (!room.players.some((p) => p.id === playerId)) {
      throw new Error("Pemain tidak berada di ruangan ini.");
    }

    this._recordDish(room, playerId, payload);

    if (room.dishesByChef.size >= room.players.length) {
      this._enterVoting(room);
    } else {
      this._notify(room);
    }
    return room;
  }

  _fillMissingDishes(room) {
    for (const player of room.players) {
      if (!room.dishesByChef.has(player.id)) {
        const fallback = createBotDish(player, room.ingredients, room.currentOrder);
        this._recordDish(room, player.id, fallback);
      }
    }
  }

  _countOtherDishes(room, playerId) {
    let count = 0;
    for (const dish of room.dishesByChef.values()) {
      if (dish.chefId !== playerId) {
        count += 1;
      }
    }
    return count;
  }

  _enterVoting(room) {
    this._fillMissingDishes(room);
    room.phase = RoomPhase.VOTING;
    room.ratingsByVoter = new Map();
    for (const player of room.players) {
      player.submitted = false;
    }
    this._schedulePhaseTimer(room, RoomPhase.VOTING);

    const dishes = Array.from(room.dishesByChef.values());
    for (const player of room.players) {
      if (player.isBot) {
        const botRatings = pickBotRatings(player.id, dishes);
        room.ratingsByVoter.set(player.id, botRatings);
        const otherDishesCount = this._countOtherDishes(room, player.id);
        player.submitted = botRatings.size >= otherDishesCount;
      }
    }

    this._notify(room);
  }

  submitVote(code, voterId, targetChefId, stars) {
    if (targetChefId && typeof targetChefId === "object") {
      stars = targetChefId.stars;
      targetChefId = targetChefId.targetChefId;
    }

    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.VOTING) {
      throw new Error("Sekarang bukan fase penjurian.");
    }
    const voter = room.players.find((p) => p.id === voterId);
    if (!voter) {
      throw new Error("Pemain tidak berada di ruangan ini.");
    }
    if (voterId === targetChefId) {
      throw new Error("Kamu tidak bisa memberi rating ke hidanganmu sendiri.");
    }
    if (!room.dishesByChef.has(targetChefId)) {
      throw new Error("Hidangan pilihan tidak ditemukan.");
    }

    const parsedStars = Number(stars);
    if (
      typeof stars === "boolean" ||
      stars === null ||
      stars === "" ||
      !Number.isInteger(parsedStars) ||
      parsedStars < 1 ||
      parsedStars > 5
    ) {
      throw new Error("Rating harus antara 1 sampai 5 bintang.");
    }

    let myRatings = room.ratingsByVoter.get(voterId);
    if (!myRatings) {
      myRatings = new Map();
      room.ratingsByVoter.set(voterId, myRatings);
    }
    myRatings.set(targetChefId, parsedStars);

    const otherDishesCount = this._countOtherDishes(room, voterId);
    voter.submitted = myRatings.size >= otherDishesCount;

    if (room.players.every((p) => p.submitted)) {
      this._enterResults(room);
    } else {
      this._notify(room);
    }
    return room;
  }

  submitRating(code, voterId, targetChefId, stars) {
    return this.submitVote(code, voterId, targetChefId, stars);
  }

  _enterResults(room) {
    this._clearTimer(room);
    room.phase = RoomPhase.RESULTS;

    const starTotals = new Map();
    const ratingCounts = new Map();
    for (const dish of room.dishesByChef.values()) {
      starTotals.set(dish.chefId, 0);
      ratingCounts.set(dish.chefId, 0);
    }
    for (const ratingsMap of room.ratingsByVoter.values()) {
      for (const [targetChefId, stars] of ratingsMap.entries()) {
        if (starTotals.has(targetChefId)) {
          starTotals.set(targetChefId, starTotals.get(targetChefId) + stars);
          ratingCounts.set(targetChefId, ratingCounts.get(targetChefId) + 1);
        }
      }
    }

    const playerById = new Map(room.players.map((p) => [p.id, p]));
    const ingredientById = new Map(room.ingredients.map((ing) => [ing.id, ing]));

    const maxStars = Math.max(0, ...Array.from(starTotals.values()));

    const dishResults = Array.from(room.dishesByChef.values()).map((dish) => {
      const totalStars = starTotals.get(dish.chefId) || 0;
      const ratingCount = ratingCounts.get(dish.chefId) || 0;
      const averageRating = ratingCount > 0 ? Number((totalStars / ratingCount).toFixed(1)) : 0;
      const ratingPoints = totalStars * 20;
      const chef = playerById.get(dish.chefId);
      if (chef) {
        chef.score += ratingPoints;
      }
      return {
        ...dish,
        totalStars,
        ratingCount,
        averageRating,
        ratingPoints,
        isWinner: maxStars > 0 && totalStars === maxStars
      };
    });

    const ingredientBonuses = [];
    if (maxStars > 0) {
      for (const winningDish of dishResults.filter((d) => d.isWinner)) {
        const rewardedAuthors = new Set();
        for (const item of winningDish.items) {
          const ingredient = ingredientById.get(item.ingredientId);
          if (!ingredient) continue;
          if (ingredient.authorId === winningDish.chefId) continue;
          if (rewardedAuthors.has(ingredient.authorId)) continue;
          rewardedAuthors.add(ingredient.authorId);

          const author = playerById.get(ingredient.authorId);
          if (author) {
            author.score += 25;
            ingredientBonuses.push({
              playerId: author.id,
              playerName: author.name,
              ingredientPrompt: ingredient.prompt,
              winningDishName: winningDish.name,
              points: 25
            });
          }
        }
      }
    }

    dishResults.sort(
      (a, b) =>
        b.totalStars - a.totalStars ||
        b.averageRating - a.averageRating ||
        a.chefName.localeCompare(b.chefName)
    );

    room.roundSummary = {
      round: room.round,
      order: room.currentOrder,
      maxStars,
      dishes: dishResults,
      ingredientBonuses
    };

    this._notify(room);
  }

  advancePhase(code, expectedPhase = null) {
    const normalized = normalizeCode(code);
    const room = this.rooms.get(normalized);
    if (!room) return null;
    if (expectedPhase && room.phase !== expectedPhase) {
      return room;
    }

    switch (room.phase) {
      case RoomPhase.DRAWING:
        this._enterOrderReveal(room);
        break;
      case RoomPhase.ORDER_REVEAL:
        this._enterPlating(room);
        break;
      case RoomPhase.PLATING:
        this._enterVoting(room);
        break;
      case RoomPhase.VOTING:
        this._enterResults(room);
        break;
      default:
        break;
    }

    return room;
  }

  nextStep(code, requesterId) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.RESULTS) {
      throw new Error("Aksi ini hanya tersedia setelah hasil ronde ditampilkan.");
    }

    if (room.round >= room.maxRounds) {
      this._clearTimer(room);
      room.phase = RoomPhase.GAME_OVER;
      this._notify(room);
    } else {
      this._startNextRound(room);
    }
    return room;
  }

  returnToLobby(code, requesterId) {
    const room = this._getRoomOrThrow(code);
    this._requireHost(room, requesterId);
    if (room.phase !== RoomPhase.GAME_OVER) {
      throw new Error("Hanya bisa kembali ke lobi setelah permainan selesai.");
    }

    this._clearTimer(room);
    room.phase = RoomPhase.LOBBY;
    room.round = 0;
    room.usedOrders.clear();
    room.ingredients = [];
    room.currentOrder = "";
    room.dishesByChef = new Map();
    room.ratingsByVoter = new Map();
    room.roundSummary = null;
    for (const player of room.players) {
      player.score = 0;
      player.submitted = false;
    }

    this._notify(room);
    return room;
  }

  handleDisconnect(socketId) {
    const code = this.playerToRoom.get(socketId);
    if (!code) return null;
    this.playerToRoom.delete(socketId);

    const room = this.rooms.get(code);
    if (!room) return null;

    room.players = room.players.filter((p) => p.id !== socketId);

    const remainingHumans = room.players.filter((p) => !p.isBot);
    if (remainingHumans.length === 0) {
      this._clearTimer(room);
      this.rooms.delete(code);
      return null;
    }

    if (room.hostId === socketId) {
      room.hostId = remainingHumans[0].id;
    }

    if (room.phase === RoomPhase.DRAWING) {
      const submittedCount = room.players.filter((p) => p.submitted).length;
      if (submittedCount >= room.players.length) {
        this._enterOrderReveal(room);
        return room;
      }
    } else if (room.phase === RoomPhase.PLATING) {
      const activeIds = new Set(room.players.map((p) => p.id));
      const submittedCount = Array.from(room.dishesByChef.keys()).filter((id) => activeIds.has(id)).length;
      if (submittedCount >= room.players.length) {
        this._enterVoting(room);
        return room;
      }
    } else if (room.phase === RoomPhase.VOTING) {
      if (room.players.every((p) => p.submitted)) {
        this._enterResults(room);
        return room;
      }
    }

    this._notify(room);
    return room;
  }

  getRoomSnapshot(code, viewerId) {
    const room = this._getRoomOrThrow(code);
    const activeIds = new Set(room.players.map((p) => p.id));
    const totalPlayers = room.players.length;

    let hasSubmitted = false;
    let submittedCount = 0;
    const myDrawingsCount = this._playerDrawingCount(room, viewerId);

    if (room.phase === RoomPhase.DRAWING) {
      submittedCount = room.players.filter((p) => p.submitted).length;
      hasSubmitted = myDrawingsCount >= DRAWINGS_PER_PLAYER;
    } else if (room.phase === RoomPhase.PLATING) {
      submittedCount = Array.from(room.dishesByChef.keys()).filter((id) => activeIds.has(id)).length;
      hasSubmitted = room.dishesByChef.has(viewerId);
    } else if (room.phase === RoomPhase.VOTING) {
      submittedCount = room.players.filter((p) => p.submitted).length;
      const viewer = room.players.find((p) => p.id === viewerId);
      hasSubmitted = Boolean(viewer?.submitted);
    }

    const leaderboard = [...room.players]
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .map((p, index) => ({
        rank: index + 1,
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        score: p.score
      }));

    const dishes =
      room.phase === RoomPhase.VOTING || room.phase === RoomPhase.RESULTS
        ? Array.from(room.dishesByChef.values()).map((dish) => ({
            chefId: dish.chefId,
            chefName: room.phase === RoomPhase.VOTING ? "Koki Rahasia" : dish.chefName,
            name: dish.name,
            items: dish.items
          }))
        : [];

    const ingredients =
      room.phase === RoomPhase.DRAWING
        ? []
        : room.ingredients.map((ing) => ({
            id: ing.id,
            authorId: ing.authorId,
            authorName: ing.authorName,
            name: ing.name,
            prompt: ing.prompt,
            imageData: ing.imageData
          }));

    const myRatings =
      room.phase === RoomPhase.VOTING && room.ratingsByVoter.has(viewerId)
        ? Object.fromEntries(room.ratingsByVoter.get(viewerId).entries())
        : {};

    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      round: room.round,
      maxRounds: room.maxRounds,
      phaseEndsAt: room.phaseEndsAt,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        score: p.score
      })),
      drawingsPerPlayer: DRAWINGS_PER_PLAYER,
      myDrawingsCount,
      ingredients,
      currentOrder: room.currentOrder,
      dishes,
      hasSubmitted,
      submittedCount,
      totalPlayers,
      roundSummary: room.roundSummary,
      leaderboard,
      myRatings
    };
  }
}
