import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROLES,
  GameError,
  addPlayer,
  beginVote,
  createState,
  publicView,
  startGame,
  submitNightAction,
  submitVote,
} from "../src/game.js";

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// rolesArray の順にプレイヤーを作り、その役職を割り当てて夜1から開始する
function setup(rolesArray, { firstNightNoKill = false } = {}) {
  const state = createState();
  rolesArray.forEach((_, i) => {
    addPlayer(state, { id: `p${i + 1}`, name: `P${i + 1}`, tokenHash: `h${i}` });
  });
  const counts = {};
  for (const r of rolesArray) counts[r] = (counts[r] || 0) + 1;
  startGame(state, { roles: counts, firstNightNoKill }, () => 0.999999);
  state.players.forEach((p, i) => {
    p.role = rolesArray[i];
    p.pairId = null;
    p.oracleTargetId = null;
  });
  for (const pairRole of ["lovers", "destined"]) {
    const pair = state.players.filter((p) => p.role === pairRole);
    if (pair.length === 2) {
      pair[0].pairId = pair[1].id;
      pair[1].pairId = pair[0].id;
    }
  }
  return state;
}

const byRole = (state, role) => state.players.filter((p) => p.role === role);
const one = (state, role) => byRole(state, role)[0];

// 夜行動を全員分提出する。plan: {playerId: {targetId}|{useTrap}}、未指定は無難な既定値
function night(state, plan = {}) {
  const actors = state.players.filter((p) => p.alive);
  for (const p of actors) {
    if (state.phase !== "night") break;
    let action = plan[p.id];
    if (!action) {
      const kind = ROLES[p.role].action;
      if (kind === "attack") {
        const t = actors.find((x) => x.id !== p.id && !["wolf", "legendary"].includes(x.role));
        action = { targetId: t?.id };
      } else if (kind === "medium") {
        const dead = state.players.find((x) => !x.alive);
        action = { targetId: dead?.id || null };
      } else if (kind === "bomber") {
        action = { useTrap: false };
      } else if (kind === "none") {
        action = {};
      } else {
        const t = actors.find((x) => x.id !== p.id);
        action = { targetId: t?.id };
      }
    }
    submitNightAction(state, p.id, action);
  }
}

function voteAll(state, plan = {}) {
  const voters = state.players.filter((p) => p.alive);
  for (const p of voters) {
    if (state.phase !== "vote" && state.phase !== "runoff") break;
    let targetId = plan[p.id];
    if (!targetId) {
      const cands = voters.filter(
        (x) => x.id !== p.id &&
          (state.phase !== "runoff" || state.runoffCandidates.includes(x.id)),
      );
      targetId = cands[0]?.id;
    }
    submitVote(state, p.id, targetId);
  }
}

test("設定バリデーション", () => {
  const mk = (n) => {
    const s = createState();
    for (let i = 0; i < n; i++) addPlayer(s, { id: `p${i}`, name: `P${i}`, tokenHash: "h" });
    return s;
  };
  assert.throws(() => startGame(mk(6), { roles: { citizen: 5, wolf: 1, lovers: 1 } }), GameError); // 合計不一致+恋人1
  assert.throws(() => startGame(mk(6), { roles: { citizen: 4, wolf: 1, lovers: 1 } }), /0人か2人/);
  assert.throws(() => startGame(mk(6), { roles: { citizen: 6 } }), /最低1人/);
  assert.throws(() => startGame(mk(6), { roles: { citizen: 2, wolf: 4 } }), /最大3人/);
  assert.throws(() => startGame(mk(4), { roles: { citizen: 2, wolf: 2 } }), /多すぎ/);
  assert.throws(() => startGame(mk(3), { roles: { citizen: 2, wolf: 1 } }), /4人以上/);
  assert.throws(() => addPlayer(mk(4), { id: "x", name: "P0", tokenHash: "h" }), /同じ名前/);
});

test("騎士の守りで襲撃が無効になる", () => {
  const s = setup(["wolf", "knight", "citizen", "citizen", "citizen"]);
  const [wolf, knight, victim] = s.players;
  night(s, {
    [wolf.id]: { targetId: victim.id },
    [knight.id]: { targetId: victim.id },
  });
  assert.equal(s.phase, "morning");
  assert.equal(victim.alive, true);
  assert.deepEqual(s.lastNightDeaths, []);
});

test("初夜襲撃なしでは人狼は襲撃できない", () => {
  const s = setup(["wolf", "citizen", "citizen", "citizen"], { firstNightNoKill: true });
  night(s, { [s.players[0].id]: { targetId: s.players[1].id } });
  assert.equal(s.players.every((p) => p.alive), true);
});

