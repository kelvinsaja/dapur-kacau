import { DrawCanvas, DRAW_COLORS } from "/js/draw-canvas.js";
import { PlateEditor, renderPlatePreview } from "/js/plate-editor.js";
import { createP2PTransport } from "/js/transport.js";
import { createSoundEngine } from "/js/sound.js";

const socket = createP2PTransport();
const sound = createSoundEngine();

const PHASE_LABELS = {
  DRAWING: "Menggambar Bahan",
  ORDER_REVEAL: "Pesanan Tiba",
  PLATING: "Menata Hidangan",
  VOTING: "Penjurian"
};

const PHASE_TOTAL_MS = {
  DRAWING: 180000,
  ORDER_REVEAL: 5000,
  PLATING: 100000,
  VOTING: 60000
};

const state = {
  playerId: null,
  room: null,
  lastPhase: null,
  lastTickKey: null,
  lastDrawingKey: null,
  lastPlatingKey: null,
  toastTimer: null
};

const views = {
  HOME: document.getElementById("view-home"),
  LOBBY: document.getElementById("view-lobby"),
  DRAWING: document.getElementById("view-drawing"),
  ORDER_REVEAL: document.getElementById("view-order-reveal"),
  PLATING: document.getElementById("view-plating"),
  VOTING: document.getElementById("view-voting"),
  RESULTS: document.getElementById("view-results"),
  GAME_OVER: document.getElementById("view-game-over")
};

