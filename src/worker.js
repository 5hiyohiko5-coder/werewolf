import {
  GameError,
  addPlayer,
  backToLobby,
  beginVote,
  createState,
  forceNight,
  forceVote,
  publicView,
  startGame,
  submitNightAction,
  submitVote,
} from "./game.js";
import { HTML } from "./html.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
};
const ROOM_TTL_MS = 24 * 3600000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function error(message, status = 400) {
  return json({ error: message }, status);
}

function randomToken(bytes = 24) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function timingSafeEqual(a, b) {
  const [ha, hb] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// ---------- 部屋作成の可否（管理パスワード） ----------
// Cloudflareのシークレット ADMIN_PASSWORD が設定されていれば、
// body.adminPassword の一致が必要（試行回数制限つき）。
// 未設定の間は空欄でも誰でも部屋を作れる（画面デプロイ後〜
// シークレット設定までの移行期間に使えなくならないため）。
async function assertCanCreateRoom(request, env, body) {
  if (!env.ADMIN_PASSWORD) return null;
  if (!(await checkAdminRateLimit(request, env))) {
    return error("試行回数が多すぎます。しばらく待ってください", 429);
  }
  if (!(await timingSafeEqual(body?.adminPassword || "", env.ADMIN_PASSWORD))) {
    return error("管理パスワードが違います", 401);
  }
  return null;
}

async function checkAdminRateLimit(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const bucket = Math.floor(Date.now() / 3600000);
  const key = await sha256(`${ip}:${bucket}`);
  const row = await env.DB.prepare("SELECT attempts FROM admin_attempts WHERE key = ?")
    .bind(key)
    .first();
  if ((row?.attempts ?? 0) >= 20) return false;
  await env.DB.prepare(
    `INSERT INTO admin_attempts (key, attempts, expires_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1`,
  )
    .bind(key, Date.now() + 2 * 3600000)
    .run();
  return true;
}

// ---------- D1アクセス ----------
// 部屋の状態はJSON1行で保持し、versionによる楽観ロックで
// 同時アクセス（全員の夜行動など）を競合なく処理する。

async function getRoomRow(env, roomId) {
  return env.DB.prepare("SELECT * FROM rooms WHERE id = ?").bind(roomId).first();
}

async function deleteRoom(env, roomId) {
  await env.DB.prepare("DELETE FROM rooms WHERE id = ?").bind(roomId).run();
}

// mutate(state, row) が戻り値を返したらそれをレスポンス用データとして使う。
// GameError はそのままエラー応答になる。競合時は最新状態で再実行する。
async function updateRoom(env, roomId, mutate) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await getRoomRow(env, roomId);
    if (!row) return { response: error("部屋が見つかりません", 404) };
    if (row.expires_at <= Date.now()) {
      await deleteRoom(env, roomId);
      return { response: error("この部屋は期限切れで削除されました", 410) };
    }
    const state = JSON.parse(row.state_json);
    let result;
    try {
      result = await mutate(state, row);
    } catch (e) {
      if (e instanceof GameError) return { response: error(e.message, e.status) };
      throw e;
    }
    if (result?.response) return result;
    const updated = await env.DB.prepare(
      "UPDATE rooms SET state_json = ?, version = version + 1 WHERE id = ? AND version = ?",
    )
      .bind(JSON.stringify(state), roomId, row.version)
      .run();
    if ((updated.meta?.changes ?? 0) === 1) return { state, row, result };
    // 競合したので最新状態を取り直して再実行
  }
  return { response: error("混み合っています。もう一度お試しください", 503) };
}

async function readRoom(env, roomId) {
  const row = await getRoomRow(env, roomId);
  if (!row) return { response: error("部屋が見つかりません", 404) };
  if (row.expires_at <= Date.now()) {
    await deleteRoom(env, roomId);
    return { response: error("この部屋は期限切れで削除されました", 410) };
  }
  return { row, state: JSON.parse(row.state_json) };
}

async function isHost(request, row) {
  const token = request.headers.get("x-host-token") || "";
  if (!token) return false;
  return timingSafeEqual(await sha256(token), row.host_token_hash);
}

async function participantPlayerId(request, state) {
  const token = request.headers.get("x-participant-token") || "";
  if (token.length < 20 || token.length > 200) return null;
  const hash = await sha256(token);
  const player = state.players.find((p) => p.tokenHash === hash);
  return player ? player.id : null;
}

async function viewFor(request, state, row) {
  return publicView(state, await participantPlayerId(request, state), {
    isHost: await isHost(request, row),
  });
}

// ---------- API ----------

