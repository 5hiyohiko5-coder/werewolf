// 人狼ゲームのロジック（Workerからもテストからも使う純粋な状態遷移）。
// 状態はプレーンなオブジェクトで、D1にはJSONとして保存される。

export const ROLES = {
  citizen:      { name: "市民",           team: "village", max: 20, action: "none" },
  wolf:         { name: "人狼",           team: "wolf",    max: 3,  action: "attack" },
  seer:         { name: "占い師",         team: "village", max: 1,  action: "seer" },
  medium:       { name: "霊媒師",         team: "village", max: 2,  action: "medium" },
  knight:       { name: "騎士",           team: "village", max: 2,  action: "guard" },
  lovers:       { name: "恋人",           team: "village", max: 2,  action: "none", pair: true },
  psycho:       { name: "多重人格",       team: "wolf",    max: 4,  action: "none" },
  vampire:      { name: "吸血鬼",         team: "third",   max: 2,  action: "none" },
  cosplayer:    { name: "コスプレイヤー", team: "village", max: 1,  action: "guard" },
  mentalist:    { name: "メンタリスト",   team: "wolf",    max: 1,  action: "none" },
  paparazzi:    { name: "パパラッチ",     team: "wolf",    max: 1,  action: "paparazzi" },
  destined:     { name: "運命の恋人",     team: "village", max: 2,  action: "none", pair: true },
  oracle:       { name: "神託者",         team: "village", max: 19, action: "none" },
  prisoner:     { name: "脱獄者",         team: "wolf",    max: 1,  action: "none" },
  bat:          { name: "変身した吸血鬼", team: "third",   max: 1,  action: "none" },
  psychokiller: { name: "サイコキラー",   team: "wolf",    max: 1,  action: "none" },
  bomber:       { name: "ボマー",         team: "village", max: 1,  action: "bomber" },
  darkmedium:   { name: "闇の霊媒師",     team: "village", max: 1,  action: "medium" },
  legendary:    { name: "伝説の人狼",     team: "wolf",    max: 1,  action: "attack" },
};

export const ROLE_IDS = Object.keys(ROLES);
export const WOLF_ROLES = ["wolf", "legendary"]; // 人狼として数える役職
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 24;

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function isWolfRole(role) {
  return WOLF_ROLES.includes(role);
}

export function createState() {
  return {
    phase: "lobby", // lobby | night | morning | vote | runoff | ended
    day: 0,
    players: [], // {id,name,tokenHash,role,alive,pairId,bomberUsed,oracleTargetId,privateLog:[]}
    config: null, // {roles:{roleId:count}, firstNightNoKill:boolean}
    nightActions: {}, // playerId -> {targetId|null, useTrap:boolean}
    votes: {}, // playerId -> targetId
    runoffCandidates: null,
    pendingDestined: [], // 翌朝に後追い死亡するプレイヤーID
    pendingDark: false, // 闇の霊媒師処刑済みで、その夜に亡霊襲撃が起きる
    lastNightDeaths: [],
    lastExecution: null, // {playerId|null, day}
    announcements: [], // {day, text} 公開ログ
    winner: null, // {team, extraWinnerIds:[]}
    timerEndsAt: null,
    gameNo: 0,
  };
}

function playerById(state, id) {
  return state.players.find((p) => p.id === id) || null;
}

function alivePlayers(state) {
  return state.players.filter((p) => p.alive);
}

function announce(state, text) {
  state.announcements.push({ day: state.day, text });
}

// ---------- 参加・開始 ----------

export function addPlayer(state, { id, name, tokenHash }) {
  if (state.phase !== "lobby") throw new GameError("ゲーム進行中は参加できません", 409);
  if (state.players.length >= MAX_PLAYERS) throw new GameError("定員に達しています", 409);
  if (state.players.some((p) => p.name === name)) {
    throw new GameError("同じ名前の人がすでに参加しています");
  }
  const player = {
    id, name, tokenHash,
    role: null, alive: true, pairId: null,
    bomberUsed: false, oracleTargetId: null, privateLog: [],
  };
  state.players.push(player);
  return player;
}