const el = {
  roomPill: document.getElementById("room-pill"),
  topbarRoomCode: document.getElementById("topbar-room-code"),
  topbarRound: document.getElementById("topbar-round"),
  toggleMusicBtn: document.getElementById("toggle-music-btn"),
  toggleSfxBtn: document.getElementById("toggle-sfx-btn"),
  rulesBtn: document.getElementById("rules-btn"),
  rulesDialog: document.getElementById("rules-dialog"),
  timerBarWrap: document.getElementById("timer-bar-wrap"),
  timerPhaseLabel: document.getElementById("timer-phase-label"),
  timerSeconds: document.getElementById("timer-seconds"),
  timerFill: document.getElementById("timer-fill"),
  toast: document.getElementById("toast"),

  createRoomForm: document.getElementById("create-room-form"),
  createName: document.getElementById("create-name"),
  joinRoomForm: document.getElementById("join-room-form"),
  joinName: document.getElementById("join-name"),
  joinCode: document.getElementById("join-code"),

  lobbyCode: document.getElementById("lobby-code"),
  copyInviteBtn: document.getElementById("copy-invite-btn"),
  maxRoundsSelect: document.getElementById("max-rounds-select"),
  hostLobbyActions: document.getElementById("host-lobby-actions"),
  guestLobbyNote: document.getElementById("guest-lobby-note"),
  addBotBtn: document.getElementById("add-bot-btn"),
  startGameBtn: document.getElementById("start-game-btn"),
  lobbyPlayerCount: document.getElementById("lobby-player-count"),
  lobbyPlayerList: document.getElementById("lobby-player-list"),

  drawingStepNum: document.getElementById("drawing-step-num"),
  drawingStepTotal: document.getElementById("drawing-step-total"),
  ingredientNameInput: document.getElementById("ingredient-name-input"),
  drawingWorkspace: document.getElementById("drawing-workspace"),
  drawingWaiting: document.getElementById("drawing-waiting"),
  drawingStatusText: document.getElementById("drawing-status-text"),
  drawingWaitingCount: document.getElementById("drawing-waiting-count"),
  drawCanvasEl: document.getElementById("draw-canvas"),
  colorSwatches: document.getElementById("color-swatches"),
  customColorInput: document.getElementById("custom-color-input"),
  sizeButtons: document.getElementById("size-buttons"),
  toolBrushBtn: document.getElementById("tool-brush-btn"),
  toolFillBtn: document.getElementById("tool-fill-btn"),
  toolEraserBtn: document.getElementById("tool-eraser-btn"),
  toolUndoBtn: document.getElementById("tool-undo-btn"),
  toolClearBtn: document.getElementById("tool-clear-btn"),
  submitDrawingBtn: document.getElementById("submit-drawing-btn"),

  revealOrderText: document.getElementById("reveal-order-text"),
  revealIngredientsPreview: document.getElementById("reveal-ingredients-preview"),

  platingOrderText: document.getElementById("plating-order-text"),
  platingWorkspace: document.getElementById("plating-workspace"),
  platingWaiting: document.getElementById("plating-waiting"),
  platingStatusText: document.getElementById("plating-status-text"),
  platingWaitingCount: document.getElementById("plating-waiting-count"),
  fridgeList: document.getElementById("fridge-list"),
  plateStage: document.getElementById("plate-stage"),
  plateControls: document.getElementById("plate-controls"),
  selectedItemLabel: document.getElementById("selected-item-label"),
  ctrlScaleDown: document.getElementById("ctrl-scale-down"),
  ctrlScaleUp: document.getElementById("ctrl-scale-up"),
  ctrlRotLeft: document.getElementById("ctrl-rot-left"),
  ctrlRotRight: document.getElementById("ctrl-rot-right"),
  ctrlLayerDown: document.getElementById("ctrl-layer-down"),
  ctrlLayerUp: document.getElementById("ctrl-layer-up"),
  ctrlDelete: document.getElementById("ctrl-delete"),
  dishNameInput: document.getElementById("dish-name-input"),
  submitDishBtn: document.getElementById("submit-dish-btn"),

  votingOrderText: document.getElementById("voting-order-text"),
  votingStatusText: document.getElementById("voting-status-text"),
  votingGallery: document.getElementById("voting-gallery"),

  resultsRoundNum: document.getElementById("results-round-num"),
  resultsOrderText: document.getElementById("results-order-text"),
  nextRoundBtn: document.getElementById("next-round-btn"),
  resultsGuestWait: document.getElementById("results-guest-wait"),
  resultsBonuses: document.getElementById("results-bonuses"),
  resultsBonusList: document.getElementById("results-bonus-list"),
  resultsGallery: document.getElementById("results-gallery"),
  resultsLeaderboard: document.getElementById("results-leaderboard"),

  winnerHeadline: document.getElementById("winner-headline"),
  playAgainBtn: document.getElementById("play-again-btn"),
  gameoverGuestWait: document.getElementById("gameover-guest-wait"),
  gameoverLeaderboard: document.getElementById("gameover-leaderboard")
};

const drawCanvas = new DrawCanvas(el.drawCanvasEl, {
  onFill() {
    sound.playSplash();
  }
});
const plateEditor = new PlateEditor(el.plateStage, {
  onSelectionChange(item, ingredient) {
    el.plateControls.hidden = !item;
    if (item && ingredient) {
      el.selectedItemLabel.textContent = `Terpilih: ${ingredient.prompt}`;
    }
  }
});

function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2600);
}

function emitWithAck(event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => {
      resolve(res || { ok: false, error: "Tidak ada respons server." });
    });
  });
}

function showView(phaseKey) {
  for (const [key, section] of Object.entries(views)) {
    section.hidden = key !== phaseKey;
  }
}