test("脱獄者と変身した吸血鬼は襲撃で死なない", () => {
  for (const role of ["prisoner", "bat"]) {
    const s = setup(["wolf", role, "citizen", "citizen", "citizen"]);
    night(s, { [s.players[0].id]: { targetId: s.players[1].id } });
    assert.equal(s.players[1].alive, true, role);
  }
});

test("サイコキラーに接触した人が死に、襲撃は失敗する", () => {
  const s = setup(["wolf", "psychokiller", "seer", "citizen", "citizen"]);
  const [wolf, psycho, seer] = s.players;
  night(s, {
    [wolf.id]: { targetId: psycho.id },
    [seer.id]: { targetId: psycho.id },
  });
  assert.equal(wolf.alive, false);
  assert.equal(seer.alive, false);
  assert.equal(psycho.alive, true);
});

test("伝説の人狼に接触した騎士が死ぬ（守りでは防げない）", () => {
  const s = setup(["legendary", "knight", "citizen", "citizen", "citizen"]);
  const [legendary, knight, victim] = s.players;
  night(s, {
    [legendary.id]: { targetId: victim.id },
    [knight.id]: { targetId: legendary.id },
  });
  assert.equal(knight.alive, false);
  assert.equal(victim.alive, false); // 騎士は victim を守っていない
});

test("ボマーの罠は接触者を殺し、1回だけ使える", () => {
  const s = setup(["wolf", "bomber", "knight", "citizen", "citizen", "citizen"]);
  const [wolf, bomber, knight] = s.players;
  night(s, {
    [wolf.id]: { targetId: s.players[5].id },
    [bomber.id]: { useTrap: true },
    [knight.id]: { targetId: bomber.id },
  });
  assert.equal(knight.alive, false);
  assert.equal(bomber.bomberUsed, true);
  // 翌夜、罠の再使用はエラー
  beginVote(s);
  voteAll(s, Object.fromEntries(s.players.filter((p) => p.alive).map((p) => [p.id, s.players[3].id === p.id ? s.players[4].id : s.players[3].id])));
  if (s.phase === "night") {
    assert.throws(() => submitNightAction(s, bomber.id, { useTrap: true }), /使用済み/);
  }
});

test("霊媒の死者確認はボマーの罠の接触に数えない", () => {
  const s = setup(["wolf", "bomber", "medium", "citizen", "citizen", "citizen"]);
  const [wolf, bomber, medium] = s.players;
  // 1日目夜: 市民を襲撃して死者を作る
  night(s, { [wolf.id]: { targetId: s.players[5].id }, [bomber.id]: { useTrap: false } });
  assert.equal(s.players[5].alive, false);
  beginVote(s);
  voteAll(s, { [wolf.id]: s.players[3].id, [bomber.id]: s.players[3].id, [medium.id]: s.players[3].id, [s.players[3].id]: s.players[4].id, [s.players[4].id]: s.players[3].id });
  assert.equal(s.phase, "night");
  night(s, {
    [wolf.id]: { targetId: s.players[4].id },
    [bomber.id]: { useTrap: true },
    [medium.id]: { targetId: s.players[5].id },
  });
  assert.equal(medium.alive, true);
  assert.match(medium.privateLog.at(-1).text, /人間/);
});

test("占い判定（全役職）", () => {
  const expected = {
    citizen: "人間", wolf: "人狼", seer: "人間", medium: "人間", knight: "人間",
    lovers: "人間", psycho: "人間", vampire: "吸血鬼", cosplayer: "人狼",
    mentalist: "人間", paparazzi: "人間", destined: "人間", oracle: "人間",
    prisoner: "人間", bat: "吸血鬼", psychokiller: "人間", bomber: "人間",
    darkmedium: "人間", legendary: "人狼",
  };
  for (const [role, want] of Object.entries(expected)) {
    const roles = ["wolf", "seer", role, "citizen", "citizen", "citizen"];
    if (role === "lovers" || role === "destined") roles.push(role);
    if (role === "wolf") roles[0] = "citizen";
    if (role === "seer") roles[2] = "citizen"; // 占い師は最大1人のため後で差し替える
    const s = setup(roles);
    if (role === "seer") s.players[2].role = "seer";
    const seer = one(s, "seer");
    const target = s.players[2];
    const wolf = one(s, "wolf") || one(s, "legendary");
    const plan = { [seer.id]: { targetId: target.id } };
    if (wolf) plan[wolf.id] = { targetId: s.players.at(-1).id };
    night(s, plan);
    if (seer.alive) {
      assert.match(seer.privateLog.at(-1)?.text || "", new RegExp(want), `${role} -> ${want}`);
    }
    if (role === "bat") assert.equal(target.alive, false, "占われた変身した吸血鬼は死亡");
  }
});