export function validateConfig(state, config) {
  const roles = config?.roles || {};
  let total = 0;
  for (const [roleId, count] of Object.entries(roles)) {
    const meta = ROLES[roleId];
    if (!meta) throw new GameError(`不明な役職です: ${roleId}`);
    if (!Number.isInteger(count) || count < 0) throw new GameError("役職の人数が不正です");
    if (count > meta.max) throw new GameError(`${meta.name}は最大${meta.max}人までです`);
    if (meta.pair && count !== 0 && count !== 2) {
      throw new GameError(`${meta.name}は0人か2人で設定してください`);
    }
    total += count;
  }
  if (state.players.length < MIN_PLAYERS) {
    throw new GameError(`開始には${MIN_PLAYERS}人以上の参加が必要です`, 409);
  }
  if (total !== state.players.length) {
    throw new GameError(
      `役職の合計（${total}人）が参加人数（${state.players.length}人）と一致しません`,
    );
  }
  const wolfCount = WOLF_ROLES.reduce((n, r) => n + (roles[r] || 0), 0);
  if (wolfCount < 1) throw new GameError("人狼（または伝説の人狼）が最低1人必要です");
  if (wolfCount >= total - wolfCount) {
    throw new GameError("人狼の数が多すぎます（開始時点で人狼勝利になってしまいます）");
  }
  return {
    roles: Object.fromEntries(ROLE_IDS.map((r) => [r, roles[r] || 0])),
    firstNightNoKill: Boolean(config.firstNightNoKill),
  };
}

function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function startGame(state, config, rng = Math.random) {
  if (state.phase !== "lobby") throw new GameError("すでにゲームが始まっています", 409);
  const cfg = validateConfig(state, config);
  const deck = [];
  for (const roleId of ROLE_IDS) {
    for (let i = 0; i < cfg.roles[roleId]; i++) deck.push(roleId);
  }
  const dealt = shuffle(deck, rng);
  state.players.forEach((p, i) => {
    p.role = dealt[i];
    p.alive = true;
    p.pairId = null;
    p.bomberUsed = false;
    p.oracleTargetId = null;
    p.privateLog = [];
  });
  // 恋人系のペア付け
  for (const pairRole of ["lovers", "destined"]) {
    const pair = state.players.filter((p) => p.role === pairRole);
    if (pair.length === 2) {
      pair[0].pairId = pair[1].id;
      pair[1].pairId = pair[0].id;
    }
  }
  // 神託者: ランダムな人間（人狼系でない人）1人が分かる
  for (const p of state.players.filter((x) => x.role === "oracle")) {
    const humans = state.players.filter((x) => x.id !== p.id && !isWolfRole(x.role));
    if (humans.length) {
      p.oracleTargetId = humans[Math.floor(rng() * humans.length)].id;
    }
  }
  state.config = cfg;
  state.day = 1;
  state.phase = "night";
  state.nightActions = {};
  state.votes = {};
  state.runoffCandidates = null;
  state.pendingDestined = [];
  state.pendingDark = false;
  state.lastNightDeaths = [];
  state.lastExecution = null;
  state.announcements = [];
  state.winner = null;
  state.timerEndsAt = null;
  state.gameNo += 1;
  announce(state, `${state.day}日目の夜が始まりました。`);
  return state;
}

export function backToLobby(state) {
  state.phase = "lobby";
  state.day = 0;
  state.nightActions = {};
  state.votes = {};
  state.runoffCandidates = null;
  state.pendingDestined = [];
  state.pendingDark = false;
  state.lastNightDeaths = [];
  state.lastExecution = null;
  state.winner = null;
  state.timerEndsAt = null;
  for (const p of state.players) {
    p.role = null;
    p.alive = true;
    p.pairId = null;
    p.bomberUsed = false;
    p.oracleTargetId = null;
    p.privateLog = [];
  }
  return state;
}

// ---------- 勝敗 ----------

export function checkWinner(state) {
  const alive = alivePlayers(state);
  const wolves = alive.filter((p) => isWolfRole(p.role)).length;
  const others = alive.length - wolves;
  let team = null;
  if (wolves === 0) team = "village";
  else if (wolves >= others) team = "wolf";
  if (!team) return null;
  const extraWinnerIds = alive
    .filter((p) => p.role === "vampire" || p.role === "bat")
    .map((p) => p.id);
  return { team, extraWinnerIds };
}

function finishIfWon(state) {
  const winner = checkWinner(state);
  if (!winner) return false;
  state.winner = winner;
  state.phase = "ended";
  // 終了後に亡霊・後追いの予約を残さない
  state.pendingDark = false;
  state.pendingDestined = [];
  announce(
    state,
    winner.team === "village" ? "市民チームの勝利です！" : "人狼チームの勝利です！",
  );
  return true;
}

// ---------- 夜 ----------