function syncAudioButtons() {
  const musicMuted = sound.isMusicMuted();
  if (el.toggleMusicBtn) {
    el.toggleMusicBtn.textContent = musicMuted ? "Musik: OFF" : "Musik: ON";
    el.toggleMusicBtn.setAttribute("aria-pressed", String(musicMuted));
    el.toggleMusicBtn.setAttribute(
      "aria-label",
      musicMuted ? "Nyalakan musik latar" : "Matikan musik latar"
    );
    el.toggleMusicBtn.classList.toggle("is-muted", musicMuted);
  }

  const sfxMuted = sound.isSfxMuted();
  if (el.toggleSfxBtn) {
    el.toggleSfxBtn.textContent = sfxMuted ? "SFX: OFF" : "SFX: ON";
    el.toggleSfxBtn.setAttribute("aria-pressed", String(sfxMuted));
    el.toggleSfxBtn.setAttribute(
      "aria-label",
      sfxMuted ? "Nyalakan efek suara" : "Matikan efek suara"
    );
    el.toggleSfxBtn.classList.toggle("is-muted", sfxMuted);
  }
}

function initAudioControls() {
  const unlockOnce = () => {
    sound.unlock();
    window.removeEventListener("pointerdown", unlockOnce);
    window.removeEventListener("keydown", unlockOnce);
  };
  window.addEventListener("pointerdown", unlockOnce, { passive: true });
  window.addEventListener("keydown", unlockOnce, { passive: true });

  if (el.toggleMusicBtn) {
    el.toggleMusicBtn.addEventListener("click", () => {
      sound.unlock();
      sound.toggleMusic();
      syncAudioButtons();
    });
  }

  if (el.toggleSfxBtn) {
    el.toggleSfxBtn.addEventListener("click", () => {
      sound.unlock();
      const muted = sound.toggleSfx();
      syncAudioButtons();
      if (!muted) sound.playClick();
    });
  }

  syncAudioButtons();
}

function initDrawingTools() {
  const syncToolButtons = (mode) => {
    el.toolBrushBtn.classList.toggle("active", mode === "brush");
    el.toolFillBtn.classList.toggle("active", mode === "fill");
    el.toolEraserBtn.classList.toggle("active", mode === "eraser");
  };

  el.colorSwatches.innerHTML = "";
  DRAW_COLORS.forEach((color, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = idx === 0 ? "swatch active" : "swatch";
    btn.dataset.color = color.toUpperCase();
    btn.style.backgroundColor = color;
    btn.setAttribute("aria-label", `Pilih warna ${color}`);
    btn.addEventListener("click", () => {
      drawCanvas.setColor(color);
      el.colorSwatches.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      btn.classList.add("active");
      if (el.customColorInput) {
        el.customColorInput.value = color.toLowerCase();
      }
      syncToolButtons(drawCanvas.tool);
      sound.playPop();
    });
    el.colorSwatches.appendChild(btn);
  });

  if (el.customColorInput) {
    el.customColorInput.value = DRAW_COLORS[0].toLowerCase();
    el.customColorInput.addEventListener("input", () => {
      const color = el.customColorInput.value;
      drawCanvas.setColor(color);
      const upper = color.toUpperCase();
      el.colorSwatches.querySelectorAll(".swatch").forEach((s) => {
        s.classList.toggle("active", s.dataset.color === upper);
      });
      syncToolButtons(drawCanvas.tool);
    });
  }

  el.sizeButtons.querySelectorAll("button[data-size]").forEach((btn) => {
    btn.addEventListener("click", () => {
      drawCanvas.setBrushSize(Number(btn.dataset.size));
      el.sizeButtons.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      sound.playClick();
    });
  });

  el.toolBrushBtn.addEventListener("click", () => {
    drawCanvas.setTool("brush");
    syncToolButtons("brush");
    sound.playClick();
  });

  el.toolFillBtn.addEventListener("click", () => {
    drawCanvas.setTool("fill");
    syncToolButtons("fill");
    sound.playClick();
  });

  el.toolEraserBtn.addEventListener("click", () => {
    drawCanvas.setTool("eraser");
    syncToolButtons("eraser");
    sound.playClick();
  });

  el.toolUndoBtn.addEventListener("click", () => {
    drawCanvas.undo();
    sound.playClick();
  });
  el.toolClearBtn.addEventListener("click", () => {
    drawCanvas.clear();
    sound.playClick();
  });
}

