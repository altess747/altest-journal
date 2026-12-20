/* ===== 1. DONNÉES (localStorage) ===== */
let initialBalance = Number(localStorage.getItem("initialBalance") || 0);
let trades = JSON.parse(localStorage.getItem("trades") || "[]");
let gallery = []; // les images sont dans IndexedDB (voir section 9)
const $ = id => document.getElementById(id);
const page = document.body.dataset.page;

function save() {
  localStorage.setItem("initialBalance", initialBalance);
  localStorage.setItem("trades", JSON.stringify(trades));
}
const money = v => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
const today = () => new Date().toISOString().slice(0, 10);
const day = d => new Date(d + "T00:00:00");

/* ===== 2. CALCULS AUTOMATIQUES ===== */
// Résultat en $ selon paire, direction, entrée, sortie et lot. Retourne null si la paire n'est pas reconnue.
function calcPnl(pair, dir, entry, exit, lot) {
  entry = +entry; exit = +exit; lot = +lot;
  if (!entry || !exit || !lot) return null;
  const p = pair.toUpperCase().replace(/[^A-Z]/g, "").replace(/USD[TC]$/, "USD"); // BTC/USDT -> BTCUSD
  const diff = (exit - entry) * (dir === "Sell" ? -1 : 1);
  let size = 100000;                                   // forex : 1 lot = 100 000
  if (p.startsWith("XAU")) size = 100;                 // or : 100 oz
  else if (p.startsWith("XAG")) size = 5000;           // argent
  else if (p.startsWith("BTC") || p.startsWith("ETH")) size = 1;
  else if (p.length !== 6) return null;
  if (p.endsWith("USD")) return diff * size * lot;     // ex: EUR/USD, XAU/USD
  if (p.startsWith("USD")) return diff * size * lot / exit; // ex: USD/JPY
  return null;                                         // croisées (GBP/JPY...) : résultat manuel
}
function statusOf(exit, pnl) {
  if (!exit && pnl === 0) return "Ouvert";
  return pnl > 0 ? "Gagnant" : pnl < 0 ? "Perdant" : "Break-even";
}
function rr(t) {
  const e = +t.entry, r = Math.abs(e - +t.stopLoss);
  return e && r && t.takeProfit ? Math.abs(+t.takeProfit - e) / r : null;
}
// Résultat en R : gain/perte divisé par la distance entrée → stop loss
function rMult(t) {
  const e = +t.entry, x = +t.exit, risk = Math.abs(e - +t.stopLoss);
  if (!e || !x || !t.stopLoss || !risk) return null;
  return (x - e) * (t.direction === "Sell" ? -1 : 1) / risk;
}
const fmtR = r => {
  if (r === null) return "—";
  r = Math.round(r * 100) / 100 || 0; // évite "-0.00R"
  return (r > 0 ? "+" : "") + r.toFixed(2) + "R";
};
const closed = () => trades.filter(t => t.status !== "Ouvert");
const sum = a => a.reduce((s, t) => s + t.pnl, 0);

/* ===== ANIMATION : changement de page en glissant ===== */
function go(url) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return (location.href = url);
  document.body.classList.add("leaving");
  setTimeout(() => (location.href = url), 230);
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[href$='.html']");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.target) return;
  e.preventDefault(); go(a.getAttribute("href"));
});
// Retour arrière du navigateur : on réaffiche la page
addEventListener("pageshow", () => document.body.classList.remove("leaving"));

/* ===== 3. MENU LATÉRAL (commun à toutes les pages) ===== */
const links = [["index", "Tableau de bord"], ["ajouter", "Ajouter un trade"], ["historique", "Historique"], ["analyse", "Analyse"], ["calendrier", "Calendrier"], ["rr", "Tableau R:R"]];
$("side").innerHTML = `<div class="brand"><img src="assets/logo.jpg" alt="ALT-TEST"> ALT-TEST</div>
  <button id="burger" aria-label="Menu" aria-expanded="false">☰</button>
  <nav id="menu"><div class="grp">Plateforme</div>` +
  links.map(([p, n], i) => `<a href="${p}.html" class="${p === page ? "on" : ""}" style="--i:${i}">${n}</a>`).join("") +
  `</nav><div class="foot">ALT-TEST Journal</div>`;
