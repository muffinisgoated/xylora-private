const ADBLOCK_PATTERNS = [
    "googlesyndication.com",
    "googleadservices.com",
    "doubleclick.net",
    "adnxs.com",
    "amazon-adsystem.com",
    "rubiconproject.com",
    "pubmatic.com",
    "criteo.com",
    "openx.net",
    "taboola.com",
    "outbrain.com",
    "moatads.com",
    "casalemedia.com",
    "adsafeprotected.com",
    "chartbeat.com",
    "scorecardresearch.com",
    "quantserve.com",
    "krxd.net",
    "demdex.net",
    "advertising.com",
    "adtechus.com",
    "unityads.unity3d.com",
    "facebook.com/tr",
    "facebook.com/ads",
    "graph.facebook.com/pixel",
    "ads-api.twitter.com",
    "analytics.twitter.com",
    "youtube.com/api/stats/ads",
    "youtube.com/pagead",
    "youtube.com/get_midroll",
    "imacdn.com",
];

const ADBLOCK_HOST_PATTERN = new RegExp(
    [...new Set(ADBLOCK_PATTERNS.map(pattern => pattern.split('/')[0]))]
        .map(host => host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|'),
    'i'
);

function isAdBlocked(url) {
    let urlStr = url.toString();
    if (!ADBLOCK_HOST_PATTERN.test(urlStr)) return false;
    try {
        urlStr = decodeURIComponent(urlStr);
    } catch {
        // Keep checking the raw URL; malformed escapes must not abort fetch handling.
    }
    return ADBLOCK_PATTERNS.some(p => urlStr.includes(p));
}

const swPath = self.location.pathname;
const basePath = swPath.substring(0, swPath.lastIndexOf('/') + 1);
self.basePath = basePath;

self.$scramjet = {
    files: {
        wasm: "/storage/browser/scramjet.wasm.wasm",
        sync: "/storage/browser/scramjet.sync.js",
    }
};

importScripts("/storage/browser/scramjet.all.js?v=947bc65-url1");
importScripts("/storage/browser/bare-mux-2.1.8.js");

const { ScramjetServiceWorker } = $scramjetLoadWorker();

let configVersion = 0;
let loadedConfigVersion = -1;
let configLoad = null;

// Scramjet's message handler sets its instance config without initializing its
// shared rewrite state. Reload the persisted config before handling requests.
self.addEventListener("message", event => {
    if (event.data?.scramjet$type === "loadConfig") {
        configVersion++;
        event.stopImmediatePropagation();
    }
});

const scramjet = new ScramjetServiceWorker({
    prefix: basePath + "scramjet/"
});

async function loadScramjetConfig() {
    while (loadedConfigVersion !== configVersion) {
        if (!configLoad) {
            const version = configVersion;
            scramjet.config = null;
            configLoad = scramjet.loadConfig()
                .then(() => { loadedConfigVersion = version; })
                .finally(() => { configLoad = null; });
        }
        await configLoad;
    }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

let wispConfig = { wispurl: null, servers: [], autoswitch: true };

async function pingServer(url) {
    return new Promise(resolve => {
        const start = Date.now();
        try {
            const ws = new WebSocket(url);
            const t = setTimeout(() => { try { ws.close(); } catch {} resolve({ url, success: false, latency: null }); }, 3000);
            ws.onopen = () => { clearTimeout(t); try { ws.close(); } catch {} resolve({ url, success: true, latency: Date.now() - start }); };
            ws.onerror = () => { clearTimeout(t); resolve({ url, success: false, latency: null }); };
        } catch { resolve({ url, success: false, latency: null }); }
    });
}

function notifyClients(msg) {
    self.clients.matchAll().then(clients => clients.forEach(c => c.postMessage(msg)));
}

async function proactiveCheck() {
    if (!wispConfig.autoswitch || !wispConfig.servers?.length) return;
    const results = await Promise.all(wispConfig.servers.map(s => pingServer(s.url)));
    const currentOk = results.find(r => r.url === wispConfig.wispurl)?.success;
    if (!currentOk) {
        const best = results.filter(r => r.success).sort((a,b) => a.latency - b.latency)[0];
        if (best) {
            wispConfig.wispurl = best.url;
            notifyClients({ type: 'wispChanged', url: best.url, name: wispConfig.servers.find(s => s.url === best.url)?.name || 'Server', latency: best.latency });
        }
    }
}

self.addEventListener("message", ({ data }) => {
    if (data.type === "config") {
        if (data.wispurl) wispConfig.wispurl = data.wispurl;
        if (data.servers?.length) { wispConfig.servers = data.servers; if (wispConfig.autoswitch) setTimeout(proactiveCheck, 500); }
        if (typeof data.autoswitch !== 'undefined') wispConfig.autoswitch = data.autoswitch;
    } else if (data.type === "ping") {
        pingServer(wispConfig.wispurl).then(result => notifyClients({ type: 'pingResult', ...result }));
    }
});



self.addEventListener("fetch", event => {
    const requestUrl = new URL(event.request.url);
    if (
        requestUrl.origin !== self.location.origin ||
        !requestUrl.pathname.startsWith(basePath + "scramjet/")
    ) {
        return;
    }
    if (isAdBlocked(event.request.url)) {
        event.respondWith(new Response(null, { status: 204 }));
        return;
    }
    event.respondWith((async () => {
        await loadScramjetConfig();
        if (scramjet.route(event)) return scramjet.fetch(event);
        return fetch(event.request);
    })());
});