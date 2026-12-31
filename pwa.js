/* pwa.js: registra o service worker, avisa de atualizações e ajuda a instalar.
 * Não toca em login, criptografia nem Drive: só adiciona tags (se faltarem),
 * registra ./sw.js e mostra avisos pequenos na parte de baixo da tela. */
(function () {
  'use strict';
  if (window.__pwaInit) return;
  window.__pwaInit = true;

  var script = document.currentScript;
  var BASE = new URL('./', script && script.src ? script.src : location.href);
  var U = function (p) { return new URL(p, BASE).href; };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* 1) Tags essenciais (só adiciona se você não colou o head-snippet.html) */
  function ensure(selector, tag, attrs) {
    if (document.head.querySelector(selector)) return;
    var el = document.createElement(tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    document.head.appendChild(el);
  }
  ensure('link[rel="manifest"]', 'link', { rel: 'manifest', href: U('manifest.webmanifest') });
  ensure('meta[name="theme-color"]', 'meta', { name: 'theme-color', content: '#07090d' });
  ensure('meta[name="apple-mobile-web-app-capable"]', 'meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  ensure('meta[name="mobile-web-app-capable"]', 'meta', { name: 'mobile-web-app-capable', content: 'yes' });
  ensure('meta[name="apple-mobile-web-app-title"]', 'meta', { name: 'apple-mobile-web-app-title', content: 'Diário' });
  ensure('meta[name="apple-mobile-web-app-status-bar-style"]', 'meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black' });
  ensure('link[rel="apple-touch-icon"]', 'link', { rel: 'apple-touch-icon', href: U('icons/apple-touch-icon.png') });

  /* 2) Avisos discretos */
  function toast(id, text, label, onAction, onClose) {
    if (document.getElementById(id)) return;
    var box = document.createElement('div');
    box.id = id;
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
      'z-index:2147483000;display:flex;gap:10px;align-items:center;justify-content:space-between;' +
      'padding:10px 12px;border-radius:10px;background:#11151d;color:#e8edf5;border:1px solid #33405a;' +
      'font:14px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:520px;margin:0 auto';
    var span = document.createElement('span');
    span.textContent = text;
    box.appendChild(span);
    var row = document.createElement('span');
    row.style.cssText = 'display:flex;gap:6px;flex:none';
    if (label) {
      var b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'background:#7fb2ee;color:#07090d;border:0;border-radius:6px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer';
      b.onclick = function () { remove(id); if (onAction) onAction(); };
      row.appendChild(b);
    }
    var x = document.createElement('button');
    x.textContent = '×';
    x.setAttribute('aria-label', 'Fechar');
    x.style.cssText = 'background:none;color:#98a3b5;border:0;font-size:20px;line-height:1;padding:0 6px;cursor:pointer';
    x.onclick = function () { remove(id); if (onClose) onClose(); };
    row.appendChild(x);
    box.appendChild(row);
    document.body.appendChild(box);
  }
  function remove(id) { var e = document.getElementById(id); if (e) e.remove(); }

  /* 3) Service worker + atualizações */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker
        .register(U('sw.js'), { scope: BASE.pathname, updateViaCache: 'none' })
        .then(function (reg) {
          var check = function () { reg.update().catch(function () {}); };
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') { check(); pageCheck(); }
          });
          setInterval(check, 30 * 60 * 1000);
        })
        .catch(function () { /* sem service worker o app continua funcionando normalmente */ });
    });
  }

  /* Detecta versão nova da PÁGINA no GitHub (compara ETag/Last-Modified).
   * Não recarrega sozinho: assim nunca interrompe uma edição nem um salvamento no Drive. */
  var current = null, busy = false;
  function sig(res) { return (res.headers.get('etag') || '') + '|' + (res.headers.get('last-modified') || ''); }
  function pageCheck() {
    if (busy || !navigator.onLine) return;
    busy = true;
    fetch(location.pathname, { method: 'HEAD', cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) return;
        var s = sig(res);
        if (s === '|') return;
        if (current === null) { current = s; return; }
        if (s !== current) {
          toast('pwa-upd', 'Há uma versão nova do Diário.', 'Atualizar', function () { location.reload(); });
        }
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }
  window.addEventListener('load', function () { setTimeout(pageCheck, 1500); });
  window.addEventListener('online', pageCheck);

  /* 4) Instalar: Android/Chrome (botão) e iPhone/iPad (instrução) */
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (!store.get('pwa:noinst')) {
      toast('pwa-inst', 'Instalar o Diário na tela inicial?', 'Instalar',
        function () { if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; }); } },
        function () { store.set('pwa:noinst', '1'); });
    }
  });
  window.addEventListener('appinstalled', function () { remove('pwa-inst'); });

  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (ios && !standalone && !store.get('pwa:noios')) {
    setTimeout(function () {
      toast('pwa-ios', 'Para instalar: toque em Compartilhar e depois em “Adicionar à Tela de Início”.', null, null,
        function () { store.set('pwa:noios', '1'); });
    }, 3500);
  }
})();