function initPlateControls() {
  el.ctrlScaleDown.addEventListener("click", () => {
    plateEditor.adjustScale(-0.15);
    sound.playClick();
  });
  el.ctrlScaleUp.addEventListener("click", () => {
    plateEditor.adjustScale(0.15);
    sound.playClick();
  });
  el.ctrlRotLeft.addEventListener("click", () => {
    plateEditor.adjustRotation(-15);
    sound.playClick();
  });
  el.ctrlRotRight.addEventListener("click", () => {
    plateEditor.adjustRotation(15);
    sound.playClick();
  });
  el.ctrlLayerDown.addEventListener("click", () => {
    plateEditor.adjustLayer(-1);
    sound.playClick();
  });
  el.ctrlLayerUp.addEventListener("click", () => {
    plateEditor.adjustLayer(1);
    sound.playClick();
  });
  el.ctrlDelete.addEventListener("click", () => {
    plateEditor.deleteSelected();
    sound.playClick();
  });
}

function renderLeaderboard(listEl, leaderboard) {
  listEl.innerHTML = "";
  for (const entry of leaderboard) {
    const li = document.createElement("li");
    li.className = "leaderboard-item";

    const left = document.createElement("div");
    left.className = "player-tags";
    const rank = document.createElement("strong");
    rank.textContent = `#${entry.rank}`;
    const name = document.createElement("span");
    name.textContent = entry.name;
    left.append(rank, name);
    if (entry.isBot) {
      const botTag = document.createElement("span");
      botTag.className = "tag tag-bot";
      botTag.textContent = "BOT";
      left.appendChild(botTag);
    }

    const score = document.createElement("strong");
    score.textContent = `${entry.score} pts`;

    li.append(left, score);
    listEl.appendChild(li);
  }
}

function renderLobby(room) {
  const isHost = room.hostId === state.playerId;
  el.lobbyCode.textContent = room.code;
  el.lobbyPlayerCount.textContent = String(room.players.length);
  el.maxRoundsSelect.value = String(room.maxRounds);
  el.maxRoundsSelect.disabled = !isHost;
  el.hostLobbyActions.hidden = !isHost;
  el.guestLobbyNote.hidden = isHost;
  el.addBotBtn.disabled = room.players.length >= 20;
  el.startGameBtn.disabled = room.players.length < 2;

  el.lobbyPlayerList.innerHTML = "";
  for (const player of room.players) {
    const li = document.createElement("li");
    li.className = "player-item";

    const info = document.createElement("div");
    info.className = "player-tags";
    const nameEl = document.createElement("strong");
    nameEl.textContent = player.name;
    info.appendChild(nameEl);

    if (player.id === room.hostId) {
      const tag = document.createElement("span");
      tag.className = "tag tag-host";
      tag.textContent = "HOST";
      info.appendChild(tag);
    }
    if (player.id === state.playerId) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Kamu";
      info.appendChild(tag);
    }
    if (player.isBot) {
      const tag = document.createElement("span");
      tag.className = "tag tag-bot";
      tag.textContent = "BOT";
      info.appendChild(tag);
    }

    li.appendChild(info);

    if (isHost && player.isBot) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-danger btn-sm";
      removeBtn.textContent = "Hapus";
      removeBtn.addEventListener("click", async () => {
        const res = await emitWithAck("room:remove-bot", { code: room.code, botId: player.id });
        if (!res.ok) showToast(res.error);
      });
      li.appendChild(removeBtn);
    }

    el.lobbyPlayerList.appendChild(li);
  }
}

