// (function () {
//     const METING_API = "https://api.qijieya.cn/meting/";
//     function metingSearch(q) {
//         return METING_API + "?type=search&id=" + encodeURIComponent(q.trim()) + "&limit=20";
//     }
//         async function runSearch(q) {
//             const res = await fetch(metingSearch(q));
//             if (!res.ok) throw new Error("search failed");
//             const items = await res.json();
//             const found = [];
//             (Array.isArray(items) ? items : []).forEach(function (x) {
//                 if (!x || !x.name) return;
//                 if (!latinOnly(x.name + " " + (x.artist || ""))) return;
//                 found.push({
//                     title: x.name,
//                     artist: x.artist || "Unknown",
//                     thumb: x.pic || FALLBACK_IMG,
//                     duration: 0,
//                     url: x.url || null,
//                     lrc: x.lrc || null,
//                 });
//             });
//             return found;
//         }

//     async function playRelated() {
//         const cur = queue[index];
//         setStatusNote("finding related tracks...");
//         let cands = [];
//         if (cur && cur.artist && cur.artist !== "Unknown") {
//             try {
//                 const hits = await runSearch(cur.artist);
//                 cands = hits.filter(function (x) { return x.title !== cur.title; });
//             } catch (e) {}
//         }
//         if (!cands.length) {
//             try {
//                 cands = await runSearch("top hits");
//             } catch (e) {}
//         }
//         if (!cands.length) return;
//         queue = cands;
//         index = 0;
//         write(K_QUEUE, { tracks: queue, index: index });
//         rebuildOrder();
//         playTrack(0);
//     }

