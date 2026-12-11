// 画面HTML。インラインスクリプトはテンプレートリテラルの中にあるため、
// バッククォート・${}・正規表現のスラッシュを使わず文字列連結で書くこと
// （過去に \/ が潰れて構文エラーになった前例がある）。
export const HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>人狼</title>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js"></script>
<style>
  :root { color-scheme: light; --ink:#26221f; --muted:#7a6f63; --paper:#f6f1e7; --card:#fff; --line:#e3d8c4; --accent:#8c3b2e; --accent2:#33566e; --gold:#b8862d; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif; background:radial-gradient(circle at top,#2c3550 0,#4a4a63 180px,var(--paper) 181px); color:var(--ink); }
  main { max-width:720px; margin:0 auto; padding:20px 16px 64px; }
  .hero { color:#f3ead8; padding:14px 4px 26px; }
  .hero h1 { font-size:36px; margin:4px 0; letter-spacing:.12em; }
  .hero p { margin:0; opacity:.85; line-height:1.7; }
  h2 { font-size:20px; margin:0 0 12px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:20px; margin:16px 0; box-shadow:0 10px 28px rgba(60,45,20,.08); }
  label { display:block; font-weight:700; margin:14px 0 7px; }
  input, select { width:100%; border:1px solid #cdbfa6; border-radius:12px; padding:12px; font:inherit; background:#fffdf8; }
  .check { display:flex; gap:10px; align-items:flex-start; font-weight:500; }
  .check input { width:auto; margin-top:4px; }
  button { border:0; border-radius:999px; padding:12px 20px; font:inherit; font-weight:800; cursor:pointer; background:var(--accent); color:#fff; }
  button.secondary { background:#efe5d2; color:var(--ink); }
  button.blue { background:var(--accent2); }
  button.danger { background:#fff; color:#a33; border:1px solid #e3b3b3; }
  button:disabled { opacity:.45; cursor:not-allowed; }
  .actions { display:flex; flex-wrap:wrap; gap:10px; margin-top:16px; }
  .muted { color:var(--muted); line-height:1.7; }
  .error { color:#a33; font-weight:700; }
  .ok { color:#2f6f5e; font-weight:700; }
  .small { font-size:13px; }
  .hidden { display:none !important; }
  .share { word-break:break-all; background:#fff8ea; border:1px dashed #cbb98f; padding:12px; border-radius:12px; }
  #qr { width:180px; height:180px; margin:14px auto; }
  #qr svg { width:100%; height:100%; }
  .players { display:flex; flex-wrap:wrap; gap:8px; margin:10px 0; }
  .chip { border:1px solid var(--line); background:#fffdf7; border-radius:999px; padding:7px 13px; font-weight:700; }
  .chip.dead { opacity:.45; text-decoration:line-through; }
  .chip.me { border-color:var(--gold); background:#fdf3dc; }
  .role-card { text-align:center; padding:10px 0 2px; }
  .role-name { font-size:34px; font-weight:900; letter-spacing:.06em; margin:6px 0; }
  .team { display:inline-block; border-radius:999px; padding:3px 14px; font-weight:800; font-size:13px; background:#efe5d2; }
  .team.wolf { background:#f3d9d4; color:#8c3b2e; }
  .team.third { background:#e4ddf2; color:#55418c; }
  .targets { display:grid; gap:10px; margin-top:12px; }
  .targets button { background:#fffdf7; color:var(--ink); border:1.5px solid #cdbfa6; text-align:left; border-radius:14px; padding:14px 16px; }
  .targets button.selected { border-color:var(--accent); background:#fbeee9; }
  .stepper { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 0; border-bottom:1px solid #f0e7d5; }
  .stepper .rname { font-weight:700; }
  .stepper .ctrl { display:flex; align-items:center; gap:10px; }
  .stepper .ctrl button { width:38px; height:38px; padding:0; border-radius:50%; background:#efe5d2; color:var(--ink); font-size:18px; }
  .stepper .count { min-width:26px; text-align:center; font-weight:900; font-size:17px; }
  .log { line-height:1.9; }
  .log div { border-bottom:1px dashed #eee2cc; padding:4px 0; }
  .phase { font-size:24px; font-weight:900; margin:0 0 6px; }
  .timer { font-size:30px; font-weight:900; text-align:center; margin:8px 0; }
  details { margin-top:10px; }
  summary { font-weight:800; cursor:pointer; padding:6px 0; }
  .rules { line-height:1.85; font-size:14px; }
  @media (max-width:560px){ .hero h1{font-size:30px} .card{padding:16px} }
</style>
</head>
<body>
<main>
  <div class="hero">
    <p>リンクを配って、みんなのスマホで遊べる</p>
    <h1>人狼</h1>
  </div>

  <section id="home" class="hidden">
    <div class="card">
      <h2>部屋を作る</h2>
      <p class="muted">部屋を作ると参加者用リンクとQRコードが出ます。参加者はアプリも登録も不要で、名前を入れるだけです。部屋は作成から24時間後に自動削除されます。</p>
      <label>管理パスワード<input id="adminPassword" type="password" autocomplete="current-password" placeholder="主催者だけが入力"></label>
      <div class="actions"><button id="createBtn" type="button">部屋を作る</button></div>
      <p id="createError" class="error"></p>
    </div>
    <p class="muted small">参加する人は、主催者から受け取った部屋のリンクを開いてください。部屋の一覧は表示されません。</p>
  </section>

  <section id="room" class="hidden">
    <div id="joinCard" class="card hidden">
      <h2>参加する</h2>
      <label>名前<input id="joinName" maxlength="20" placeholder="例：たろう"></label>
      <div class="actions"><button id="joinBtn" type="button">この名前で参加</button></div>
      <p id="joinError" class="error"></p>
    </div>

    <div class="card">
      <p id="phaseLabel" class="phase"></p>
      <p id="phaseNote" class="muted"></p>
      <div id="players" class="players"></div>
      <p id="roomError" class="error"></p>
    </div>

    <div id="meCard" class="card hidden">
      <div class="role-card">
        <span id="meTeam" class="team"></span>
        <div id="meRole" class="role-name"></div>
        <p id="meRoleDesc" class="muted"></p>
        <p id="meInfo" class="muted"></p>
      </div>
      <div id="privateLog" class="log"></div>
    </div>

    <div id="actionCard" class="card hidden">
      <h2 id="actionTitle"></h2>
      <p id="actionNote" class="muted"></p>
      <div id="actionTargets" class="targets"></div>
      <div class="actions">
        <button id="actionBtn" type="button">決定する</button>
      </div>
      <p id="actionMsg" class="ok"></p>
    </div>

    <div id="hostCard" class="card hidden">
      <h2>主催者メニュー</h2>
      <div id="shareBox">
        <p class="muted">参加者には下のリンクかQRコードを渡してください。</p>
        <div id="shareLink" class="share"></div>
        <div id="qr"></div>
        <div class="actions"><button id="copyBtn" class="secondary" type="button">参加者リンクをコピー</button></div>
      </div>
      <div id="configBox" class="hidden">
        <h2>役職構成</h2>
        <div class="actions" style="margin:0 0 8px">
          <button class="secondary preset" data-preset="small" type="button">少人数6人</button>
          <button class="secondary preset" data-preset="standard" type="button">標準10人</button>
          <button class="secondary preset" data-preset="full" type="button">全部入り21人</button>
        </div>
        <div id="roleSteppers"></div>
        <p id="configSummary" class="muted"></p>
        <label class="check"><input id="firstNightNoKill" type="checkbox" checked>初夜は人狼の襲撃なし</label>
        <div class="actions"><button id="startBtn" type="button">ゲーム開始</button></div>
      </div>
      <div id="hostPlayBox" class="hidden">
        <div class="actions">
          <button id="toVoteBtn" class="blue hidden" type="button">投票を始める</button>
          <button id="timer3Btn" class="secondary hidden" type="button">議論タイマー3分</button>
          <button id="timer5Btn" class="secondary hidden" type="button">議論タイマー5分</button>
          <button id="forceBtn" class="secondary hidden" type="button">強制進行（未入力の人は行動なし）</button>
          <button id="rematchBtn" class="hidden" type="button">同じ部屋で再戦（ロビーへ）</button>
        </div>
      </div>
      <div class="actions"><button id="deleteBtn" class="danger" type="button">部屋を削除</button></div>
      <p id="hostMsg" class="ok"></p>
    </div>

    <div class="card">
      <h2>記録</h2>
      <div id="timer" class="timer hidden"></div>
      <div id="log" class="log"></div>
      <details>
        <summary>役職とルール</summary>
        <div id="rules" class="rules"></div>
      </details>
    </div>
    <p class="muted small">この部屋は作成から24時間後に自動削除されます。</p>
  </section>
</main>
<script>
var ROLES = [
  ["citizen","市民","village",20,"能力はありません。人狼を見つけて処刑しましょう。"],
  ["wolf","人狼","wolf",3,"毎晩1人を襲撃します。人狼同士はお互いが分かります。"],
  ["seer","占い師","village",1,"毎晩1人を占い、人狼かどうかが分かります。"],
  ["medium","霊媒師","village",2,"毎晩、死んだ人1人が人狼だったか確認できます。"],
  ["knight","騎士","village",2,"毎晩1人を人狼の襲撃から守ります。"],
  ["lovers","恋人","village",2,"2人1組で、お互いが誰か分かります。"],
  ["psycho","多重人格","wolf",4,"人狼チームの市民です。人狼チームが勝てば勝利します。"],
  ["vampire","吸血鬼","third",2,"どちらのチームでもありません。終了時に生き残っていれば勝利。占われると吸血鬼と分かります。"],
  ["cosplayer","コスプレイヤー","village",1,"毎晩1人を守れますが、占われると人狼と判断されます。"],
  ["mentalist","メンタリスト","wolf",1,"人狼チーム。人狼が誰か分かりますが、人狼からは分かりません。"],
  ["paparazzi","パパラッチ","wolf",1,"人狼チーム。毎晩1人を調べ、人狼／占い師／その他が分かります。"],
  ["destined","運命の恋人","village",2,"2人1組。片方が死ぬと、もう片方も翌朝死んでしまいます。"],
  ["oracle","神託者","village",19,"初夜にランダムな人間1人が分かります。"],
  ["prisoner","脱獄者","wolf",1,"人狼チームの人間。夜に人狼に狙われても逃げて死にません。"],
  ["bat","変身した吸血鬼","third",1,"終了時に生き残っていれば勝利。人狼に狙われても逃げますが、占われると死にます。"],
  ["psychokiller","サイコキラー","wolf",1,"人狼チーム。夜にあなたに関わった人は全員死にます。"],
  ["bomber","ボマー","village",1,"ゲーム中一晩だけ罠を仕掛けられ、その夜に関わった人を全員殺します。"],
  ["darkmedium","闇の霊媒師","village",1,"霊媒師と同じ能力。投票で処刑されると、その夜に騎士とコスプレイヤーを襲います。"],
  ["legendary","伝説の人狼","wolf",1,"人狼として数えます。夜にあなたに関わった人は全員死にます。"]
];
var ROLE_MAP = {};
ROLES.forEach(function(r){ ROLE_MAP[r[0]] = { id:r[0], name:r[1], team:r[2], max:r[3], desc:r[4] }; });
var TEAM_LABEL = { village:"市民チーム", wolf:"人狼チーム", third:"第三勢力" };
var PRESETS = {
  small: { citizen:2, wolf:1, seer:1, medium:1, knight:1 },
  standard: { citizen:4, wolf:2, seer:1, medium:1, knight:1, psycho:1 },
  full: { citizen:1, wolf:1, seer:1, medium:1, knight:1, lovers:2, psycho:1, vampire:1, cosplayer:1, mentalist:1, paparazzi:1, destined:2, oracle:1, prisoner:1, bat:1, psychokiller:1, bomber:1, darkmedium:1, legendary:1 }
};
var ACTION_LABEL = {
  attack:["襲撃する相手を選んでください","人狼同士で襲撃先を投票します。最多の相手が襲われます。"],
  seer:["占う相手を選んでください","結果は朝にあなたの画面だけに表示されます。"],
  medium:["確認する死者を選んでください","その人が人狼だったかどうかが朝に分かります。"],
  guard:["守る相手を選んでください","人狼の襲撃から守ります。"],
  paparazzi:["調べる相手を選んでください","人狼／占い師／その他が朝に分かります。"],
  bomber:["罠を仕掛けますか？","罠はゲーム中1回だけ。今夜あなたに関わった人は全員死にます。"],
  none:["夜の行動はありません","確認ボタンを押して朝を待ってください。"]
};
var ROLE_ACTION = { wolf:"attack", legendary:"attack", seer:"seer", medium:"medium", darkmedium:"medium", knight:"guard", cosplayer:"guard", paparazzi:"paparazzi", bomber:"bomber" };

function $(id){ return document.getElementById(id); }
var pathParts = location.pathname.split("/").filter(function(s){ return s.length > 0; });
var roomId = (pathParts.length === 2 && pathParts[0] === "r") ? pathParts[1] : null;
var state = null;
var selectedTarget = null;
var config = {};
ROLES.forEach(function(r){ config[r[0]] = 0; });
Object.keys(PRESETS.standard).forEach(function(k){ config[k] = PRESETS.standard[k]; });
var configDirty = false;

function randomToken(){
  var buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  return Array.from(buf).map(function(b){ return b.toString(16).padStart(2,"0"); }).join("");
}
function participantToken(){
  var key = "werewolf:participant:" + roomId;
  var token = localStorage.getItem(key);
  if (!token){ token = randomToken(); localStorage.setItem(key, token); }
  return token;
}
function hostToken(){
  var hash = new URLSearchParams(location.hash.slice(1));
  var fromHash = hash.get("host");
  var key = "werewolf:host:" + roomId;
  if (fromHash) localStorage.setItem(key, fromHash);
  return localStorage.getItem(key) || "";
}
async function api(path, options){
  options = options || {};
  var headers = { "content-type":"application/json" };
  if (roomId){
    headers["x-participant-token"] = participantToken();
    var ht = hostToken();
    if (ht) headers["x-host-token"] = ht;
  }
  // 同時送信で競合すると503「混み合っています」が返ることがあるので、
  // 短い間隔で数回まで自動再送する（無限リトライはしない）。
  for (var attempt = 0; ; attempt++){
    var res = await fetch(path, { method: options.method || "GET", headers: headers, body: options.body });
    var data = await res.json().catch(function(){ return {}; });
    if (res.ok) return data;
    if (res.status !== 503 || attempt >= 3) throw new Error(data.error || "エラーが発生しました");
    await new Promise(function(resolve){ setTimeout(resolve, 300 * (attempt + 1) + Math.random() * 200); });
  }
}
function esc(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

if (!roomId){
  $("home").classList.remove("hidden");
  $("createBtn").addEventListener("click", async function(){
    $("createError").textContent = "";
    $("createBtn").disabled = true;
    try {
      // パスワードは保存せず、部屋作成リクエストにだけ含める。
      // サーバーにシークレット未設定の間は空欄でも作成できる。
      var data = await api("/api/rooms", {
        method:"POST",
        body: JSON.stringify({ adminPassword: $("adminPassword").value })
      });
      location.href = "/r/" + data.roomId + "#host=" + encodeURIComponent(data.hostToken);
    } catch (err){
      $("createError").textContent = err.message;
      $("createBtn").disabled = false;
    }
  });
  $("adminPassword").addEventListener("keydown", function(e){
    if (e.key === "Enter") $("createBtn").click();
  });
} else {
  $("room").classList.remove("hidden");
  var shareUrl = location.origin + "/r/" + roomId;
  $("shareLink").textContent = shareUrl;
  try {
    var qr = qrcode(0, "M");
    qr.addData(shareUrl); qr.make();
    $("qr").innerHTML = qr.createSvgTag({ scalable:true });
  } catch (e) {}
  buildSteppers();
  buildRules();

  function buildSteppers(){
    var box = $("roleSteppers");
    box.innerHTML = "";
    ROLES.forEach(function(r){
      var row = document.createElement("div");
      row.className = "stepper";
      row.innerHTML = '<span class="rname">' + esc(r[1]) + '</span>' +
        '<span class="ctrl"><button type="button" data-role="' + r[0] + '" data-delta="-1">−</button>' +
        '<span class="count" id="count-' + r[0] + '">0</span>' +
        '<button type="button" data-role="' + r[0] + '" data-delta="1">＋</button></span>';
      box.appendChild(row);
    });
    box.querySelectorAll("button").forEach(function(btn){
      btn.addEventListener("click", function(){
        var role = btn.getAttribute("data-role");
        var delta = Number(btn.getAttribute("data-delta"));
        var meta = ROLE_MAP[role];
        var next = config[role] + delta;
        if (meta.id === "lovers" || meta.id === "destined"){
          next = delta > 0 ? 2 : 0;
        }
        config[role] = Math.max(0, Math.min(meta.max, next));
        configDirty = true;
        renderConfig();
      });
    });
    document.querySelectorAll(".preset").forEach(function(btn){
      btn.addEventListener("click", function(){
        var preset = PRESETS[btn.getAttribute("data-preset")];
        ROLES.forEach(function(r){ config[r[0]] = preset[r[0]] || 0; });
        configDirty = true;
        renderConfig();
      });
    });
  }
  function configTotal(){
    return ROLES.reduce(function(n,r){ return n + config[r[0]]; }, 0);
  }
  function renderConfig(){
    ROLES.forEach(function(r){ $("count-" + r[0]).textContent = config[r[0]]; });
    var joined = state ? state.players.length : 0;
    var total = configTotal();
    $("configSummary").textContent = "役職合計 " + total + "人 ／ 参加者 " + joined + "人" +
      (total === joined ? "（開始できます）" : "（人数を合わせてください）");
    $("startBtn").disabled = total !== joined || joined < 4;
  }
  function buildRules(){
    var html = ROLES.map(function(r){
      return "<div><strong>" + esc(r[1]) + "</strong>（" + TEAM_LABEL[r[2]] + "）: " + esc(r[4]) + "</div>";
    }).join("");
    html += "<p>夜の解決順序: ①サイコキラー・伝説の人狼・罠中のボマーに関わった人が死亡（霊媒の死者確認は接触に数えません。騎士の守りでは防げません）②人狼の襲撃（守りで無効。脱獄者と変身した吸血鬼は生き残ります）③占われた変身した吸血鬼が死亡 ④運命の恋人の後追いは翌朝 ⑤闇の霊媒師が処刑された夜は騎士とコスプレイヤーが死亡。処刑で勝敗が決まった場合は後追いも亡霊も発生しません。</p>";
    html += "<p>勝敗: 人狼系（人狼＋伝説の人狼）が全滅で市民チーム勝利。人狼系の人数がそれ以外の生存者以上で人狼チーム勝利。吸血鬼と変身した吸血鬼は終了時に生き残っていれば追加で勝利します。</p>";
    $("rules").innerHTML = html;
  }

  function phaseText(){
    if (!state) return ["読み込み中…",""];
    if (state.phase === "lobby") return ["ロビー", "参加者がそろったら、主催者が役職構成を決めて開始します。現在 " + state.players.length + " 人参加中。"];
    if (state.phase === "night") return [state.day + "日目の夜", "各自、自分の画面で夜の行動を選んでください。入力済み " + state.nightSubmitted.done + " / " + state.nightSubmitted.total + " 人。全員そろうと自動で朝になります。"];
    if (state.phase === "morning") return [state.day + "日目の朝", "議論の時間です。主催者が投票を始めます。"];
    if (state.phase === "vote") return [state.day + "日目の投票", "処刑したい人に投票してください。投票済み " + state.voteSubmitted.done + " / " + state.voteSubmitted.total + " 人。"];
    if (state.phase === "runoff") return [state.day + "日目の決選投票", "同数の人の中から選んでください。投票済み " + state.voteSubmitted.done + " / " + state.voteSubmitted.total + " 人。"];
    if (state.phase === "ended"){
      var extra = "";
      if (state.winner && state.winner.extraWinnerIds.length){
        var names = state.winner.extraWinnerIds.map(function(id){
          var p = state.players.find(function(x){ return x.id === id; });
          return p ? p.name : "";
        }).join("さん、");
        extra = " " + names + "さんも生き残って勝利です。";
      }
      return ["ゲーム終了", (state.winner && state.winner.team === "village" ? "市民チームの勝利です！" : "人狼チームの勝利です！") + extra + " 全員の役職を公開しています。"];
    }
    return [state.phase, ""];
  }

  function render(){
    if (!state) return;
    var pt = phaseText();
    $("phaseLabel").textContent = pt[0];
    $("phaseNote").textContent = pt[1];
    $("players").innerHTML = state.players.map(function(p){
      var label = p.name + (state.phase === "ended" && p.roleName ? "（" + p.roleName + "）" : "") + (p.alive ? "" : " †");
      var cls = "chip" + (p.alive ? "" : " dead") + (state.me && state.me.id === p.id ? " me" : "");
      return '<span class="' + cls + '">' + esc(label) + "</span>";
    }).join("") || '<span class="muted">まだ参加者がいません</span>';

    $("joinCard").classList.toggle("hidden", !(state.phase === "lobby" && !state.me));

    var me = state.me;
    var showMe = Boolean(me && me.role && state.phase !== "lobby");
    $("meCard").classList.toggle("hidden", !showMe);
    if (showMe){
      var meta = ROLE_MAP[me.role];
      $("meTeam").textContent = TEAM_LABEL[me.team];
      $("meTeam").className = "team " + me.team;
      $("meRole").textContent = me.roleName + (me.alive ? "" : "（死亡）");
      $("meRoleDesc").textContent = meta ? meta.desc : "";
      var info = [];
      if (me.knownWolves) info.push("人狼は " + me.knownWolves.map(function(p){ return p.name; }).join("さん、") + "さんです。");
      if (me.partner) info.push("相手は " + me.partner.name + "さんです。");
      if (me.oracleTarget) info.push(me.oracleTarget.name + "さんは人間です。");
      if (me.role === "bomber") info.push(me.bomberUsed ? "罠は使用済みです。" : "罠はまだ使えます。");
      $("meInfo").textContent = info.join(" ");
      $("privateLog").innerHTML = me.privateLog.map(function(e){
        return "<div>" + esc(e.day + "日目: " + e.text) + "</div>";
      }).join("");
    }
    renderAction();
    renderHost();
    $("log").innerHTML = state.announcements.map(function(a){
      return "<div>" + esc(a.text) + "</div>";
    }).join("") || '<div class="muted">まだ記録はありません</div>';
    renderTimer();
  }

  function renderAction(){
    var me = state.me;
    var card = $("actionCard");
    if (!me || !me.alive || (state.phase !== "night" && state.phase !== "vote" && state.phase !== "runoff")){
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    var targetsBox = $("actionTargets");
    targetsBox.innerHTML = "";
    var candidates = [];
    if (state.phase === "night"){
      var kind = ROLE_ACTION[me.role] || "none";
      if (kind === "attack" && state.day === 1 && state.config && state.config.firstNightNoKill) kind = "none";
      var label = ACTION_LABEL[kind];
      $("actionTitle").textContent = label[0];
      $("actionNote").textContent = label[1] + (me.nightActionSubmitted ? "（入力済み。朝になる前なら変更できます）" : "");
      $("actionBtn").textContent = kind === "none" ? "確認した" : "決定する";
      if (kind === "bomber"){
        candidates = me.bomberUsed ? [] : [{ id:"trap", name:"罠を仕掛ける" }, { id:"notrap", name:"今夜は仕掛けない" }];
        if (me.bomberUsed) $("actionNote").textContent = "罠は使用済みです。確認ボタンを押してください。";
      } else if (kind === "medium"){
        candidates = state.players.filter(function(p){ return !p.alive; });
        if (!candidates.length) $("actionNote").textContent = "まだ死んだ人はいません。確認ボタンを押してください。";
      } else if (kind !== "none"){
        candidates = state.players.filter(function(p){ return p.alive && p.id !== me.id; });
        if (kind === "attack" && me.knownWolves){
          var wolfIds = me.knownWolves.map(function(p){ return p.id; });
          candidates = candidates.filter(function(p){ return wolfIds.indexOf(p.id) === -1; });
        }
      }
    } else {
      $("actionTitle").textContent = state.phase === "runoff" ? "決選投票" : "投票";
      $("actionNote").textContent = "処刑したい人を選んでください。" + (me.voteSubmitted ? "（投票済み。集計前なら変更できます）" : "");
      $("actionBtn").textContent = "投票する";
      candidates = state.players.filter(function(p){ return p.alive && p.id !== me.id; });
      if (state.phase === "runoff" && state.runoffCandidates){
        candidates = candidates.filter(function(p){ return state.runoffCandidates.indexOf(p.id) !== -1; });
      }
    }
    candidates.forEach(function(p){
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = p.name;
      if (selectedTarget === p.id) btn.className = "selected";
      btn.addEventListener("click", function(){
        selectedTarget = p.id;
        renderAction();
      });
      targetsBox.appendChild(btn);
    });
  }

  function renderHost(){
    var isHost = state.isHost;
    $("hostCard").classList.toggle("hidden", !isHost);
    if (!isHost) return;
    $("configBox").classList.toggle("hidden", state.phase !== "lobby");
    $("hostPlayBox").classList.toggle("hidden", state.phase === "lobby");
    $("toVoteBtn").classList.toggle("hidden", state.phase !== "morning");
    $("timer3Btn").classList.toggle("hidden", state.phase !== "morning");
    $("timer5Btn").classList.toggle("hidden", state.phase !== "morning");
    $("forceBtn").classList.toggle("hidden", !(state.phase === "night" || state.phase === "vote" || state.phase === "runoff"));
    $("rematchBtn").classList.toggle("hidden", state.phase !== "ended");
    if (state.phase === "lobby"){
      if (!configDirty && state.config){
        ROLES.forEach(function(r){ config[r[0]] = state.config.roles[r[0]] || 0; });
        $("firstNightNoKill").checked = state.config.firstNightNoKill;
      }
      renderConfig();
    }
  }

  function renderTimer(){
    var box = $("timer");
    if (!state.timerEndsAt){ box.classList.add("hidden"); return; }
    var remain = Math.max(0, Math.round((state.timerEndsAt - Date.now()) / 1000));
    var mm = Math.floor(remain / 60);
    var ss = String(remain % 60).padStart(2, "0");
    box.textContent = "残り " + mm + ":" + ss;
    box.classList.remove("hidden");
  }
  setInterval(renderTimer, 1000);

  var lastPhaseKey = "";
  async function load(){
    try {
      state = await api("/api/rooms/" + roomId + "/state");
      $("roomError").textContent = "";
      var key = state.phase + ":" + state.day + ":" + state.gameNo;
      if (key !== lastPhaseKey){ selectedTarget = null; lastPhaseKey = key; $("actionMsg").textContent = ""; }
      render();
    } catch (err){
      $("roomError").textContent = err.message;
    }
  }

  $("joinBtn").addEventListener("click", async function(){
    $("joinError").textContent = "";
    try {
      await api("/api/rooms/" + roomId + "/join", {
        method:"POST",
        body: JSON.stringify({ name: $("joinName").value })
      });
      await load();
    } catch (err){ $("joinError").textContent = err.message; }
  });

  $("actionBtn").addEventListener("click", async function(){
    $("actionMsg").textContent = "";
    try {
      if (state.phase === "night"){
        var kind = ROLE_ACTION[state.me.role] || "none";
        var body = {};
        if (kind === "bomber"){
          body.useTrap = selectedTarget === "trap";
        } else if (kind !== "none"){
          body.targetId = selectedTarget;
        }
        await api("/api/rooms/" + roomId + "/action", { method:"POST", body: JSON.stringify(body) });
        $("actionMsg").textContent = "入力しました。全員そろうと朝になります。";
      } else {
        await api("/api/rooms/" + roomId + "/vote", {
          method:"POST",
          body: JSON.stringify({ targetId: selectedTarget })
        });
        $("actionMsg").textContent = "投票しました。";
      }
      await load();
    } catch (err){ $("actionMsg").textContent = err.message; }
  });

  $("copyBtn").addEventListener("click", async function(){
    await navigator.clipboard.writeText(shareUrl);
    $("hostMsg").textContent = "参加者リンクをコピーしました。";
  });
  $("startBtn").addEventListener("click", async function(){
    $("hostMsg").textContent = "";
    try {
      await api("/api/rooms/" + roomId + "/start", {
        method:"POST",
        body: JSON.stringify({ roles: config, firstNightNoKill: $("firstNightNoKill").checked })
      });
      configDirty = false;
      await load();
    } catch (err){ $("hostMsg").textContent = err.message; }
  });
  async function hostCommand(command, extra){
    $("hostMsg").textContent = "";
    try {
      var body = { command: command };
      if (extra) Object.keys(extra).forEach(function(k){ body[k] = extra[k]; });
      await api("/api/rooms/" + roomId + "/host", { method:"POST", body: JSON.stringify(body) });
      await load();
    } catch (err){ $("hostMsg").textContent = err.message; }
  }
  $("toVoteBtn").addEventListener("click", function(){ hostCommand("toVote"); });
  $("timer3Btn").addEventListener("click", function(){ hostCommand("timer", { minutes:3 }); });
  $("timer5Btn").addEventListener("click", function(){ hostCommand("timer", { minutes:5 }); });
  $("forceBtn").addEventListener("click", function(){
    if (confirm("未入力の人を「行動なし」として進めますか？")) hostCommand("force");
  });
  $("rematchBtn").addEventListener("click", function(){ hostCommand("rematch"); });
  $("deleteBtn").addEventListener("click", async function(){
    if (!confirm("部屋を削除しますか？")) return;
    try {
      await api("/api/rooms/" + roomId, { method:"DELETE" });
      localStorage.removeItem("werewolf:host:" + roomId);
      location.href = "/";
    } catch (err){ $("hostMsg").textContent = err.message; }
  });

  load();
  setInterval(load, 2000);
}
</script>
</body>
</html>`;