async function createRoom(request, env) {
  const body = (await readJson(request)) || {};
  const denied = await assertCanCreateRoom(request, env, body);
  if (denied) return denied;
  const roomId = randomToken(18);
  const hostToken = randomToken(32);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO rooms (id, host_token_hash, state_json, version, created_at, expires_at)
     VALUES (?, ?, ?, 0, ?, ?)`,
  )
    .bind(roomId, await sha256(hostToken), JSON.stringify(createState()), now, now + ROOM_TTL_MS)
    .run();
  return json({ roomId, hostToken, expiresAt: now + ROOM_TTL_MS }, 201);
}

async function roomState(request, env, roomId) {
  const found = await readRoom(env, roomId);
  if (found.response) return found.response;
  return json({
    roomId,
    expiresAt: found.row.expires_at,
    ...(await viewFor(request, found.state, found.row)),
  });
}

async function joinRoom(request, env, roomId) {
  const body = await readJson(request);
  const name = cleanText(body?.name, 20);
  if (!name) return error("名前を入力してください");
  const token = request.headers.get("x-participant-token") || "";
  if (token.length < 20 || token.length > 200) {
    return error("参加者情報が不正です。再読み込みしてください");
  }
  const tokenHash = await sha256(token);
  const playerId = randomToken(12);
  const outcome = await updateRoom(env, roomId, (state) => {
    const existing = state.players.find((p) => p.tokenHash === tokenHash);
    if (existing) return { playerId: existing.id, alreadyJoined: true };
    addPlayer(state, { id: playerId, name, tokenHash });
    return { playerId };
  });
  if (outcome.response) return outcome.response;
  return json({ ok: true, playerId: outcome.result.playerId }, 201);
}

async function startRoom(request, env, roomId) {
  const body = await readJson(request);
  if (!body) return error("入力が不正です");
  const outcome = await updateRoom(env, roomId, async (state, row) => {
    if (!(await isHost(request, row))) {
      return { response: error("主催者だけが開始できます", 403) };
    }
    startGame(state, { roles: body.roles, firstNightNoKill: body.firstNightNoKill });
    return { ok: true };
  });
  if (outcome.response) return outcome.response;
  return json({ ok: true });
}

async function nightAction(request, env, roomId) {
  const body = (await readJson(request)) || {};
  const outcome = await updateRoom(env, roomId, async (state) => {
    const playerId = await participantPlayerId(request, state);
    if (!playerId) return { response: error("参加していません", 403) };
    return submitNightAction(state, playerId, {
      targetId: typeof body.targetId === "string" ? body.targetId : null,
      useTrap: Boolean(body.useTrap),
    });
  });
  if (outcome.response) return outcome.response;
  return json({ ok: true, resolved: outcome.result.resolved });
}

async function vote(request, env, roomId) {
  const body = (await readJson(request)) || {};
  const outcome = await updateRoom(env, roomId, async (state) => {
    const playerId = await participantPlayerId(request, state);
    if (!playerId) return { response: error("参加していません", 403) };
    return submitVote(state, playerId, typeof body.targetId === "string" ? body.targetId : null);
  });
  if (outcome.response) return outcome.response;
  return json({ ok: true, resolved: outcome.result.resolved });
}

async function hostCommand(request, env, roomId) {
  const body = (await readJson(request)) || {};
  const outcome = await updateRoom(env, roomId, async (state, row) => {
    if (!(await isHost(request, row))) {
      return { response: error("主催者だけが操作できます", 403) };
    }
    switch (body.command) {
      case "toVote":
        beginVote(state);
        break;
      case "timer": {
        if (state.phase !== "morning") throw new GameError("議論中だけタイマーを使えます", 409);
        const minutes = body.minutes === 5 ? 5 : 3;
        state.timerEndsAt = Date.now() + minutes * 60000;
        break;
      }
      case "force":
        if (state.phase === "night") forceNight(state);
        else forceVote(state);
        break;
      case "rematch":
        if (state.phase !== "ended") throw new GameError("ゲーム終了後に再戦できます", 409);
        backToLobby(state);
        break;
      default:
        return { response: error("不明な操作です") };
    }
    return { ok: true };
  });
  if (outcome.response) return outcome.response;
  return json({ ok: true });
}

async function removeRoom(request, env, roomId) {
  const found = await readRoom(env, roomId);
  if (found.response) return found.response;
  if (!(await isHost(request, found.row))) return error("主催者だけが削除できます", 403);
  await deleteRoom(env, roomId);
  return json({ ok: true });
}

// 初回アクセス時にテーブルを作るので、Gitからの自動デプロイでも
// 本番D1に手でスキーマを流す必要がない。
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, host_token_hash TEXT NOT NULL,
        state_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_attempts (
        key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL)`),
      env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_rooms_expires ON rooms(expires_at)"),
    ]).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) await ensureSchema(env);
      if (url.pathname === "/api/rooms" && request.method === "POST") {
        return createRoom(request, env);
      }
      const match = url.pathname.match(
        /^\/api\/rooms\/([A-Za-z0-9_-]+)(?:\/(state|join|start|action|vote|host))?$/,
      );
      if (match) {
        const [, roomId, action] = match;
        if (!action && request.method === "DELETE") return removeRoom(request, env, roomId);
        if (action === "state" && request.method === "GET") return roomState(request, env, roomId);
        if (action === "join" && request.method === "POST") return joinRoom(request, env, roomId);
        if (action === "start" && request.method === "POST") return startRoom(request, env, roomId);
        if (action === "action" && request.method === "POST") return nightAction(request, env, roomId);
        if (action === "vote" && request.method === "POST") return vote(request, env, roomId);
        if (action === "host" && request.method === "POST") return hostCommand(request, env, roomId);
        return error("見つかりません", 404);
      }
      if (url.pathname.startsWith("/api/")) return error("見つかりません", 404);
      return new Response(HTML, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-robots-tag": "noindex, nofollow",
          "referrer-policy": "no-referrer",
          "content-security-policy":
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'",
        },
      });
    } catch (e) {
      console.error(e);
      return error("サーバーエラーが発生しました", 500);
    }
  },

  async scheduled(_event, env) {
    await ensureSchema(env);
    const now = Date.now();
    const expired = await env.DB.prepare("SELECT id FROM rooms WHERE expires_at <= ?")
      .bind(now)
      .all();
    for (const room of expired.results) await deleteRoom(env, room.id);
    await env.DB.prepare("DELETE FROM admin_attempts WHERE expires_at <= ?").bind(now).run();
  },
};