function renderDrawing(room) {
  const totalDrawings = room.drawingsPerPlayer || 2;
  const myDrawingsCount = room.myDrawingsCount || 0;
  const drawingKey = `${room.code}:${room.round}:${myDrawingsCount}`;
  if (state.lastDrawingKey !== drawingKey) {
    state.lastDrawingKey = drawingKey;
    drawCanvas.reset();
    el.ingredientNameInput.value = "";
    if (!room.hasSubmitted && myDrawingsCount > 0) {
      el.ingredientNameInput.focus();
    }
  }

  const stepNum = Math.min(myDrawingsCount + 1, totalDrawings);
  el.drawingStepNum.textContent = String(stepNum);
  if (el.drawingStepTotal) {
    el.drawingStepTotal.textContent = String(totalDrawings);
  }
  el.submitDrawingBtn.textContent =
    myDrawingsCount === 0 ? "Simpan & Gambar Bahan ke-2" : "Kirim Bahan ke Kulkas";

  const progressText = `${room.submittedCount}/${room.totalPlayers} koki selesai menggambar`;
  el.drawingStatusText.textContent = progressText;
  el.drawingWaitingCount.textContent = progressText;

  el.drawingWorkspace.hidden = room.hasSubmitted;
  el.drawingWaiting.hidden = !room.hasSubmitted;
}

function renderOrderReveal(room) {
  el.revealOrderText.textContent = room.currentOrder;
  el.revealIngredientsPreview.innerHTML = "";
  for (const ing of room.ingredients) {
    const card = document.createElement("div");
    card.className = "mini-ingredient";

    const img = document.createElement("img");
    img.src = ing.imageData;
    img.alt = ing.prompt;
    img.width = 64;
    img.height = 64;

    const label = document.createElement("span");
    label.textContent = ing.prompt;

    card.append(img, label);
    el.revealIngredientsPreview.appendChild(card);
  }
}

function renderPlating(room) {
  const platingKey = `${room.code}:${room.round}`;
  if (state.lastPlatingKey !== platingKey) {
    state.lastPlatingKey = platingKey;
    plateEditor.reset();
    el.dishNameInput.value = "";
  }

  plateEditor.setIngredients(room.ingredients);
  el.platingOrderText.textContent = room.currentOrder;
  const progressText = `${room.submittedCount}/${room.totalPlayers} hidangan tersaji`;
  el.platingStatusText.textContent = progressText;
  el.platingWaitingCount.textContent = progressText;

  el.platingWorkspace.hidden = room.hasSubmitted;
  el.platingWaiting.hidden = !room.hasSubmitted;

  el.fridgeList.innerHTML = "";
  for (const ing of room.ingredients) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fridge-item";

    const img = document.createElement("img");
    img.src = ing.imageData;
    img.alt = ing.prompt;
    img.width = 72;
    img.height = 72;

    const name = document.createElement("span");
    name.className = "fridge-item-name";
    name.textContent = ing.prompt;

    btn.append(img, name);
    btn.addEventListener("click", () => {
      const added = plateEditor.addIngredient(ing.id);
      if (added) {
        sound.playPop();
      } else {
        showToast("Maksimal 12 bahan di atas piring.");
      }
    });
    el.fridgeList.appendChild(btn);
  }
}

