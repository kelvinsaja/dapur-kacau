import { GameManager } from "/js/engine/game-machine.js";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

const HOST_OPEN_TIMEOUT_MS = 4000;
const GUEST_CONNECT_TIMEOUT_MS = 10000;
const GUEST_REQUEST_TIMEOUT_MS = 10000;

const GUEST_ALLOWED_EVENTS = new Set([
  "room:join",
  "game:submit-drawing",
  "game:submit-dish",
  "game:submit-vote"
]);

function respond(ack, payload) {
  if (typeof ack === "function") {
    ack(payload);
  }
}

function makeHostId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `host-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `host-${Math.random().toString(36).slice(2, 10)}`;
}

function peerIdForRoom(code) {
  return `dapur-kacau-${String(code).trim().toLowerCase()}`;
}

export function createP2PTransport() {
  const listeners = new Map();
  const guestConnections = new Map();
  const pendingAcks = new Map();

  let mode = null;
  let localId = null;
  let roomCode = null;
  let manager = null;
  let peer = null;
  let hostConn = null;
  let guestJoined = false;
  let reqSeq = 0;

  function on(event, fn) {
    if (!listeners.has(event)) {
      listeners.set(event, new Set());
    }
    listeners.get(event).add(fn);
  }

  function emitLocal(event, ...args) {
    const handlers = listeners.get(event);
    if (!handlers) return;
    for (const fn of handlers) {
      fn(...args);
    }
  }

  function cleanup() {
    for (const entry of pendingAcks.values()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: "Koneksi ditutup." });
    }
    pendingAcks.clear();

    for (const conn of guestConnections.values()) {
      try {
        conn.close();
      } catch {
        // ignore close errors
      }
    }
    guestConnections.clear();

    if (hostConn) {
      try {
        hostConn.close();
      } catch {
        // ignore close errors
      }
      hostConn = null;
    }

    if (peer) {
      try {
        peer.destroy();
      } catch {
        // ignore destroy errors
      }
      peer = null;
    }

    if (manager) {
      for (const room of manager.rooms.values()) {
        manager._clearTimer(room);
      }
      manager = null;
    }

    mode = null;
    localId = null;
    roomCode = null;
    guestJoined = false;
  }

  function broadcastState(code) {
    if (!manager || !code || !manager.rooms.has(code)) return;

    if (localId) {
      try {
        emitLocal("room:state", manager.getRoomSnapshot(code, localId));
      } catch {
        // ignore if room was removed
      }
    }

    for (const [guestId, conn] of guestConnections.entries()) {
      if (!conn || !conn.open) continue;
      try {
        conn.send({
          type: "state",
          room: manager.getRoomSnapshot(code, guestId)
        });
      } catch {
        // ignore send failure on closing channel
      }
    }
  }

  function dispatchHostAction(senderId, event, payload = {}) {
    const code = payload?.code || roomCode;
    try {
      switch (event) {
        case "room:join": {
          const room = manager.joinRoom(code, senderId, payload?.name);
          return { ok: true, code: room.code, playerId: senderId };
        }
        case "room:add-bot": {
          const bot = manager.addBot(code, senderId);
          return { ok: true, bot };
        }
        case "room:remove-bot": {
          manager.removeBot(code, senderId, payload?.botId);
          return { ok: true };
        }
        case "room:config": {
          manager.setMaxRounds(code, senderId, payload?.maxRounds);
          return { ok: true };
        }
        case "game:start": {
          manager.startGame(code, senderId);
          return { ok: true };
        }
        case "game:submit-drawing": {
          manager.submitDrawing(code, senderId, {
            imageData: payload?.imageData ?? payload?.dataUrl,
            name: payload?.name
          });
          return { ok: true };
        }
        case "game:submit-dish": {
          manager.submitDish(code, senderId, {
            name: payload?.name,
            items: payload?.items
          });
          return { ok: true };
        }
        case "game:submit-vote": {
          manager.submitVote(code, senderId, payload?.targetChefId, payload?.stars);
          return { ok: true };
        }
        case "game:next": {
          manager.nextStep(code, senderId);
          return { ok: true };
        }
        case "game:play-again": {
          manager.returnToLobby(code, senderId);
          return { ok: true };
        }
        default:
          return { ok: false, error: `Aksi tidak dikenal: ${event}` };
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  function handleIncomingGuestConnection(conn) {
    const guestId = conn.peer;
    guestConnections.set(guestId, conn);

    conn.on("data", (msg) => {
      if (!manager || !msg || msg.type !== "req") return;
      const res = GUEST_ALLOWED_EVENTS.has(msg.event)
        ? dispatchHostAction(guestId, msg.event, msg.payload)
        : { ok: false, error: "Hanya host yang dapat melakukan aksi ini." };

      if (conn.open) {
        try {
          conn.send({ type: "ack", reqId: msg.reqId, res });
        } catch {
          // ignore send errors
        }
      }

      if (res.ok && roomCode) {
        broadcastState(roomCode);
      }
    });

    const handleGuestLeave = () => {
      if (guestConnections.get(guestId) !== conn) return;
      guestConnections.delete(guestId);
      if (manager && roomCode) {
        manager.handleDisconnect(guestId);
        broadcastState(roomCode);
      }
    };

    conn.on("close", handleGuestLeave);
    conn.on("error", handleGuestLeave);
  }

  function handleHostCreate(payload, ack) {
    cleanup();
    mode = "host";
    localId = makeHostId();
    emitLocal("connect");

    manager = new GameManager({
      onStateChange: (code) => broadcastState(code)
    });

    let room;
    try {
      room = manager.createRoom(localId, payload?.name);
    } catch (err) {
      cleanup();
      respond(ack, { ok: false, error: err.message });
      return;
    }

    roomCode = room.code;
    const successPayload = { ok: true, code: room.code, playerId: localId };

    if (typeof window === "undefined" || typeof window.Peer !== "function") {
      emitLocal("transport:warning", "Mode online P2P tidak tersedia. Kamu tetap bisa main dengan Bot.");
      respond(ack, successPayload);
      return;
    }

    let settled = false;
    let hostPeer;

    const finish = (warningMessage = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(openTimer);
      if (warningMessage) {
        emitLocal("transport:warning", warningMessage);
      }
      respond(ack, successPayload);
    };

    const openTimer = setTimeout(() => {
      finish("Server sinyal P2P lambat. Ruangan tetap aktif untuk main bersama Bot.");
    }, HOST_OPEN_TIMEOUT_MS);

    try {
      hostPeer = new window.Peer(peerIdForRoom(room.code), {
        config: { iceServers: ICE_SERVERS }
      });
      peer = hostPeer;
    } catch {
      finish("Gagal membuka sinyal P2P. Ruangan tetap aktif untuk main bersama Bot.");
      return;
    }

    hostPeer.on("open", () => {
      if (peer !== hostPeer) return;
      finish();
    });

    hostPeer.on("connection", (conn) => {
      if (peer !== hostPeer) return;
      handleIncomingGuestConnection(conn);
    });

    hostPeer.on("error", () => {
      if (peer !== hostPeer) return;
      finish("Sinyal P2P bermasalah. Ruangan tetap aktif untuk main bersama Bot.");
    });
  }

  function sendGuestRequest(event, payload, ack) {
    if (!hostConn || !hostConn.open) {
      respond(ack, { ok: false, error: "Koneksi ke Host terputus." });
      return;
    }

    const reqId = ++reqSeq;
    const timer = setTimeout(() => {
      if (!pendingAcks.has(reqId)) return;
      pendingAcks.delete(reqId);
      respond(ack, { ok: false, error: "Host tidak merespons." });
    }, GUEST_REQUEST_TIMEOUT_MS);

    pendingAcks.set(reqId, {
      timer,
      resolve: (res) => respond(ack, res)
    });

    try {
      hostConn.send({ type: "req", reqId, event, payload });
    } catch {
      clearTimeout(timer);
      pendingAcks.delete(reqId);
      respond(ack, { ok: false, error: "Gagal mengirim data ke Host." });
    }
  }

  function handleGuestJoin(payload, ack) {
    const code = String(payload?.code || "").trim().toUpperCase();
    if (!code) {
      respond(ack, { ok: false, error: "Kode ruangan tidak valid." });
      return;
    }

    cleanup();

    if (typeof window === "undefined" || typeof window.Peer !== "function") {
      respond(ack, { ok: false, error: "PeerJS tidak tersedia. Periksa koneksi internet." });
      return;
    }

    mode = "guest";
    roomCode = code;

    let settled = false;
    let guestPeer;

    const failJoin = (errorMessage = "Ruangan tidak ditemukan atau Host tidak aktif.") => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      cleanup();
      respond(ack, { ok: false, error: errorMessage });
    };

    const connectTimer = setTimeout(() => {
      failJoin();
    }, GUEST_CONNECT_TIMEOUT_MS);

    try {
      guestPeer = new window.Peer(undefined, {
        config: { iceServers: ICE_SERVERS }
      });
      peer = guestPeer;
    } catch {
      failJoin();
      return;
    }

    guestPeer.on("open", (myPeerId) => {
      if (peer !== guestPeer) return;
      localId = myPeerId;
      emitLocal("connect");

      const conn = guestPeer.connect(peerIdForRoom(code), { reliable: true });
      hostConn = conn;

      conn.on("open", () => {
        if (hostConn !== conn) return;
        sendGuestRequest("room:join", { code, name: payload?.name }, (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(connectTimer);
          if (!res || !res.ok) {
            cleanup();
            respond(ack, res || { ok: false, error: "Gagal bergabung ke ruangan." });
            return;
          }
          guestJoined = true;
          respond(ack, res);
        });
      });

      conn.on("data", (msg) => {
        if (!msg) return;
        if (msg.type === "ack" && pendingAcks.has(msg.reqId)) {
          const entry = pendingAcks.get(msg.reqId);
          pendingAcks.delete(msg.reqId);
          clearTimeout(entry.timer);
          entry.resolve(msg.res);
          return;
        }
        if (msg.type === "state" && msg.room) {
          emitLocal("room:state", msg.room);
        }
      });

      conn.on("close", () => {
        if (hostConn !== conn) return;
        if (!settled) {
          failJoin();
          return;
        }
        if (guestJoined) {
          cleanup();
          emitLocal("host:disconnected");
        }
      });

      conn.on("error", () => {
        if (hostConn !== conn) return;
        if (!settled) {
          failJoin();
        }
      });
    });

    guestPeer.on("error", () => {
      if (peer !== guestPeer) return;
      if (!settled) {
        failJoin();
      }
    });
  }

  function emit(event, payload = {}, ack) {
    if (event === "room:create") {
      handleHostCreate(payload, ack);
      return;
    }

    if (event === "room:join") {
      handleGuestJoin(payload, ack);
      return;
    }

    if (mode === "host" && manager) {
      const res = dispatchHostAction(localId, event, payload);
      respond(ack, res);
      if (res.ok && roomCode) {
        broadcastState(roomCode);
      }
      return;
    }

    if (mode === "guest") {
      sendGuestRequest(event, payload, ack);
      return;
    }

    respond(ack, { ok: false, error: "Belum terhubung ke ruangan." });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      cleanup();
    });
  }

  return {
    get id() {
      return localId;
    },
    on,
    emit
  };
}