function nightActionKind(state, player) {
  const kind = ROLES[player.role].action;
  if (kind === "attack" && state.day === 1 && state.config.firstNightNoKill) return "none";
  return kind;
}

export function submitNightAction(state, playerId, action = {}) {
  if (state.phase !== "night") throw new GameError("今は夜ではありません", 409);
  const player = playerById(state, playerId);
  if (!player || !player.alive) throw new GameError("行動できません", 403);
  const kind = nightActionKind(state, player);
  const targetId = action.targetId || null;
  const target = targetId ? playerById(state, targetId) : null;

  if (kind === "none") {
    state.nightActions[playerId] = { targetId: null, useTrap: false };
  } else if (kind === "bomber") {
    const useTrap = Boolean(action.useTrap);
    if (useTrap && player.bomberUsed) throw new GameError("罠はすでに使用済みです");
    state.nightActions[playerId] = { targetId: null, useTrap };
  } else if (kind === "medium") {
    if (targetId) {
      if (!target || target.alive) throw new GameError("霊媒の対象は死んだ人から選んでください");
    }
    state.nightActions[playerId] = { targetId, useTrap: false };
  } else {
    // attack / seer / guard / paparazzi は生存者1人が対象
    if (!target || !target.alive) throw new GameError("対象を選んでください");
    if (target.id === player.id) throw new GameError("自分は対象にできません");
    if (kind === "attack" && isWolfRole(target.role)) {
      throw new GameError("人狼同士は襲撃できません");
    }
    state.nightActions[playerId] = { targetId, useTrap: false };
  }
  const done = alivePlayers(state).every((p) => state.nightActions[p.id]);
  if (done) resolveNight(state);
  return { resolved: done };
}

export function forceNight(state) {
  if (state.phase !== "night") throw new GameError("今は夜ではありません", 409);
  resolveNight(state);
}

function seerResult(role) {
  if (isWolfRole(role) || role === "cosplayer") return "人狼";
  if (role === "vampire" || role === "bat") return "吸血鬼";
  return "人間";
}

function paparazziResult(role) {
  if (isWolfRole(role)) return "人狼";
  if (role === "seer") return "占い師";
  return "その他";
}

