const axios = require('axios');
const WebSocket = require('ws');
const fs = require('fs');
const dns = require('dns');
const tls = require('tls');
const http2 = require('http2');
dns.setDefaultResultOrder('ipv4first');
function cleanText(str) {
    if (!str) return '';
    const turkishMap = {
        'ğ': 'g', 'Ğ': 'g',
        'ü': 'u', 'Ü': 'u',
        'ş': 's', 'Ş': 's',
        'ı': 'i', 'İ': 'i',
        'ö': 'o', 'Ö': 'o',
        'ç': 'c', 'Ç': 'c'
    };
    let cleaned = str.replace(/[ğĞüÜşŞıİöÖçÇ]/g, c => turkishMap[c] || c);
    cleaned = cleaned.toLowerCase();
    cleaned = cleaned.replace(/[.,!?;:()\"'\-_]/g, '');
    return cleaned;
}
const config = {
    token: "MTQ3OTk0NTg0MDAxMjMwMDM2OQ.Gyv0i-.CrB9o7IECFqLJsd-6Y8pk15blZDIUynR9JgBSs",
    claimGuildId: "1449594552498524356",
    webhookUrl: "https://discord.com/api/webhooks/1449858327331733514/jLxLkQ4HZd4HLBj1yNZbSKV8Tv_WSCpA4iJYmkPmywj1MPuFofq9OGmpXG7Mm5gIlf48",
    gatewayUrl: "wss://gateway.discord.gg/?v=10&encoding=json"
};
let mfaToken = null;
function loadMfaToken() {
    try {
        if (fs.existsSync('./mfa.txt')) {
            mfaToken = fs.readFileSync('./mfa.txt', 'utf8').trim();
            if (mfaToken) console.log("[mfa] token yuklendi");
            else mfaToken = null;
        }
    } catch(e) {}
}
loadMfaToken();
fs.watchFile('./mfa.txt', { interval: 500 }, loadMfaToken);
async function sendWebhook(title, desc, color = 0x00ff00, mention = null) {
    if (!config.webhookUrl) return;
    title = cleanText(title);
    desc = cleanText(desc);
    const payload = {
        embeds: [{ title, description: desc, color, timestamp: new Date().toISOString() }]
    };
    if (mention) payload.content = mention;
    axios.post(config.webhookUrl, payload).catch(e => console.error("[webhook] hata:", e.message));
}
const commonHeaders = {
    'authorization': config.token,
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    'x-super-properties': 'eyJvcyI6IldpbmRvd3MiLCJicm93c2VyIjoiRmlyZWZveCIsImRldmljZSI6IiIsInN5c3RlbV9sb2NhbGUiOiJ0ci1UUiIsImJyb3dzZXJfdXNlcl9hZ2VudCI6Ik1vemlsbGEvNS4wIChXaW5kb3dzIE5UIDEwLjA7IFdpbjY0OyB4NjQ7IHJ2OjEzMy4wKSBHZWNrby8yMDEwMDEwMSBGaXJlZm94LzEzMy4wIiwiYnJvd3Nlcl92ZXJzaW9uIjoiMTMzLjAiLCJvc192ZXJzaW9uIjoiMTAiLCJyZWZlcnJlciI6Imh0dHBzOi8vd3d3Lmdvb2dsZS5jb20vIiwicmVmZXJyaW5nX2RvbWFpbiI6Ind3dy5nb29nbGUuY29tIiwic2VhcmNoX2VuZ2luZSI6Imdvb2dsZSIsInJlZmVycmVyX2N1cnJlbnQiOiIiLCJyZWZlcnJpbmdfZG9tYWluX2N1cnJlbnQiOiIiLCJyZWxlYXNlX2NoYW5uZWwiOiJjYW5hcnkiLCJjbGllbnRfYnVpbGRfbnVtYmVyIjozNTYxNDAsImNsaWVudF9ldmVudF9zb3VyY2UiOm51bGwsImhhc19jbGllbnRfbW9kcyI6ZmFsc2V9',
    'content-type': 'application/json'
};
if (mfaToken) commonHeaders['x-discord-mfa-authorization'] = mfaToken;
async function claimTls(vanityCode) {
    return new Promise((resolve) => {
        const body = JSON.stringify({ code: vanityCode });
        const headers = { ...commonHeaders };
        const headerStr = Object.entries(headers).map(([k,v]) => `${k}: ${v}`).join('\r\n');
        const request = `PATCH /api/v10/guilds/${config.claimGuildId}/vanity-url HTTP/1.1\r\nHost: canary.discord.com\r\n${headerStr}\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
        const socket = tls.connect(443, 'canary.discord.com', { rejectUnauthorized: true });
        let response = '';
        let resolved = false;
        const done = (success, status, bodyText, errorMsg = null) => {
            if (resolved) return;
            resolved = true;
            socket.destroy();
            if (errorMsg) resolve({ success, error: errorMsg, method: 'tls', status, body: bodyText });
            else resolve({ success, status, body: bodyText, method: 'tls' });
        };
        socket.on('connect', () => socket.write(request));
        socket.on('data', chunk => {
            response += chunk.toString();
            if (!resolved) {
                setTimeout(() => {
                    if (!resolved) {
                        const statusMatch = response.match(/HTTP\/1\.1 (\d+)/);
                        const status = statusMatch ? parseInt(statusMatch[1]) : 0;
                        const bodyStart = response.indexOf('\r\n\r\n');
                        const respBody = bodyStart !== -1 ? response.substring(bodyStart+4) : response;
                        done(true, status, respBody);
                    }
                }, 500);
            }
        });
        socket.on('error', err => done(false, 0, '', err.message));
        socket.setTimeout(5000, () => { if (!resolved) done(false, 0, '', 'timeout'); });
    });
}
async function claimHttp2(vanityCode) {
    return new Promise((resolve) => {
        const body = JSON.stringify({ code: vanityCode });
        const headers = {
            ':method': 'PATCH',
            ':path': `/api/v10/guilds/${config.claimGuildId}/vanity-url`,
            ...commonHeaders
        };
        const client = http2.connect('https://canary.discord.com');
        const req = client.request(headers);
        let data = '';
        let status = 0;
        req.on('response', (respHeaders) => {
            status = respHeaders[':status'];
            req.on('data', chunk => data += chunk);
            req.on('end', () => {
                client.close();
                resolve({ success: status === 200 || status === 204, status, body: data, method: 'http2' });
            });
        });
        req.on('error', err => { client.close(); resolve({ success: false, error: err.message, method: 'http2', status: 0, body: '' }); });
        req.write(body);
        req.end();
    });
}
async function claimVanity(vanityCode) {
    console.log(`[claim] '${vanityCode}' icin claim baslatiliyor`);
    const methods = [claimTls, claimHttp2];
    const promises = methods.map(m => m(vanityCode));
    const results = await Promise.allSettled(promises);
    let anySuccess = false;
    for (const settled of results) {
        let res = settled.status === 'fulfilled' ? settled.value : { success: false, error: settled.reason, method: 'unknown', status: 0, body: '' };
        let parsedBody = null;
        let errorCode = null;
        let errorMessage = null;
        let rawBodyPreview = '';
        if (res.body && typeof res.body === 'string') {
            rawBodyPreview = res.body.substring(0, 300);
            try {
                parsedBody = JSON.parse(res.body);
                if (parsedBody && typeof parsedBody.code === 'number') {
                    errorCode = parsedBody.code;
                    errorMessage = parsedBody.message || '-';
                }
            } catch(e) {}
        }
        let isSuccess = (res.success === true) && (errorCode === null);
        if (isSuccess) anySuccess = true;
        if (isSuccess) {
            console.log(`[claim] ${res.method} status ${res.status} code ${vanityCode}`);
            console.log(`   response body ${rawBodyPreview}`);
        } else {
            console.log(`[claim] ${res.method} failed status ${res.status} hata ${res.error || (errorCode ? `${errorCode} ${errorMessage}` : 'bilinmiyor')}`);
            if (rawBodyPreview) console.log(`   response body ${rawBodyPreview}`);
        }
        let embedTitle = isSuccess ? `claimed ${res.method}` : `failed ${res.method}`;
        let embedDesc = `vanity ${vanityCode}\nstatus ${res.status || '?'}`;
        if (errorCode !== null) {
            embedDesc += `\nhata kodu ${errorCode}\nmesaj ${errorMessage || '-'}`;
        }
        if (res.error && !errorCode) embedDesc += `\nhata ${res.error}`;
        if (isSuccess) {
            embedDesc += `\nmade by woet`;
        }
        if (rawBodyPreview) {
            embedDesc += `\n\`\`\`json\n${rawBodyPreview.substring(0, 200)}\n\`\`\``;
        }
        const mention = isSuccess ? '@everyone' : '@here';
        const color = isSuccess ? 0x00ff00 : 0xff0000;
        sendWebhook(embedTitle, embedDesc, color, mention);
    }
    if (!anySuccess) {
        console.error(`[claim] ${vanityCode} icin tum yontemler basarisiz`);
        sendWebhook('tum patchler basarisiz', `${vanityCode} failed`, 0xffaa00, '@here @everyone');
    }
    return anySuccess;
}
let ws = null, heartbeatInterval = null, lastSeq = null;
let guildVanityCache = new Map();
function identify() {
    ws.send(JSON.stringify({
        op: 2,
        d: { token: config.token, intents: 1, properties: { $os: "linux", $browser: "firefox", $device: "woetws" }, compress: false, v: 10 }
    }));
}
function heartbeat(interval) {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    heartbeatInterval = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op: 1, d: lastSeq })); }, interval);
}
function onMessage(raw) {
    try {
        const p = JSON.parse(raw);
        const { op, d, s, t } = p;
        if (s) lastSeq = s;
        if (op === 10) { heartbeat(d.heartbeat_interval); identify(); }
        else if (op === 11) console.log("[ws] heartbeat ack");
        else if (op === 0 && t) {
            if (t === "READY") {
                console.log(`[ws] ready ${d.user.username}`);
                for (const g of d.guilds) if (g.vanity_url_code) guildVanityCache.set(g.id, { vanity: g.vanity_url_code, name: g.name });
                sendWebhook('code ready', `${d.user.username} ${guildVanityCache.size} sunucu izleniyor`, 0x00aaff);
            } else if (t === "GUILD_UPDATE") {
                const guildId = d.id;
                const newVanity = d.vanity_url_code || null;
                const old = guildVanityCache.get(guildId);
                const oldVanity = old?.vanity;
                console.log(`[update] ${d.name || guildId} eski ${oldVanity || 'yok'} yeni ${newVanity || 'yok'}`);
                if (oldVanity && oldVanity !== newVanity) {
                    console.log(`[update] eski vanity ${oldVanity} claim deneniyor`);
                    claimVanity(oldVanity);
                }
                if (newVanity) {
                    guildVanityCache.set(guildId, { vanity: newVanity, name: d.name });
                } else {
                    guildVanityCache.delete(guildId);
                }
            } else if (t === "GUILD_DELETE") {
                const guildId = d.id;
                const old = guildVanityCache.get(guildId);
                if (old?.vanity) {
                    console.log(`[guild delete] silinen sunucu vanity ${old.vanity} claim deneniyor`);
                    claimVanity(old.vanity);
                }
                guildVanityCache.delete(guildId);
            }
        }
    } catch(err) { console.error("[ws] parse hatasi", err); }
}
function connect() {
    if (ws) ws.close();
    ws = new WebSocket(config.gatewayUrl);
    ws.on("open", () => console.log("[ws] baglandi"));
    ws.on("message", data => onMessage(data.toString()));
    ws.on("error", e => console.error("[ws] hata", e.message));
    ws.on("close", () => { console.log("[ws] kapandi 5 saniye sonra yeniden"); setTimeout(connect, 5000); });
}
console.log("made by woet");
console.log(`claim servers ${config.claimGuildId}`);
connect();

// @woet.mjs
// yananı görür allah
