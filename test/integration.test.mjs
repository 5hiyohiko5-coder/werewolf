import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import worker from "../src/worker.js";
import { HTML } from "../src/html.js";

// Workerが使うSQLだけを処理するD1モック
class MockStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql.replace(/\s+/g, " ").trim();
    this.args = [];
  }
  bind(...args) {
    this.args = args;
    return this;
  }
  async first() {
    const { sql, args, db } = this;
    if (sql.startsWith("SELECT * FROM rooms WHERE id = ?")) {
      return db.rooms.get(args[0]) || null;
    }
    if (sql.startsWith("SELECT attempts FROM admin_attempts")) {
      const row = db.adminAttempts.get(args[0]);
      return row ? { attempts: row.attempts } : null;
    }
    throw new Error(`mock first() not implemented: ${sql}`);
  }
  async all() {
    const { sql, args, db } = this;
    if (sql.startsWith("SELECT id FROM rooms WHERE expires_at <=")) {
      return {
        results: [...db.rooms.values()]
          .filter((r) => r.expires_at <= args[0])
          .map((r) => ({ id: r.id })),
      };
    }
    throw new Error(`mock all() not implemented: ${sql}`);
  }
  async run() {
    const { sql, args, db } = this;
    if (sql.startsWith("CREATE TABLE") || sql.startsWith("CREATE INDEX")) {
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith("INSERT INTO rooms")) {
      const [id, host_token_hash, state_json, created_at, expires_at] = args;
      db.rooms.set(id, { id, host_token_hash, state_json, version: 0, created_at, expires_at });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE rooms SET state_json")) {
      const [state_json, id, version] = args;
      const row = db.rooms.get(id);
      if (!row || row.version !== version) return { meta: { changes: 0 } };
      row.state_json = state_json;
      row.version += 1;
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM rooms WHERE id = ?")) {
      return { meta: { changes: db.rooms.delete(args[0]) ? 1 : 0 } };
    }
    if (sql.startsWith("INSERT INTO admin_attempts")) {
      const [key, expires_at] = args;
      const row = db.adminAttempts.get(key);
      if (row) row.attempts += 1;
      else db.adminAttempts.set(key, { attempts: 1, expires_at });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("DELETE FROM admin_attempts")) {
      for (const [k, v] of db.adminAttempts) {
        if (v.expires_at <= args[0]) db.adminAttempts.delete(k);
      }
      return { meta: { changes: 0 } };
    }
    throw new Error(`mock run() not implemented: ${sql}`);
  }
}

class MockDB {
  constructor() {
    this.rooms = new Map();
    this.adminAttempts = new Map();
  }
  prepare(sql) {
    return new MockStatement(this, sql);
  }
  async batch(statements) {
    const out = [];
    for (const s of statements) out.push(await s.run());
    return out;
  }
}

function makeEnv(extra = {}) {
  return { DB: new MockDB(), ...extra };
}

