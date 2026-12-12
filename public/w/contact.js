/* Виджет связи M-Glass — своя замена Envybox: кнопка «Связаться» и «Перезвоните мне» → сделка в CRM
   приложения (/api/configurator/lead, источник widget-<сайт>). Маршрут и решения владельца —
   docs/sites/CONTACT_WIDGET_ROUTE.md. Подключение одной строкой:
   <script src="https://app.mglass.pro/w/contact.js" data-site="zerkala" data-phone="+7…" async></script>
   Без data-endpoint заявка уходит в приложение; data-endpoint="" — демо, заявка никуда не уходит.
   data-invite="on" — всплывающее приглашение по поведению (этап В3), текст — data-invite-title/-text,
   фото сверху — data-invite-image (https:// или /путь) и data-invite-image-alt. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  if (root && root.document) api.boot(root);
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var ENDPOINT = 'https://app.mglass.pro/api/configurator/lead';
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'yclid'];
  var WA = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';
  var TG = 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z';

  function clean(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function digits(s) { return (String(s || '').match(/\d/g) || []).length; }
  function phoneOk(s) { var n = digits(s); return n >= 10 && n <= 15; }
  function link(v) {
    v = clean(v, 500);
    return /^https:\/\/[^\s"'<>]+$/.test(v) || (/^\/[\w\-./]*$/.test(v) && v.indexOf('..') < 0) ? v : '';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function readConfig(ds) {
    ds = ds || {};
    var phone = clean(ds.phone, 20).replace(/[^\d+]/g, '');
    var endpoint = ds.endpoint === undefined ? ENDPOINT : clean(ds.endpoint, 300);
    return {
      site: clean(ds.site, 30).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'site',
      phone: phoneOk(phone) ? phone : '',
      phoneLabel: clean(ds.phoneLabel, 30) || phone,
      whatsapp: link(ds.whatsapp),
      telegram: link(ds.telegram),
      max: link(ds.max),
      policy: link(ds.policy),
      metrika: /^\d{5,12}$/.test(ds.metrika || '') ? ds.metrika : '',
      endpoint: /^https:\/\//.test(endpoint) ? endpoint : '',
      // bar — на телефоне круглой кнопки нет: у сайта своя полоса снизу, форму открывает её кнопка
      mobile: ds.mobile === 'button' ? 'button' : 'bar',
      color: /^#[0-9a-f]{3,8}$/i.test(ds.color || '') ? ds.color : '#111110',
      invite: ds.invite === 'on',
      inviteDelay: Math.min(600, Math.max(3, parseInt(ds.inviteDelay, 10) || 30)),
      inviteTitle: clean(ds.inviteTitle, 80) || 'Посчитаем стоимость по вашим размерам',
      inviteText: clean(ds.inviteText, 200) || 'Оставьте телефон — менеджер перезвонит, уточнит задачу и назовёт цену.',
      inviteImage: link(ds.inviteImage),
      inviteImageAlt: clean(ds.inviteImageAlt, 160),
      inviteSkip: clean(ds.inviteSkip, 300).split(',').map(function (s) { return s.trim(); }).filter(function (s) { return /^\/[\w\-/]*$/.test(s); }),
    };
  }

  var WEEK = 7 * 86400000;

  // Когда показать приглашение. Логика как у ловца заявок Envybox на mglass.pro (09.12): не раньше
  // N секунд на сайте и после интереса (прокрутка или вторая страница), не чаще раза в 7 дней,
  // и не тому, кто уже оставил номер, печатает в форме сайта или сам открыл виджет.
  function inviteDue(o) {
    for (var i = 0; i < (o.skip || []).length; i++) if (o.path.indexOf(o.skip[i]) === 0) return false;
    if (o.typing || o.panelOpen) return false;
    if (o.leadAt && o.now - o.leadAt < 30 * 86400000) return false;
    if (o.shownAt && o.now - o.shownAt < WEEK) return false;
    if (o.exit) return o.now - o.firstSeen >= 10000;
    if (o.now - o.firstSeen < o.delaySec * 1000) return false;
    return o.pages >= 2 || o.scrollRatio >= 0.4 || !o.scrollable;
  }

  function doneText(resp) {
    var cb = resp && resp.callback;
    if (cb && cb.status === 'calling') return { title: 'Соединяем', text: 'Сейчас вам позвонят — ответьте на звонок.' };
    if (cb && cb.status === 'pending') return { title: 'Заявка принята', text: 'Запрос отправлен, проверяем статус звонка. Держите телефон рядом.' };
    if (cb && cb.status === 'closed') {
      var label = clean(cb.label, 40);
      return { title: 'Заявка принята', text: label ? 'Сейчас мы не на связи. Перезвоним ' + label + '.' : 'Перезвоним в рабочее время.' };
    }
    return { title: 'Заявка принята', text: 'Менеджер перезвонит на этот номер.' };
  }

  function pickUtm(search) {
    var out = {};
    var q = new URLSearchParams(search || '');
    for (var i = 0; i < UTM.length; i++) {
      var v = clean(q.get(UTM[i]) || '', 100);
      if (v) out[UTM[i]] = v;
    }
    return out;
  }

  function buildPayload(o) {
    var comment = [o.via === 'invite' ? 'Перезвоните мне — всплывающее окно на сайте' : 'Перезвоните мне — виджет связи на сайте',
      o.clientId ? 'ClientID Метрики: ' + o.clientId : '']
      .filter(Boolean).join('\n');
    return {
      phone: clean(o.phone, 32),
      source: 'widget-' + o.site,
      context: clean(o.href, 300),
      comment: comment,
      utm: o.utm || {},
      website: clean(o.honeypot, 200),
      ...(o.requestId ? { callback_request_id: o.requestId } : {}),
    };
  }

  var ICON = {
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i st"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i st"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i st"><path d="M5 4h3.2l1.6 4-2 1.3a11 11 0 0 0 6.9 6.9l1.3-2 4 1.6V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>',
    ring: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i st"><path d="M5 4h3.2l1.6 4-2 1.3a11 11 0 0 0 6.9 6.9l1.3-2 4 1.6V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/><path d="M15 3a6 6 0 0 1 6 6M15 7a2 2 0 0 1 2 2"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i" style="fill:#25D366"><path d="' + WA + '"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" aria-hidden="true" class="i" style="fill:#26A5E4"><path d="' + TG + '"/></svg>',
    max: '<span aria-hidden="true" class="i maxi"><svg viewBox="0 0 24 24"><path d="M12 3.6c-4.97 0-9 3.3-9 7.4 0 2.2 1.17 4.18 3.03 5.53L5.4 20.4l4.1-1.95c.8.17 1.63.26 2.5.26 4.97 0 9-3.3 9-7.4s-4.03-7.7-9-7.7z"/></svg></span>',
  };

  var CSS = [
    ':host{display:block;position:fixed;right:20px;bottom:20px;z-index:2147483000;font-family:inherit;line-height:1.35;color:#111110}',
    '*{box-sizing:border-box}',
    '.i{width:22px;height:22px;flex:none}',
    '.st{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.maxi{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:linear-gradient(135deg,#3D8BFF,#8A4DFF)}',
    '.maxi svg{width:13px;height:13px;fill:#fff}',
    '.fab{position:relative;width:58px;height:58px;border:0;border-radius:50%;background:var(--c);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 28px -8px rgba(0,0,0,.45);transition:transform .2s}',
    '.fab:hover{transform:translateY(-2px)}',
    '.fab .i{width:26px;height:26px}',
    '.fab::after{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid var(--c);animation:pulse 3.2s ease-out infinite}',
    '@keyframes pulse{0%{transform:scale(1);opacity:.55}70%,100%{transform:scale(1.55);opacity:0}}',
    '@media (prefers-reduced-motion:reduce){.fab::after{animation:none;display:none}}',
    '.fab:focus-visible,.row:focus-visible,.send:focus-visible,.x:focus-visible,.back:focus-visible,input:focus-visible{outline:2px solid var(--c);outline-offset:2px}',
    '.panel{position:absolute;right:0;bottom:72px;width:320px;max-width:calc(100vw - 24px);background:#fff;border:1px solid #e4e4e0;border-radius:20px;box-shadow:0 24px 60px -20px rgba(0,0,0,.35);padding:14px;animation:up .18s ease-out}',
    '@keyframes up{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
    '[hidden]{display:none!important}',
    '.head{display:flex;align-items:center;justify-content:space-between;margin:0 2px 8px}',
    '.pic{display:block;width:calc(100% + 28px);max-width:none;height:170px;margin:-14px -14px 12px;object-fit:cover;border-radius:19px 19px 0 0;background:#f5f5f3}',
    '.title{font-weight:700;font-size:16px}',
    '.x{width:34px;height:34px;border:0;border-radius:50%;background:#f5f5f3;color:#111110;cursor:pointer;display:flex;align-items:center;justify-content:center}',
    '.x .i{width:18px;height:18px}',
    '.row{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:8px 12px;margin:0 0 6px;border:1px solid #e4e4e0;border-radius:14px;background:#fff;color:#111110;text-decoration:none;font:inherit;font-size:15px;text-align:left;cursor:pointer;transition:background .15s,border-color .15s}',
    '.row:hover{background:#f5f5f3;border-color:#d6d6d1}',
    '.row b{display:block;font-weight:600}',
    '.row small{display:block;color:#6b6b66;font-size:13px}',
    '.row.cb{background:var(--c);border-color:var(--c);color:#fff;margin:4px 0 0}',
    '.row.cb small{color:rgba(255,255,255,.8)}',
    '.row.cb:hover{filter:brightness(1.15)}',
    '.lead{margin:0 2px 12px;font-size:15px;color:#3a3a37}',
    '.fld{display:block;margin:0 0 10px}',
    '.fld span{display:block;font-size:13px;color:#6b6b66;margin:0 0 4px 2px}',
    'input[type=tel]{width:100%;height:50px;padding:0 14px;border:1px solid #d6d6d1;border-radius:14px;font:inherit;font-size:17px;color:#111110;background:#fff}',
    '.hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}',
    '.ok{display:flex;gap:10px;align-items:flex-start;font-size:13px;color:#3a3a37;margin:0 2px 12px;cursor:pointer}',
    '.ok input{width:18px;height:18px;margin:1px 0 0;flex:none;accent-color:var(--c)}',
    '.ok a{color:inherit}',
    '.err{margin:0 2px 10px;font-size:13px;color:#b42318}',
    '.err a{color:inherit;font-weight:600}',
    '.send{width:100%;height:52px;border:0;border-radius:14px;background:var(--c);color:#fff;font:inherit;font-size:16px;font-weight:600;cursor:pointer}',
    '.send[disabled]{opacity:.6;cursor:wait}',
    '.back{display:block;margin:8px auto 0;border:0;background:none;color:#6b6b66;font:inherit;font-size:13px;cursor:pointer;padding:6px}',
    '.alt{display:flex;align-items:center;justify-content:center;gap:10px;margin:10px 0 0;font-size:13px;color:#6b6b66}',
    '.alt a{display:inline-flex;width:36px;height:36px;align-items:center;justify-content:center;border:1px solid #e4e4e0;border-radius:50%}',
    '.alt .i{width:20px;height:20px}',
    '.done{text-align:center;padding:10px 6px 6px}',
    '.done b{display:block;font-size:18px;margin:0 0 6px}',
    '.done p{margin:0;color:#3a3a37;font-size:15px}',
    '.done .demo{margin-top:10px;font-size:12px;color:#6b6b66}',
    '@media (max-width:767px){:host{right:12px;bottom:12px}',
    '.panel{position:fixed;left:12px;right:12px;bottom:12px;width:auto;max-width:none}',
    '.pic{height:130px}',
    ':host([data-mobile=bar]) .fab{display:none}}',
  ].join('');

  function cookie(doc, name) {
    var m = String(doc.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function rememberUtm(win) {
    var now = pickUtm(win.location.search);
    try {
      if (Object.keys(now).length) win.sessionStorage.setItem('mg-utm', JSON.stringify(now));
      else now = JSON.parse(win.sessionStorage.getItem('mg-utm') || '{}') || {};
    } catch (e) { /* приватный режим без хранилища — метки только с текущей страницы */ }
    return now;
  }

  function boot(win) {
    var doc = win.document;
    if (win.mgContact) return;
    var script = doc.currentScript || doc.querySelector('script[src*="/w/contact.js"]');
    var cfg = readConfig(script ? script.dataset : {});
    var utm = rememberUtm(win);
    var host, sr, fab, panel, views = {}, last = null, via = 'widget', opening = false;
    var store = {
      get: function (k, s) { try { return (s ? win.sessionStorage : win.localStorage).getItem(k); } catch (e) { return null; } },
      set: function (k, v, s) { try { (s ? win.sessionStorage : win.localStorage).setItem(k, v); } catch (e) { /* хранилище закрыто — приглашение просто покажется ещё раз */ } },
    };
    // Keep an opaque request ID across same-tab reloads/retries. Never store the phone.
    var requestStorageKey = 'mg-callback:' + cfg.site;
    var requestId = store.get(requestStorageKey, true) || '';
    var requestPhone = '';
    function resetRequest() {
      requestId = '';
      requestPhone = '';
      store.set(requestStorageKey, '', true);
    }
    var firstSeen = Number(store.get('mg-t0', true)) || Date.now();
    var pages = (Number(store.get('mg-pages', true)) || 0) + 1;
    store.set('mg-t0', String(firstSeen), true);
    store.set('mg-pages', String(pages), true);

    // Visit parameters only. No contact data, identifiers or conversion goals.
    var stages = {};
    function stage(key) {
      if (!cfg.endpoint || !cfg.metrika || typeof win.ym !== 'function' || stages[key]) return;
      var channel = via === 'invite' ? 'invite' : 'callback';
      try {
        win.ym(Number(cfg.metrika), 'params', { mg_form_v1: { [channel]: { [key]: 1 } } });
        stages[key] = true;
      } catch (e) { /* analytics is optional */ }
    }
    function phoneInput() {
      var value = views.callback.phone.value;
      if (/\d/.test(value)) stage('started');
      if (phoneOk(value)) stage('ready');
    }

    function goal(name, params) {
      if (!cfg.metrika || typeof win.ym !== 'function') return;
      try { win.ym(Number(cfg.metrika), 'reachGoal', name, params); } catch (e) { /* счётчик не загрузился — не мешаем связи */ }
    }

    function rows() {
      var out = '';
      if (cfg.phone) out += '<a class="row" href="tel:' + esc(cfg.phone) + '" data-goal="phone">' + ICON.phone + '<span><b>Позвонить</b><small>' + esc(cfg.phoneLabel) + '</small></span></a>';
      [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['max', 'MAX']].forEach(function (m) {
        if (cfg[m[0]]) out += '<a class="row" href="' + esc(cfg[m[0]]) + '" target="_blank" rel="noopener" data-goal="' + m[0] + '">' + ICON[m[0]] + '<span><b>' + m[1] + '</b><small>Написать в ' + m[1] + '</small></span></a>';
      });
      if (cfg.policy) out += '<button type="button" class="row cb" data-to="callback">' + ICON.ring + '<span><b>Перезвоните мне</b><small>Оставьте номер — перезвоним</small></span></button>';
      return out;
    }

    function altRow() {
      var out = '';
      [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['max', 'MAX']].forEach(function (m) {
        if (cfg[m[0]]) out += '<a href="' + esc(cfg[m[0]]) + '" target="_blank" rel="noopener" data-goal="' + m[0] + '" aria-label="Написать в ' + m[1] + '">' + ICON[m[0]] + '</a>';
      });
      return out ? '<div class="alt"><span>или напишите</span>' + out + '</div>' : '';
    }

    function mount() {
      if (host) return;
      // Свой тег и атрибут вместо div с классом: правила сайта вида .bar{display:none} или div{…}
      // до контейнера не дотянутся (на демо-странице класс .bar так и спрятал кнопку).
      host = doc.createElement('mg-contact');
      host.setAttribute('data-mobile', cfg.mobile);
      host.style.setProperty('--c', cfg.color);
      sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML = '<style>' + CSS + '</style>' +
        '<button type="button" class="fab" aria-label="Связаться с нами" aria-expanded="false">' + ICON.chat + '</button>' +
        '<div class="panel" role="dialog" aria-label="Связаться с нами" hidden>' +
          (cfg.inviteImage ? '<img class="pic" alt="' + esc(cfg.inviteImageAlt) + '" hidden>' : '') +
          '<div class="head"><span class="title">Связаться с нами</span><button type="button" class="x" aria-label="Закрыть">' + ICON.close + '</button></div>' +
          '<div data-view="menu">' + rows() + '</div>' +
          '<form data-view="callback" novalidate hidden>' +
            '<p class="lead">Оставьте номер — менеджер перезвонит и ответит на вопросы.</p>' +
            '<label class="fld"><span>Ваш телефон</span><input class="ym-disable-keys" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 900 123-45-67" maxlength="32"></label>' +
            '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
            '<label class="ok"><input type="checkbox" name="consent"><span>Согласен на обработку персональных данных по <a href="' + esc(cfg.policy) + '" target="_blank" rel="noopener">политике конфиденциальности</a></span></label>' +
            '<p class="err" role="alert" hidden></p>' +
            '<button class="send" type="submit">Жду звонка</button>' +
            altRow() +
            '<button type="button" class="back" data-to="menu">Другие способы связи</button>' +
          '</form>' +
          '<div class="done" data-view="done" role="status" hidden><b class="dt">Спасибо!</b><p class="dp">Менеджер перезвонит на этот номер.</p>' +
            (cfg.endpoint ? '' : '<p class="demo">Демо: заявка никуда не отправлена.</p>') + '</div>' +
        '</div>';
      doc.body.appendChild(host);
      fab = sr.querySelector('.fab');
      panel = sr.querySelector('.panel');
      ['menu', 'callback', 'done'].forEach(function (v) { views[v] = sr.querySelector('[data-view="' + v + '"]'); });

      fab.addEventListener('click', function () { panel.hidden ? open('menu') : close(); });
      sr.querySelector('.x').addEventListener('click', close);
      sr.addEventListener('click', function (e) {
        var to = e.target.closest && e.target.closest('[data-to]');
        if (to) { show(to.getAttribute('data-to')); return; }
        var a = e.target.closest && e.target.closest('a[data-goal]');
        if (!a) return;
        var g = a.getAttribute('data-goal');
        if (g === 'phone') goal('phone_click', { place: 'widget' });
        else goal('messenger_click', { place: 'widget', messenger: g });
      });
      views.callback.phone.addEventListener('input', phoneInput);
      views.callback.addEventListener('submit', submit);
      doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });
      doc.addEventListener('click', function (e) {
        if (panel.hidden || !host || opening) return;
        var path = e.composedPath ? e.composedPath() : [];
        if (path.indexOf(host) === -1 && !(e.target.closest && e.target.closest('[data-mg-callback],[data-mg-contact],a[href="#mg-callback"]'))) close();
      });
    }

    function show(view) {
      for (var k in views) views[k].hidden = k !== view;
      var invite = via === 'invite' && view === 'callback';
      sr.querySelector('.title').textContent = invite ? cfg.inviteTitle : view === 'callback' ? 'Перезвоним вам' : view === 'done' ? 'Заявка принята' : 'Связаться с нами';
      sr.querySelector('.lead').textContent = invite ? cfg.inviteText : 'Оставьте номер — менеджер перезвонит и ответит на вопросы.';
      // Фото грузится только при первом показе приглашения: остальным посетителям оно не нужно.
      var pic = sr.querySelector('.pic');
      if (pic) { pic.hidden = !invite; if (invite && !pic.getAttribute('src')) pic.src = cfg.inviteImage; }
      var first = views[view].querySelector(view === 'callback' ? 'input[name=phone]' : 'a,button');
      if (first) first.focus();
    }

    function open(view) {
      mount();
      last = doc.activeElement;
      via = view === 'invite' ? 'invite' : 'widget';
      // Сайт может звать open() из своего обработчика клика: тот же клик долетит до документа
      // и закрыл бы окно как «клик мимо». До конца текущего события закрытие по клику выключено.
      opening = true;
      win.setTimeout(function () { opening = false; }, 0);
      panel.hidden = false;
      fab.setAttribute('aria-expanded', 'true');
      show((view === 'callback' || view === 'invite') && cfg.policy ? 'callback' : 'menu');
    }

    function close() {
      if (!panel || panel.hidden) return;
      panel.hidden = true;
      fab.setAttribute('aria-expanded', 'false');
      if (last && last.focus) last.focus();
    }

    function fail(form, html) {
      var err = form.querySelector('.err');
      err.innerHTML = html;
      err.hidden = false;
    }

    function submit(e) {
      e.preventDefault();
      var form = views.callback;
      var btn = form.querySelector('.send');
      if (btn.disabled) return;
      if (!form.website.value) phoneInput();
      var phone = form.phone.value;
      form.querySelector('.err').hidden = true;
      if (!phoneOk(phone)) { fail(form, 'Проверьте номер: нужно 10 цифр, например +7 900 123-45-67.'); form.phone.focus(); return; }
      if (!form.consent.checked) { fail(form, 'Отметьте согласие на обработку данных — без него мы не можем перезвонить.'); return; }
      var digits = phone.replace(/\D/g, '').slice(-10);
      if (requestPhone && requestPhone !== digits) resetRequest();
      if (!requestId && win.crypto && win.crypto.randomUUID) {
        requestId = win.crypto.randomUUID();
        store.set(requestStorageKey, requestId, true);
      }
      requestPhone = digits;
      var body = buildPayload({
        phone: phone, site: cfg.site, href: win.location.href, utm: utm, requestId: requestId,
        clientId: cookie(doc, '_ym_uid'), honeypot: form.website.value, via: via,
      });
      if (!form.website.value) stage('submitted');
      btn.disabled = true;
      function ok(resp) {
        btn.disabled = false;
        if (!form.website.value) stage('accepted');
        stages = {};
        form.reset();
        resetRequest();
        store.set('mg-lead-at', String(Date.now()));
        goal('lead_form', { form: via === 'invite' ? 'invite' : 'callback', place: 'widget' });
        var d = doneText(resp);
        sr.querySelector('.dt').textContent = d.title;
        sr.querySelector('.dp').textContent = d.text;
        show('done');
      }
      if (!cfg.endpoint) { win.mgContact.lastPayload = body; ok(win.mgContact.demoResponse || {}); return; }
      win.fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) {
          if (r.status === 409) resetRequest();
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .then(ok)
        .catch(function () {
          btn.disabled = false;
          if (!form.website.value) stage('error');
          fail(form, 'Не получилось отправить.' + (cfg.phone ? ' Позвоните нам: <a href="tel:' + esc(cfg.phone) + '">' + esc(cfg.phoneLabel) + '</a>' : ' Попробуйте ещё раз.'));
        });
    }

    function scrollRatio() {
      var el = doc.documentElement;
      var max = Math.max(el.scrollHeight, doc.body ? doc.body.scrollHeight : 0) - win.innerHeight;
      return { scrollable: max > win.innerHeight * 0.2, ratio: max > 0 ? (win.scrollY || el.scrollTop) / max : 1 };
    }

    function tryInvite(exit) {
      if (!cfg.invite || !cfg.policy) return false;
      var sc = scrollRatio();
      var a = doc.activeElement;
      var due = inviteDue({
        now: Date.now(), firstSeen: firstSeen, pages: pages, delaySec: cfg.inviteDelay, exit: exit,
        scrollRatio: sc.ratio, scrollable: sc.scrollable, path: win.location.pathname, skip: cfg.inviteSkip,
        typing: !!(a && a !== doc.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)),
        panelOpen: !!(panel && !panel.hidden),
        shownAt: Number(store.get('mg-invite-at')) || 0, leadAt: Number(store.get('mg-lead-at')) || 0,
      });
      if (!due) return false;
      store.set('mg-invite-at', String(Date.now()));
      open('invite');
      goal('invite_shown', { place: exit ? 'exit' : 'behavior' });
      return true;
    }

    if (cfg.invite) {
      var timer = win.setInterval(function () { if (tryInvite(false)) win.clearInterval(timer); }, 2000);
      doc.addEventListener('mouseout', function (e) {
        if (!e.relatedTarget && e.clientY <= 0 && tryInvite(true)) win.clearInterval(timer);
      });
    }

    win.mgContact = { open: open, close: close, config: cfg };
    doc.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-mg-callback],[data-mg-contact],a[href="#mg-callback"]');
      if (!t) return;
      e.preventDefault();
      open(t.hasAttribute('data-mg-contact') ? 'menu' : 'callback');
    });
    if (doc.body) mount(); else doc.addEventListener('DOMContentLoaded', mount);
  }

  return { readConfig: readConfig, pickUtm: pickUtm, buildPayload: buildPayload, phoneOk: phoneOk, inviteDue: inviteDue, doneText: doneText, boot: boot };
});
