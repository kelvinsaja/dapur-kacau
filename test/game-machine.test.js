import test from "node:test";
import assert from "node:assert/strict";
import { DRAWINGS_PER_PLAYER, GameManager, PHASE_DURATIONS_MS, RoomPhase } from "../public/js/engine/game-machine.js";
import { createBotDrawingDataUrl } from "../public/js/engine/bot.js";

const ZERO_DURATIONS = {
  DRAWING: 0,
  ORDER_REVEAL: 0,
  PLATING: 0,
  VOTING: 0,
  RESULTS: 0
};

const SAMPLE_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("create room, join, add/remove bot, and configure rounds", () => {
  const gm = new GameManager({ durations: ZERO_DURATIONS });
  const room = gm.createRoom("p1", "Chef Ani");
  assert.match(room.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
  assert.equal(room.phase, RoomPhase.LOBBY);
  assert.equal(room.players.length, 1);

  gm.joinRoom(room.code, "p2", "Chef Budi");
  assert.equal(room.players.length, 2);

  const bot = gm.addBot(room.code, "p1");
  assert.equal(bot.isBot, true);
  assert.equal(room.players.length, 3);

  assert.throws(() => gm.addBot(room.code, "p2"), /Hanya host/);

  gm.removeBot(room.code, "p1", bot.id);
  assert.equal(room.players.length, 2);

  gm.setMaxRounds(room.code, "p1", 10);
  assert.equal(room.maxRounds, 5);
  gm.setMaxRounds(room.code, "p1", 0);
  assert.equal(room.maxRounds, 1);
  gm.setMaxRounds(room.code, "p1", 2);
  assert.equal(room.maxRounds, 2);
});

test("full phase flow from LOBBY to GAME_OVER with early advances and bot", () => {
  assert.equal(DRAWINGS_PER_PLAYER, 2);
  assert.equal(PHASE_DURATIONS_MS[RoomPhase.DRAWING], 180000);
  assert.equal(PHASE_DURATIONS_MS[RoomPhase.PLATING], 100000);

  const gm = new GameManager({ durations: ZERO_DURATIONS });
  const room = gm.createRoom("p1", "Chef Ani");
  gm.setMaxRounds(room.code, "p1", 1);
  const bot = gm.addBot(room.code, "p1");

  gm.startGame(room.code, "p1");
  assert.equal(room.phase, RoomPhase.DRAWING);
  assert.equal(room.round, 1);

  assert.throws(() => gm.joinRoom(room.code, "p3", "Late Chef"), /sudah dimulai/);

  // Bot automatically submits 2 distinct drawings
  const botDrawings = room.ingredients.filter((ing) => ing.authorId === bot.id);
  assert.equal(botDrawings.length, DRAWINGS_PER_PLAYER);
  assert.notEqual(botDrawings[0].prompt, botDrawings[1].prompt);

  const snapBefore = gm.getRoomSnapshot(room.code, "p1");
  assert.equal(snapBefore.drawingsPerPlayer, 2);
  assert.equal(snapBefore.myDrawingsCount, 0);
  assert.equal(snapBefore.submittedCount, 1);
  assert.equal(snapBefore.hasSubmitted, false);

  // 1st drawing keeps phase in DRAWING and hasSubmitted false
  gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Cabai   Terbang" });
  assert.equal(room.phase, RoomPhase.DRAWING);
  const snapAfterFirst = gm.getRoomSnapshot(room.code, "p1");
  assert.equal(snapAfterFirst.myDrawingsCount, 1);
  assert.equal(snapAfterFirst.hasSubmitted, false);
  assert.equal(snapAfterFirst.submittedCount, 1);

  // 2nd drawing finishes player's quota and advances to ORDER_REVEAL
  gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Kaos Kaki Goreng" });
  assert.equal(room.phase, RoomPhase.ORDER_REVEAL);
  assert.ok(room.currentOrder.length > 0);
  assert.equal(room.ingredients.length, 4);

  const p1Drawings = room.ingredients.filter((ing) => ing.authorId === "p1");
  assert.deepEqual(
    p1Drawings.map((ing) => ing.prompt),
    ["Cabai Terbang", "Kaos Kaki Goreng"]
  );

  gm.advancePhase(room.code);
  assert.equal(room.phase, RoomPhase.PLATING);

  const firstIng = room.ingredients[0];
  gm.submitDish(room.code, "p1", {
    name: "Seblak Spesial",
    items: [{ ingredientId: firstIng.id, x: 0.5, y: 0.5, scale: 1.1, rotation: 15, zIndex: 1 }]
  });
  assert.equal(room.phase, RoomPhase.VOTING);

  assert.throws(() => gm.submitVote(room.code, "p1", "p1"), /hidangan sendiri/);

  gm.submitVote(room.code, "p1", bot.id);
  assert.equal(room.phase, RoomPhase.RESULTS);
  assert.ok(room.roundSummary);

  gm.nextStep(room.code, "p1");
  assert.equal(room.phase, RoomPhase.GAME_OVER);

  gm.returnToLobby(room.code, "p1");
  assert.equal(room.phase, RoomPhase.LOBBY);
  assert.equal(room.round, 0);
  assert.equal(room.players.every((p) => p.score === 0), true);
});

test("exact scoring: +100 per vote and +25 Bahan Terlaris excluding self-drawn and deduplicated", () => {
  const gm = new GameManager({ durations: ZERO_DURATIONS });
  const room = gm.createRoom("p1", "Chef Satu");
  gm.joinRoom(room.code, "p2", "Chef Dua");
  gm.joinRoom(room.code, "p3", "Chef Tiga");
  gm.setMaxRounds(room.code, "p1", 1);

  gm.startGame(room.code, "p1");
  gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Bawang Sakti" });
  gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Saus Awan" });
  assert.throws(
    () => gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Kelebihan" }),
    /sudah mengirim semua bahan/
  );
  gm.submitDrawing(room.code, "p2", { imageData: SAMPLE_PNG, name: "Kerupuk Naga" });
  gm.submitDrawing(room.code, "p2", SAMPLE_PNG); // string fallback -> "Bahan Rahasia"
  gm.submitDrawing(room.code, "p3", { imageData: SAMPLE_PNG, name: "Es Krim Sambal" });
  gm.submitDrawing(room.code, "p3", { imageData: SAMPLE_PNG, name: "Keju Terbang" });
  assert.equal(room.phase, RoomPhase.ORDER_REVEAL);
  assert.equal(room.ingredients.length, 6);

  const p2Drawings = room.ingredients.filter((ing) => ing.authorId === "p2");
  assert.deepEqual(
    p2Drawings.map((ing) => ing.prompt),
    ["Kerupuk Naga", "Bahan Rahasia"]
  );

  gm.advancePhase(room.code);
  assert.equal(room.phase, RoomPhase.PLATING);

  const ingByAuthor = new Map(room.ingredients.map((ing) => [ing.authorId, ing.id]));

  gm.submitDish(room.code, "p1", {
    name: "Nasi Goreng Sultan",
    items: [
      { ingredientId: ingByAuthor.get("p1"), x: 0.4, y: 0.4, scale: 1, rotation: 0, zIndex: 1 },
      { ingredientId: p2Drawings[0].id, x: 0.5, y: 0.5, scale: 1, rotation: 0, zIndex: 2 },
      { ingredientId: p2Drawings[1].id, x: 0.6, y: 0.5, scale: 0.9, rotation: 10, zIndex: 3 }
    ]
  });
  gm.submitDish(room.code, "p2", {
    name: "Mie Biasa",
    items: [{ ingredientId: ingByAuthor.get("p3"), x: 0.5, y: 0.5, scale: 1, rotation: 0, zIndex: 1 }]
  });
  gm.submitDish(room.code, "p3", {
    name: "Es Batu",
    items: [{ ingredientId: ingByAuthor.get("p1"), x: 0.5, y: 0.5, scale: 1, rotation: 0, zIndex: 1 }]
  });
  assert.equal(room.phase, RoomPhase.VOTING);

  gm.submitVote(room.code, "p2", "p1");
  gm.submitVote(room.code, "p3", "p1");
  gm.submitVote(room.code, "p1", "p3");
  assert.equal(room.phase, RoomPhase.RESULTS);

  const scores = new Map(room.players.map((p) => [p.id, p.score]));
  assert.equal(scores.get("p1"), 200);
  assert.equal(scores.get("p2"), 25);
  assert.equal(scores.get("p3"), 100);

  assert.equal(room.roundSummary.highestVotes, 2);
  assert.equal(room.roundSummary.ingredientBonuses.length, 1);
  assert.equal(room.roundSummary.ingredientBonuses[0].playerId, "p2");
  assert.equal(room.roundSummary.ingredientBonuses[0].points, 25);
});

test("timer expiration fallback fills remaining drawings to 2 per player and handles disconnect", () => {
  const gm = new GameManager({ durations: ZERO_DURATIONS });
  const room = gm.createRoom("p1", "Host");
  gm.joinRoom(room.code, "p2", "Tamu");
  gm.startGame(room.code, "p1");

  // p1 submits only 1 drawing before timer expires; p2 submits 0
  gm.submitDrawing(room.code, "p1", { imageData: SAMPLE_PNG, name: "Tempe Laser" });
  assert.equal(room.phase, RoomPhase.DRAWING);

  gm.advancePhase(room.code);
  assert.equal(room.phase, RoomPhase.ORDER_REVEAL);
  assert.equal(room.ingredients.length, 4);
  assert.equal(room.ingredients.filter((ing) => ing.authorId === "p1").length, 2);
  assert.equal(room.ingredients.filter((ing) => ing.authorId === "p2").length, 2);
  assert.equal(room.ingredients.find((ing) => ing.authorId === "p1").prompt, "Tempe Laser");

  gm.advancePhase(room.code);
  assert.equal(room.phase, RoomPhase.PLATING);

  gm.advancePhase(room.code);
  assert.equal(room.phase, RoomPhase.VOTING);
  assert.equal(room.dishesByChef.size, 2);

  gm.handleDisconnect("p1");
  assert.equal(room.hostId, "p2");
  assert.equal(gm.rooms.has(room.code), true);

  gm.handleDisconnect("p2");
  assert.equal(gm.rooms.has(room.code), false);
});

test("bot drawing uses browser-safe UTF-8 SVG data URL", () => {
  const dataUrl = createBotDrawingDataUrl("Telur Mata Sapi", "seed-1");
  assert.ok(dataUrl.startsWith("data:image/svg+xml;charset=utf-8,"));
  assert.ok(decodeURIComponent(dataUrl).includes("<svg"));
});
