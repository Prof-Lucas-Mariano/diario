/* Service Worker do Diário
 *
 * Princípios:
 *  1. NUNCA mexe em nada que não seja do seu próprio site no GitHub Pages.
 *     Login do Google (accounts.google.com, apis.google.com), API do Drive
 *     (www.googleapis.com), fontes e CDNs passam direto pela rede, sem cache.
 *  2. NUNCA mexe em requisições que não sejam GET (upload/salvamento no Drive).
 *  3. NUNCA mexe em retornos de login no próprio site (?code=, ?state=, #access_token=...).
 *  4. Rede primeiro: sempre busca a versão mais nova no GitHub (ignorando o cache
 *     HTTP de 10 min do GitHub Pages). O cache só serve para abrir sem internet.
 *
 * Você NÃO precisa mudar VERSION a cada atualização do Diário. Só mude se
 * alterar este arquivo (por exemplo, a lista PRECACHE).
 */
const VERSION = '2026-12-31-1';
const SHELL = 'diario-shell-' + VERSION;
const ASSETS = 'diario-assets-' + VERSION;

const PRECACHE = [
  './', './index.html', './offline.html', './manifest.webmanifest', './pwa.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

// Retornos de OAuth e caminhos de autenticação do próprio site: nunca interceptar.
const AUTH_QUERY = /(^|[?&#])(code|state|access_token|id_token|token_type|error|error_description|authuser|prompt|login_hint|hd)=/i;
const AUTH_PATH = /\/(oauth2?|auth|login|logout|signin|signout|callback|token)(\/|\.|$)/i;

function bypass(req, url) {
  if (req.method !== 'GET') return true;                       // salvar no Drive etc.
  if (url.origin !== self.location.origin) return true;        // Google, Drive, CDNs, fontes
  if (req.headers.has('range')) return true;
  if (AUTH_QUERY.test(url.search + url.hash)) return true;     // retorno de login
  if (AUTH_PATH.test(url.pathname)) return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // allSettled: se algum arquivo da lista não existir, a instalação não falha.
    await Promise.allSettled(PRECACHE.map((u) => cache.add(new Request(u, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('diario-') && key !== SHELL && key !== ASSETS) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (bypass(req, url)) return;               // sem respondWith: o navegador faz o normal
  event.respondWith(handle(req, url));
});

async function handle(req, url) {
  const nav = req.mode === 'navigate';
  const cacheName = nav ? SHELL : ASSETS;
  const key = nav ? url.origin + url.pathname : req;   // navegação: ignora ?parâmetros
  const timeoutMs = nav ? 5000 : 8000;

  const net = fetch(req, { cache: 'no-cache' });       // sempre revalida com o servidor
  let res;
  try {
    res = await Promise.race([
      net,
      new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))
    ]);
    if (res === null) {                                // rede lenta: usa cache se houver
      const hit = await lookup(req, url, nav, cacheName);
      if (hit) return hit;
      res = await net;                                 // sem cache: espera a rede
    }
  } catch (_) {                                        // sem internet
    const hit = await lookup(req, url, nav, cacheName);
    if (hit) return hit;
    if (nav) {
      const off = await caches.match('./offline.html');
      if (off) return off;
    }
    return new Response('Sem conexão.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  try {
    const cc = res.headers.get('cache-control') || '';
    if (res.ok && res.type === 'basic' && !/no-store/i.test(cc)) {
      const cache = await caches.open(cacheName);
      await cache.put(key, res.clone());
    }
  } catch (_) { /* cache cheio ou resposta não armazenável: ignora */ }
  return res;
}

async function lookup(req, url, nav, cacheName) {
  const cache = await caches.open(cacheName);
  if (nav) {
    return (await cache.match(url.origin + url.pathname)) ||
           (await caches.match('./')) ||
           (await caches.match('./index.html'));
  }
  return cache.match(req);
}