// Menu déroulant sur téléphone
$("burger").onclick = () => {
  const open = $("menu").classList.toggle("open");
  $("burger").setAttribute("aria-expanded", open);
  $("burger").textContent = open ? "✕" : "☰";
};

/* ===== 4. TABLE DES TRADES (historique + dashboard) ===== */
function rows(list, actions = true) {
  if (!list.length) return `<tr><td colspan="13" class="empty">Aucun trade trouvé.</td></tr>`;
  return list.map((t, i) => `<tr style="--i:${Math.min(i, 12)}">
    <td>${day(t.date).toLocaleDateString("fr-FR")}</td><td><b>${esc(t.pair)}</b></td>
    <td class="${t.direction === "Buy" ? "buy" : "sell"}">${t.direction}</td>
    <td>${esc(t.entry) || "—"}</td><td>${esc(t.exit) || "—"}</td><td>${esc(t.stopLoss) || "—"}</td><td>${esc(t.takeProfit) || "—"}</td>
    <td>${rr(t) ? "1:" + rr(t).toFixed(1) : "—"}</td><td>${t.risk}%</td>
    <td class="${t.pnl >= 0 ? "positive" : "negative"}">${money(t.pnl)}</td>
    <td class="${rMult(t) > 0 ? "positive" : rMult(t) < 0 ? "negative" : ""}">${fmtR(rMult(t))}</td>
    <td><span class="status ${t.status}">${t.status}</span></td>
    <td>${actions ? `<button data-act="edit" data-id="${t.id}">Modifier</button><button data-act="del" data-id="${t.id}">Supprimer</button>` : ""}</td></tr>`).join("");
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const id = Number(b.dataset.id);
  if (b.dataset.act === "edit") go("ajouter.html?edit=" + id);
  if (b.dataset.act === "del" && confirm("Voulez-vous vraiment supprimer ce trade ?")) {
    trades = trades.filter(t => t.id !== id); save(); init();
  }
});

/* ===== 5. TABLEAU DE BORD ===== */
function dashboard() {
  const c = closed(), w = c.filter(t => t.pnl > 0), l = c.filter(t => t.pnl < 0);
  const net = sum(c), gp = sum(w), gl = Math.abs(sum(l));
  const rrs = trades.map(rr).filter(Boolean);
  const set = (id, v) => $(id).textContent = v;
  set("balance", money(initialBalance + net));
  set("netProfit", money(net)); $("netProfit").className = "v " + (net >= 0 ? "green" : "red");
  set("winRate", (c.length ? w.length / c.length * 100 : 0).toFixed(1) + "%");
  set("winDetails", `${w.length} gagnant(s) · ${l.length} perdant(s)`);
  set("averageRR", "1:" + (rrs.length ? rrs.reduce((a, b) => a + b) / rrs.length : 0).toFixed(1));
  set("totalTrades", trades.length);
  set("openTrades", trades.length - c.length + " position(s) ouverte(s)");
  set("expectancy", money(c.length ? net / c.length : 0));
  set("averageWin", money(w.length ? gp / w.length : 0));
  set("averageLoss", money(l.length ? -gl / l.length : 0));
  set("bestTrade", money(c.length ? Math.max(...c.map(t => t.pnl)) : 0));
  set("worstTrade", money(c.length ? Math.min(...c.map(t => t.pnl)) : 0));
  const rs = c.map(rMult).filter(r => r !== null);
  set("avgR", fmtR(rs.length ? rs.reduce((a, b) => a + b) / rs.length : null));
  set("totalR", fmtR(rs.length ? rs.reduce((a, b) => a + b) : null));
  set("profitFactor", gl ? (gp / gl).toFixed(2) : gp ? "∞" : "0");
  $("initialBalance").value = initialBalance || "";
  $("recent").innerHTML = rows([...trades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5), false);
  chart(c);
}
function chart(c) {
  let bal = initialBalance; const vals = [bal];
  [...c].sort((a, b) => a.date.localeCompare(b.date)).forEach(t => vals.push(bal += t.pnl));
  const min = Math.min(...vals), max = Math.max(...vals), rg = max - min || 1;
  const pts = vals.map((v, i) => `${60 + i * (720 / Math.max(vals.length - 1, 1))},${220 - (v - min) / rg * 190}`).join(" ");
  const k = v => "$" + Math.round(v).toLocaleString("en-US");
  $("chart").innerHTML = `<defs><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C6F432" stop-opacity=".22"/><stop offset="1" stop-color="#C6F432" stop-opacity="0"/></linearGradient></defs>
  <g stroke="#252528"><path d="M60 30H780M60 125H780M60 220H780"/></g>
  <g fill="#8d8d94" font-size="12"><text x="0" y="34">${k(max)}</text><text x="0" y="129">${k((max + min) / 2)}</text><text x="0" y="224">${k(min)}</text></g>
  <polygon points="60,240 ${pts} 780,240" fill="url(#gr)"/><polyline points="${pts}" fill="none" stroke="#C6F432" stroke-width="2.5"/>`;
}
function saveBalance() {
  const v = $("initialBalance").value;
  if (v.trim() === "" || +v < 0) return alert("Veuillez entrer un capital valide.");
  initialBalance = +v; save(); dashboard();
}