test("パパラッチ判定", () => {
  for (const [role, want] of [["wolf", "人狼"], ["seer", "占い師"], ["citizen", "その他"], ["cosplayer", "その他"]]) {
    const roles = ["wolf", "paparazzi", role, "citizen", "citizen", "citizen"];
    if (role === "wolf") roles[0] = "legendary"; // 襲撃役を分けて競合を避ける
    const s = setup(roles);
    const pap = one(s, "paparazzi");
    const plan = {
      [pap.id]: { targetId: s.players[2].id },
      [s.players[0].id]: { targetId: s.players[5].id },
    };
    if (role === "wolf") plan[s.players[2].id] = { targetId: s.players[5].id };
    night(s, plan);
    assert.match(pap.privateLog.at(-1).text, new RegExp(want), role);
  }
});

test("運命の恋人: 夜に死んだらその朝に後追い", () => {
  const s = setup(["wolf", "destined", "destined", "citizen", "citizen"]);
  night(s, { [s.players[0].id]: { targetId: s.players[1].id } });
  assert.equal(s.players[1].alive, false);
  assert.equal(s.players[2].alive, false);
  assert.equal(s.lastNightDeaths.length, 2);
});

test("運命の恋人: 処刑されたら翌朝に後追い", () => {
  const s = setup(["wolf", "destined", "destined", "citizen", "citizen", "citizen"], { firstNightNoKill: true });
  night(s);
  beginVote(s);
  const target = s.players[1];
  voteAll(s, Object.fromEntries(s.players.map((p) => [p.id, p.id === target.id ? s.players[3].id : target.id])));
  assert.equal(target.alive, false);
  assert.equal(s.players[2].alive, true, "処刑直後はまだ生きている");
  assert.equal(s.phase, "night");
  night(s, { [s.players[0].id]: { targetId: s.players[5].id } });
  assert.equal(s.players[2].alive, false, "翌朝に後追い死亡");
});

test("闇の霊媒師が処刑されるとその夜に騎士とコスプレイヤーが死ぬ", () => {
  const s = setup(["wolf", "darkmedium", "knight", "cosplayer", "citizen", "citizen"], { firstNightNoKill: true });
  night(s, {
    [s.players[2].id]: { targetId: s.players[4].id },
    [s.players[3].id]: { targetId: s.players[4].id },
  });
  beginVote(s);
  const target = s.players[1];
  voteAll(s, Object.fromEntries(s.players.map((p) => [p.id, p.id === target.id ? s.players[4].id : target.id])));
  assert.equal(s.phase, "night");
  night(s, {
    [s.players[0].id]: { targetId: s.players[5].id },
    [s.players[2].id]: { targetId: s.players[4].id },
    [s.players[3].id]: { targetId: s.players[4].id },
  });
  assert.equal(s.players[2].alive, false);
  assert.equal(s.players[3].alive, false);
});

test("処刑で勝敗が決まったら後追い・亡霊は発生しない", () => {
  const s = setup(["wolf", "destined", "destined", "citizen"], { firstNightNoKill: true });
  night(s);
  beginVote(s);
  const wolf = s.players[0];
  voteAll(s, Object.fromEntries(s.players.map((p) => [p.id, p.id === wolf.id ? s.players[3].id : wolf.id])));
  assert.equal(s.phase, "ended");
  assert.equal(s.winner.team, "village");
  assert.deepEqual(s.pendingDestined, []);
  assert.equal(s.pendingDark, false);
});

test("決選投票でも同数なら処刑なし", () => {
  const s = setup(["wolf", "citizen", "citizen", "citizen"], { firstNightNoKill: true });
  night(s);
  beginVote(s);
  const [a, b, c, d] = s.players;
  voteAll(s, { [a.id]: b.id, [b.id]: a.id, [c.id]: b.id, [d.id]: a.id });
  assert.equal(s.phase, "runoff");
  voteAll(s, { [a.id]: b.id, [b.id]: a.id, [c.id]: a.id, [d.id]: b.id });
  assert.equal(s.phase, "night");
  assert.equal(s.players.every((p) => p.alive), true);
  assert.equal(s.lastExecution.playerId, null);
});