export function resolveNight(state, rng = Math.random) {
  const actions = state.nightActions;
  const aliveAtStart = alivePlayers(state);
  const deaths = new Map(); // playerId -> 死因（公開しない）
  const kill = (p, cause) => {
    if (p && p.alive && !deaths.has(p.id)) deaths.set(p.id, cause);
  };

  // 接触マップ: 対象ID -> 接触した人たち（霊媒の死者確認は接触に数えない）
  const contacts = new Map();
  const addContact = (targetId, actor) => {
    if (!contacts.has(targetId)) contacts.set(targetId, []);
    contacts.get(targetId).push(actor);
  };
  for (const actor of aliveAtStart) {
    const a = actions[actor.id];
    if (!a || !a.targetId) continue;
    const kind = nightActionKind(state, actor);
    if (kind === "medium" || kind === "none" || kind === "bomber") continue;
    addContact(a.targetId, actor);
  }

  // ① サイコキラー／伝説の人狼／罠中のボマーへの接触者死亡
  for (const p of aliveAtStart) {
    const dangerous =
      p.role === "psychokiller" ||
      p.role === "legendary" ||
      (p.role === "bomber" && actions[p.id]?.useTrap && !p.bomberUsed);
    if (!dangerous) continue;
    for (const actor of contacts.get(p.id) || []) {
      if (actor.id !== p.id) kill(actor, "contact");
    }
  }
  // ボマーの罠は使用したら消費（死んでも）
  for (const p of aliveAtStart) {
    if (p.role === "bomber" && actions[p.id]?.useTrap) p.bomberUsed = true;
  }

  // ② 人狼の襲撃（襲撃先投票の最多、同数はランダム）
  const attackVotes = new Map();
  for (const p of aliveAtStart) {
    if (nightActionKind(state, p) !== "attack") continue;
    const t = actions[p.id]?.targetId;
    if (t) attackVotes.set(t, (attackVotes.get(t) || 0) + 1);
  }
  if (attackVotes.size) {
    const max = Math.max(...attackVotes.values());
    const top = [...attackVotes.entries()].filter(([, n]) => n === max).map(([id]) => id);
    const target = playerById(state, top[Math.floor(rng() * top.length)]);
    const protectedByGuard = aliveAtStart.some(
      (p) =>
        nightActionKind(state, p) === "guard" && actions[p.id]?.targetId === target.id,
    );
    if (
      target &&
      !protectedByGuard &&
      target.role !== "prisoner" &&
      target.role !== "bat" &&
      target.role !== "psychokiller"
    ) {
      kill(target, "attack");
    }
  }

  // ③ 占われた変身した吸血鬼は死亡
  for (const p of aliveAtStart) {
    if (nightActionKind(state, p) !== "seer") continue;
    const target = playerById(state, actions[p.id]?.targetId);
    if (target && target.role === "bat") kill(target, "seered");
  }

  // ⑤ 闇の霊媒師の亡霊襲撃（騎士・コスプレイヤー）
  if (state.pendingDark) {
    for (const p of aliveAtStart) {
      if (p.role === "knight" || p.role === "cosplayer") kill(p, "ghost");
    }
    state.pendingDark = false;
  }

  // 死亡を適用
  for (const id of deaths.keys()) playerById(state, id).alive = false;

  // ④ 運命の恋人の後追い（夜に死んだ場合はこの朝、処刑で死んだ場合は翌朝）
  const followUps = new Set(state.pendingDestined);
  state.pendingDestined = [];
  for (const id of deaths.keys()) {
    const dead = playerById(state, id);
    if (dead.role === "destined" && dead.pairId) followUps.add(dead.pairId);
  }
  const morningDeaths = [...deaths.keys()];
  for (const id of followUps) {
    const partner = playerById(state, id);
    if (partner && partner.alive) {
      partner.alive = false;
      morningDeaths.push(id);
    }
  }

  // 私的な結果（占い・霊媒・パパラッチ）は、朝に生きている本人にだけ届く
  for (const p of aliveAtStart) {
    if (!p.alive) continue;
    const kind = nightActionKind(state, p);
    const target = playerById(state, actions[p.id]?.targetId);
    if (!target) continue;
    if (kind === "seer") {
      p.privateLog.push({ day: state.day, text: `占い結果: ${target.name} は「${seerResult(target.role)}」でした。` });
    } else if (kind === "paparazzi") {
      p.privateLog.push({ day: state.day, text: `調査結果: ${target.name} は「${paparazziResult(target.role)}」でした。` });
    } else if (kind === "medium") {
      p.privateLog.push({
        day: state.day,
        text: `霊媒結果: ${target.name} は「${isWolfRole(target.role) ? "人狼" : "人間"}」でした。`,
      });
    }
  }

  state.lastNightDeaths = morningDeaths;
  state.nightActions = {};
  state.timerEndsAt = null;
  if (morningDeaths.length) {
    const names = morningDeaths.map((id) => playerById(state, id).name).join("さん、");
    announce(state, `${state.day}日目の朝、${names}さんが亡くなっていました。`);
  } else {
    announce(state, `${state.day}日目の朝、誰も亡くなりませんでした。`);
  }
  if (!finishIfWon(state)) state.phase = "morning";
  return state;
}

// ---------- 昼・投票 ----------

export function beginVote(state) {
  if (state.phase !== "morning") throw new GameError("今は投票を始められません", 409);
  state.phase = "vote";
  state.votes = {};
  state.runoffCandidates = null;
  state.timerEndsAt = null;
  announce(state, `${state.day}日目の投票が始まりました。`);
}

export function submitVote(state, playerId, targetId) {
  if (state.phase !== "vote" && state.phase !== "runoff") {
    throw new GameError("今は投票時間ではありません", 409);
  }
  const player = playerById(state, playerId);
  if (!player || !player.alive) throw new GameError("投票できません", 403);
  const target = playerById(state, targetId);
  if (!target || !target.alive) throw new GameError("投票先を選んでください");
  if (target.id === player.id) throw new GameError("自分には投票できません");
  if (state.phase === "runoff" && !state.runoffCandidates.includes(target.id)) {
    throw new GameError("決選投票の対象から選んでください");
  }
  state.votes[playerId] = targetId;
  const done = alivePlayers(state).every((p) => state.votes[p.id]);
  if (done) tallyVotes(state);
  return { resolved: done };
}

export function forceVote(state) {
  if (state.phase !== "vote" && state.phase !== "runoff") {
    throw new GameError("今は投票時間ではありません", 409);
  }
  tallyVotes(state);
}