/* ===== 6. AJOUTER / MODIFIER UN TRADE ===== */
const F = ["tradeDate", "pair", "direction", "entry", "exit", "lotSize", "stopLoss", "takeProfit", "risk", "timeframe", "session", "emotion", "strategy", "pnlManual"];
const askedId = Number(new URLSearchParams(location.search).get("edit")) || null;
const editId = trades.some(t => t.id === askedId) ? askedId : null; // trade introuvable = nouveau trade
function compute() {
  const manual = $("pnlManual").value;
  const exit = $("exit").value;
  let pnl = manual !== "" ? +manual : exit ? calcPnl($("pair").value, $("direction").value, $("entry").value, exit, $("lotSize").value) : 0;
  return { pnl, exit, manual: manual !== "" };
}
function preview() {
  const { pnl, exit } = compute();
  $("pvPnl").textContent = pnl === null ? "Paire non reconnue" : money(pnl);
  $("pvStatus").textContent = pnl === null ? "—" : statusOf(exit, pnl);
  const r = rr({ entry: $("entry").value, stopLoss: $("stopLoss").value, takeProfit: $("takeProfit").value });
  $("pvRR").textContent = r ? "1:" + r.toFixed(1) : "—";
}
function formPage() {
  $("tradeDate").value = today();
  const t = trades.find(x => x.id === editId);
  if (t) {
    F.forEach(f => { const k = { tradeDate: "date", direction: "direction" }[f] || f; if (f !== "pnlManual") $(f).value = t[k] ?? ""; });
    if (t.manual) $("pnlManual").value = t.pnl; // on remet le résultat saisi à la main
    $("formTitle").textContent = "Modifier le trade"; $("saveTrade").textContent = "Enregistrer les modifications";
  }
  $("tradeForm").addEventListener("input", preview); preview();
  $("tradeForm").addEventListener("submit", e => {
    e.preventDefault();
    const { pnl, exit, manual } = compute();
    if (pnl === null) return alert("Paire non reconnue pour le calcul automatique : entrez le résultat manuel ($).");
    const trade = {
      id: editId || Date.now(), date: $("tradeDate").value, pair: $("pair").value.toUpperCase(), direction: $("direction").value,
      entry: $("entry").value, exit, stopLoss: $("stopLoss").value, takeProfit: $("takeProfit").value,
      risk: +$("risk").value, lotSize: +$("lotSize").value, pnl: Math.round(pnl * 100) / 100, status: statusOf(exit, pnl), manual,
      timeframe: $("timeframe").value, session: $("session").value, emotion: $("emotion").value, strategy: $("strategy").value
    };
    trades = editId ? trades.map(x => x.id === editId ? trade : x) : [...trades, trade];
    save(); go("historique.html");
  });
}