function renderVoting(room) {
  el.votingOrderText.textContent = room.currentOrder;
  el.votingStatusText.textContent = `${room.submittedCount}/${room.totalPlayers} koki selesai menilai`;

  const ingredientMap = new Map(room.ingredients.map((ing) => [ing.id, ing]));
  const myRatings = room.myRatings || {};
  el.votingGallery.innerHTML = "";

  for (const dish of room.dishes) {
    const card = document.createElement("article");
    card.className = "card dish-card";

    const plateEl = document.createElement("div");
    renderPlatePreview(plateEl, dish, ingredientMap);

    const title = document.createElement("h3");
    title.className = "dish-title";
    title.textContent = dish.name;

    const isMine = dish.chefId === state.playerId;

    if (isMine) {
      const ownPill = document.createElement("span");
      ownPill.className = "own-dish-pill";
      ownPill.textContent = "Hidanganmu Sendiri";
      card.append(plateEl, title, ownPill);
    } else {
      const currentRating = Number(myRatings[dish.chefId] || 0);

      const ratingWrap = document.createElement("div");
      ratingWrap.className = "star-rating-wrap";

      const starBar = document.createElement("div");
      starBar.className = "star-rating";
      starBar.setAttribute("role", "group");
      starBar.setAttribute("aria-label", `Beri rating untuk ${dish.name}`);

      for (let stars = 1; stars <= 5; stars += 1) {
        const starBtn = document.createElement("button");
        starBtn.type = "button";
        starBtn.className = stars <= currentRating ? "star-btn filled" : "star-btn";
        starBtn.textContent = "★";
        starBtn.setAttribute("aria-label", `${stars} bintang`);
        starBtn.setAttribute("aria-pressed", String(stars <= currentRating));
        starBtn.addEventListener("click", async () => {
          const res = await emitWithAck("game:submit-vote", {
            code: room.code,
            targetChefId: dish.chefId,
            stars
          });
          if (!res.ok) {
            showToast(res.error);
            return;
          }
          sound.playPop();
        });
        starBar.appendChild(starBtn);
      }

      const summary = document.createElement("p");
      summary.className = currentRating > 0 ? "star-rating-summary is-rated" : "star-rating-summary";
      summary.textContent =
        currentRating > 0 ? `Ratingmu: ${currentRating}/5 ★` : "Ketuk bintang untuk menilai";

      ratingWrap.append(starBar, summary);
      card.append(plateEl, title, ratingWrap);
    }

    el.votingGallery.appendChild(card);
  }
}

function renderResults(room) {
  const isHost = room.hostId === state.playerId;
  const summary = room.roundSummary;
  el.resultsRoundNum.textContent = String(room.round);
  el.resultsOrderText.textContent = summary?.order || room.currentOrder;

  el.nextRoundBtn.hidden = !isHost;
  el.nextRoundBtn.textContent = room.round >= room.maxRounds ? "Lihat Juara Akhir" : "Ronde Berikutnya";
  el.resultsGuestWait.hidden = isHost;

  const bonuses = summary?.ingredientBonuses || [];
  el.resultsBonuses.hidden = bonuses.length === 0;
  el.resultsBonusList.innerHTML = "";
  for (const bonus of bonuses) {
    const li = document.createElement("li");
    li.className = "bonus-item";
    const text = document.createElement("span");
    text.textContent = `${bonus.playerName} (${bonus.ingredientPrompt}) dipakai di "${bonus.winningDishName}"`;
    const pts = document.createElement("strong");
    pts.textContent = `+${bonus.points} pts`;
    li.append(text, pts);
    el.resultsBonusList.appendChild(li);
  }

  const ingredientMap = new Map(room.ingredients.map((ing) => [ing.id, ing]));
  el.resultsGallery.innerHTML = "";
  for (const dish of summary?.dishes || []) {
    const card = document.createElement("article");
    card.className = dish.isWinner ? "card dish-card winner-card" : "card dish-card";

    if (dish.isWinner) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Pemenang Ronde!";
      card.appendChild(badge);
    }

    const plateEl = document.createElement("div");
    renderPlatePreview(plateEl, dish, ingredientMap);

    const title = document.createElement("h3");
    title.className = "dish-title";
    title.textContent = dish.name;

    const chef = document.createElement("p");
    chef.className = "muted small-text";
    chef.textContent = `Koki: ${dish.chefName}`;

    const votes = document.createElement("p");
    votes.className = "vote-count";
    votes.textContent = `★ ${dish.averageRating.toFixed(1)} (${dish.totalStars} bintang • +${dish.ratingPoints} pts)`;

    const seenIngIds = new Set();
    const usedLabels = [];
    for (const item of dish.items || []) {
      if (seenIngIds.has(item.ingredientId)) continue;
      seenIngIds.add(item.ingredientId);
      const ing = ingredientMap.get(item.ingredientId);
      if (ing) {
        usedLabels.push(`${ing.prompt} (${ing.authorName})`);
      }
    }

    card.append(plateEl, title, chef, votes);
    if (usedLabels.length > 0) {
      const usedEl = document.createElement("p");
      usedEl.className = "muted small-text";
      usedEl.textContent = `Bahan: ${usedLabels.join(", ")}`;
      card.appendChild(usedEl);
    }
    el.resultsGallery.appendChild(card);
  }

  renderLeaderboard(el.resultsLeaderboard, room.leaderboard);
}