export function tallyVotes(state) {
  const counts = new Map();
  for (const [voterId, targetId] of Object.entries(state.votes)) {
    const voter = playerById(state, voterId);
    if (!voter || !voter.alive) continue;
    counts.set(targetId, (counts.get(targetId) || 0) + 1);
  }
  const summary = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${playerById(state, id).name} ${n}票`)
    .join("、");
  if (summary) announce(state, `投票結果: ${summary}。`);

  const max = counts.size ? Math.max(...counts.values()) : 0;
  const top = [...counts.entries()].filter(([, n]) => n === max).map(([id]) => id);

  if (top.length !== 1) {
    if (state.phase === "vote" && top.length > 1) {
      state.phase = "runoff";
      state.runoffCandidates = top;
      state.votes = {};
      announce(state, "同数のため決選投票を行います。");
      return state;
    }
    // 決選投票でも同数（または票なし）→ 処刑なし
    announce(state, "処刑は行われませんでした。");
    state.lastExecution = { playerId: null, day: state.day };
    return nextNight(state);
  }

  const executed = playerById(state, top[0]);
  executed.alive = false;
  state.lastExecution = { playerId: executed.id, day: state.day };
  announce(state, `${executed.name}さんが処刑されました。`);

  // 勝敗が確定したら後追い・亡霊は発生しない
  if (finishIfWon(state)) return state;

  if (executed.role === "destined" && executed.pairId) {
    const partner = playerById(state, executed.pairId);
    if (partner && partner.alive) state.pendingDestined.push(partner.id);
  }
  if (executed.role === "darkmedium") state.pendingDark = true;
  return nextNight(state);
}

function nextNight(state) {
  state.day += 1;
  state.phase = "night";
  state.nightActions = {};
  state.votes = {};
  state.runoffCandidates = null;
  state.timerEndsAt = null;
  announce(state, `${state.day}日目の夜が始まりました。`);
  return state;
}

// ---------- 公開用ビュー（秘匿性の要） ----------

// playerId が null の場合は観戦者（参加していない人）向け。
// 他人の役職・夜行動・私的結果は、ルール上見えてよい場合を除き一切含めない。
export function publicView(state, playerId, { isHost = false } = {}) {
  const me = playerId ? playerById(state, playerId) : null;
  const ended = state.phase === "ended";
  const view = {
    phase: state.phase,
    day: state.day,
    gameNo: state.gameNo,
    isHost,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      ...(ended ? { role: p.role, roleName: ROLES[p.role]?.name } : {}),
    })),
    config: state.config
      ? { roles: state.config.roles, firstNightNoKill: state.config.firstNightNoKill }
      : null,
    announcements: state.announcements,
    lastNightDeaths: state.lastNightDeaths,
    lastExecution: state.lastExecution,
    runoffCandidates: state.phase === "runoff" ? state.runoffCandidates : null,
    timerEndsAt: state.timerEndsAt,
    winner: ended ? state.winner : null,
    nightSubmitted:
      state.phase === "night"
        ? {
            done: alivePlayers(state).filter((p) => state.nightActions[p.id]).length,
            total: alivePlayers(state).length,
          }
        : null,
    voteSubmitted:
      state.phase === "vote" || state.phase === "runoff"
        ? {
            done: alivePlayers(state).filter((p) => state.votes[p.id]).length,
            total: alivePlayers(state).length,
          }
        : null,
    me: null,
  };
  if (me) {
    const myView = {
      id: me.id,
      name: me.name,
      alive: me.alive,
      role: me.role,
      roleName: me.role ? ROLES[me.role].name : null,
      team: me.role ? ROLES[me.role].team : null,
      privateLog: me.privateLog,
      bomberUsed: me.bomberUsed,
      nightActionSubmitted: Boolean(state.nightActions[me.id]),
      voteSubmitted: Boolean(state.votes[me.id]),
      myVoteTargetId: state.votes[me.id] || null,
    };
    if (me.role && state.phase !== "lobby") {
      // 人狼同士・メンタリストには人狼一覧が見える
      if (isWolfRole(me.role) || me.role === "mentalist") {
        myView.knownWolves = state.players
          .filter((p) => isWolfRole(p.role))
          .map((p) => ({ id: p.id, name: p.name, alive: p.alive }));
      }
      if ((me.role === "lovers" || me.role === "destined") && me.pairId) {
        const partner = playerById(state, me.pairId);
        if (partner) myView.partner = { id: partner.id, name: partner.name, alive: partner.alive };
      }
      if (me.role === "oracle" && me.oracleTargetId) {
        const target = playerById(state, me.oracleTargetId);
        if (target) myView.oracleTarget = { id: target.id, name: target.name };
      }
    }
    view.me = myView;
  }
  return view;
}
