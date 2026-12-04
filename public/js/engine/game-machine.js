import { INGREDIENT_PROMPTS, ORDER_PROMPTS, pickRandomUnique } from "./prompts.js";
import { createBotDrawingDataUrl, createBotDish, pickBotVote } from "./bot.js";

export const RoomPhase = Object.freeze({
  LOBBY: "LOBBY",
  DRAWING: "DRAWING",
  ORDER_REVEAL: "ORDER_REVEAL",
  PLATING: "PLATING",
  VOTING: "VOTING",
  RESULTS: "RESULTS",
  GAME_OVER: "GAME_OVER"
});

export const PHASE_DURATIONS_MS = Object.freeze({
  [RoomPhase.DRAWING]: 45000,
  [RoomPhase.ORDER_REVEAL]: 5000,
  [RoomPhase.PLATING]: 60000,
  [RoomPhase.VOTING]: 30000,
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
      score: 0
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
      promptByPlayer: new Map(),
      ingredients: [],
      currentOrder: "",
      dishesByChef: new Map(),
      votesByVoter: new Map(),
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
      score: 0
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
      score: 0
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

  _startNextRound(room) {
    room.round += 1;
    room.phase = RoomPhase.DRAWING;
    room.promptByPlayer = new Map();
    room.ingredients = [];
    room.currentOrder = "";
    room.dishesByChef = new Map();
    room.votesByVoter = new Map();
    room.roundSummary = null;

    const prompts = pickRandomUnique(INGREDIENT_PROMPTS, room.players.length);
    room.players.forEach((player, idx) => {
      room.promptByPlayer.set(player.id, prompts[idx] || INGREDIENT_PROMPTS[idx % INGREDIENT_PROMPTS.length]);
    });

    this._schedulePhaseTimer(room, RoomPhase.DRAWING);

    for (const player of room.players) {
      if (player.isBot) {
        const prompt = room.promptByPlayer.get(player.id);
        const dataUrl = createBotDrawingDataUrl(prompt, `${room.code}:${room.round}:${player.id}`);
        this._recordDrawing(room, player.id, dataUrl);
      }
    }

    this._notify(room);
  }

  _recordDrawing(room, playerId, dataUrl) {
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;
    const prompt = room.promptByPlayer.get(playerId) || "Bahan Misterius";
    const existingIndex = room.ingredients.findIndex((ing) => ing.authorId === playerId);
    const ingredient = {
      id: `ing-r${room.round}-${playerId}`,
      authorId: playerId,
      authorName: player.name,
      prompt,
      imageData: dataUrl
    };
    if (existingIndex >= 0) {
      room.ingredients[existingIndex] = ingredient;
    } else {
      room.ingredients.push(ingredient);
    }
  }

  submitDrawing(code, playerId, dataUrl) {
    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.DRAWING) {
      throw new Error("Sekarang bukan fase menggambar.");
    }
    if (!room.players.some((p) => p.id === playerId)) {
      throw new Error("Pemain tidak berada di ruangan ini.");
    }
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
      throw new Error("Format gambar tidak valid.");
    }
    if (dataUrl.length > MAX_DRAWING_CHARS) {
      throw new Error("Ukuran gambar terlalu besar.");
    }

    this._recordDrawing(room, playerId, dataUrl);

    if (room.ingredients.length >= room.players.length) {
      this._enterOrderReveal(room);
    } else {
      this._notify(room);
    }
    return room;
  }

  _fillMissingDrawings(room) {
    const submittedAuthors = new Set(room.ingredients.map((ing) => ing.authorId));
    for (const player of room.players) {
      if (!submittedAuthors.has(player.id)) {
        const prompt = room.promptByPlayer.get(player.id) || "Bahan Misterius";
        const fallback = createBotDrawingDataUrl(prompt, `fallback:${room.round}:${player.id}`);
        this._recordDrawing(room, player.id, fallback);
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

  _enterVoting(room) {
    this._fillMissingDishes(room);
    room.phase = RoomPhase.VOTING;
    room.votesByVoter = new Map();
    this._schedulePhaseTimer(room, RoomPhase.VOTING);

    const dishes = Array.from(room.dishesByChef.values());
    for (const player of room.players) {
      if (player.isBot) {
        const choice = pickBotVote(player.id, dishes);
        if (choice) {
          room.votesByVoter.set(player.id, choice);
        }
      }
    }

    this._notify(room);
  }

  submitVote(code, voterId, targetChefId) {
    const room = this._getRoomOrThrow(code);
    if (room.phase !== RoomPhase.VOTING) {
      throw new Error("Sekarang bukan fase voting.");
    }
    if (!room.players.some((p) => p.id === voterId)) {
      throw new Error("Pemain tidak berada di ruangan ini.");
    }
    if (voterId === targetChefId) {
      throw new Error("Tidak bisa memilih hidangan sendiri.");
    }
    if (!room.dishesByChef.has(targetChefId)) {
      throw new Error("Hidangan pilihan tidak ditemukan.");
    }

    room.votesByVoter.set(voterId, targetChefId);

    if (room.votesByVoter.size >= room.players.length) {
      this._enterResults(room);
    } else {
      this._notify(room);
    }
    return room;
  }

  _enterResults(room) {
    this._clearTimer(room);
    room.phase = RoomPhase.RESULTS;

    const voteCounts = new Map();
    for (const dish of room.dishesByChef.values()) {
      voteCounts.set(dish.chefId, 0);
    }
    for (const targetChefId of room.votesByVoter.values()) {
      if (voteCounts.has(targetChefId)) {
        voteCounts.set(targetChefId, voteCounts.get(targetChefId) + 1);
      }
    }

    const playerById = new Map(room.players.map((p) => [p.id, p]));
    const ingredientById = new Map(room.ingredients.map((ing) => [ing.id, ing]));

    let highestVotes = 0;
    for (const count of voteCounts.values()) {
      if (count > highestVotes) highestVotes = count;
    }

    const dishResults = Array.from(room.dishesByChef.values()).map((dish) => {
      const votes = voteCounts.get(dish.chefId) || 0;
      const votePoints = votes * 100;
      const chef = playerById.get(dish.chefId);
      if (chef) {
        chef.score += votePoints;
      }
      return {
        ...dish,
        votes,
        votePoints,
        isWinner: highestVotes > 0 && votes === highestVotes
      };
    });

    const ingredientBonuses = [];
    if (highestVotes > 0) {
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

    dishResults.sort((a, b) => b.votes - a.votes || a.chefName.localeCompare(b.chefName));

    room.roundSummary = {
      round: room.round,
      order: room.currentOrder,
      highestVotes,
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
    room.promptByPlayer = new Map();
    room.ingredients = [];
    room.currentOrder = "";
    room.dishesByChef = new Map();
    room.votesByVoter = new Map();
    room.roundSummary = null;
    for (const player of room.players) {
      player.score = 0;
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
      const activeIds = new Set(room.players.map((p) => p.id));
      const submittedCount = room.ingredients.filter((ing) => activeIds.has(ing.authorId)).length;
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
      const activeIds = new Set(room.players.map((p) => p.id));
      const votedCount = Array.from(room.votesByVoter.keys()).filter((id) => activeIds.has(id)).length;
      if (votedCount >= room.players.length) {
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

    if (room.phase === RoomPhase.DRAWING) {
      submittedCount = room.ingredients.filter((ing) => activeIds.has(ing.authorId)).length;
      hasSubmitted = room.ingredients.some((ing) => ing.authorId === viewerId);
    } else if (room.phase === RoomPhase.PLATING) {
      submittedCount = Array.from(room.dishesByChef.keys()).filter((id) => activeIds.has(id)).length;
      hasSubmitted = room.dishesByChef.has(viewerId);
    } else if (room.phase === RoomPhase.VOTING) {
      submittedCount = Array.from(room.votesByVoter.keys()).filter((id) => activeIds.has(id)).length;
      hasSubmitted = room.votesByVoter.has(viewerId);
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
            prompt: ing.prompt,
            imageData: ing.imageData
          }));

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
      myPrompt: room.promptByPlayer.get(viewerId) || null,
      ingredients,
      currentOrder: room.currentOrder,
      dishes,
      hasSubmitted,
      submittedCount,
      totalPlayers,
      roundSummary: room.roundSummary,
      leaderboard,
      myVote: room.votesByVoter.get(viewerId) || null
    };
  }
}