function renderGameOver(room) {
  const isHost = room.hostId === state.playerId;
  const topScore = room.leaderboard[0]?.score ?? 0;
  const winners = room.leaderboard.filter((p) => p.score === topScore);
  const winnerNames = winners.map((w) => w.name).join(" & ");
  el.winnerHeadline.textContent = winnerNames
    ? `Juara Dapur Kacau: ${winnerNames} (${topScore} pts)`
    : "Permainan Selesai!";

  el.playAgainBtn.hidden = !isHost;
  el.gameoverGuestWait.hidden = isHost;
  renderLeaderboard(el.gameoverLeaderboard, room.leaderboard);
}

function renderRoom(room) {
  const prevPhase = state.lastPhase;
  state.room = room;
  if (room.phase !== prevPhase) {
    state.lastPhase = room.phase;
    state.lastTickKey = null;
    if (room.phase === "ORDER_REVEAL") {
      sound.playOrderBell();
    } else if (room.phase === "RESULTS" || room.phase === "GAME_OVER") {
      sound.playFanfare();
    }
  }
  el.roomPill.hidden = false;
  el.topbarRoomCode.textContent = room.code;
  el.topbarRound.textContent =
    room.phase === "LOBBY" ? "Lobi" : `Ronde ${room.round}/${room.maxRounds}`;

  showView(room.phase);

  switch (room.phase) {
    case "LOBBY":
      renderLobby(room);
      break;
    case "DRAWING":
      renderDrawing(room);
      break;
    case "ORDER_REVEAL":
      renderOrderReveal(room);
      break;
    case "PLATING":
      renderPlating(room);
      break;
    case "VOTING":
      renderVoting(room);
      break;
    case "RESULTS":
      renderResults(room);
      break;
    case "GAME_OVER":
      renderGameOver(room);
      break;
    default:
      showView("HOME");
  }
}

function updateTimerLoop() {
  const room = state.room;
  if (room && room.phaseEndsAt && PHASE_TOTAL_MS[room.phase]) {
    const remaining = Math.max(0, room.phaseEndsAt - Date.now());
    const secondsLeft = Math.ceil(remaining / 1000);
    const total = PHASE_TOTAL_MS[room.phase];
    const pct = Math.max(0, Math.min(100, (remaining / total) * 100));
    el.timerBarWrap.hidden = false;
    el.timerPhaseLabel.textContent = PHASE_LABELS[room.phase] || room.phase;
    el.timerSeconds.textContent = `${secondsLeft}d`;
    el.timerFill.style.setProperty("--timer-progress", `${pct.toFixed(1)}%`);

    if (
      (room.phase === "DRAWING" || room.phase === "PLATING" || room.phase === "VOTING") &&
      secondsLeft >= 1 &&
      secondsLeft <= 5
    ) {
      const tickKey = `${room.code}:${room.round}:${room.phase}:${secondsLeft}`;
      if (state.lastTickKey !== tickKey) {
        state.lastTickKey = tickKey;
        sound.playTick();
      }
    }
  } else {
    el.timerBarWrap.hidden = true;
  }
  window.requestAnimationFrame(updateTimerLoop);
}

el.rulesBtn.addEventListener("click", () => {
  sound.playClick();
  if (typeof el.rulesDialog.showModal === "function") {
    el.rulesDialog.showModal();
  }
});