async function call(env, method, path, { body, participant, host } = {}) {
  const headers = { "content-type": "application/json" };
  if (participant) headers["x-participant-token"] = participant;
  if (host) headers["x-host-token"] = host;
  const res = await worker.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

const token = (i) => `participant-token-${String(i).padStart(10, "0")}`;

async function createRoomWithPlayers(env, n) {
  const created = await call(env, "POST", "/api/rooms", { body: {} });
  assert.equal(created.status, 201, "パスワードなしで部屋が作れる");
  const { roomId, hostToken } = created.data;
  const players = [];
  for (let i = 0; i < n; i++) {
    const joined = await call(env, "POST", `/api/rooms/${roomId}/join`, {
      body: { name: `プレイヤー${i + 1}` },
      participant: token(i),
    });
    assert.equal(joined.status, 201);
    players.push({ token: token(i), id: joined.data.playerId });
  }
  return { roomId, hostToken, players };
}

async function stateFor(env, roomId, player) {
  const r = await call(env, "GET", `/api/rooms/${roomId}/state`, { participant: player.token });
  assert.equal(r.status, 200);
  return r.data;
}

test("HTMLのインラインスクリプトが構文エラーなく、noindexが付く", async () => {
  const scripts = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  new vm.Script(scripts[0]); // 構文エラーなら例外
  const env = makeEnv();
  const res = await worker.fetch(new Request("http://localhost/"), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("x-robots-tag"), /noindex/);
  assert.match(await res.text(), /<title>人狼<\/title>/);
});

test("トップ画面に管理パスワード欄があり、保存せず、503は自動再送する", () => {
  assert.match(HTML, /id="adminPassword" type="password"/);
  assert.match(HTML, /adminPassword: \$\("adminPassword"\)\.value/);
  assert.doesNotMatch(HTML, /localStorage\.(setItem|getItem)\([^)]*[Pp]assword/);
  assert.match(HTML, /res\.status !== 503 \|\| attempt >= 3/);
});

test("部屋作成〜参加〜開始、秘匿性、権限", async () => {
  const env = makeEnv();
  const { roomId, hostToken, players } = await createRoomWithPlayers(env, 6);

  // 同名は弾かれる
  const dup = await call(env, "POST", `/api/rooms/${roomId}/join`, {
    body: { name: "プレイヤー1" },
    participant: token(99),
  });
  assert.equal(dup.status, 400);

  // 主催者以外は開始できない
  const denied = await call(env, "POST", `/api/rooms/${roomId}/start`, {
    body: { roles: { citizen: 2, wolf: 1, seer: 1, medium: 1, knight: 1 } },
    participant: players[0].token,
  });
  assert.equal(denied.status, 403);

  const started = await call(env, "POST", `/api/rooms/${roomId}/start`, {
    body: { roles: { citizen: 2, wolf: 1, seer: 1, medium: 1, knight: 1 }, firstNightNoKill: true },
    host: hostToken,
  });
  assert.equal(started.status, 200);

  // 秘匿性: 各プレイヤーの取得データに他人の役職が含まれない
  const states = [];
  for (const p of players) states.push(await stateFor(env, roomId, p));
  const rolesByPlayer = new Map(states.map((s) => [s.me.id, s.me.role]));
  for (const s of states) {
    assert.equal(s.phase, "night");
    for (const entry of s.players) {
      assert.equal("role" in entry, false, "playersに役職が漏れている");
      assert.equal("roleName" in entry, false);
    }
    assert.equal(s.winner, null);
    // me の中身に、自分の役職以外の役職IDが現れない（knownWolvesは人狼/メンタリストのみ）
    const meJson = JSON.stringify(s.me);
    for (const [otherId, otherRole] of rolesByPlayer) {
      if (otherId === s.me.id || otherRole === s.me.role) continue;
      if (s.me.knownWolves && (otherRole === "wolf" || otherRole === "legendary")) continue;
      assert.ok(!meJson.includes(`"${otherRole}"`), `meに他人の役職 ${otherRole} が漏れている`);
    }
  }
  // 観戦者（未参加）には me がない
  const spectator = await call(env, "GET", `/api/rooms/${roomId}/state`, {});
  assert.equal(spectator.data.me, null);
  assert.ok(spectator.data.players.every((e) => !("role" in e)));

  // 進行中は新規参加できない
  const late = await call(env, "POST", `/api/rooms/${roomId}/join`, {
    body: { name: "遅刻者" },
    participant: token(50),
  });
  assert.equal(late.status, 409);
});

test("API経由でフルゲームが勝敗確定まで進み、再戦できる", async () => {
  const env = makeEnv();
  const { roomId, hostToken, players } = await createRoomWithPlayers(env, 10);
  await call(env, "POST", `/api/rooms/${roomId}/start`, {
    body: {
      roles: { citizen: 3, wolf: 2, seer: 1, medium: 1, knight: 1, psycho: 1, bomber: 1 },
      firstNightNoKill: true,
    },
    host: hostToken,
  });

  let guard = 0;
  let phase = "night";
  while (phase !== "ended" && guard++ < 100) {
    const hostState = (await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken })).data;
    phase = hostState.phase;
    if (phase === "night") {
      for (const p of players) {
        const s = await stateFor(env, roomId, p);
        if (s.phase !== "night" || !s.me.alive) continue;
        const others = s.players.filter((x) => x.alive && x.id !== s.me.id);
        const dead = s.players.filter((x) => !x.alive);
        let body = {};
        if (s.me.role === "bomber") body = { useTrap: !s.me.bomberUsed && s.day === 2 };
        else if (s.me.role === "medium" || s.me.role === "darkmedium") {
          body = { targetId: dead[0]?.id || null };
        } else if (["wolf", "legendary", "seer", "knight", "cosplayer", "paparazzi"].includes(s.me.role)) {
          const knownWolfIds = (s.me.knownWolves || []).map((w) => w.id);
          const cands = others.filter((x) => !knownWolfIds.includes(x.id) || s.me.role === "seer");
          body = { targetId: (cands[0] || others[0]).id };
        }
        const r = await call(env, "POST", `/api/rooms/${roomId}/action`, {
          body, participant: p.token,
        });
        assert.equal(r.status, 200, `night action by ${s.me.role}: ${JSON.stringify(r.data)}`);
      }
    } else if (phase === "morning") {
      const r = await call(env, "POST", `/api/rooms/${roomId}/host`, {
        body: { command: "toVote" }, host: hostToken,
      });
      assert.equal(r.status, 200);
    } else if (phase === "vote" || phase === "runoff") {
      for (const p of players) {
        const s = await stateFor(env, roomId, p);
        if ((s.phase !== "vote" && s.phase !== "runoff") || !s.me.alive) continue;
        const cands = s.players.filter((x) => x.alive && x.id !== s.me.id &&
          (s.phase !== "runoff" || s.runoffCandidates.includes(x.id)));
        const r = await call(env, "POST", `/api/rooms/${roomId}/vote`, {
          body: { targetId: cands[0].id }, participant: p.token,
        });
        assert.equal(r.status, 200, `vote: ${JSON.stringify(r.data)}`);
      }
    }
  }
  assert.equal(phase, "ended");
  const final = (await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken })).data;
  assert.ok(final.winner.team === "village" || final.winner.team === "wolf");
  assert.ok(final.players.every((p) => p.roleName), "終了後は全役職公開");

  // 再戦: ロビーに戻り、同じメンバーで再開できる
  const rematch = await call(env, "POST", `/api/rooms/${roomId}/host`, {
    body: { command: "rematch" }, host: hostToken,
  });
  assert.equal(rematch.status, 200);
  const lobby = (await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken })).data;
  assert.equal(lobby.phase, "lobby");
  assert.equal(lobby.players.length, 10);
  const restart = await call(env, "POST", `/api/rooms/${roomId}/start`, {
    body: { roles: { citizen: 5, wolf: 2, seer: 1, knight: 1, psycho: 1 } },
    host: hostToken,
  });
  assert.equal(restart.status, 200);
});

