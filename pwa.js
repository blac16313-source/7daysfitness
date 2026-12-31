/* 7DaysFitness PWA: service-worker registration, update prompt, install UI.
   Canonical link for everyone: https://7daysfitness.vercel.app/app/
   Install is offered on the login screen too, so anyone with the link can
   install before signing in. Updating never clears local/session storage. */
(function () {
  'use strict';
  if (!/^\/app(\/|$)/.test(location.pathname)) return;

  var DISMISS_KEY = '7df-install-dismissed-at';
  var DISMISS_DAYS = 14;
  var UPDATE_CHECK_MS = 30 * 60 * 1000;

  var deferredPrompt = null;   /* captured beforeinstallprompt (Chromium) */
  var installed = false;
  var registration = null;
  var updateBannerShown = false;
  var reloading = false;

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
  }
  function isIosSafari() {
    var ua = navigator.userAgent || '';
    var ios = /iphone|ipad|ipod/i.test(ua)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    /* CriOS/FxiOS/EdgiOS cannot Add to Home Screen; only Safari can. */
    return ios && !/crios|fxios|edgios|opios/i.test(ua);
  }
  function installDismissed() {
    try {
      var at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at > 0 && (Date.now() - at) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
    } catch (e) { return false; }
  }
  function rememberDismissal() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) { /* private mode */ }
  }

  /* ---------- UI (built here so app/index.html needs no extra markup) ---------- */
  var style = document.createElement('style');
  style.textContent =
    '#pwaInstall{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:1000;display:none;align-items:center;gap:2px;background:#252820;color:#f5f4ee;border:1px solid #3a3f33;border-radius:999px;box-shadow:0 10px 30px rgba(20,26,13,.35);font:700 12.5px system-ui,sans-serif}' +
    '#pwaInstall button{background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:11px 6px 11px 16px}' +
    '#pwaInstall .pwa-x{padding:11px 13px 11px 4px;opacity:.65;font-size:15px;line-height:1}' +
    '#pwaBanner{position:fixed;left:50%;transform:translateX(-50%);top:calc(12px + env(safe-area-inset-top));z-index:1001;display:none;align-items:center;gap:10px;max-width:min(94vw,460px);background:#252820;color:#f5f4ee;border:1px solid #3a3f33;border-radius:14px;box-shadow:0 12px 34px rgba(20,26,13,.4);padding:11px 12px 11px 16px;font:600 13px system-ui,sans-serif}' +
    '#pwaBanner .pwa-act{background:#c8f169;color:#141a0d;border:0;border-radius:999px;padding:8px 14px;font:800 12.5px system-ui,sans-serif;cursor:pointer;white-space:nowrap}' +
    '#pwaBanner .pwa-x{background:none;border:0;color:inherit;opacity:.65;cursor:pointer;font-size:16px;line-height:1;padding:4px}';
  document.head.appendChild(style);

  var installBar = document.createElement('div');
  installBar.id = 'pwaInstall';
  var installBtn = document.createElement('button');
  installBtn.type = 'button';
  installBtn.textContent = '⬇ Install app';
  var installX = document.createElement('button');
  installX.type = 'button';
  installX.className = 'pwa-x';
  installX.setAttribute('aria-label', 'Dismiss install prompt');
  installX.textContent = '×';
  installBar.appendChild(installBtn);
  installBar.appendChild(installX);

  var banner = document.createElement('div');
  banner.id = 'pwaBanner';
  banner.setAttribute('role', 'status');
  var bannerText = document.createElement('span');
  var bannerAct = document.createElement('button');
  bannerAct.type = 'button';
  bannerAct.className = 'pwa-act';
  var bannerX = document.createElement('button');
  bannerX.type = 'button';
  bannerX.className = 'pwa-x';
  bannerX.setAttribute('aria-label', 'Dismiss');
  bannerX.textContent = '×';
  banner.appendChild(bannerText);
  banner.appendChild(bannerAct);
  banner.appendChild(bannerX);

  function showBanner(text, actionLabel, onAction) {
    bannerText.textContent = text;
    if (actionLabel) {
      bannerAct.textContent = actionLabel;
      bannerAct.style.display = '';
      bannerAct.onclick = onAction;
    } else {
      bannerAct.style.display = 'none';
      bannerAct.onclick = null;
    }
    banner.style.display = 'flex';
  }
  bannerX.addEventListener('click', function () { banner.style.display = 'none'; });

  /* ---------- Install ---------- */
  function canOfferInstall() {
    return !installed && !isStandalone() && (!!deferredPrompt || isIosSafari());
  }
  function refreshInstallUI() {
    /* Floating button: login screen included (no signed-in gate). */
    installBar.style.display = (canOfferInstall() && !installDismissed()) ? 'flex' : 'none';
    installBtn.textContent = deferredPrompt ? '⬇ Install app' : '⬇ Add to Home Screen';
    /* Sidebar link stays available even after dismissing the floating
       button; it only disappears once actually installed/standalone. */
    var link = document.getElementById('installLink');
    if (link) link.style.display = (installed || isStandalone()) ? 'none' : '';
  }

  function showIosGuidance() {
    showBanner('To install: tap Share, then “Add to Home Screen”.', null, null);
  }
  function showGenericGuidance() {
    showBanner('To install: open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.', null, null);
  }

  function promptInstall() {
    if (deferredPrompt) {
      var promptEvent = deferredPrompt;
      deferredPrompt = null; /* a beforeinstallprompt can only be used once */
      promptEvent.prompt();
      promptEvent.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          installBar.style.display = 'none';
        } else {
          rememberDismissal(); /* declined: don't nag for DISMISS_DAYS */
        }
        refreshInstallUI();
      }).catch(refreshInstallUI);
      return;
    }
    if (isIosSafari()) showIosGuidance();
    else showGenericGuidance();
  }

  installBtn.addEventListener('click', promptInstall);
  installX.addEventListener('click', function () {
    rememberDismissal();
    refreshInstallUI();
  });
  /* Existing sidebar link in app/index.html calls this. */
  window.install7DaysFitness = promptInstall;

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredPrompt = event;
    refreshInstallUI();
  });
  window.addEventListener('appinstalled', function () {
    installed = true;
    deferredPrompt = null;
    try { localStorage.removeItem(DISMISS_KEY); } catch (e) { /* ignore */ }
    refreshInstallUI();
  });
  var displayMode = window.matchMedia('(display-mode: standalone)');
  if (displayMode.addEventListener) displayMode.addEventListener('change', refreshInstallUI);

  /* ---------- Service worker + updates ---------- */
  function showUpdateBanner() {
    if (updateBannerShown) return;
    updateBannerShown = true;
    showBanner('New version ready — tap to refresh.', 'Refresh', function () {
      if (reloading) return; /* one reload only; never a forced loop */
      reloading = true;
      if (registration && registration.waiting) {
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      location.reload();
    });
  }

  function checkForUpdate() {
    if (registration) registration.update().catch(function () { /* offline */ });
  }

  if ('serviceWorker' in navigator) {
    /* Only prompt for an update if this page was already controlled, i.e.
       it is not the very first install. */
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController) showUpdateBanner();
      hadController = true;
    });

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('../sw.js', { scope: '/app/', updateViaCache: 'none' })
        .then(function (reg) {
          registration = reg;
          if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner();
          reg.addEventListener('updatefound', function () {
            var worker = reg.installing;
            if (!worker) return;
            worker.addEventListener('statechange', function () {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                showUpdateBanner();
              }
            });
          });
          checkForUpdate();
          setInterval(checkForUpdate, UPDATE_CHECK_MS);
        })
        .catch(function () { /* SW unsupported/blocked: app still works online */ });
    });

    /* Re-check whenever the user comes back to the app. */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.addEventListener('focus', checkForUpdate);
  }

  function mount() {
    document.body.appendChild(installBar);
    document.body.appendChild(banner);
    refreshInstallUI();
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