test("勝敗判定: 人狼勝利と吸血鬼の追加勝利", () => {
  const s = setup(["wolf", "vampire", "citizen", "citizen"]);
  night(s, { [s.players[0].id]: { targetId: s.players[2].id } });
  // 生存: wolf, vampire, citizen -> 人狼1 < その他2 まだ続く
  assert.equal(s.phase, "morning");
  beginVote(s);
  voteAll(s, Object.fromEntries(s.players.filter((p) => p.alive).map((p) => [p.id, p.id === s.players[3].id ? s.players[1].id : s.players[3].id])));
  // 市民処刑 -> 生存 wolf, vampire -> 人狼1 >= その他1 で人狼勝利、吸血鬼も追加勝利
  assert.equal(s.phase, "ended");
  assert.equal(s.winner.team, "wolf");
  assert.deepEqual(s.winner.extraWinnerIds, [s.players[1].id]);
});

test("公開ビューに他人の役職が含まれない", () => {
  const s = setup(["wolf", "seer", "mentalist", "lovers", "lovers", "citizen"]);
  for (const p of s.players) {
    const view = publicView(s, p.id);
    for (const entry of view.players) assert.equal("role" in entry, false);
    assert.equal(view.me.role, p.role);
    if (p.role === "wolf" || p.role === "mentalist") {
      assert.ok(view.me.knownWolves?.length >= 1);
    } else {
      assert.equal(view.me.knownWolves, undefined);
    }
    if (p.role !== "lovers") assert.equal(view.me.partner, undefined);
  }
  const spectator = publicView(s, null);
  assert.equal(spectator.me, null);
  assert.ok(spectator.players.every((e) => !("role" in e)));
});

test("ランダム対戦が必ず勝敗確定で終わる（複数構成）", () => {
  const compositions = [
    { citizen: 2, wolf: 1, seer: 1, medium: 1, knight: 1 },
    { citizen: 4, wolf: 2, seer: 1, medium: 1, knight: 1, psycho: 1 },
    { citizen: 1, wolf: 1, seer: 1, medium: 1, knight: 1, lovers: 2, psycho: 1, vampire: 1, cosplayer: 1, mentalist: 1, paparazzi: 1, destined: 2, oracle: 1, prisoner: 1, bat: 1, psychokiller: 1, bomber: 1, darkmedium: 1, legendary: 1 },
    { wolf: 1, seer: 1, citizen: 2 },
    { citizen: 6, wolf: 3, seer: 1, knight: 2, psycho: 2, vampire: 2 },
  ];
  let games = 0;
  for (const [ci, comp] of compositions.entries()) {
    for (let g = 0; g < 60; g++) {
      const rng = mulberry(1000 * ci + g + 1);
      const total = Object.values(comp).reduce((a, b) => a + b, 0);
      const s = createState();
      for (let i = 0; i < total; i++) {
        addPlayer(s, { id: `p${i}`, name: `P${i}`, tokenHash: `h${i}` });
      }
      startGame(s, { roles: comp, firstNightNoKill: g % 2 === 0 }, rng);
      let guard = 0;
      while (s.phase !== "ended" && guard++ < 200) {
        if (s.phase === "night") {
          const actors = s.players.filter((p) => p.alive);
          for (const p of actors) {
            if (s.phase !== "night") break;
            const kind = ROLES[p.role].action;
            let action = {};
            if (kind === "bomber") action = { useTrap: rng() < 0.3 && !p.bomberUsed };
            else if (kind === "medium") {
              const dead = s.players.filter((x) => !x.alive);
              action = { targetId: dead.length ? dead[Math.floor(rng() * dead.length)].id : null };
            } else if (kind !== "none") {
              const cands = actors.filter((x) => x.id !== p.id &&
                (kind !== "attack" || !["wolf", "legendary"].includes(x.role)));
              action = { targetId: cands[Math.floor(rng() * cands.length)].id };
            }
            submitNightAction(s, p.id, action);
          }
        } else if (s.phase === "morning") {
          beginVote(s);
        } else if (s.phase === "vote" || s.phase === "runoff") {
          const voters = s.players.filter((p) => p.alive);
          for (const p of voters) {
            if (s.phase !== "vote" && s.phase !== "runoff") break;
            const cands = voters.filter((x) => x.id !== p.id &&
              (s.phase !== "runoff" || s.runoffCandidates.includes(x.id)));
            submitVote(s, p.id, cands[Math.floor(rng() * cands.length)].id);
          }
        }
      }
      assert.equal(s.phase, "ended", `composition ${ci} game ${g} did not end`);
      assert.ok(s.winner);
      games++;
    }
  }
  assert.equal(games, 300);
});
