// Wunschliste "Da sollten wir mal hin" (Startseite, Vorschläge für den Vorsitz) und Stammtisch-Landkarte (Chronik).
// Daten kommen als d.places (app_places, db/places.sql). Fehlen sie, zeigt die App nichts davon.
// Die Karte nutzt Kacheln von OpenStreetMap, ohne Bibliothek. Geladen wird erst, wenn man sie aufklappt.
(function (root) {
  "use strict";

  // ---------- Koordinaten suchen (Photon, OpenStreetMap-Daten) ----------
  // Läuft im Browser, weil die Suchdienste Anfragen aus Supabase heraus ablehnen.
  const VENUES = ["restaurant", "pub", "bar", "biergarten", "cafe", "fast_food", "nightclub", "brewery", "hotel", "guest_house", "bowling_alley"];
  const norm = (s) => String(s || "").toLowerCase().replace(/straße|strasse/g, "str").replace(/ß/g, "ss").replace(/[^a-z0-9äöü]/g, "");
  // Bester passender Treffer: PLZ oder Ort müssen stimmen, dazu die Straße, sonst muss es eine Gaststätte sein.
  function pick(features, loc) {
    const road = norm(String(loc.street || "").replace(/\s*\d.*$/, "")), town = String(loc.city || "").split(" ")[0].toLowerCase();
    let best = null, bestRank = 9;
    for (const f of features || []) {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      if (!c) continue;
      const zipOk = loc.zip && p.postcode === loc.zip;
      const townOk = town && [p.city, p.town, p.village, p.district, p.county, p.name].join(" ").toLowerCase().includes(town);
      if (!zipOk && !townOk) continue;
      const roadOk = road && [norm(p.street), norm(p.name)].some((x) => x.includes(road));
      const rank = roadOk && (p.housenumber || p.osm_key === "amenity") ? 0 : VENUES.includes(p.osm_value) ? 1 : roadOk ? 2 : 9;
      if (rank < bestRank) { bestRank = rank; best = { lat: c[1], lon: c[0], exact: rank === 0 }; }
    }
    return best;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { pick };
  if (!root.App) return;
  const { h, rpc, act, toast, hooks, locationSearch } = root.App;

  // Zustand überlebt das Neuzeichnen der App.
  const st = { wishOpen: false, name: "", note: "", mapOpen: false, view: null };

  async function search(loc) {
    const place = [loc.zip, loc.city].filter(Boolean).join(" ");
    const queries = [[loc.name, loc.street, place], loc.street ? [loc.street, place] : null].filter(Boolean).map((q) => q.filter(Boolean).join(", "));
    let best = null;
    for (const q of queries) {
      if (q !== queries[0]) await new Promise((r) => setTimeout(r, 1100));
      const res = await fetch("https://photon.komoot.io/api/?limit=5&q=" + encodeURIComponent(q), { referrerPolicy: "no-referrer" });
      if (!res.ok) break;
      const hit = pick((await res.json()).features, loc);
      if (hit && (!best || hit.exact)) best = hit;
      if (best && best.exact) break;
    }
    return best;
  }

  // Nach dem Eintragen einer Location: fehlende Koordinaten suchen und speichern. Fehler bleiben still, Karte und Wetter fehlen dann eben.
  async function locate() {
    try {
      let found = false;
      for (const loc of await rpc("app_geo_todo")) {
        const hit = await search(loc);
        if (!hit) continue;
        await rpc("app_geo_set", { p_id: loc.id, p_lat: hit.lat, p_lon: hit.lon });
        found = true;
      }
      if (found) await hooks.reload();
    } catch (e) { console.warn("Koordinatensuche:", e.message); }
  }

  // ---------- Wunschliste ----------
  function wishRow(w) {
    const up = h("button", { type: "button", class: "laugh", "aria-pressed": String(w.voted), "aria-label": `${w.name}: will ich auch, bisher ${w.votes}`,
      onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try { await rpc("app_wish_vote", { p_id: w.id }); await hooks.reload(); } catch (err) { toast(err.message, true); btn.disabled = false; }
      } }, `👍 ${w.votes}`);
    const del = w.can_delete ? h("button", { type: "button", class: "link", onclick: (e) => {
      if (root.confirm(`"${w.name}" von der Liste nehmen?`)) act(e.currentTarget, () => rpc("app_wish_delete", { p_id: w.id }), "Entfernt.");
    } }, "Entfernen") : null;
    return h("div", { class: "quote" },
      h("p", { class: "quote-text" }, w.name),
      h("p", { class: "muted small" }, [w.note, `von ${w.author}`].filter(Boolean).join(" · ")),
      h("div", { class: "quote-actions" }, up, del));
  }

  function wishCard(d) {
    if (!d.places) return null;
    const list = d.places.wishes;
    const search = locationSearch({ placeholder: "Name der Wirtschaft", label: "Name der Wirtschaft", value: st.name, onInput: (v) => { st.name = v; } });
    const note = h("input", { type: "text", maxlength: "140", placeholder: "Warum? (freiwillig)", "aria-label": "Warum?", value: st.note, oninput: (e) => { st.note = e.target.value; } });
    const save = h("button", { type: "button", class: "primary full", onclick: (e) => {
      const name = search.input.value.trim();
      if (name.length < 2) { toast("Bitte einen Namen angeben.", true); return; }
      act(e.currentTarget, async () => { await rpc("app_wish_add", { p_name: name, p_note: st.note.trim() }); st.name = ""; st.note = ""; }, "Auf die Liste gesetzt.");
    } }, "Auf die Liste");
    const box = h("details", {},
      h("summary", {}, `📍 Da sollten wir mal hin (${list.length})`),
      list.length ? list.map(wishRow) : h("p", { class: "muted", style: "margin:8px 0 0" }, "Noch nichts. Wo wolltest du schon lange mal hin?"),
      h("div", { class: "stack quote-form" }, search.el, note, save));
    box.open = st.wishOpen;
    box.addEventListener("toggle", () => { st.wishOpen = box.open; });
    return h("section", { class: "card" }, box);
  }

  // Die drei beliebtesten Wünsche als Knöpfe über der Location-Eingabe des Vorsitzes.
  function chips(d, input) {
    const top = d.places ? d.places.wishes.slice(0, 3) : [];
    if (!top.length) return null;
    return h("div", {}, h("p", { class: "small", style: "margin:0 0 4px" }, "Von der Wunschliste:"),
      h("div", { class: "locLinks", style: "margin-top:0" }, top.map((w) => h("button", { type: "button", class: "chip", onclick: () => {
        input.value = w.name; input.dispatchEvent(new Event("input"));
      } }, `${w.name} (👍 ${w.votes})`))));
  }

  // ---------- Landkarte (Web-Mercator, Kacheln 256 px) ----------
  const TILE = 256, MIN_Z = 5, MAX_Z = 17;
  const project = (lat, lon, z) => {
    const size = TILE * 2 ** z, s = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
  };
  const unproject = (x, y, z) => {
    const size = TILE * 2 ** z;
    return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, lon: x / size * 360 - 180 };
  };

  // Ausschnitt, der die meisten Orte zeigt. Einzelne weit entfernte (die äußeren 5 %) bestimmen ihn nicht.
  function fit(places, w, ht) {
    const cut = (vals) => { const a = vals.slice().sort((x, y) => x - y), k = Math.floor(a.length * 0.05); return [a[k], a[a.length - 1 - k]]; };
    const [s, n] = cut(places.map((p) => p.lat)), [we, e] = cut(places.map((p) => p.lon));
    let z = 14;
    for (; z > MIN_Z; z--) {
      const a = project(n, we, z), b = project(s, e, z);
      if (b.x - a.x <= w - 40 && b.y - a.y <= ht - 40) break;
    }
    const a = project(n, we, z), b = project(s, e, z), c = unproject((a.x + b.x) / 2, (a.y + b.y) / 2, z);
    return { lat: c.lat, lon: c.lon, z };
  }

  function mapView(places) {
    const info = h("p", { class: "muted small", style: "margin:8px 0 0" }, "Tippe auf einen Punkt.");
    const tiles = h("div", {}), pins = h("div", {});
    const map = h("div", { class: "map" }, tiles, pins);
    const zoom = (step) => { st.view.z = Math.min(MAX_Z, Math.max(MIN_Z, st.view.z + step)); draw(); };
    map.append(h("div", { class: "map-zoom" },
      h("button", { type: "button", "aria-label": "Vergrößern", onclick: () => zoom(1) }, "+"),
      h("button", { type: "button", "aria-label": "Verkleinern", onclick: () => zoom(-1) }, "−")),
      h("a", { class: "map-credit", href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" }, "© OpenStreetMap"));
    const cache = new Map();
    function draw() {
      const w = map.clientWidth, ht = map.clientHeight;
      if (!w) return;
      if (!st.view) st.view = fit(places, w, ht);
      const z = st.view.z, c = project(st.view.lat, st.view.lon, z), left = c.x - w / 2, top = c.y - ht / 2, max = 2 ** z;
      const seen = new Set();
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++) {
        for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + ht) / TILE); ty++) {
          if (ty < 0 || ty >= max) continue;
          const key = `${z}/${((tx % max) + max) % max}/${ty}`;
          seen.add(key);
          let img = cache.get(key);
          // referrerpolicy: OpenStreetMap verlangt die Herkunft, ohne Pfad (im Pfad kann der persönliche Code stehen).
          if (!img) { img = h("img", { alt: "", referrerpolicy: "origin", draggable: "false", src: `https://tile.openstreetmap.org/${key}.png` }); cache.set(key, img); tiles.append(img); }
          img.style.transform = `translate(${Math.round(tx * TILE - left)}px, ${Math.round(ty * TILE - top)}px)`;
        }
      }
      for (const [key, img] of cache) if (!seen.has(key)) { img.remove(); cache.delete(key); }
      pins.replaceChildren(...places.map((p) => {
        const q = project(p.lat, p.lon, z), x = q.x - left, y = q.y - top;
        if (x < -20 || y < -20 || x > w + 20 || y > ht + 20) return null;
        return h("button", { type: "button", class: "map-pin" + (p.visits > 1 ? " often" : ""), style: `left:${x}px;top:${y}px`, "aria-label": p.name,
          onclick: () => { info.textContent = [p.name + (p.city ? `, ${p.city}` : ""), `${p.visits}× besucht`, p.avg != null ? `★ ${Number(p.avg).toLocaleString("de-DE")}` : null].filter(Boolean).join(" · "); } });
      }).filter(Boolean));
    }
    let drag = null;
    map.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a")) return;
      const c = project(st.view.lat, st.view.lon, st.view.z);
      drag = { x: e.clientX, y: e.clientY, c }; map.setPointerCapture(e.pointerId);
    });
    map.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const p = unproject(drag.c.x - (e.clientX - drag.x), drag.c.y - (e.clientY - drag.y), st.view.z);
      st.view.lat = p.lat; st.view.lon = p.lon; draw();
    });
    for (const ev of ["pointerup", "pointercancel"]) map.addEventListener(ev, () => { drag = null; });
    return { el: h("div", {}, map, info), draw };
  }

  function mapCard(d) {
    if (!d.places || !d.places.map.length) return null;
    const places = d.places.map, body = h("div", { style: "margin-top:8px" });
    const box = h("details", {}, h("summary", {}, `Stammtisch-Landkarte (${places.length} Orte)`), body);
    let view = null;
    const show = () => {
      if (!view) { view = mapView(places); body.append(view.el); }
      requestAnimationFrame(view.draw);
    };
    box.addEventListener("toggle", () => { st.mapOpen = box.open; if (box.open) show(); });
    if (st.mapOpen) { box.open = true; show(); }
    return h("section", { class: "card" }, box);
  }

  root.Places = { wishCard, chips, mapCard, locate };
})(typeof window !== "undefined" ? window : globalThis);
