// Gemeinsame Bausteine für die Mitglieder-App (index.html) und den Admin-Bereich (admin.html).
(() => {
  "use strict";
  const C = window.APP_CONFIG;
  const STORE_KEY = "stammtisch_token";
  const $toast = document.getElementById("toast");

  const store = {
    get() { try { return localStorage.getItem(STORE_KEY); } catch { return null; } },
    set(v) { try { localStorage.setItem(STORE_KEY, v); } catch { /* egal */ } },
    clear() { try { localStorage.removeItem(STORE_KEY); } catch { /* egal */ } },
  };
  const session = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* egal */ } },
  };

  // Persönlicher Code: aus dem Link (?t=…) oder vom Gerät.
  const qs = new URLSearchParams(location.search);
  let token = (qs.get("t") || "").trim() || store.get() || "";
  if (qs.get("t")) store.set(token);

  // iPhone: Die Home-Bildschirm-App hat einen eigenen Speicher und startet über start_url ohne "?t=".
  // Deshalb steht der Code beim Anlegen des Icons im Manifest (best effort), zusätzlich gibt es ein Eingabefeld.
  function embedTokenInManifest() {
    try {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link || !token) return;
      const base = new URL(".", location.href).href;
      const m = {
        name: "Griassgottbeinand", short_name: "Stammtisch", lang: "de", display: "standalone",
        background_color: "#f6efe2", theme_color: "#1f6f5c",
        start_url: base + "?t=" + encodeURIComponent(token), scope: base,
        icons: [{ src: base + "icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: base + "icons/icon-512.png", sizes: "512x512", type: "image/png" }],
      };
      link.href = "data:application/manifest+json," + encodeURIComponent(JSON.stringify(m));
    } catch { /* egal */ }
  }
  embedTokenInManifest();

  // Nimmt den Code oder den ganzen persönlichen Link entgegen.
  function setToken(input) {
    let v = String(input || "").trim();
    try { const t = new URL(v).searchParams.get("t"); if (t) v = t.trim(); } catch { /* war kein Link */ }
    if (!v) return false;
    token = v; store.set(v); embedTokenInManifest();
    return true;
  }

  const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
  const dateLong = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const dateShort = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  const dateDay = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
  const stripGast = (s) => String(s || "").replace(/^Gast\s+/i, "");

  function safeUrl(u, hosts) {
    try {
      const url = new URL(u);
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (hosts && !hosts.includes(url.hostname)) return null;
      return url.href;
    } catch { return null; }
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const card = (title, ...kids) => h("section", { class: "card" }, title && h("h2", {}, title), ...kids);
  const options = (names, selected) => names.map((n) => h("option", { value: n, selected: n === selected }, n));

  let toastTimer;
  function toast(text, isError) {
    $toast.textContent = text;
    $toast.className = "show" + (isError ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $toast.className = ""; }, isError ? 6000 : 3500);
  }

  const FRIENDLY = [
    [/Link ungueltig/i, "Dieser Link ist ungültig. Bitte den persönlichen Link nutzen."],
    [/naechsten/gi, "nächsten"],
    [/nur noch vom neuen Vorsitzenden geaendert/i, "Der Vorsitz kann nur noch vom neuen Vorsitzenden geändert werden."],
    [/Der Vorsitz muss zuerst uebertragen werden/i, "Wer den Vorsitz hat, kann sich erst abmelden, wenn der Vorsitz übertragen ist."],
    [/Fuer diesen Termin ist keine Abmeldung moeglich/i, "Für diesen Termin geht keine Abmeldung (mehr)."],
    [/Dieser Termin laeuft schon oder ist vorbei/i, "Dieser Termin läuft schon oder ist vorbei."],
    [/An diesem Tag gibt es schon einen Stammtisch/i, "An diesem Tag gibt es schon einen Stammtisch."],
    [/Frist abgelaufen/i, "Die Frist ist abgelaufen (19 Uhr am Stammtischtag). Bitte beim Admin melden."],
  ];
  function friendly(msg) {
    let out = String(msg || "Unbekannter Fehler");
    for (const [re, to] of FRIENDLY) out = out.replace(re, to);
    return out;
  }

  async function rpc(fn, args = {}) {
    let res;
    try {
      res = await fetch(`${C.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ p_token: token, ...args }),
      });
    } catch {
      throw new Error("Keine Verbindung. Bitte später noch einmal versuchen.");
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(friendly(body && body.message));
      err.invalid = !!(body && /Link ungueltig/i.test(body.message || ""));
      err.forbidden = !!(body && /Nicht berechtigt/i.test(body.message || ""));
      throw err;
    }
    return body;
  }

  // Jede Seite meldet an, was bei "neu laden" und "kein gültiger Code" passiert.
  const hooks = { reload: async () => {}, noToken: () => {} };

  async function act(btn, fn, okText) {
    if (btn) btn.disabled = true;
    try {
      const r = await fn();
      toast(typeof okText === "function" ? okText(r) : okText);
      await hooks.reload();
    } catch (e) {
      if (e.invalid) { forgetToken(); return hooks.noToken(); }
      toast(e.message, true);
      if (btn) btn.disabled = false;
    }
  }

  // Eingabefeld mit Live-Suche in der Datenbank (app_search_locations). Freie Eingabe bleibt möglich.
  // opts: { id, placeholder, value, maxlength, onInput(wert), onResults(treffer) }; liefert { el, input }.
  function locationSearch(opts = {}) {
    const input = h("input", { id: opts.id, type: "text", maxlength: String(opts.maxlength || 80), placeholder: opts.placeholder || "", autocomplete: "off", "aria-label": opts.label || "Location", value: opts.value || "" });
    const list = h("div", { class: "suggest", role: "listbox", hidden: true });
    let timer = 0, seq = 0;
    const clear = () => { list.hidden = true; list.replaceChildren(); };
    function find() {
      const q = input.value.replace(/\s+/g, " ").trim();
      const mine = ++seq;
      if (!q) { clear(); return; }
      rpc("app_search_locations", { p_q: q }).then((rows) => {
        if (mine !== seq) return;
        rows = Array.isArray(rows) ? rows : [];
        if (opts.onResults) opts.onResults(rows.map((r) => r.name));
        const shown = rows.filter((r) => r.name !== q);
        list.replaceChildren(...shown.map((r) => h("button", { type: "button", class: "suggest-item", role: "option", onclick: () => {
          input.value = r.name; seq++; clear();
          if (opts.onInput) opts.onInput(r.name);
          if (opts.onResults) opts.onResults([r.name]);
        } }, h("strong", {}, r.name), r.city ? h("span", { class: "muted small" }, ` · ${r.city}`) : null)));
        list.hidden = !shown.length;
      }).catch(() => { if (mine === seq) clear(); });
    }
    input.addEventListener("input", () => {
      if (opts.onInput) opts.onInput(input.value.replace(/\s+/g, " ").trim());
      clearTimeout(timer); timer = setTimeout(find, 200);
    });
    input.addEventListener("blur", () => setTimeout(clear, 150));
    return { el: h("div", {}, input, list), input };
  }

  function forgetToken() { store.clear(); token = ""; }

  window.App = {
    h, card, options, rpc, locationSearch, toast, euro, dateShort, dateLong, dateDay, stripGast, safeUrl, act, friendly,
    hooks, session, forgetToken, setToken, hasToken: () => !!token,
  };
})();