/* ===== 7. HISTORIQUE (filtres + export) ===== */
function history() {
  const draw = () => {
    const s = $("searchTrade").value.toLowerCase(), st = $("filterStatus").value, p = $("filterPeriod").value;
    $("tradeTable").innerHTML = rows(trades.filter(t => {
      const age = (new Date() - day(t.date)) / 864e5;
      return t.pair.toLowerCase().includes(s) && (!st || t.status === st) && (p === "all" || (age >= 0 && age <= +p));
    }).sort((a, b) => b.date.localeCompare(a.date)));
  };
  ["searchTrade", "filterStatus", "filterPeriod"].forEach(i => $(i).addEventListener("input", draw)); draw();
  $("exportCSV").onclick = () => {
    if (!trades.length) return alert("Aucun trade à exporter.");
    const h = ["Date", "Paire", "Direction", "Entrée", "Sortie", "Stop Loss", "Take Profit", "Risque", "Résultat", "R", "Statut"];
    const r = trades.map(t => [t.date, t.pair, t.direction, t.entry, t.exit, t.stopLoss, t.takeProfit, t.risk, t.pnl, rMult(t)?.toFixed(2) ?? "", t.status]);
    const csv = [h, ...r].map(x => x.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
    a.download = "altest-journal.csv"; a.click();
  };
  $("backupBtn").onclick = backup;
  $("restoreBtn").onclick = () => $("restoreFile").click();
  $("restoreFile").onchange = e => { restore(e.target.files[0]); e.target.value = ""; };
}

/* ===== 7 bis. SAUVEGARDE / RESTAURATION (fichier JSON) ===== */
async function backup() {
  await loadGallery();
  const data = { app: "ALT-TEST", version: 1, date: new Date().toISOString(), initialBalance, trades,
    notes: localStorage.getItem("tradingNotes") || "", gallery };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  a.download = `altest-sauvegarde-${today()}.json`; a.click();
}
function restore(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = async () => {
    let d;
    try { d = JSON.parse(r.result); } catch { return alert("Fichier invalide."); }
    if (d.app !== "ALT-TEST" || !Array.isArray(d.trades)) return alert("Ce fichier n'est pas une sauvegarde ALT-TEST.");
    if (!confirm(`Remplacer vos données actuelles par cette sauvegarde (${d.trades.length} trades) ?`)) return;
    trades = d.trades; initialBalance = Number(d.initialBalance) || 0; save();
    localStorage.setItem("tradingNotes", d.notes || "");
    await store("readwrite", s => { s.clear(); (d.gallery || []).forEach(g => s.put(g)); });
    alert("Sauvegarde restaurée !"); init();
  };
  r.readAsText(file);
}

/* ===== 8. ANALYSE ===== */
function analyse() {
  const by = (key, id) => {
    const m = {};
    closed().forEach(t => { const k = t[key] || "—"; (m[k] ||= []).push(t); });
    $(id).innerHTML = Object.entries(m).map(([k, a]) => `<tr><td>${esc(k)}</td><td>${a.length}</td><td>${Math.round(a.filter(t => t.pnl > 0).length / a.length * 100)}%</td><td class="${sum(a) >= 0 ? "positive" : "negative"}">${money(sum(a))}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">Aucune donnée.</td></tr>`;
  };
  by("session", "bySession"); by("strategy", "byStrategy"); by("emotion", "byEmotion");
  $("tradeNotes").value = localStorage.getItem("tradingNotes") || "";
  $("saveNotes").onclick = () => { localStorage.setItem("tradingNotes", $("tradeNotes").value); alert("Notes enregistrées !"); };
}

/* ===== 8 bis. TABLEAU R:R ===== */
const pct = v => (v * 100).toFixed(1) + "%";
const breakEven = rr => 1 / (1 + rr);                       // taux minimum pour être rentable
const expect = (rr, wr) => wr * rr - (1 - wr);              // gain moyen par trade, en R
function rrPage() {
  const c = closed(), wins = c.filter(t => t.pnl > 0);
  const myWR = c.length ? wins.length / c.length : null;
  // R:R réel : gain moyen en R ÷ perte moyenne en R (sinon le R:R prévu)
  const rw = c.map(rMult).filter(r => r > 0), rl = c.map(rMult).filter(r => r < 0);
  const planned = trades.map(rr).filter(Boolean);
  let myRR = rw.length && rl.length ? (rw.reduce((a, b) => a + b) / rw.length) / Math.abs(rl.reduce((a, b) => a + b) / rl.length)
    : planned.length ? planned.reduce((a, b) => a + b) / planned.length : null;

  $("myWR").textContent = myWR === null ? "Pas de trade" : pct(myWR);
  $("myRR").textContent = myRR ? "1:" + myRR.toFixed(2) : "—";
  $("myNeed").textContent = myRR ? pct(breakEven(myRR)) : "—";
  const v = $("myVerdict");
  if (myWR === null || !myRR) { v.textContent = "Ajoute des trades avec SL"; v.className = ""; }
  else {
    const d = myWR - breakEven(myRR);
    v.textContent = Math.abs(d) < 0.001 ? "À l'équilibre" : d > 0 ? "Rentable ✓" : "Pas encore rentable ✗";
    v.className = Math.abs(d) < 0.001 ? "" : d > 0 ? "positive" : "negative";
  }

  const list = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  const near = myRR ? list.reduce((a, b) => Math.abs(b - myRR) < Math.abs(a - myRR) ? b : a) : null;
  $("rrTable").innerHTML = list.map((r, i) => {
    const be = breakEven(r), goal = Math.min(be + 0.10, 0.95), e = expect(r, goal);
    const d = myWR === null ? null : myWR - be;
    const mine = d === null ? "—" : Math.abs(d) < 0.001 ? `<span class="status">À l'équilibre</span>`
      : d > 0 ? `<span class="status Gagnant">Rentable</span>` : `<span class="status Perdant">Pas rentable</span>`;
    return `<tr style="--i:${i}" class="${r === near ? "hl" : ""}"><td><b>1:${r}</b></td><td>${pct(be)}</td><td class="positive">${pct(goal)}</td>
      <td>${fmtR(e)}</td><td>${fmtR(e * 100)}</td><td>${mine}</td></tr>`;
  }).join("");

  const calc = () => {
    const r = +$("cRR").value, wr = +$("cWR").value / 100, risk = +$("cRisk").value, n = +$("cN").value;
    if (!r || r <= 0) return;
    const e = expect(r, wr), total = e * risk * n;
    $("cNeed").textContent = pct(breakEven(r));
    $("cExp").textContent = fmtR(e);
    $("cTotal").textContent = (total > 0 ? "+" : "") + total.toFixed(1) + " %";
    $("cTotal").className = total >= 0 ? "positive" : "negative";
    $("cVerdict").textContent = e > 0 ? "Rentable ✓" : e < 0 ? "Perdante ✗" : "À l'équilibre";
    $("cVerdict").className = e > 0 ? "positive" : e < 0 ? "negative" : "";
  };
  ["cRR", "cWR", "cRisk", "cN"].forEach(id => $(id).addEventListener("input", calc));
  if (myRR) $("cRR").value = myRR.toFixed(1);
  if (myWR !== null) $("cWR").value = Math.round(myWR * 100);
  calc();
}

/* ===== 9. CALENDRIER + GALERIE ===== */
// IndexedDB : beaucoup plus d'espace que localStorage pour les images
const idb = new Promise((ok, no) => {
  const r = indexedDB.open("altest", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("gallery", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const store = (mode, fn) => idb.then(db => new Promise((ok, no) => {
  const tx = db.transaction("gallery", mode), q = fn(tx.objectStore("gallery"));
  tx.oncomplete = () => ok(q && q.result); tx.onerror = () => no(tx.error);
}));
async function loadGallery() { // déplace aussi les anciennes images de localStorage
  for (const g of JSON.parse(localStorage.getItem("gallery") || "[]")) await store("readwrite", s => s.put(g));
  localStorage.removeItem("gallery");
  gallery = (await store("readonly", s => s.getAll())).sort((a, b) => b.id - a.id);
}
let cur = new Date();
function calendar() {
  const y = cur.getFullYear(), m = cur.getMonth(), off = (new Date(y, m, 1).getDay() + 6) % 7;
  $("calendarMonth").textContent = cur.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  let h = ["L", "M", "M", "J", "V", "S", "D"].map(d => `<b>${d}</b>`).join("") + `<i class="n"></i>`.repeat(off);
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const key = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = closed().filter(t => t.date === key), p = sum(dt);
    h += `<i class="${dt.length ? (p > 0 ? "g" : p < 0 ? "r" : "") : ""}"><span>${d}</span>${dt.length ? `<span>${money(p)}</span>` : ""}</i>`;
  }
  $("calendarGrid").innerHTML = h;
}
function shrink(file, cb) { // réduit l'image pour ne pas remplir le stockage
  const r = new FileReader();
  r.onload = () => { const im = new Image(); im.onload = () => {
    const k = Math.min(1, 900 / im.width), c = document.createElement("canvas");
    c.width = im.width * k; c.height = im.height * k; c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    cb(c.toDataURL("image/jpeg", .7)); }; im.src = r.result; };
  r.readAsDataURL(file);
}
function drawGallery() {
  $("gallery").innerHTML = gallery.map(g => {
    const t = trades.find(x => x.id === g.tradeId);
    const info = t ? `<div class="info"><span>Paire : <b>${esc(t.pair)}</b></span><span>Direction : <b class="${t.direction === "Buy" ? "buy" : "sell"}">${t.direction}</b></span>
      <span>Entrée : <b>${esc(t.entry) || "—"}</b></span><span>Sortie : <b>${esc(t.exit) || "—"}</b></span>
      <span>SL : <b>${esc(t.stopLoss) || "—"}</b></span><span>TP : <b>${esc(t.takeProfit) || "—"}</b></span>
      <span>Résultat : <b class="${t.pnl >= 0 ? "positive" : "negative"}">${money(t.pnl)}</b></span><span>Date : <b>${day(t.date).toLocaleDateString("fr-FR")}</b></span></div>` : "";
    return `<div class="post"><img src="${g.img}" alt=""><div><h3>${esc(g.title || (t ? t.pair : "Trade"))}</h3>${info}<p style="margin-top:10px"><button class="btn o" data-gal="${g.id}">Supprimer</button></p></div></div>`;
  }).join("") || `<p class="empty">Aucune affiche publiée.</p>`;
}
function calendarPage() {
  const slideMonth = step => {
    cur.setMonth(cur.getMonth() + step); calendar();
    const g = $("calendarGrid"); g.classList.remove("from-l", "from-r");
    void g.offsetWidth; // relance l'animation
    g.classList.add(step > 0 ? "from-r" : "from-l");
  };
  $("prevM").onclick = () => slideMonth(-1);
  $("nextM").onclick = () => slideMonth(1);
  $("galTrade").innerHTML = `<option value="">Aucun</option>` + [...trades].sort((a, b) => b.date.localeCompare(a.date))
    .map(t => `<option value="${t.id}">${esc(t.pair)} · ${t.date} · ${t.direction}</option>`).join("");
  $("galForm").addEventListener("submit", e => {
    e.preventDefault();
    shrink($("galImg").files[0], img => {
      const g = { id: Date.now(), img, tradeId: Number($("galTrade").value) || null, title: $("galTitle").value };
      store("readwrite", s => s.put(g)).then(() => { gallery.unshift(g); $("galForm").reset(); drawGallery(); })
        .catch(() => alert("Stockage plein : supprimez d'anciennes affiches."));
    });
  });
  $("gallery").addEventListener("click", e => {
    const id = Number(e.target.dataset.gal); if (!id || !confirm("Supprimer cette affiche ?")) return;
    store("readwrite", s => s.delete(id)).then(() => { gallery = gallery.filter(g => g.id !== id); drawGallery(); });
  });
  calendar(); loadGallery().then(drawGallery);
}

/* ===== 10. DÉMARRAGE ===== */
function init() {
  if (page === "index") dashboard();
  if (page === "historique") history();
  if (page === "analyse") analyse();
}
if (page === "index") $("saveBalance").onclick = saveBalance;
if (page === "ajouter") formPage();
if (page === "calendrier") calendarPage();
if (page === "rr") rrPage();
init();