test("主催者の強制進行で未入力者がいても進む", async () => {
  const env = makeEnv();
  const { roomId, hostToken, players } = await createRoomWithPlayers(env, 5);
  await call(env, "POST", `/api/rooms/${roomId}/start`, {
    body: { roles: { citizen: 3, wolf: 1, seer: 1 } },
    host: hostToken,
  });
  // 誰も入力せず強制進行 -> 朝
  let r = await call(env, "POST", `/api/rooms/${roomId}/host`, {
    body: { command: "force" }, host: hostToken,
  });
  assert.equal(r.status, 200);
  let s = (await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken })).data;
  assert.equal(s.phase, "morning");
  await call(env, "POST", `/api/rooms/${roomId}/host`, {
    body: { command: "toVote" }, host: hostToken,
  });
  // 1人だけ投票して強制進行 -> その票で処刑
  const voter = await stateFor(env, roomId, players[0]);
  const target = voter.players.find((x) => x.id !== voter.me.id);
  await call(env, "POST", `/api/rooms/${roomId}/vote`, {
    body: { targetId: target.id }, participant: players[0].token,
  });
  r = await call(env, "POST", `/api/rooms/${roomId}/host`, {
    body: { command: "force" }, host: hostToken,
  });
  assert.equal(r.status, 200);
  s = (await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken })).data;
  assert.equal(s.lastExecution.playerId, target.id);
});

test("期限切れ部屋は410で削除され、cronでも掃除される", async () => {
  const env = makeEnv();
  const { roomId, hostToken } = await createRoomWithPlayers(env, 4);
  env.DB.rooms.get(roomId).expires_at = Date.now() - 1;
  const r = await call(env, "GET", `/api/rooms/${roomId}/state`, { host: hostToken });
  assert.equal(r.status, 410);
  assert.equal(env.DB.rooms.has(roomId), false);

  const second = await createRoomWithPlayers(env, 4);
  env.DB.rooms.get(second.roomId).expires_at = Date.now() - 1;
  await worker.scheduled({}, env);
  assert.equal(env.DB.rooms.has(second.roomId), false);
});

test("部屋削除は主催者だけ", async () => {
  const env = makeEnv();
  const { roomId, hostToken, players } = await createRoomWithPlayers(env, 4);
  const denied = await call(env, "DELETE", `/api/rooms/${roomId}`, { participant: players[0].token });
  assert.equal(denied.status, 403);
  const ok = await call(env, "DELETE", `/api/rooms/${roomId}`, { host: hostToken });
  assert.equal(ok.status, 200);
  const gone = await call(env, "GET", `/api/rooms/${roomId}/state`, {});
  assert.equal(gone.status, 404);
});

test("ADMIN_PASSWORD未設定なら空パスワードでも部屋が作れる（移行期間）", async () => {
  const env = makeEnv();
  const empty = await call(env, "POST", "/api/rooms", { body: { adminPassword: "" } });
  assert.equal(empty.status, 201);
});

test("ADMIN_PASSWORDを設定すると部屋作成にパスワードが必要になる", async () => {
  const env = makeEnv({ ADMIN_PASSWORD: "test-only-password" });
  const noPass = await call(env, "POST", "/api/rooms", { body: {} });
  assert.equal(noPass.status, 401);
  const empty = await call(env, "POST", "/api/rooms", { body: { adminPassword: "" } });
  assert.equal(empty.status, 401);
  assert.match(empty.data.error, /管理パスワードが違います/);
  const wrong = await call(env, "POST", "/api/rooms", { body: { adminPassword: "wrong" } });
  assert.equal(wrong.status, 401);
  const ok = await call(env, "POST", "/api/rooms", { body: { adminPassword: "test-only-password" } });
  assert.equal(ok.status, 201);
});