el.createRoomForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = el.createName.value.trim();
  if (!name) return;
  const res = await emitWithAck("room:create", { name });
  if (!res.ok) {
    showToast(res.error);
    return;
  }
  sound.playSuccess();
  state.playerId = res.playerId;
  const url = new URL(window.location.href);
  url.searchParams.set("room", res.code);
  window.history.replaceState({}, "", url);
});

el.joinRoomForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = el.joinName.value.trim();
  const code = el.joinCode.value.trim().toUpperCase();
  if (!name || !code) return;
  const res = await emitWithAck("room:join", { code, name });
  if (!res.ok) {
    showToast(res.error);
    return;
  }
  sound.playSuccess();
  state.playerId = res.playerId;
});

el.copyInviteBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const inviteUrl = `${window.location.origin}/?room=${state.room.code}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    showToast("Link undangan disalin!");
  } catch {
    showToast(`Kode ruangan: ${state.room.code}`);
  }
});

el.maxRoundsSelect.addEventListener("change", async () => {
  if (!state.room) return;
  const res = await emitWithAck("room:config", {
    code: state.room.code,
    maxRounds: Number(el.maxRoundsSelect.value)
  });
  if (!res.ok) showToast(res.error);
});

el.addBotBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const res = await emitWithAck("room:add-bot", { code: state.room.code });
  if (!res.ok) showToast(res.error);
});

el.startGameBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const res = await emitWithAck("game:start", { code: state.room.code });
  if (!res.ok) showToast(res.error);
});

el.submitDrawingBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const ingredientName = el.ingredientNameInput.value.trim();
  if (!ingredientName) {
    showToast("Beri nama bahan masakanmu dulu!");
    el.ingredientNameInput.focus();
    return;
  }
  const currentCount = state.room.myDrawingsCount || 0;
  const imageData = drawCanvas.exportDataUrl();
  const res = await emitWithAck("game:submit-drawing", {
    code: state.room.code,
    imageData,
    name: ingredientName
  });
  if (!res.ok) {
    showToast(res.error);
    return;
  }
  sound.playSuccess();
  if (currentCount === 0) {
    showToast("Bahan 1 tersimpan! Sekarang gambar bahan ke-2.");
  }
});

el.submitDishBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const res = await emitWithAck("game:submit-dish", {
    code: state.room.code,
    name: el.dishNameInput.value.trim(),
    items: plateEditor.exportItems()
  });
  if (!res.ok) {
    showToast(res.error);
    return;
  }
  sound.playSuccess();
});

el.nextRoundBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const res = await emitWithAck("game:next", { code: state.room.code });
  if (!res.ok) showToast(res.error);
});

el.playAgainBtn.addEventListener("click", async () => {
  if (!state.room) return;
  const res = await emitWithAck("game:play-again", { code: state.room.code });
  if (!res.ok) showToast(res.error);
});

socket.on("connect", () => {
  state.playerId = socket.id;
});

socket.on("room:state", (room) => {
  renderRoom(room);
});

socket.on("host:disconnected", () => {
  state.room = null;
  state.playerId = null;
  state.lastPhase = null;
  state.lastTickKey = null;
  el.roomPill.hidden = true;
  el.timerBarWrap.hidden = true;
  showView("HOME");
  showToast("Host menutup ruangan. Kembali ke beranda.");
});

socket.on("transport:warning", (message) => {
  if (message) showToast(message);
});

socket.on("disconnect", () => {
  showToast("Koneksi terputus. Mencoba menyambung ulang...");
});

const params = new URLSearchParams(window.location.search);
const prefillRoom = params.get("room");
if (prefillRoom) {
  el.joinCode.value = prefillRoom.trim().toUpperCase().slice(0, 4);
}

initAudioControls();
initDrawingTools();
initPlateControls();
showView("HOME");
window.requestAnimationFrame(updateTimerLoop);