//     const SC_SEARCH = "/api/sc-search";
//     const STREAM_URL = "/api/sc/stream?url=";
//     const FALLBACK_IMG =
//         "https://s3.envato.com/files/fed15e2f-5abf-4758-a1a2-3e3d68013f0d/inline_image_preview.jpg";
//     const NL = String.fromCharCode(10);
//     const K_QUEUE = "xylora.mq";
//     const K_STATE = "xylora.ms";
//     const K_LEADER = "xylora.leader";
//     const K_CMD = "xylora.cmd";
//     const K_LIKES = "xylora.likes";
//     const K_PL = "xylora.playlists";
//     const K_SHUF = "xylora.shuffle";
//     const K_RECENT = "xylora.recent";
//     const myId =
//         Math.random().toString(36).slice(2) + Date.now().toString(36);
//     const audio = new Audio();
//     audio.preload = "none";
//     audio.volume = 0.8;
//     let isLeader = false;
//     let queue = [];
//     let index = -1;
//     let lastNonce = "";
//     let lastMediaKey = "";
//     function read(key) {
//         try {
//             const raw = localStorage.getItem(key);
//             return raw ? JSON.parse(raw) : null;
//         } catch (e) {
//             return null;
//         }
//     }
//     function write(key, val) {
//         try {
//             localStorage.setItem(key, JSON.stringify(val));
//         } catch (e) {}
//     }
//     function fmtTime(sec) {
//         if (!sec || sec < 0) return "0:00";
//         const m = Math.floor(sec / 60);
//         const s = Math.floor(sec % 60);
//         return m + ":" + ("0" + s).slice(-2);
//     }
//     function streamFor(t) {
//         return STREAM_URL + encodeURIComponent(t.url);
//     }
//     function snapshot() {
//         const t = queue[index] || null;
//         return {
//             track: t
//                 ? { title: t.title, artist: t.artist, thumb: t.thumb }
//                 : null,
//             index: index,
//             playing: !audio.paused && !!t,
//             cur: audio.currentTime || 0,
//             dur: audio.duration || (t ? t.duration || 0 : 0),
//             vol: audio.volume,
//             at: Date.now(),
//         };
//     }
//     function publish() {
//         if (!isLeader) return;
//         write(K_STATE, snapshot());
//         write(K_LEADER, { id: myId, beat: Date.now() });
//     }
//     function claim() {
//         const cur = read(K_LEADER);
//         if (cur && cur.id !== myId && Date.now() - cur.beat < 4000) {
//             return false;
//         }
//         isLeader = true;
//         const saved = read(K_QUEUE);
//         if (saved && saved.tracks) {
//             queue = saved.tracks;
//             index = saved.index || 0;
//         }
//         write(K_LEADER, { id: myId, beat: Date.now() });
//         publish();
//         return true;
//     }
//     let shuffleOn = read(K_SHUF) === true;
//     let order = [];
//     let orderPos = 0;
//     function rebuildOrder() {
//         order = queue.map(function (_, i) { return i; });
//         if (shuffleOn && order.length) {
//             const cur = index >= 0 ? index : 0;
//             const rest = order.filter(function (x) { return x !== cur; });
//             for (let i = rest.length - 1; i > 0; i--) {
//                 const j = Math.floor(Math.random() * (i + 1));
//                 const tmp = rest[i];
//                 rest[i] = rest[j];
//                 rest[j] = tmp;
//             }
//             order = [cur].concat(rest);
//         }
//         orderPos = 0;
//     }
//     function step(d) {
//         if (!queue.length) return;
//         if (!shuffleOn) {
//             playTrack((index + d + queue.length) % queue.length);
//             return;
//         }
//         if (order.length !== queue.length) rebuildOrder();
//         orderPos = ((orderPos + d) % order.length + order.length) % order.length;
//         playTrack(order[orderPos]);
//     }
//     function toggleShuffle() {
//         shuffleOn = !shuffleOn;
//         write(K_SHUF, shuffleOn);
//         rebuildOrder();
//         paintShuffle();
//     }
//     function paintShuffle() {
//         const b = document.getElementById("shuffle");
//         if (b) {
//             if (shuffleOn) b.classList.add("shuffle-on");
//             else b.classList.remove("shuffle-on");
//         }
//     }
//     function readPlaylists() {
//         const o = read(K_PL);
//         return o && typeof o === "object" ? o : {};
//     }
//     function renderPlaylists() {
//         const box = document.getElementById("playlists");
//         if (!box) return;
//         box.innerHTML = "";
//         Object.keys(readPlaylists()).forEach(function (name) {
//             const b = document.createElement("button");
//             b.className = "navitem";
//             b.setAttribute("data-view", "pl:" + name);
//             b.textContent = name;
//             b.addEventListener("click", function () { showView("pl:" + name); });
//             box.appendChild(b);
//         });
//     }
//     function addToPlaylist(name, tr) {
//         const pls = readPlaylists();
//         if (!pls[name]) pls[name] = [];
//         if (tr && !pls[name].some(function (x) { return x.url === tr.url && x.title === tr.title; })) pls[name].push(tr);
//         write(K_PL, pls);
//         renderPlaylists();
//         if (view === "pl:" + name) showView(view);
//     }
//     let pendingPlTrack = null;
//     function createPlFromForm() {
//         const inp = document.getElementById("plname");
//         const nm = inp ? inp.value.trim() : "";
//         if (!nm) return;
//         addToPlaylist(nm, pendingPlTrack);
//         pendingPlTrack = null;
//         if (inp) inp.value = "";
//         const f = document.getElementById("plform");
//         if (f) f.style.display = "none";
//         showView("pl:" + nm);
//     }
//     function openPlMenu(tr, anchor) {
//         closePlMenu();
//         const menu = document.createElement("div");
//         menu.className = "plmenu";
//         menu.id = "plmenu";
//         Object.keys(readPlaylists()).forEach(function (name) {
//             const it = document.createElement("button");
//             it.textContent = name;
//             it.addEventListener("click", function (e) {
//                 e.stopPropagation();
//                 addToPlaylist(name, tr);
//                 closePlMenu();
//             });
//             menu.appendChild(it);
//         });
//         const nb = document.createElement("button");
//         nb.textContent = "+ new playlist";
//         nb.addEventListener("click", function (e) {
//             e.stopPropagation();
//             closePlMenu();
//             pendingPlTrack = tr;
//             const f = document.getElementById("plform");
//             if (f) {
//                 f.style.display = "block";
//                 document.getElementById("plname").focus();
//             }
//         });
//         menu.appendChild(nb);
//         document.body.appendChild(menu);
//         const r = anchor.getBoundingClientRect();
//         menu.style.top = (r.bottom + window.scrollY + 6) + "px";
//         menu.style.left = Math.max(8, r.left + window.scrollX - 120) + "px";
//         setTimeout(function () {
//             document.addEventListener("click", closePlMenu, { once: true });
//         }, 0);
//     }
//     function closePlMenu() {
//         const m = document.getElementById("plmenu");
//         if (m) m.remove();
//     }
//     let noteTimer = null;
//     function setStatusNote(msg) {
//         const ap = document.getElementById("apistatus");
//         if (!ap) return;
//         ap.textContent = msg;
//         if (noteTimer) clearTimeout(noteTimer);
//         noteTimer = setTimeout(function () { ap.textContent = "music online"; }, 4000);
//     }
//     async function resolveUrl(tr) {
//         if (tr.url) return tr.url;
//         if (tr.resolved) return tr.resolved;
//         try {
//             const res = await fetch(SC_SEARCH + "?q=" + encodeURIComponent(tr.artist + " " + tr.title) + "&limit=8");
//             if (!res.ok) return null;
//             const text = await res.text();
//             let best = null;
//             let bestDiff = 90;
//             text.split(NL).forEach(function (line) {
//                 const cut = line.indexOf("data:");
//                 if (cut === -1) return;
//                 let c;
//                 try { c = JSON.parse(line.slice(cut + 5)); } catch (e) { return; }
//                 if (!c || !c.url || !c.title) return;
//                 if (!latinOnly(c.title + " " + c.artist)) return;
//                 const d = Math.abs((c.duration || 0) - (tr.duration || 0));
//                 if (d < bestDiff) { bestDiff = d; best = c; }
//             });
//             if (!best) return null;
//             tr.resolved = best.url;
//             tr.url = best.url;
//             if (!tr.thumb) tr.thumb = best.thumb;
//             write(K_QUEUE, { tracks: queue, index: index });
//             return tr.url;
//         } catch (e) {
//             return null;
//         }
//     }
//     let candList = [];
//     let candPos = 0;
//     function streamCandidates(tr) {
//         const out = [];
//         if (tr.tidalId) {
//             out.push("/api/music/stream?id=" + encodeURIComponent(tr.tidalId) + "&source=tidal");
//             out.push("/api/music/stream?id=" + encodeURIComponent(tr.tidalId) + "&source=deezer");
//             out.push("/api/music/stream?id=" + encodeURIComponent(tr.tidalId) + "&source=monochrome");
//             out.push("/api/music/stream?id=" + encodeURIComponent(tr.tidalId) + "&source=qobuz");
//         }
//         if (tr.url && tr.url.indexOf("type=url") !== -1) out.push(tr.url);
//         else if (tr.url) out.push("/api/sc/stream?url=" + encodeURIComponent(tr.url));
//         return out;
//     }
//     function loadAudio(url) {
//         return new Promise(function (resolve, reject) {
//             const to = setTimeout(function () { done(false); }, 12000);
//             function done(ok) {
//                 clearTimeout(to);
//                 audio.removeEventListener("playing", onPlay);
//                 audio.removeEventListener("error", onErr);
//                 if (ok) resolve();
//                 else reject(new Error("audio failed"));
//             }
//             function onPlay() { done(true); }
//             function onErr() { done(false); }
//             audio.addEventListener("playing", onPlay);
//             audio.addEventListener("error", onErr);
//             audio.src = url;
//             audio.play().catch(function () {});
//         });
//     }
//     async function tryCandidates() {
//         while (candPos < candList.length) {
//             const url = candList[candPos];
//             candPos++;
//             try {
//                 await loadAudio(url);
//                 return true;
//             } catch (e) {}
//         }
//         const tr = queue[index];
//         if (tr && !tr.scTried) {
//             tr.scTried = true;
//             setStatusNote("finding playable match...");
//             const url = await resolveUrl(tr);
//             if (url) {
//                 try {
//                     await loadAudio("/api/sc/stream?url=" + encodeURIComponent(url));
//                     return true;
//                 } catch (e) {}
//             }
//         }
//         return false;
//     }
//     async function playTrack(i) {
//         if (i < 0 || i >= queue.length) return;
//         claim();
//         if (!isLeader) {
//             sendCmd("play", i);
//             return;
//         }
//         index = i;
//         if (shuffleOn) {
//             const at = order.indexOf(i);
//             orderPos = at === -1 ? 0 : at;
//         }
//         candList = streamCandidates(queue[i]);
//         candPos = 0;
//         setStatusNote("loading...");
//         const ok = await tryCandidates();
//         if (!ok) {
//             setStatusNote("no playable match found");
//             return;
//         }
//         write(K_QUEUE, { tracks: queue, index: index });
//         pushRecent(queue[i]);
//         publish();
//         refreshBar();
//         syncFullUI();
//         loadLyricsInto();
//     }
//     function togglePlay() {
//         if (!isLeader) {
//             const lead = read(K_LEADER);
//             if (lead && Date.now() - lead.beat < 4000) {
//                 sendCmd("toggle");
//                 return;
//             }
//             if (!queue.length) {
//                 const saved = read(K_QUEUE);
//                 if (saved && saved.tracks && saved.tracks.length) {
//                     queue = saved.tracks;
//                     index = saved.index || 0;
//                 } else {
//                     return;
//                 }
//             }
//             claim();
//             if (!isLeader) return;
//             if (index < 0) index = 0;
//             const t = queue[index];
//             if (!t) return;
//             if (!audio.src) audio.src = streamFor(t);
//             audio.play().catch(function () {});
//             publish();
//             refreshBar();
//             syncFullUI();
//             return;
//         }
//         if (audio.paused) {
//             audio.play().catch(function () {});
//         } else {
//             audio.pause();
//         }
//         publish();
//         refreshBar();
//         syncFullUI();
//     }
//     function sendCmd(cmd, value) {
//         write(K_CMD, {
//             cmd: cmd,
//             value: value === undefined ? null : value,
//             from: myId,
//             nonce: Math.random().toString(36).slice(2) + Date.now(),
//         });
//     }
//     function pollCmd() {
//         if (!isLeader) return;
//         const c = read(K_CMD);
//         if (!c || c.nonce === lastNonce || c.from === myId) return;
//         lastNonce = c.nonce;
//         if (c.cmd === "toggle") togglePlay();
//         else if (c.cmd === "next") step(1);
//         else if (c.cmd === "prev") step(-1);
//         else if (c.cmd === "play" && typeof c.value === "number")
//             playTrack(c.value);
//         else if (c.cmd === "seek" && typeof c.value === "number") {
//             try {
//                 audio.currentTime = c.value;
//             } catch (e) {}
//             publish();
//         } else if (c.cmd === "vol" && typeof c.value === "number") {
//             audio.volume = Math.max(0, Math.min(1, c.value));
//             publish();
//         }
//     }
//     function remoteSeek(v) {
//         if (isLeader) {
//             try {
//                 audio.currentTime = v;
//             } catch (e) {}
//             publish();
//         } else {
//             sendCmd("seek", v);
//         }
//     }
//     function remoteVol(v) {
//         if (isLeader) {
//             audio.volume = v;
//             publish();
//         } else {
//             sendCmd("vol", v);
//         }
//     }
//     function remoteStep(d) {
//         if (isLeader) step(d);
//         else sendCmd(d > 0 ? "next" : "prev");
//     }
//     function readLikes() {
//         const l = read(K_LIKES);
//         return l && typeof l === "object" ? l : {};
//     }
//     function toggleLike(t) {
//         const likes = readLikes();
//         if (likes[t.url]) delete likes[t.url];
//         else likes[t.url] = t;
//         write(K_LIKES, likes);
//         return !!likes[t.url];
//     }
//     function pushRecent(t) {
//         let r = read(K_RECENT);
//         if (!Array.isArray(r)) r = [];
//         r = r.filter(function (x) {
//             return x.url !== t.url;
//         });
//         r.unshift(t);
//         write(K_RECENT, r.slice(0, 30));
//     }
//     const lyricCache = {};
//     function parseLRC(s) {
//         const out = [];
//         const rows = s.split(NL);
//         for (let i = 0; i < rows.length; i++) {
//             const row = rows[i];
//             if (row.charAt(0) !== "[") continue;
//             const end = row.indexOf("]");
//             if (end === -1) continue;
//             const parts = row.slice(1, end).split(":");
//             if (parts.length < 2) continue;
//             const m = Number(parts[0]);
//             const sec = Number(parts[1]);
//             if (isNaN(m) || isNaN(sec)) continue;
//             const text = row.slice(end + 1).trim();
//             if (!text) continue;
//             out.push({ t: m * 60 + sec, line: text });
//         }
//         out.sort(function (a, b) { return a.t - b.t; });
//         return out;
//     }
//     const BLOCKED_RANGES = [[4352, 4607], [12352, 12543], [44032, 55215], [19968, 40959], [13312, 19903], [3584, 3711], [1536, 1791], [1424, 1535], [2304, 2431]];
//     function latinOnly(s) {
//         for (let i = 0; i < s.length; i++) {
//             const c = s.charCodeAt(i);
//             for (let j = 0; j < BLOCKED_RANGES.length; j++) {
//                 if (c >= BLOCKED_RANGES[j][0] && c <= BLOCKED_RANGES[j][1]) return false;
//             }
//         }
//         return true;
//     }
//     async function searchLrc(query) {
//         try {
//             const r = await fetch(
//                 "https://lrclib.net/api/search?q=" + encodeURIComponent(query),
//             );
//             if (!r.ok) return null;
//             const j = await r.json();
//             if (!Array.isArray(j)) return null;
//             for (let i = 0; i < j.length; i++) {
//                 const x = j[i];
//                 if (x && (x.plainLyrics || x.syncedLyrics)) return x;
//             }
//         } catch (e) {}
//         return null;
//     }
//     async function fetchLyrics(artist, title, lrcUrl) {
//         const key = artist + " - " + title;
//         if (lyricCache[key]) return lyricCache[key];
//         if (lrcUrl) {
//             try {
//                 const rl = await fetch(lrcUrl);
//                 if (rl.ok) {
//                     const txt = await rl.text();
//                     const lns = parseLRC(txt);
//                     if (lns.length) {
//                         const v0 = { text: lns.map(function (L) { return L.line; }).join(NL), lines: lns };
//                         lyricCache[key] = v0;
//                         return v0;
//                     }
//                 }
//             } catch (e) {}
//         }
//         const hit = (await searchLrc(artist + " " + title)) || (await searchLrc(title));
//         if (hit) {
//             const v = { text: hit.plainLyrics || "", lines: hit.syncedLyrics ? parseLRC(hit.syncedLyrics) : [] };
//             lyricCache[key] = v;
//             return v;
//         }
//         try {
//             const r1 = await fetch(
//                 "https://lrclib.net/api/get?artist_name=" +
//                     encodeURIComponent(artist) +
//                     "&track_name=" +
//                     encodeURIComponent(title),
//             );
//             if (r1.ok) {
//                 const j1 = await r1.json();
//                 if (j1 && (j1.plainLyrics || j1.syncedLyrics)) {
//                     const v = { text: j1.plainLyrics || "", lines: j1.syncedLyrics ? parseLRC(j1.syncedLyrics) : [] };
//                     lyricCache[key] = v;
//                     return v;
//                 }
//             }
//         } catch (e) {}
//         try {
//             const r2 = await fetch(
//                 "https://api.lyrics.ovh/v1/" +
//                     encodeURIComponent(artist) +
//                     "/" +
//                     encodeURIComponent(title),
//             );
//             if (r2.ok) {
//                 const j2 = await r2.json();
//                 if (j2 && j2.lyrics) {
//                     const v2 = { text: j2.lyrics, lines: [] };
//                     lyricCache[key] = v2;
//                     return v2;
//                 }
//             }
//         } catch (e) {}
//         const none = { text: "", lines: [] };
//         lyricCache[key] = none;
//         return none;
//     }
//     let bar = null;
//     let barImg = null;
//     let barTitle = null;
//     let barArtist = null;
//     let barPlay = null;
//     let barSeek = null;
//     function buildBar() {
//         if (document.getElementById("tracks")) return;
//         if (document.getElementById("xmbar")) return;
//         const css = document.createElement("style");
//         css.textContent =
//             "#xmbar{position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;align-items:center;gap:4px;padding:6px 14px;border-radius:18px;background:rgba(10,17,14,0.72);backdrop-filter:blur(18px) saturate(175%);-webkit-backdrop-filter:blur(18px) saturate(175%);border:1px solid rgba(123,183,154,0.14);box-shadow:0 16px 48px rgba(0,0,0,0.42);color:#e4efe9;font-family:Arial,Helvetica,sans-serif;max-width:calc(100vw - 24px);overflow:hidden}" +
//             "#xmbar .cd{width:40px;height:40px;border-radius:50%;position:relative;overflow:hidden;flex-shrink:0;animation:xspin 6s linear infinite}" +
//             "#xmbar .cd img{width:100%;height:100%;object-fit:cover}" +
//             "#xmbar .cd::after{content:'';position:absolute;top:50%;left:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#0d1612;border:2px solid #444}" +
//             "#xmbar .cd.off{animation-play-state:paused}#xmbar{flex-wrap:wrap}#xmbar .xm-ly{width:100%;max-height:110px;overflow-y:auto;font-size:11px;color:#88a49a;white-space:pre-wrap;display:none}" +
//             "@keyframes xspin{to{transform:rotate(360deg)}}" +
//             "#xmbar .xm-who{flex:1;min-width:0}" +
//             "#xmbar .xm-who b{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}" +
//             "#xmbar .xm-who span{display:block;font-size:11px;color:#88a49a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
//             "#xmbar button{width:38px;height:38px;border-radius:13px;border:none;background:transparent;color:#526a60;cursor:pointer;flex-shrink:0;font-size:12px;display:flex;align-items:center;justify-content:center}#xmbar button:hover{background:rgba(122,195,155,0.08);color:#9ab8aa}" +
//                 "#xmbar input[type=range]{accent-color:#5fae87;flex:1;min-width:30px}";
//         document.head.appendChild(css);
//         bar = document.createElement("div");
//         bar.id = "xmbar";
//         const cd = document.createElement("div");
//         cd.className = "cd off";
//         barImg = document.createElement("img");
//         barImg.alt = "";
//         barImg.src = FALLBACK_IMG;
//         cd.appendChild(barImg);
//         const who = document.createElement("div");
//         who.className = "xm-who";
//         barTitle = document.createElement("b");
//         barTitle.textContent = "nothing playing";
//         barArtist = document.createElement("span");
//         barArtist.textContent = "open music to start";
//         who.appendChild(barTitle);
//         who.appendChild(barArtist);
//         const prev = document.createElement("button");
//         prev.innerHTML = "|&#9664;";
//         prev.addEventListener("click", function () {
//             remoteStep(-1);
//         });
//         barPlay = document.createElement("button");
//         barPlay.innerHTML = "&#9654;";
//         barPlay.addEventListener("click", togglePlay);
//         const next = document.createElement("button");
//         next.innerHTML = "&#9654;|";
//         next.addEventListener("click", function () {
//             remoteStep(1);
//         });
//         barSeek = document.createElement("input");
//         barSeek.type = "range";
//         barSeek.min = "0";
//         barSeek.max = "1000";
//         barSeek.value = "0";
//         barSeek.addEventListener("input", function () {
//             const st = read(K_STATE);
//             const dur = st ? st.dur : 0;
//             if (dur) remoteSeek((Number(barSeek.value) / 1000) * dur);
//         });
//         bar.appendChild(cd);
//         bar.appendChild(who);
//         bar.appendChild(prev);
//         bar.appendChild(barPlay);
//         bar.appendChild(next);
//         const lyrBtn = document.createElement("button");
//         lyrBtn.innerHTML = "&#9834;";
//         lyrBtn.addEventListener("click", function () {
//             const box = document.getElementById("xmlyr");
//             if (!box) return;
//             if (box.style.display === "block") box.style.display = "none";
//             else { box.style.display = "block"; refreshBar(); }
//         });
//         bar.appendChild(lyrBtn);
//         const lyrBox = document.createElement("div");
//         lyrBox.id = "xmlyr";
//         lyrBox.className = "xm-ly";
//         lyrBox.textContent = "lyrics appear here";
//         bar.appendChild(lyrBox);
//         bar.appendChild(barSeek);
//         document.body.appendChild(bar);
//     }
//     function frameHasMusic() {
//         try {
//             const f = document.getElementById("frame");
//             if (!f) return false;
//             const s = (f.src || "") + "|" + (f.getAttribute("src") || "");
//             return s.indexOf("music.html") !== -1;
//         } catch (e) {
//             return false;
//         }
//     }
//     function refreshBar() {
//         if (!bar) return;
//         bar.style.display = frameHasMusic() ? "none" : "";
//         const st = isLeader ? snapshot() : read(K_STATE);
//         const cd = bar.querySelector(".cd");
//         if (!st || !st.track) {
//             barTitle.textContent = "nothing playing";
//             barArtist.textContent = "open music to start";
//             barImg.src = FALLBACK_IMG;
//             if (cd) cd.classList.add("off");
//             barPlay.innerHTML = "&#9654;";
//             return;
//         }
//         barTitle.textContent = st.track.title;
//         barArtist.textContent = st.track.artist;
//         barImg.src = st.track.thumb || FALLBACK_IMG;
//         if (cd) {
//             if (st.playing) cd.classList.remove("off");
//             else cd.classList.add("off");
//         }
//         barPlay.innerHTML = st.playing ? "&#10074;&#10074;" : "&#9654;";
//         if (st.dur && document.activeElement !== barSeek) {
//             barSeek.value = String(Math.floor((st.cur / st.dur) * 1000));
//         }
//         const lb = document.getElementById("xmlyr");
//         if (lb && lb.style.display === "block" && st && st.track) {
//             const lk = st.track.title + "|" + st.track.artist;
//             if (lb.getAttribute("data-k") !== lk) {
//                 lb.setAttribute("data-k", lk);
//                 lb.textContent = "searching lyrics...";
//                 fetchLyrics(st.track.artist, st.track.title, st.track.lrc).then(function (x) {
//                     if (lb.getAttribute("data-k") === lk) lb.textContent = (x && x.text) || "no lyrics found";
//                 });
//             }
//         }
//         updateMedia(st);
//     }
//     function updateMedia(st) {
//         try {
//             if (!("mediaSession" in navigator)) return;
//             const key = st && st.track ? st.track.title + "|" + st.track.artist : "";
//             if (key !== lastMediaKey) {
//                 lastMediaKey = key;
//                 if (st && st.track) {
//                     navigator.mediaSession.metadata = new MediaMetadata({
//                         title: st.track.title,
//                         artist: st.track.artist,
//                         artwork: [{ src: st.track.thumb || FALLBACK_IMG }],
//                     });
//                 }
//             }
//             navigator.mediaSession.playbackState = st && st.playing ? "playing" : "paused";
//         } catch (e) {}
//     }
//     function setupMediaKeys() {
//         try {
//             if (!("mediaSession" in navigator)) return;
//             navigator.mediaSession.setActionHandler("play", function () {
//                 togglePlay();
//             });
//             navigator.mediaSession.setActionHandler("pause", function () {
//                 togglePlay();
//             });
//             navigator.mediaSession.setActionHandler("previoustrack", function () {
//                 remoteStep(-1);
//             });
//             navigator.mediaSession.setActionHandler("nexttrack", function () {
//                 remoteStep(1);
//             });
//         } catch (e) {}
//     }
//     audio.addEventListener("ended", function () {
//         if (!isLeader) return;
//         if (shuffleOn) { step(1); return; }
//         if (index >= queue.length - 1) playRelated();
//         else step(1);
//     });
//     audio.addEventListener("play", publish);
//     audio.addEventListener("pause", publish);
//     audio.addEventListener("timeupdate", function () {
//         if (isLeader) refreshBar();
//     });
//     window.addEventListener("beforeunload", function () {
//         if (isLeader) {
//             publish();
//             try {
//                 localStorage.removeItem(K_LEADER);
//             } catch (e) {}
//         }
//     });
//     window.addEventListener("storage", function (e) {
//         if (e.key === K_STATE) {
//             refreshBar();
//             syncFullUI();
//         }
//     });
//     setInterval(function () {
//         if (isLeader) {
//             const lead = read(K_LEADER);
//             if (!lead || lead.id !== myId) {
//                 isLeader = false;
//             } else {
//                 publish();
//             }
//         }
//         pollCmd();
//         const live = isLeader ? snapshot() : read(K_STATE);
//         updateMedia(live);
//         refreshBar();
//         syncFullUI();
//     }, 1000);
//     const tracksEl = document.getElementById("tracks");
//     if (tracksEl) {
//         const searchInput = document.getElementById("search");
//         const countEl = document.getElementById("count");
//         const apiStatus = document.getElementById("apistatus");
//         const emptyEl = document.getElementById("empty");
//         const pimg = document.getElementById("pimg");
//         const ptitle = document.getElementById("ptitle");
//         const partist = document.getElementById("partist");
//         const seekEl = document.getElementById("seek");
//         const volEl = document.getElementById("vol");
//         const tcur = document.getElementById("tcur");
//         const tdur = document.getElementById("tdur");
//         const lyricPanel = document.getElementById("lyrics");
//         const lyricText = document.getElementById("lyricstext");
//         const lyricTitle = document.getElementById("lyricstitle");
//         let searchTimer = null;
//         let view = "home";
//         let lastResults = [];
//         function trackRow(t, i) {
//             const likes = readLikes();
//             const row = document.createElement("div");
//             row.className = "track";
//             const img = document.createElement("img");
//             img.loading = "lazy";
//             img.src = t.thumb || FALLBACK_IMG;
//             img.alt = t.title;
//             img.onerror = function () {
//                 img.src = FALLBACK_IMG;
//             };
//             const info = document.createElement("div");
//             info.className = "tinfo";
//             const title = document.createElement("div");
//             title.className = "tname";
//             title.textContent = t.title;
//             const artist = document.createElement("div");
//             artist.className = "tart";
//             artist.textContent = t.artist;
//             info.appendChild(title);
//             info.appendChild(artist);
//             const trow = document.createElement("div");
//             trow.className = "trow";
//             const dur = document.createElement("div");
//             dur.className = "tdur";
//             dur.textContent = fmtTime(t.duration);
//             const tbtns = document.createElement("div");
//             tbtns.className = "tbtns";
//             const like = document.createElement("button");
//             like.className = "likebtn";
//             like.textContent = likes[t.url] ? "♥" : "♡";
//             like.addEventListener("click", function (e) {
//                 e.stopPropagation();
//                 const on = toggleLike(t);
//                 like.textContent = on ? "♥" : "♡";
//                 if (view !== "home") showView(view);
//             });
//             const btn = document.createElement("button");
//             btn.className = "playbtn";
//             btn.innerHTML = "&#9654;";
//             btn.addEventListener("click", function (e) {
//                 e.stopPropagation();
//                 userPlay(i);
//             });
//             tbtns.appendChild(like);
//             tbtns.appendChild(btn);
//             const pl = document.createElement("button");
//             pl.textContent = "+";
//             pl.title = "add to playlist";
//             pl.addEventListener("click", function (e) {
//                 e.stopPropagation();
//                 openPlMenu(t, pl);
//             });
//             tbtns.appendChild(pl);
//             if (view.indexOf("pl:") === 0) {
//                 const rx = document.createElement("button");
//                 rx.textContent = "x";
//                 rx.title = "remove";
//                 rx.addEventListener("click", function (e) {
//                     e.stopPropagation();
//                     const nm = view.slice(3);
//                     const pls = readPlaylists();
//                     pls[nm] = (pls[nm] || []).filter(function (x) { return x.url !== t.url; });
//                     write(K_PL, pls);
//                     showView(view);
//                 });
//                 tbtns.appendChild(rx);
//             }
//             trow.appendChild(dur);
//             trow.appendChild(tbtns);
//             info.appendChild(trow);
//             row.appendChild(img);
//             row.appendChild(info);
//             row.addEventListener("click", function () {
//                 userPlay(i);
//             });
//             return row;
//         }
//         function renderList(list, label) {
//             tracksEl.innerHTML = "";
//             list.forEach(function (t, i) {
//                 const r = trackRow(t, i);
//                 if (queue[index] && queue[index].url === t.url) r.classList.add("playing");
//                 tracksEl.appendChild(r);
//             });
//             countEl.textContent = list.length + " " + label;
//             emptyEl.style.display = list.length ? "none" : "block";
//         }
//         function render() {
//             renderList(queue, "tracks");
//         }
//         function userPlay(i) {
//             write(K_QUEUE, { tracks: queue, index: i });
//             playTrack(i);
//             render();
//         }
//         function showView(v) {
//             view = v;
//             document.querySelectorAll(".navitem").forEach(function (n) {
//                 if (n.getAttribute("data-view") === v) n.classList.add("active");
//                 else n.classList.remove("active");
//             });
//             document.querySelectorAll(".tab").forEach(function (b) {
//                 b.classList.remove("active");
//             });
//             if (v.indexOf("pl:") === 0) {
//                 const nm = v.slice(3);
//                 const pls = readPlaylists();
//                 queue = pls[nm] || [];
//                 index = -1;
//                 write(K_QUEUE, { tracks: queue, index: index });
//                 renderList(queue, nm);
//             } else if (v === "library") {
//                 queue = Object.values(readLikes());
//                 index = -1;
//                 write(K_QUEUE, { tracks: queue, index: index });
//                 renderList(queue, "liked tracks");
//             } else if (v === "recent") {
//                 const r = read(K_RECENT);
//                 queue = Array.isArray(r) ? r : [];
//                 index = -1;
//                 write(K_QUEUE, { tracks: queue, index: index });
//                 renderList(queue, "recently played");
//             } else {
//                 queue = lastResults.slice();
//                 index = -1;
//                 write(K_QUEUE, { tracks: queue, index: index });
//                 render();
//             }
//         }
//         async function searchMusic(q) {
//             view = "home";
//             document.querySelectorAll(".navitem").forEach(function (n) {
//                 if (n.getAttribute("data-view") === "home") n.classList.add("active");
//                 else n.classList.remove("active");
//             });
//             countEl.textContent = "searching...";
//             try {
//                 const tries = [q];
//                 if (q === "top hits") {
//                     tries.push("billboard hot 100");
//                     tries.push("pop hits");
//                     tries.push("drake");
//                 }
//                 let found = [];
//                 for (let qi = 0; qi < tries.length; qi++) {
//                     found = await runSearch(tries[qi]);
//                     if (found.length) break;
//                 }
//                 queue = found;
//                 lastResults = found.slice();
//                 index = -1;
//                 write(K_QUEUE, { tracks: queue, index: index });
//                 apiStatus.textContent = "music online";
//             } catch (e) {
//                 queue = [];
//                 apiStatus.textContent = "music offline";
//             }
//             render();
//         }
//         let lastUpKey = "";
//         function renderUpNext() {
//             const box = document.getElementById("upnext");
//             if (!box) return;
//             const key = queue.length + "|" + index;
//             if (key === lastUpKey) return;
//             lastUpKey = key;
//             box.innerHTML = "";
//             queue.forEach(function (tr, i) {
//                 if (i === index) return;
//                 const r = document.createElement("div");
//                 r.className = "uprow";
//                 const im = document.createElement("img");
//                 im.loading = "lazy";
//                 im.src = tr.thumb || FALLBACK_IMG;
//                 im.alt = tr.title;
//                 const tx = document.createElement("div");
//                 tx.className = "uptx";
//                 const nm = document.createElement("b");
//                 nm.textContent = tr.title;
//                 const ar = document.createElement("span");
//                 ar.textContent = tr.artist;
//                 tx.appendChild(nm);
//                 tx.appendChild(ar);
//                 r.appendChild(im);
//                 r.appendChild(tx);
//                 r.addEventListener("click", function () { userPlay(i); });
//                 box.appendChild(r);
//             });
//         }
//         function syncFullUI() {
//             const st = isLeader ? snapshot() : read(K_STATE);
//             if (!st || !st.track) {
//                 ptitle.textContent = "nothing playing";
//                 partist.textContent = "search and pick a track";
//                 pimg.src = FALLBACK_IMG;
//                 document.getElementById("play").innerHTML = "&#9654;";
//                 return;
//             }
//             ptitle.textContent = st.track.title;
//             partist.textContent = st.track.artist;
//             const sa = document.getElementById("side-art");
//             if (sa) sa.src = st.track.thumb || FALLBACK_IMG;
//             const stt = document.getElementById("side-title");
//             if (stt) stt.textContent = st.track.title;
//             const sar = document.getElementById("side-artist");
//             if (sar) sar.textContent = st.track.artist;
//             renderUpNext();
//             pimg.src = st.track.thumb || FALLBACK_IMG;
//             document.getElementById("play").innerHTML = st.playing ? "&#10074;&#10074;" : "&#9654;";
//             tcur.textContent = fmtTime(st.cur);
//             tdur.textContent = fmtTime(st.dur);
//             if (st.dur && document.activeElement !== seekEl) {
//                 seekEl.value = String(Math.floor((st.cur / st.dur) * 1000));
//             }
//             const cd = document.getElementById("bigcd");
//             if (cd) {
//                 if (st.playing) cd.classList.remove("off");
//                 else cd.classList.add("off");
//             }
//             if (lyricPanel && lyricPanel.classList.contains("open")) loadLyricsInto();
//         }
//         let karaKey = "";
//         let karaLines = [];
//         let karaTimer = null;
//         function paintWords(el, line, p) {
//             const words = line.split(" ");
//             const n2 = Math.round(p * words.length);
//             el.innerHTML = "";
//             const a = document.createElement("span");
//             a.className = "done";
//             a.textContent = words.slice(0, n2).join(" ");
//             const b = document.createElement("span");
//             b.className = "todo";
//             b.textContent = (n2 > 0 && n2 < words.length ? " " : "") + words.slice(n2).join(" ");
//             el.appendChild(a);
//             el.appendChild(b);
//         }
//         function renderKaraoke(key, lines) {
//             karaKey = key;
//             karaLines = lines;
//             lyricText.innerHTML = "";
//             lines.forEach(function (L) {
//                 const d = document.createElement("div");
//                 d.className = "kline";
//                 d.textContent = L.line;
//                 lyricText.appendChild(d);
//             });
//             if (karaTimer) clearInterval(karaTimer);
//             karaTimer = setInterval(karaokeTick, 250);
//         }
//         function stopKaraoke() {
//             if (karaTimer) clearInterval(karaTimer);
//             karaTimer = null;
//             karaLines = [];
//             karaKey = "";
//         }
//         function karaokeTick() {
//             if (!karaLines.length) return;
//             const st = isLeader ? snapshot() : read(K_STATE);
//             const cur = st ? st.cur || 0 : 0;
//             let ai = 0;
//             for (let i = 0; i < karaLines.length; i++) {
//                 if (karaLines[i].t <= cur + 0.3) ai = i;
//             }
//             const kids = lyricText.childNodes;
//             for (let i = 0; i < kids.length && i < karaLines.length; i++) {
//                 const el = kids[i];
//                 if (i < ai) { el.className = "kline past"; paintWords(el, karaLines[i].line, 1); }
//                 else if (i === ai) {
//                     el.className = "kline on";
//                     const next = i + 1 < karaLines.length ? karaLines[i + 1].t : karaLines[i].t + 4;
//                     const span = next - karaLines[i].t;
//                     const pr = span > 0 ? (cur - karaLines[i].t) / span : 1;
//                     paintWords(el, karaLines[i].line, Math.max(0, Math.min(1, pr)));
//                     try { lyricText.scrollTop = el.offsetTop - 60; } catch (e) {}
//                 }
//                 else { el.className = "kline"; paintWords(el, karaLines[i].line, 0); }
//             }
//         }
//         async function loadLyricsInto() {
//             if (!lyricPanel || !lyricPanel.classList.contains("open")) return;
//             const st = isLeader ? snapshot() : read(K_STATE);
//             if (!st || !st.track) {
//                 lyricText.textContent = "play something first";
//                 return;
//             }
//             const gkey = st.track.title + "|" + st.track.artist;
//             if (gkey === karaKey && karaLines.length) return;
//             lyricTitle.textContent = st.track.title + " - " + st.track.artist;
//             lyricText.textContent = "searching lyrics...";
//             const got = await fetchLyrics(st.track.artist, st.track.title, st.track.lrc);
//             const now = isLeader ? snapshot() : read(K_STATE);
//             const nowKey = now && now.track ? now.track.title + "|" + now.track.artist : "";
//             if (nowKey !== gkey) return;
//             if (got.lines && got.lines.length) {
//                 renderKaraoke(gkey, got.lines);
//             } else {
//                 stopKaraoke();
//                 lyricText.textContent = got.text || "no lyrics found";
//             }
//         }
//         document.getElementById("play").addEventListener("click", togglePlay);
//         document.getElementById("shuffle").addEventListener("click", toggleShuffle);
//         document.getElementById("next").addEventListener("click", function () {
//             remoteStep(1);
//         });
//         document.getElementById("prev").addEventListener("click", function () {
//             remoteStep(-1);
//         });
//         document.getElementById("lyricbtn").addEventListener("click", function () {
//             lyricPanel.classList.toggle("open");
//             if (lyricPanel.classList.contains("open")) loadLyricsInto();
//             else stopKaraoke();
//         });
//         document.getElementById("lyricsclose").addEventListener("click", function () {
//             lyricPanel.classList.remove("open");
//             stopKaraoke();
//         });
//         document.querySelectorAll(".tab").forEach(function (b) {
//             b.addEventListener("click", function () {
//                 document.querySelectorAll(".tab").forEach(function (x) {
//                     x.classList.remove("active");
//                 });
//                 b.classList.add("active");
//                 const vv = b.getAttribute("data-view");
//                 if (vv) showView(vv);
//                 else searchMusic(b.getAttribute("data-q") || "lofi");
//             });
//         });
//         document.querySelectorAll(".navitem").forEach(function (n) {
//             n.addEventListener("click", function () {
//                 showView(n.getAttribute("data-view") || "home");
//             });
//         });
//         seekEl.addEventListener("input", function () {
//             const st = isLeader ? snapshot() : read(K_STATE);
//             const dur = st ? st.dur : 0;
//             if (dur) remoteSeek((Number(seekEl.value) / 1000) * dur);
//         });
//         volEl.addEventListener("input", function () {
//             remoteVol(Number(volEl.value) / 100);
//         });
//         audio.volume = 0.8;
//         searchInput.addEventListener("input", function (e) {
//             if (searchTimer) clearTimeout(searchTimer);
//             searchTimer = setTimeout(function () {
//                 const qq = e.target.value.trim();
//                 if (qq) searchMusic(qq);
//             }, 400);
//         });
//         const first = read(K_QUEUE);
//         if (first && first.tracks) {
//             queue = first.tracks;
//             index = first.index || 0;
//             lastResults = first.tracks.slice();
//         }
//         pimg.src = FALLBACK_IMG;
//         paintShuffle();
//         rebuildOrder();
//         renderPlaylists();
//         document.getElementById("newpl").addEventListener("click", function () {
//             const f = document.getElementById("plform");
//             if (!f) return;
//             if (f.style.display === "block") f.style.display = "none";
//             else {
//                 pendingPlTrack = queue[index] || queue[0] || null;
//                 f.style.display = "block";
//                 document.getElementById("plname").focus();
//             }
//         });
//         document.getElementById("plcreate").addEventListener("click", createPlFromForm);
//         document.getElementById("plname").addEventListener("keydown", function (e) {
//             if (e.key === "Enter") createPlFromForm();
//         });
//         searchMusic("top hits");
//     } else {
//         buildBar();
//         refreshBar();
//     }
//     var syncFullUI = typeof syncFullUI === "function" ? syncFullUI : function () {};
//     var loadLyricsInto = typeof loadLyricsInto === "function" ? loadLyricsInto : function () {};
// })();
// whoever made this shit its terrible