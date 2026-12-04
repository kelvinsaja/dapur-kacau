import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server } from "socket.io";
import { GameManager } from "./game-machine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "..", "public");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e6
});

app.use(express.static(publicDir));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

function broadcastRoomState(code) {
  const room = gameManager.rooms.get(code);
  if (!room) return;
  for (const player of room.players) {
    if (player.isBot) continue;
    const socket = io.sockets.sockets.get(player.id);
    if (socket) {
      socket.emit("room:state", gameManager.getRoomSnapshot(code, player.id));
    }
  }
}

const gameManager = new GameManager({
  onStateChange: broadcastRoomState
});

function respond(ack, payload) {
  if (typeof ack === "function") {
    ack(payload);
  }
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ name } = {}, ack) => {
    try {
      const room = gameManager.createRoom(socket.id, name);
      socket.join(room.code);
      respond(ack, { ok: true, code: room.code, playerId: socket.id });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("room:join", ({ code, name } = {}, ack) => {
    try {
      const room = gameManager.joinRoom(code, socket.id, name);
      socket.join(room.code);
      respond(ack, { ok: true, code: room.code, playerId: socket.id });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("room:add-bot", ({ code } = {}, ack) => {
    try {
      const bot = gameManager.addBot(code, socket.id);
      respond(ack, { ok: true, bot });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("room:remove-bot", ({ code, botId } = {}, ack) => {
    try {
      gameManager.removeBot(code, socket.id, botId);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("room:config", ({ code, maxRounds } = {}, ack) => {
    try {
      gameManager.setMaxRounds(code, socket.id, maxRounds);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:start", ({ code } = {}, ack) => {
    try {
      gameManager.startGame(code, socket.id);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:submit-drawing", ({ code, dataUrl } = {}, ack) => {
    try {
      gameManager.submitDrawing(code, socket.id, dataUrl);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:submit-dish", ({ code, name, items } = {}, ack) => {
    try {
      gameManager.submitDish(code, socket.id, { name, items });
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:submit-vote", ({ code, targetChefId } = {}, ack) => {
    try {
      gameManager.submitVote(code, socket.id, targetChefId);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:next", ({ code } = {}, ack) => {
    try {
      gameManager.nextStep(code, socket.id);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("game:play-again", ({ code } = {}, ack) => {
    try {
      gameManager.returnToLobby(code, socket.id);
      respond(ack, { ok: true });
    } catch (err) {
      respond(ack, { ok: false, error: err.message });
    }
  });

  socket.on("disconnect", () => {
    gameManager.handleDisconnect(socket.id);
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Dapur Kacau berjalan di http://localhost:${port}`);
});
