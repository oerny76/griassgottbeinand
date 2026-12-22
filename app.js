(() => {
  "use strict";
  const { h, card, options, rpc, locationSearch, toast, euro, dateShort, dateLong, dateDay, stripGast, safeUrl, act, session, hooks } = window.App;
  const NS = "http://www.w3.org/2000/svg";
  const $app = document.getElementById("app");

  // ---------- Bereiche ----------
  const noonMs = (iso) => Date.parse(iso + "T12:00:00");
  const inDays = (iso) => Math.round((noonMs(iso) - noonMs(todayBerlin())) / 86400000);
  const countdownText = (n) => n === 0 ? "Heute ist Stammtisch 🍺" : n === 1 ? "Morgen ist Stammtisch" : n >= 2 && n <= 7 ? `Noch ${n}× schlafen` : null;
  const whenText = (n) => n < 0 ? "vorbei" : n === 0 ? "heute" : n === 1 ? "morgen" : `in ${n} Tagen`;

  let whoOpen = false; // Teilnehmer-Fenster in der Hauptkarte (bleibt beim Neuzeichnen offen)
  let moreOpen = false; // Akkordeon "Weitere Stammtische"
  const upWho = new Set(); // Termine (Datum), bei denen die Abgemeldeten aufgeklappt sind
  let heroPanel = null; // "chair" oder "loc": welches Fenster in der Hauptkarte offen ist (bleibt beim Neuzeichnen offen)

  // Hauptkarte: der nächste Termin auf einen Blick, mit den Aktionen direkt darin (nicht beim Ansehen eines anderen Mitglieds).
  function heroCard(d) {
    const m = d.meeting;
    const actions = heroActions(d);
    if (!m) {
      return h("section", { class: "hero" },
        h("p", { class: "date" }, "Noch kein Termin"),
        h("p", { class: "muted" }, "Der Vorsitz des letzten Abends legt den nächsten Termin fest."),
        ...actions);
    }
    const loc = m.location;
    const web = loc && safeUrl(loc.url);
    const addr = loc ? [loc.street, [loc.zip, loc.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
    // Route: Google Maps (öffnet auf dem Handy die App, wenn installiert), auf Apple-Geräten zusätzlich Apple Karten.
    const dest = loc ? encodeURIComponent([loc.name, addr].filter(Boolean).join(", ")) : "";
    const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
    const routes = loc ? [
      apple && ["Apple Karten", `https://maps.apple.com/?daddr=${dest}&dirflg=d`],
      ["Google Maps", `https://www.google.com/maps/dir/?api=1&destination=${dest}`],
    ].filter(Boolean) : [];
    const day = new Date(m.date + "T12:00:00");
    const sameYear = day.getFullYear() === new Date(todayBerlin() + "T12:00:00").getFullYear();
    const locked = m.deadline_passed && !d.me.is_admin;
    // Teilnehmer = Mitglieder (Liste der Abwesenheiten enthält alle) minus Entschuldigte plus Gäste.
    const total = Math.max(d.absences_year.list.length - d.absent.length, 0) + d.guests.length;
    // Heute ab 19 Uhr: zeigen, was für den nächsten Stammtisch schon feststeht.
    const tgt = chairTarget(d);
    const nextLine = tgt.scope === "next" && tgt.date
      ? h("p", {}, "Nächster Stammtisch: ", h("strong", {}, dateShort(tgt.date)), tgt.chair ? [", Vorsitz ", h("strong", {}, tgt.chair === d.me.name ? "ich" : tgt.chair)] : null) : null;
    const wx = weatherBox(m);
    const hero = h("section", { class: "hero" },
      h("button", { type: "button", class: "headcount", "aria-expanded": String(whoOpen), title: "Wer fehlt, wer kommt dazu",
        "aria-label": `${total} Teilnehmer${d.guests.length ? `, davon ${d.guests.length} ${d.guests.length === 1 ? "Gast" : "Gäste"}` : ""}. Wer fehlt, wer kommt dazu: ${whoOpen ? "ausblenden" : "anzeigen"}`,
        onclick: () => { whoOpen = !whoOpen; render(last.own); } },
        h("strong", {}, String(total)), h("span", {}, "Teilnehmer"),
        d.guests.length ? h("small", {}, `inkl. ${d.guests.length} ${d.guests.length === 1 ? "Gast" : "Gäste"}`) : null,
        h("span", { class: "chev", "aria-hidden": "true" }, "▾")),
      h("div", { class: "badges" },
        h("span", { class: "when" }, whenText(inDays(m.date))),
        d.my_absent ? h("span", { class: "state" }, "Du bist entschuldigt") : null),
      countdownText(inDays(m.date)) ? h("p", { class: "countdown" }, countdownText(inDays(m.date))) : null,
      h("p", { class: "date wx-pad" }, day.toLocaleDateString("de-DE", { weekday: "long" }) + ",",
        h("small", {}, day.toLocaleDateString("de-DE", sameYear ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" }))),
      h("p", { class: "wx-pad" }, "Vorsitz: ", h("strong", {}, m.chair ? (m.chair === d.me.name ? "ich" : m.chair) : "noch offen")),
      loc
        ? [h("p", { class: "wx-pad" }, web ? h("a", { class: "locname", href: web, title: "Website der Location öffnen", target: "_blank", rel: "noopener noreferrer" }, h("strong", {}, loc.name)) : h("strong", {}, loc.name), addr && h("span", { class: "muted" }, " · " + addr)),
            ratingChip(d, loc.name, m.date <= todayBerlin()),
            h("div", { class: "locLinks" },
              routes.map(([label, href]) => h("a", { class: "btn hbtn", href, title: `Route zur Location in ${label} starten`, target: "_blank", rel: "noopener noreferrer" }, "📍 " + label)),
              web && h("a", { class: "btn hbtn", href: web, title: "Website der Location öffnen", target: "_blank", rel: "noopener noreferrer" }, "🌐 Website"))]
        : h("p", { class: "muted" }, "Location noch offen"),
      deckelStrip(d),
      window.Quotes.button(d),
      h("p", { class: "muted small" }, locked ? "Die Anmeldefrist ist abgelaufen. Bitte beim Admin melden." : m.deadline_passed ? "Die Anmeldefrist ist abgelaufen." : "Abmelden oder Gäste anmelden bis 19 Uhr am Stammtischtag."),
      nextLine,
      wx && wx.tip, wx && wx.btn, wx && wx.detail,
      ...actions,
      whoOpen ? whoPanel(d) : null);
    if (wx) wx.attach(hero);
    return hero;
  }

  // Bierdeggl am Stammtischabend: ab 17 Uhr am Tag des Stammtischs, nicht für Entschuldigte.
  const berlinHour = () => Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" }));
  const deckelEvening = (d) => !!d.meeting && d.meeting.date === todayBerlin() && berlinHour() >= 17 && !d.my_absent;
  function deckelStrip(d) {
    if (!deckelEvening(d) || !window.Deckel || !window.Deckel.status) return null;
    const st = window.Deckel.status(), loc = d.meeting.location;
    if (st) {
      return h("div", { class: "dk-strip" },
        h("p", {}, `🍺 Dein Bierdeggl: ${st.units} Posten${st.total > 0 ? ` · ${euro.format(st.total)}${st.noPrice ? " +" : ""}` : ""}`),
        h("button", { type: "button", class: "btn hbtn main", onclick: () => window.Deckel.start() }, "Weiter"));
    }
    return h("div", { class: "dk-strip" },
      h("p", {}, "🍺 Bierdeggl für heute" + (loc ? ` bei ${loc.name}` : "") + " starten?"),
      h("button", { type: "button", class: "btn hbtn main", onclick: () => window.Deckel.start() }, "Bierdeggl starten"));
  }

  // ---------- Startseite: Rückblick, Vorsitz-Reihe, Meilensteine ----------
  // Rückblick am Tag danach (1 bis 2 Tage nach dem Abend): Anwesende, Gäste und gezählte Biere (nur bei mindestens 5 Zählenden) aus der Statistik,
  // dazu "Location bewerten". Die Karte bleibt unsichtbar, bis die Statistik da ist und für den Abend Anwesende kennt (so auch nicht bei Ausfall).
  let recapOpen = false;
  function recapCard(d) {
    const r = d.overview && d.overview.recent && d.overview.recent[0];
    if (!r || (d.meeting && d.meeting.date === todayBerlin())) return null;
    const ago = -inDays(r.date);
    if (ago < 1 || ago > 2) return null;
    const box = h("section", { class: "card mini", hidden: true });
    getStats().then((st) => {
      const a = (st.attendance || []).find((x) => x.date === r.date);
      if (!a) return;
      const b = st.beer && (st.beer.evenings || []).find((x) => x.date === r.date);
      const facts = [`${a.present} da`, a.guests ? `${a.guests} ${a.guests === 1 ? "Gast" : "Gäste"}` : null, b ? `${b.beers} Bier gezählt` : null].filter(Boolean).join(" · ");
      const panel = h("div", { style: "margin-top:10px", hidden: !recapOpen }, r.location ? ratingForm(d, r.location) : null);
      const rated = r.location && hasRated(d, r.location);
      box.replaceChildren(...[
        h("p", { style: "margin:0" }, h("strong", {}, ago === 1 ? "Gestern" : "Vorgestern"), r.location ? ` bei ${r.location}` : "", r.chair ? ` · Vorsitz ${r.chair}` : ""),
        h("p", { class: "muted", style: "margin:4px 0 0" }, "🍺 " + facts),
        r.location && !rated ? h("button", { type: "button", class: "btn", style: "margin-top:10px", "aria-expanded": String(recapOpen),
          onclick: (e) => { recapOpen = !recapOpen; panel.hidden = !recapOpen; e.currentTarget.setAttribute("aria-expanded", String(recapOpen)); } }, "★ Location bewerten") : null,
        r.location && rated ? h("p", { class: "muted small", style: "margin:8px 0 0" }, "★ Du hast die Location schon bewertet.") : null,
        r.location && !rated ? panel : null].filter(Boolean));
      box.hidden = false;
    }).catch(() => {});
    return box;
  }

  // Vorsitz-Reihe: Wer als Nächstes dran wäre (längste Zeit ohne Vorsitz, gleiche Rangliste wie beim Vorschlag). Nur für die ersten drei Plätze.
  function chairQueueCard(d) {
    const rank = chairRanking(d);
    if (!rank || chairTarget(d).chair === d.me.name) return null;
    const i = rank.findIndex((x) => x.name === d.me.name);
    if (i < 0 || i > 2) return null;
    const ago = window.Vorsitz.ago;
    return h("section", { class: "card mini" },
      h("p", { style: "margin:0" }, "👑 ", h("strong", {}, i === 0 ? "Du bist als Nächstes im Vorsitz-Turnus dran" : `Du bist Platz ${i + 1} in der Vorsitz-Reihe`)),
      h("p", { class: "muted small", style: "margin:4px 0 0" }, i === 0
        ? `Dein letzter Vorsitz: ${ago(rank[0].days)}.${rank[1] ? ` Danach: ${rank[1].name}.` : ""}`
        : `Als Nächstes: ${rank[0].name} (letzter Vorsitz ${ago(rank[0].days)}).`));
  }

  // Meilensteine: runde Stammtisch-Nummer (alle 50, aus meeting_no der Datenbank) in der Woche davor und am Tag, und Serie ohne Abwesenheit (aus der Heatmap,
  // höchstens die letzten 12 Abende). Unsichtbar, bis die Statistik da ist.
  function milestoneCard(d) {
    const m = d.meeting, no = m && Number(d.meeting_no);
    const round = no && no % 50 === 0 && inDays(m.date) >= 0 && inDays(m.date) <= 7;
    const box = h("section", { class: "card mini", hidden: true });
    getStats().then((st) => {
      const g = st.absent_grid, row = g && (g.rows || []).find((x) => x.name === d.me.name);
      let streak = 0;
      if (row && row.absent) for (let i = row.absent.length - 1; i >= 0 && row.absent[i] === "0"; i--) streak++;
      const lines = [];
      if (round) {
        const n = inDays(m.date);
        lines.push(h("p", { style: "margin:0" }, "🎉 ", h("strong", {}, n === 0 ? `Heute ist der ${no}. Stammtisch!` : n === 1 ? `Morgen ist der ${no}. Stammtisch!` : `In ${n} Tagen ist der ${no}. Stammtisch!`)));
        const key = "milestone-" + m.date;
        if (n === 0 && !localStorage.getItem(key)) { try { localStorage.setItem(key, "1"); } catch (e) { /* egal */ } setTimeout(confetti, 300); }
      }
      if (streak >= 5) lines.push(h("p", { style: round ? "margin:6px 0 0" : "margin:0" }, "🔥 ", h("strong", {}, `${streak} Abende in Folge dabei`), streak >= (g.dates || []).length ? h("span", { class: "muted small" }, " (so weit reicht die Statistik)") : null));
      if (!lines.length) return;
      box.replaceChildren(...lines); box.hidden = false;
    }).catch(() => {});
    return box;
  }

  // Geburtstags-Banner: in den nächsten 14 Tagen, am Tag selbst mit Konfetti (einmal pro Gerät und Tag).
  function birthdayBanner(d) {
    const b = d.birthday;
    if (!b) return null;
    const n = inDays(b.date);
    if (n < 0 || n > 14) return null;
    const me = b.name === d.me.name;
    const text = n === 0 ? (me ? `Alles Gute zum Geburtstag, ${b.name}! 🎂` : `${b.name} hat heute Geburtstag 🎂`)
      : n === 1 ? `${me ? "Du hast" : b.name + " hat"} morgen Geburtstag 🎈`
      : `${me ? "Du hast" : b.name + " hat"} ${dateDay(b.date)} Geburtstag 🎈`;
    const key = "bday-" + todayBerlin();
    if (n === 0 && !localStorage.getItem(key)) {
      try { localStorage.setItem(key, "1"); } catch (e) { /* egal */ }
      setTimeout(confetti, 300);
    }
    return h("section", { class: "bday" + (n === 0 ? " today" : ""), role: "status" },
      h("strong", {}, text), h("small", {}, `wird ${b.turns}`));
  }
  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = h("div", { class: "confetti", "aria-hidden": "true" });
    const colors = ["#f2c14e", "#1f5c4a", "#e4572e", "#4a90d9", "#c05299"];
    for (let i = 0; i < 40; i++) box.append(h("i", { style: `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * .8}s;animation-duration:${2 + Math.random() * 1.5}s;transform:rotate(${Math.random() * 360}deg)` }));
    document.body.append(box);
    setTimeout(() => box.remove(), 4500);
  }

  // Unsere Bewertung der Location (aus der Übersicht), nur wenn es schon eine gibt. Antippen öffnet das Bewertungsformular
  // direkt darunter, sobald der Stammtisch begonnen hat (wie der Knopf "Location bewerten"). Vorher ist es nur eine Anzeige.
  function ratingChip(d, name, canRate) {
    const l = d.overview && d.overview.locations && d.overview.locations.find((x) => x.name === name);
    if (!l || l.avg == null) return null;
    const mine = hasRated(d, name);
    const info = [h("span", { class: "rate-star", "aria-hidden": "true" }, "★"), h("strong", {}, fmt1(l.avg)), ` · ${l.n} Bewertung${l.n === 1 ? "" : "en"}`];
    if (!canRate) return h("p", { class: "ratechip static", title: "Unsere Bewertung dieser Location" }, h("span", {}, ...info));
    return h("button", { type: "button", class: "ratechip", "aria-expanded": String(heroPanel === "rate"), title: "Unsere Bewertung. Antippen, um selbst zu bewerten",
      "aria-label": `Unsere Bewertung: ${fmt1(l.avg)} von 5 bei ${l.n} Bewertung${l.n === 1 ? "" : "en"}. ${mine ? "Deine Bewertung ändern" : "Selbst bewerten"}`,
      onclick: () => { heroPanel = heroPanel === "rate" ? null : "rate"; render(last.own); const p = document.querySelector(".hero .panel"); if (p) p.scrollIntoView({ block: "nearest", behavior: "smooth" }); } },
      h("span", {}, ...info, h("span", { class: "ratechip-go" }, mine ? " · ändern ›" : " · bewerten ›")));
  }

  // Wetter am Abend: kleine Kachel unter der Teilnehmerzahl, Antippen klappt die Details auf (weather.js, Open-Meteo).
  // Nur für den nächsten Termin, höchstens 5 Tage vorher, und nur wenn die Location Koordinaten hat. Fehler bleiben still.
  let wxOpen = false; // bleibt beim Neuzeichnen offen
  function weatherBox(m) {
    const loc = m.location;
    if (!loc || loc.lat == null || loc.lon == null || !window.Weather) return null;
    const left = window.Weather.dayDiff(todayBerlin(), m.date);
    if (left < 0 || left > window.Weather.MAX_DAYS) return null;
    const btn = h("button", { type: "button", class: "wx", hidden: true, "aria-expanded": String(wxOpen), onclick: () => { wxOpen = !wxOpen; btn.setAttribute("aria-expanded", String(wxOpen)); detail.hidden = !wxOpen; } });
    const detail = h("div", { class: "wx-detail", hidden: true });
    const tip = h("p", { class: "wx-tip", hidden: true });
    let hero = null;
    const update = (ev, at) => {
      if (!ev) return;
      const wet = ["shower", "rain", "storm", "snow"].includes(ev.kind) || ev.rainMax >= 50;
      const tipText = ev.kind === "storm" ? "⛈️ Gewitter möglich, gut planen" : ev.kind === "snow" ? "🌨️ Schnee, warm anziehen und Zeit einplanen" : wet ? "☔ Schirm mitnehmen" : ev.temp <= 5 ? "🧥 Warm anziehen" : "";
      tip.textContent = tipText; tip.hidden = !tipText;
      const stand = new Date(at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      btn.replaceChildren(h("span", { class: "wx-ico", "aria-hidden": "true" }, window.Weather.ICON[ev.kind]), h("strong", {}, `${ev.temp}°`), h("small", {}, ev.text));
      btn.setAttribute("aria-label", `Wetter am Stammtischabend: ${ev.temp} Grad, ${ev.text}. Details ${wxOpen ? "ausblenden" : "anzeigen"}`);
      detail.replaceChildren(
        h("div", { class: "wx-row" }, ev.at.map((x) => h("span", {}, h("strong", {}, `${x.temp}°`), `${x.hr} Uhr`))),
        h("p", {}, `Regenrisiko bis 23 Uhr: ${ev.rainMax} %`, ev.sunset ? ` · Sonnenuntergang ${ev.sunset}` : ""),
        h("p", { class: "wx-src" }, `Stand ${stand} Uhr · Wetterdaten von `, h("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener noreferrer" }, "Open-Meteo.com")));
      btn.hidden = false; detail.hidden = !wxOpen;
      if (hero) hero.classList.add("has-wx");
    };
    window.Weather.load(loc.lat, loc.lon, m.date, update);
    return { tip, btn, detail, attach: (el) => { hero = el; if (!btn.hidden) el.classList.add("has-wx"); } };
  }

  // Wetter beim Ausflug: kleine Kachel im gelben Ausflugs-Banner (wie beim Stammtisch in der Hauptkarte), Antippen klappt
  // den Tag in 3-Stunden-Schritten auf (Open-Meteo, bis 14 Tage voraus). Fehler bleiben still, dann bleibt der Banner wie er war.
  let tripWxOpen = false;
  function tripBanner(name) {
    const today = todayBerlin();
    const banner = window.Trip.banner(h, today, () => goTab("trip"), name);
    const W = window.Weather;
    if (!W || !window.Trip.weatherSpot(name, today)) return banner;
    const top = h("div", { class: "trip-top" }, banner);
    const wrap = h("div", { class: "trip-wrap" }, top);
    const btn = h("button", { type: "button", class: "tripwx", hidden: true, "aria-expanded": String(tripWxOpen), onclick: () => { tripWxOpen = !tripWxOpen; btn.setAttribute("aria-expanded", String(tripWxOpen)); detail.hidden = !tripWxOpen; } });
    const detail = h("div", { class: "tripwx-detail", hidden: true });
    top.append(btn); wrap.append(detail);
    const nowHm = () => new Date().toLocaleTimeString("sv-SE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
    let spot = null;
    const draw = (ev, at) => {
      if (!ev) return;
      const stand = new Date(at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      const dayName = new Date(spot.day + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
      const place = spot.place.name.split(",")[0];
      btn.replaceChildren(h("span", { class: "wx-ico", "aria-hidden": "true" }, W.ICON[ev.kind]), h("strong", {}, `${ev.min}–${ev.max}°`), h("small", {}, ev.text));
      btn.setAttribute("aria-label", `Wetter ${dayName} bei ${place}: ${ev.min} bis ${ev.max} Grad, ${ev.text}. Details ${tripWxOpen ? "ausblenden" : "anzeigen"}`);
      detail.replaceChildren(
        h("p", { class: "tripwx-day" }, `${dayName} · ${place}`),
        h("div", { class: "tripwx-row" }, ev.slots.map((x) => h("span", {},
          h("small", {}, /^\D/.test(x.label) ? x.label : `${x.label} Uhr`), h("span", { "aria-hidden": "true" }, W.ICON[x.kind]), h("strong", {}, `${x.temp}°`), h("small", {}, `${x.rain} %`)))),
        h("p", { class: "tripwx-src" }, `Regenrisiko in Prozent unter den Symbolen${ev.sunset ? ` · Sonnenuntergang ${ev.sunset}` : ""}`),
        h("p", { class: "tripwx-src" }, `Stand ${stand} Uhr · Wetterdaten von `, h("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener noreferrer" }, "Open-Meteo.com")));
      btn.hidden = false; detail.hidden = !tripWxOpen;
      wrap.classList.add("has-wx");
    };
    // Zeit läuft mit: heute beginnt die Anzeige jetzt (oder zum Start der nächsten Aktivität, falls später), danach alle 3 Stunden.
    const refresh = () => {
      const sp = window.Trip.weatherSpot(name, todayBerlin());
      if (!sp || sp.left > 14) return;
      const now = nowHm();
      const fromNow = sp.left === 0 && (!sp.start || now >= sp.start);
      spot = sp;
      const start = fromNow ? now : sp.start;
      W.load(sp.place.lat, sp.place.lon, sp.day, draw, (data, day) => W.day3h(data, day, start, fromNow ? "Jetzt" : null));
    };
    const timer = setInterval(() => { if (!wrap.isConnected) clearInterval(timer); else refresh(); }, 60000);
    refresh();
    return wrap;
  }

  // Wofür "Vorsitz übertragen" und "Location eintragen" gelten, bestimmt die Datenbank (me.chair_scope):
  //   upcoming: der anstehende Termin, current: der heutige Stammtisch bis 19 Uhr, next: heute ab 19 Uhr der nächste Stammtisch.
  function chairTarget(d) {
    const me = d.me;
    return { scope: me.chair_scope || "upcoming", date: me.chair_target_date || null, chair: me.chair_target_chair || null };
  }
  const STAMM = { current: "den aktuellen Stammtisch", next: "den nächsten Stammtisch", upcoming: "den Stammtisch" };

  // Knöpfe in der Hauptkarte: Abmelden oder doch teilnehmen, Vorsitz, Location.
  // Auswahl und Eingabe klappen direkt darunter auf. Es ist immer nur ein Fenster offen.
  function heroActions(d) {
    const m = d.meeting, me = d.me;
    const locked = !!m && m.deadline_passed && !me.is_admin;
    const panels = {};
    const tgt = chairTarget(d);
    if (me.can_set_next_chair) {
      // Gibt es schon einen Vorsitz für das Ziel, wird er übertragen (das Datum bleibt). Sonst wird der Vorsitz für einen neuen Termin festgelegt.
      const changing = !!(me.has_upcoming && tgt.chair);
      const mine = tgt.chair === me.name;
      const verb = mine ? "übertragen" : "ändern";
      const when = tgt.date ? ` am ${dateShort(tgt.date)}` : "";
      const info = {
        current: `Gilt für den aktuellen Stammtisch${when}. Ab 19 Uhr gilt es für den nächsten Stammtisch.`,
        next: `Gilt für den nächsten Stammtisch${when}. Der heutige Stammtisch läuft schon.`,
        upcoming: changing ? `Gilt für den Stammtisch${when}.` : "Noch kein Vorsitz für den nächsten Termin. Wähle das Mitglied:",
      }[tgt.scope];
      const label = tgt.scope === "upcoming"
        ? (changing ? `Vorsitz ${verb}` : "Vorsitz festlegen")
        : changing ? `Vorsitz für ${tgt.scope === "current" ? "aktuellen" : "nächsten"} Stammtisch ${verb}` : "Vorsitz für nächsten Stammtisch festlegen";
      panels.chair = { tip: "Den Vorsitz für den Stammtisch an ein Mitglied vergeben", label, build: () => h("div", { class: "stack" },
        h("p", { class: "muted small", style: "margin:0" }, info),
        changing && me.chair_change_until ? h("p", { class: "notice", style: "margin:0" }, `Du kannst den Vorsitz noch bis einschließlich ${dateShort(me.chair_change_until)} ändern. Danach nur noch ${tgt.chair}.`) : null,
        chairPicker(d, changing)) };
    }
    if (me.can_set_location) {
      panels.loc = { tip: "Name und Adresse der Location für den Stammtisch eintragen", label: tgt.scope === "next" ? "Location für nächsten Stammtisch festlegen" : m && m.location ? "Location ändern" : "Location festlegen", build: () => locationForm(d) };
    }

    // Bewerten geht erst, wenn der Stammtisch an der Location begonnen hat (Termin heute).
    if (m && m.location && m.date <= todayBerlin()) panels.rate = { tip: "Essen, Getränke, Service, Ambiente und Preis-Leistung mit Sternen bewerten", label: hasRated(d, m.location.name) ? "Bewertung ändern" : "Location bewerten", build: () => ratingForm(d, m.location.name) };

    if (m) panels.guest = { tip: "Einen Gast für diesen Stammtisch anmelden oder abmelden", label: d.my_guests.length ? "Gäste ändern" : "Gast anmelden", build: () => guestForm(d) };

    const toggles = {};
    const panelBox = h("div", {});
    const draw = () => {
      const p = panels[heroPanel];
      panelBox.replaceChildren(...(p ? [h("div", { class: "panel" }, p.build())] : []));
      Object.entries(toggles).forEach(([k, b]) => b.setAttribute("aria-expanded", String(k === heroPanel)));
    };
    // Wer den Vorsitz hat, kann sich nicht einfach abmelden: Zuerst den Vorsitz übertragen, dann erscheint "Ich komme nicht".
    // Die Datenbank erzwingt das ebenfalls, bis 19 Uhr am Stammtischtag (danach lässt sich der Vorsitz dieses Abends nicht mehr übertragen).
    const mustTransfer = !!m && tgt.scope !== "next" && !!m.chair && m.chair === me.name && !d.my_absent && !!panels.chair;
    const buttons = [];
    if (m && !mustTransfer) {
      buttons.push(h("button", {
        type: "button", class: "hbtn main", disabled: locked,
        onclick: (e) => act(e.currentTarget,
          () => rpc(d.my_absent ? "app_cancel_absence" : "app_add_absence"),
          (r) => d.my_absent ? "Abmeldung zurückgezogen." : `Abwesenheit eingetragen (${euro.format(r.amount)}).`),
      }, d.my_absent ? "Doch teilnehmen" : "Ich komme nicht"));
    }
    for (const key of ["rate", "guest", "chair", "loc"]) {
      if (!panels[key]) continue;
      toggles[key] = h("button", { type: "button", class: "hbtn " + (mustTransfer && key === "chair" ? "main" : "alt"), "aria-expanded": "false", title: panels[key].tip, onclick: () => { heroPanel = heroPanel === key ? null : key; draw(); } }, panels[key].label);
      buttons.push(toggles[key]);
    }
    draw();
    return [
      mustTransfer ? h("p", { class: "muted small", style: "margin-top:12px" }, "Du hast den Vorsitz. Um dich abzumelden, übertrage ihn zuerst.") : null,
      d.my_guests.length ? h("p", {}, "Meine Gäste: ", h("strong", {}, d.my_guests.map(stripGast).join(", "))) : null,
      buttons.length ? h("div", { class: "actions" }, buttons) : null,
      panelBox];
  }

  // Eingabe der Location für den nächsten Termin (auch zum Ändern einer schon eingetragenen).
  function locationForm(d) {
    const tgt = chairTarget(d);
    const cur = tgt.scope === "next" ? null : d.meeting && d.meeting.location; // beim nächsten Stammtisch ist noch keine Location bekannt
    const known = new Set();
    const search = locationSearch({ id: "loc", placeholder: cur ? "Name der neuen Location" : "Name der Location", onInput: () => sync(), onResults: (names) => { names.forEach((n) => known.add(n)); sync(); } });
    const loc = search.input;
    const street = h("input", { type: "text", maxlength: "80", placeholder: "Straße und Hausnummer", autocomplete: "off" });
    const zip = h("input", { type: "text", maxlength: "10", placeholder: "PLZ", inputmode: "numeric", autocomplete: "off" });
    const city = h("input", { type: "text", maxlength: "60", placeholder: "Ort", autocomplete: "off" });
    const url = h("input", { type: "url", maxlength: "200", placeholder: "Website (https://…)", autocomplete: "off" });
    // Bestehende Location: keine Adresse nötig (die ist schon gespeichert). Unbekannter Name: Adresse und Website eintragen.
    const hint = h("p", { class: "muted small", style: "margin:0" });
    const addr = h("div", { class: "stack" }, street, h("div", { class: "inline" }, zip, city), url);
    function sync() {
      const name = loc.value.replace(/\s+/g, " ").trim();
      const isKnown = known.has(name), isNew = name !== "" && !isKnown;
      addr.hidden = !isNew;
      hint.hidden = name === "";
      hint.textContent = isKnown ? "Bekannte Location: Adresse und Website sind schon gespeichert." : "Neue Location: bitte Adresse und gern die Website ergänzen.";
      if (!isNew) [street, zip, city, url].forEach((i) => { i.value = ""; });
    }
    sync();
    return h("div", { class: "stack" },
      h("div", {}, h("label", { for: "loc" }, cur ? `Andere Location für den nächsten Termin (aktuell: ${cur.name})` : tgt.scope === "next" && tgt.date ? `Location für den nächsten Stammtisch am ${dateShort(tgt.date)}` : "Location für den nächsten Termin"), search.el),
      window.Places.chips(d, loc),
      hint, addr,
      h("button", {
        class: "primary full",
        onclick: (e) => {
          if (!loc.value.trim()) { toast("Bitte die Location eintragen.", true); return; }
          act(e.currentTarget, async () => {
            const isNew = !known.has(loc.value.replace(/\s+/g, " ").trim());
            const r = await rpc("app_set_next_location", { p_location: loc.value, p_street: street.value, p_zip: zip.value, p_city: city.value, p_url: url.value });
            if (isNew) window.Places.locate(); // nur bei neuen Locations, läuft nebenher
            return r;
          }, (r) => `Location eingetragen: ${r.location}.`);
        },
      }, cur ? "Location ändern" : "Location eintragen"));
  }

  // Gast anmelden und entfernen. Klappt in der Hauptkarte auf.
  function guestForm(d) {
    const m = d.meeting, me = d.me;
    const locked = m.deadline_passed && !me.is_admin;
    const children = [];
    if (locked) children.push(h("p", { class: "notice" }, "Gäste lassen sich nach Fristende (19 Uhr am Stammtischtag) nicht mehr ändern. Bitte beim Admin melden."));

    children.push(h("label", { for: "guest" }, "Gast mitbringen"));
    const input = h("input", { id: "guest", type: "text", maxlength: "60", placeholder: "Name des Gastes", autocomplete: "off", disabled: locked });
    const addBtn = h("button", {
      class: "primary", disabled: locked,
      onclick: (e) => {
        const name = input.value.trim();
        if (!name) { toast("Bitte den Namen des Gastes eingeben.", true); input.focus(); return; }
        act(e.currentTarget, () => rpc("app_add_guest", { p_guest: name }), (r) => `Gast angemeldet (${euro.format(r.amount)}).`);
      },
    }, "Anmelden");
    children.push(h("div", { class: "inline" }, input, addBtn));
    if (d.my_guests.length) {
      children.push(h("div", { style: "margin-top:8px" }, d.my_guests.map((g) =>
        h("div", { class: "row" }, h("span", {}, stripGast(g)),
          h("button", { class: "link", disabled: locked, onclick: (e) => act(e.currentTarget, () => rpc("app_cancel_guest", { p_guest: stripGast(g) }), "Gast entfernt.") }, "Entfernen")))));
    }
    return h("div", {}, ...children);
  }

  // Entschuldigte und Gäste: klappt in der Hauptkarte auf, wenn man auf die Teilnehmerzahl tippt.
  function whoPanel(d) {
    return h("div", { class: "panel who", role: "region", "aria-label": "Wer fehlt, wer kommt dazu" },
      h("h3", {}, "Entschuldigt"),
      d.absent.length ? h("ul", { class: "chips" }, d.absent.map((n) => h("li", { class: "chip" }, n))) : h("p", {}, "Bisher niemand."),
      h("h3", {}, "Gäste"),
      d.guests.length ? h("ul", { class: "chips" }, d.guests.map((g) => h("li", { class: "chip" }, `${stripGast(g.guest)} (bei ${g.host})`))) : h("p", {}, "Bisher keine."));
  }

  // Die nächsten beiden Termine nach dem in der Hauptkarte, zugeklappt (wird selten gebraucht): Teilnehmer und Abmelden im Voraus.
  function moreCard(d) {
    const list = (d.upcoming || []).filter((u) => d.meeting && u.date > d.meeting.date);
    if (!d.meeting || !list.length) return null;
    const det = h("details", { class: "more", open: moreOpen, ontoggle: () => { moreOpen = det.open; } },
      h("summary", {}, h("span", {}, "Weitere Stammtische", h("small", {}, list.length === 1 ? "der nächste danach" : `die nächsten ${list.length} danach`))),
      list.map((u) => {
        const day = new Date(u.date + "T12:00:00");
        const thisYear = day.getFullYear() === new Date(todayBerlin() + "T12:00:00").getFullYear();
        const mine = u.chair === d.me.name;
        const gn = u.guests.length;
        const abs = u.absent.length;
        const label = day.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long", ...(thisYear ? {} : { year: "numeric" }) });
        const act1 = h("button", { type: "button", disabled: u.deadline_passed && !d.me.is_admin,
          "aria-label": `${u.my_absent ? "Doch teilnehmen am" : "Abmelden für"} ${label}`,
          onclick: (e) => act(e.currentTarget, () => rpc(u.my_absent ? "app_cancel_absence" : "app_add_absence", { p_date: u.date }),
            (r) => u.my_absent ? `Abmeldung für ${dateShort(u.date)} zurückgezogen.` : `Abwesenheit für ${dateShort(u.date)} eingetragen (${euro.format(r.amount)}).`) },
          u.my_absent ? "Doch teilnehmen" : "Ich komme nicht");
        return h("div", { class: "mt" },
          h("div", { class: "d" }, label),
          h("button", { type: "button", class: "count", "aria-expanded": String(upWho.has(u.date)),
            "aria-label": `${u.count} Teilnehmer. Wer sich abgemeldet hat: ${upWho.has(u.date) ? "ausblenden" : "anzeigen"}`,
            onclick: () => { if (upWho.has(u.date)) upWho.delete(u.date); else upWho.add(u.date); render(last.own); } },
            h("strong", {}, String(u.count))),
          h("div", { class: "meta" },
            h("span", {}, whenText(inDays(u.date))),
            u.date !== u.regular ? h("span", { class: "tag moved", title: `Regulär: ${dateLong(u.regular)}` }, "verschoben") : null,
            h("span", {}, u.chair ? `Vorsitz ${mine ? "ich" : u.chair}` : "Vorsitz offen"),
            gn ? h("span", {}, `inkl. ${gn} ${gn === 1 ? "Gast" : "Gäste"}`) : null,
            abs ? h("span", {}, `${abs} abgemeldet`) : null),
          upWho.has(u.date) ? h("div", { class: "who2 panel", role: "region", "aria-label": "Abgemeldet" },
            h("h3", {}, "Abgemeldet"),
            abs ? h("ul", { class: "chips" }, u.absent.map((n) => h("li", { class: "chip" }, n))) : h("p", {}, "Bisher niemand.")) : null,
          u.date !== u.regular ? h("p", { class: "muted small who2" }, `Regulär wäre ${new Date(u.regular + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}.`) : null,
          h("div", { class: "act" },
            u.my_absent ? h("span", { class: "tag out" }, "Du bist abgemeldet") : null,
            mine && !u.my_absent ? h("span", { class: "muted small" }, "Du hast den Vorsitz. Zum Abmelden zuerst übertragen.") : act1));
      }),
      h("p", { class: "muted small", style: "margin:4px 0 12px" }, "Abmelden geht bis 19 Uhr am jeweiligen Stammtischtag. Gebucht wird mit dem Datum des Termins."));
    return det;
  }

  // Push-Benachrichtigungen ein- und ausschalten (je Gerät). Auf dem iPhone nur, wenn die App auf dem Home-Bildschirm liegt.
  function pushCard() {
    const box = h("div", {});
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const fromB64 = (str) => Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const say = (...kids) => box.replaceChildren(...kids);
    async function draw() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
        return say(h("p", { class: "muted small", style: "margin:0" }, ios ? "Auf dem iPhone geht das nur mit der App auf dem Home-Bildschirm: In Safari auf Teilen tippen, \"Zum Home-Bildschirm\" wählen und die App von dort öffnen." : "Dieser Browser unterstützt keine Benachrichtigungen."));
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        return say(h("p", { class: "muted small", style: "margin:0 0 10px" }, "Aktiv auf diesem Gerät: Vorsitz, Location, Abmeldungen, Gäste (auch deren Rücknahme), montags offene Posten und freitags der Spruch der Woche."),
          h("button", { class: "full", onclick: (e) => off(e.currentTarget, sub) }, "Benachrichtigungen ausschalten"));
      }
      if (Notification.permission === "denied") return say(h("p", { class: "muted small", style: "margin:0" }, "Benachrichtigungen sind für diese App blockiert. Bitte in den Geräte- oder Browser-Einstellungen wieder erlauben."));
      say(h("p", { class: "muted small", style: "margin:0 0 10px" }, "Bekomme eine Nachricht bei Änderungen an Vorsitz oder Location, bei Abmeldungen und Gästen sowie montags eine Erinnerung an offene Posten."),
        h("button", { class: "primary full", onclick: (e) => on(e.currentTarget) }, "Benachrichtigungen aktivieren"));
    }
    async function on(btn) {
      btn.disabled = true;
      try {
        if (await Notification.requestPermission() !== "granted") { toast("Ohne Erlaubnis gibt es keine Benachrichtigungen.", true); return draw(); }
        const reg = await navigator.serviceWorker.ready;
        const key = await rpc("app_push_key");
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(key) });
        await rpc("app_push_subscribe", { p_endpoint: sub.endpoint, p_p256dh: b64(sub.getKey("p256dh")), p_auth: b64(sub.getKey("auth")) });
        toast("Benachrichtigungen sind an.");
      } catch (e) { toast(e.message || "Das hat nicht geklappt.", true); }
      draw();
    }
    async function off(btn, sub) {
      btn.disabled = true;
      try { await rpc("app_push_unsubscribe", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); toast("Benachrichtigungen sind aus."); }
      catch (e) { toast(e.message || "Das hat nicht geklappt.", true); }
      draw();
    }
    draw().catch(() => say(h("p", { class: "muted small", style: "margin:0" }, "Benachrichtigungen sind hier nicht verfügbar.")));
    return card("Benachrichtigungen", box);
  }
  function accountCard(d) {
    const o = d.my_open;
    const pay = safeUrl(o.paypal_url, ["paypal.me", "www.paypal.me"]);
    // Mitglieder, für die ich per Hinterlegung (members.payer_id) zahle: eigener Knopf, solange bei ihnen etwas offen ist.
    const covered = (d.covered_open || []).map((c) => {
      const url = safeUrl(c.paypal_url, ["paypal.me", "www.paypal.me"]);
      return h("div", { style: "margin-top:16px" },
        h("p", { class: "muted small", style: "margin:0" }, `Offen bei ${c.name}`),
        h("p", { class: "total", style: "margin:0 0 10px" }, euro.format(c.total)),
        url && h("a", { class: "btn paypal full", href: url, target: "_blank", rel: "noopener noreferrer" }, `${c.name} per PayPal zahlen (${euro.format(c.total)})`),
        h("div", { style: "margin-top:12px" }, c.items.map((i) =>
          h("div", { class: "row" },
            h("span", {}, dateShort(i.date), " · ", i.category, i.sub ? h("span", { class: "muted" }, " (" + stripGast(i.sub) + ")") : null),
            h("strong", {}, euro.format(i.open))))));
    });
    const own = o.items.length
      ? [h("p", { class: "muted small", style: "margin:0" }, "Offen"),
        h("p", { class: "total", style: "margin:0 0 10px" }, euro.format(o.total)),
        pay && h("a", { class: "btn paypal full", href: pay, target: "_blank", rel: "noopener noreferrer" }, `Mit PayPal bezahlen (${euro.format(o.total)})`),
        h("div", { style: "margin-top:12px" }, o.items.map((i) =>
          h("div", { class: "row" },
            h("span", {}, dateShort(i.date), " · ", i.category, i.sub ? h("span", { class: "muted" }, " (" + stripGast(i.sub) + ")") : null),
            h("strong", {}, euro.format(i.open)))))]
      : [h("p", { class: "total zero" }, "Alles bezahlt ✓")];
    return card("Dein Konto",
      ...own,
      ...covered,
      (o.items.length || covered.length) ? h("p", { class: "muted small", style: "margin:10px 0 0" }, "Nach der Zahlung bucht der Admin den Eingang. Das kann etwas dauern.") : null);
  }

  function memberNames(d) { return d.absences_year.list.map((x) => x.name).sort((a, b) => a.localeCompare(b, "de")); }

  const todayBerlin = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

  // Auswahl der Mitglieder mit Vorschlag: längste Zeit ohne Vorsitz zuerst.
  function chairPicker(d, changing) {
    const V = window.Vorsitz;
    const tgt = chairTarget(d);
    const exclude = changing ? tgt.chair : null;
    const hasData = !!(d.overview && d.overview.chairs);
    const ranked = V.rankMembers(memberNames(d), hasData ? d.overview.chairs : null, exclude, todayBerlin());
    // Ohne Daten gibt es keinen Vorschlag: nichts vorauswählen und nichts behaupten.
    let chosen = hasData && ranked.length ? ranked[0].name : "";
    const btn = h("button", { class: "primary full" });
    const label = () => {
      btn.textContent = !chosen ? "Bitte ein Mitglied wählen" : changing ? `Vorsitz an ${chosen} übertragen` : `${chosen} zum Vorsitz machen`;
    };
    label();
    const date = h("input", { id: "nextDate", type: "date" });
    const list = h("div", { class: "picklist", role: "radiogroup", "aria-label": "Mitglied für den Vorsitz" }, ranked.map((m, i) => {
      const id = "pick-" + i;
      return h("label", { class: "pick", for: id },
        h("input", { type: "radio", name: "chairPick", id, value: m.name, checked: hasData && i === 0,
          onchange: () => { chosen = m.name; label(); } }),
        h("span", { class: "pickbody" },
          h("span", {}, h("strong", {}, m.name), hasData && i === 0 ? h("span", { class: "chip", style: "margin-left:8px" }, "Vorschlag") : null),
          hasData ? h("span", { class: "muted small" }, m.last ? `zuletzt ${dateShort(m.last)} · ${V.ago(m.days)} · ${m.count}×` : "noch nie Vorsitz") : null));
    }));
    btn.addEventListener("click", (e) => {
      if (!chosen) { toast("Bitte ein Mitglied wählen.", true); return; }
      const wer = tgt.chair === d.me.name ? "mir" : tgt.chair;
      if (changing && !confirm(`Vorsitz für ${STAMM[tgt.scope]} am ${dateShort(tgt.date)} von ${wer} an ${chosen} übergeben?`)) return;
      act(e.currentTarget, () => rpc("app_set_next_chair", { p_chair: chosen, p_date: changing || d.me.has_upcoming ? null : (date.value || null) }),
        (r) => `${r.chair} hat den Vorsitz für ${STAMM[tgt.scope]} am ${dateShort(r.date)}.`);
    });
    return h("div", { class: "stack" },
      h("p", { class: "muted small", style: "margin:0" }, hasData
        ? "Vorschlag: Das Mitglied, das am längsten keinen Vorsitz hatte, steht oben."
        : "Die Reihenfolge ist gerade nicht verfügbar. Bitte ein Mitglied wählen."),
      list,
      changing || d.me.has_upcoming ? null : h("div", {}, h("label", { for: "nextDate" }, "Datum (leer lassen: erster Freitag im Folgemonat)"), date),
      btn);
  }

  function absencesCard(d) {
    const a = d.absences_year;
    return h("section", { class: "card" },
      h("details", {},
        h("summary", {}, `Abwesenheiten ${a.year}`),
        h("div", { style: "margin-top:8px" }, a.list.map((x) =>
          h("div", { class: "row" }, h("span", {}, x.name), h("span", { class: x.count >= 5 ? "chip warn" : "" }, x.count >= 5 ? `⚠ ${x.count}` : x.count)))),
        h("p", { class: "muted small", style: "margin:8px 0 0" }, "Ab 5 gibt es einen Warnhinweis.")));
  }

  function openCard(d) {
    const list = d.overview && d.overview.open;
    if (!list) return null;
    const sum = list.reduce((a, x) => a + Number(x.total), 0);
    return card("Offene Beträge im Stammtisch",
      list.length
        ? [...list.map((x) => h("div", { class: "row" }, h("span", {}, x.name, x.mine ? h("span", { class: "chip", style: "margin-left:8px" }, "du") : null), h("strong", {}, euro.format(x.total)))),
           h("div", { class: "row" }, h("span", { class: "muted" }, "Summe"), h("strong", {}, euro.format(sum)))]
        : h("p", { style: "margin:0" }, "Alles bezahlt ✓"),
      h("p", { class: "muted small", style: "margin:10px 0 0" }, "Die einzelnen Posten und den PayPal-Link siehst nur du bei dir unter „Dein Konto“."));
  }

  function chairsCard(d) {
    const o = d.overview;
    if (!o) return null;
    const max = Math.max(1, ...o.chairs.map((c) => c.count));
    return h("section", { class: "card" },
      h("details", {},
        h("summary", {}, "Vorsitz-Historie"),
        h("div", { style: "margin-top:8px" }, o.chairs.map((c) =>
          h("div", { class: "row" },
            h("span", { style: "flex:1" }, c.name, c.former ? h("span", { class: "muted small" }, " (ehemals)") : null,
              h("span", { class: "bar", style: `width:${Math.round(c.count / max * 100)}%` })),
            h("strong", {}, c.count + "×"))))));
  }

  // Bewertung einer Location: je Kategorie 1 bis 5 Sterne, nochmal auf den gewählten Stern tippen nimmt ihn zurück.
  // Gespeichert wird eine Bewertung je Mitglied und Location, erneutes Speichern überschreibt sie.
  const RATE_KEYS = ["food", "drinks", "service", "ambience", "value"];
  function ratingForm(d, name) {
    const mine = (d.my_ratings || []).find((r) => r.location === name) || {};
    const val = Object.fromEntries(RATE_KEYS.map((k) => [k, mine[k] ?? null]));
    const rows = RATING_LABELS.map(([k, label]) => {
      const btns = [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: "starbtn", "aria-label": `${label}: ${n} von 5`, title: `${label}: ${n} von 5 Sternen`, onclick: () => { val[k] = val[k] === n ? null : n; paint(); } }));
      const paint = () => btns.forEach((b, i) => { b.textContent = i < (val[k] || 0) ? "★" : "☆"; b.setAttribute("aria-pressed", String(i + 1 === val[k])); });
      paint();
      return h("div", { class: "rateRow" }, h("span", {}, label), h("span", { class: "starset", role: "group", "aria-label": label }, btns));
    });
    return h("div", { class: "stack" },
      h("p", { class: "muted small", style: "margin:0" }, mine.food != null || RATE_KEYS.some((k) => mine[k] != null) ? `Deine Bewertung für ${name}. Du kannst sie ändern.` : `Wie war ${name}? Du musst nicht alles bewerten.`),
      h("p", { class: "muted small", style: "margin:0" }, "Tippe auf einen Stern, um zu bewerten. Nochmal auf denselben Stern tippen nimmt ihn zurück."),
      ...rows,
      h("button", { type: "button", class: "primary full", onclick: (e) => {
        if (!RATE_KEYS.some((k) => val[k] != null)) { toast("Bitte mindestens einen Stern vergeben.", true); return; }
        act(e.currentTarget, () => rpc("app_rate_location", { p_location: name, p_food: val.food, p_drinks: val.drinks, p_service: val.service, p_ambience: val.ambience, p_value: val.value }),
          () => "Bewertung gespeichert.");
      } }, "Bewertung speichern"));
  }
  const hasRated = (d, name) => (d.my_ratings || []).some((r) => r.location === name);

  function recentCard(d) {
    const o = d.overview;
    if (!o) return null;
    // Anwesende kommen aus der Statistik und werden nachgetragen, sobald sie da sind. Ohne sie bleibt die Zeile wie sie ist.
    const rows = o.recent.map((r) => {
      const att = h("span", { class: "muted small" });
      const head = [h("span", {}, dateShort(r.date), " · ", r.chair || "?", " ", att),
        h("span", { class: "muted small" }, r.location ? [r.location, " ", h("span", { class: "rate" }, hasRated(d, r.location) ? "★" : "☆")] : "")];
      if (!r.location) return { r, att, el: h("div", { class: "row" }, head) };
      return { r, att, el: h("details", { class: "loc" },
        h("summary", { class: "row", style: "border:0", title: "Antippen, um die Location zu bewerten", "aria-label": `${r.location}, bewerten` }, head),
        h("div", { style: "padding:4px 0 12px" }, ratingForm(d, r.location))) };
    });
    getStats().then((st) => {
      const by = new Map(st.attendance.map((a) => [a.date, a]));
      rows.forEach(({ r, att }) => {
        const a = by.get(r.date);
        if (a) att.textContent = `· ${a.present} da${a.guests ? `, ${a.guests} ${a.guests === 1 ? "Gast" : "Gäste"}` : ""}`;
      });
    }).catch(() => {});
    return h("section", { class: "card" },
      h("details", {},
        h("summary", {}, "Letzte Abende"),
        rows.length ? h("p", { class: "muted small", style: "margin:8px 0 4px" }, "Tippe auf einen Abend, um die Location zu bewerten. ★ heißt: von dir bewertet.") : null,
        rows.length ? rows.map((x) => x.el) : h("p", { class: "muted", style: "margin:8px 0 0" }, "Noch keine Abende.")));
  }

  const RATING_LABELS = [["food", "Essen"], ["drinks", "Getränke"], ["service", "Service"], ["ambience", "Ambiente"], ["value", "Preis-Leistung"]];
  const fmt1 = (n) => Number(n).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const stars = (n) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));

  function locationsCard(d) {
    const o = d.overview;
    if (!o) return null;
    const all = o.locations.slice();
    const listEl = h("div", { style: "margin-top:8px" });
    let sortBy = "visits-desc";
    const draw = (filter) => {
      const f = (filter || "").trim().toLowerCase();
      const items = all
        .filter((l) => !f || (l.name + " " + (l.city || "")).toLowerCase().includes(f))
        .sort((a, b) => {
          const dir = sortBy.endsWith("asc") ? 1 : -1;
          if (sortBy.startsWith("rating")) {
            // Unbewertete bleiben in beiden Richtungen am Ende
            return (a.avg == null) - (b.avg == null) || dir * ((a.avg ?? 0) - (b.avg ?? 0)) || b.visits - a.visits || a.name.localeCompare(b.name, "de");
          }
          return dir * (a.visits - b.visits) || a.name.localeCompare(b.name, "de");
        });
      listEl.replaceChildren(...items.map((l) => {
        const web = safeUrl(l.url);
        const head = h("span", { style: "flex:1" }, web ? h("a", { href: web, target: "_blank", rel: "noopener noreferrer" }, l.name) : l.name,
          h("span", { class: "muted small" }, ` · ${l.city || ""} · ${l.visits}× zuletzt ${dateShort(l.last)}`));
        if (l.avg == null) return h("div", { class: "row" }, head, h("span", { class: "muted small" }, "noch nicht bewertet"));
        return h("details", { class: "loc" },
          h("summary", { class: "row", style: "border:0", title: "Antippen für die einzelnen Bewertungen" }, head, h("span", { class: "rate", title: `${l.n} Bewertung${l.n === 1 ? "" : "en"}` }, "★ " + fmt1(l.avg))),
          h("div", { style: "padding:0 0 8px" },
            RATING_LABELS.map(([k, label]) => l[k] == null ? null : h("div", { class: "row small" }, h("span", {}, label), h("span", {}, h("span", { class: "stars" }, stars(l[k])), " " + fmt1(l[k])))),
            h("p", { class: "muted small", style: "margin:4px 0 0" }, `${l.n} Bewertung${l.n === 1 ? "" : "en"}, Skala 1 bis 5`)));
      }));
      if (!items.length) listEl.append(h("p", { class: "muted" }, "Nichts gefunden."));
    };
    const search = h("input", { type: "search", placeholder: "Location oder Ort suchen", autocomplete: "off", "aria-label": "Locations durchsuchen", oninput: (e) => draw(e.target.value) });
    const sort = h("select", { "aria-label": "Sortierung", onchange: (e) => { sortBy = e.target.value; draw(search.value); } },
      h("option", { value: "visits-desc" }, "Besuche ↓ meiste"), h("option", { value: "visits-asc" }, "Besuche ↑ wenigste"),
      h("option", { value: "rating-desc" }, "Bewertung ↓ beste"), h("option", { value: "rating-asc" }, "Bewertung ↑ schlechteste"));
    draw("");
    return h("section", { class: "card" },
      h("details", {},
        h("summary", {}, `Besuchte Locations (${all.length})`),
        h("p", { class: "muted small", style: "margin:8px 0 0" }, "Locations mit ★ lassen sich antippen und zeigen die Bewertungen im Detail. Bewerten kannst du unter \"Letzte Abende\"."),
        h("div", { class: "inline", style: "margin-top:10px" }, search, h("div", { style: "flex:0 0 46%" }, sort)),
        listEl));
  }

  // Tag nach dem eigenen Geburtstag: Das Geburtstagskind meldet, wer nicht gratuliert hat. Für jeden wird die Strafe aus dem Katalog gebucht,
  // danach geht eine Meldung an alle (Datenbank: app_report_birthday, db/birthday_forgotten.sql). Die Karte gibt es nur an diesem einen Tag.
  function birthdayCard(d) {
    const b = d.bday_report;
    if (!b) return null;
    const fee = b.fee != null ? euro.format(b.fee) : "";
    if (b.done) {
      const none = !b.reported.length;
      return h("section", { class: "card" }, h("h2", {}, "Danke für deine Meldung"),
        h("p", { style: "margin:0" }, none ? "Alle haben dir gratuliert. Schön!" : `Nicht gratuliert haben: ${b.reported.join(", ")}.`),
        h("p", { class: "muted small", style: "margin:8px 0 0" }, "Alle haben eine Meldung bekommen. Stimmt etwas nicht, sag dem Admin Bescheid."));
    }
    const picked = new Set();
    const rows = memberNames(d).filter((n) => n !== d.me.name).map((n) => {
      const cb = h("input", { type: "checkbox", id: "bd-" + n, onchange: () => { cb.checked ? picked.add(n) : picked.delete(n); sync(); } });
      return h("label", { class: "pick", for: "bd-" + n }, cb, h("span", {}, n));
    });
    const btn = h("button", { type: "button", class: "primary full", disabled: true, onclick: (e) => {
      const names = [...picked];
      if (!confirm(`${names.join(", ")}: Strafe${fee ? " (" + fee + ")" : ""} eintragen? Danach bekommen alle eine Meldung.`)) return;
      act(e.currentTarget, () => rpc("app_report_birthday", { p_members: names }), (r) => `Eingetragen für ${r.members.join(", ")}.`);
    } }, "Melden");
    const allBtn = h("button", { type: "button", class: "full", onclick: (e) => {
      if (picked.size) { toast("Du hast Mitglieder angekreuzt. Tippe auf \"Melden\" oder nimm die Häkchen heraus.", true); return; }
      if (!confirm("Alle haben dir gratuliert? Danach bekommen alle eine Meldung und es wird nichts eingetragen.")) return;
      act(e.currentTarget, () => rpc("app_report_birthday", { p_members: [] }), "Danke, alle bekommen die Meldung.");
    } }, "Alle haben gratuliert");
    function sync() { btn.disabled = picked.size === 0; btn.textContent = picked.size ? `Melden (${picked.size})` : "Melden"; }
    return h("section", { class: "card" }, h("h2", {}, "Gestern war dein Geburtstag 🎂"),
      h("p", { class: "muted small", style: "margin:0 0 8px" }, `Wer hat dir nicht gratuliert? Kreuze die Namen an. Für jeden wird die Strafe${fee ? " von " + fee : ""} eingetragen und alle bekommen eine Meldung. Das geht nur heute und nur einmal.`),
      h("div", { class: "stack" }, rows), h("div", { class: "stack", style: "margin-top:12px" }, btn, allBtn));
  }

  // Kacheln aus den vorhandenen Daten. Nichts davon ist neu berechnet oder geschätzt.
  function tilesBlock(d, goTab) {
    const o = d.my_open, t = d.budget, a = d.absences_year;
    // Hat heute jemand Geburtstag, zeigt die Kachel den nächsten danach (das Geburtstagskind steht schon im Banner).
    const b = d.birthday && d.birthday.date === todayBerlin() ? d.birthday_after || null : d.birthday;
    const pay = safeUrl(o.paypal_url, ["paypal.me", "www.paypal.me"]);
    const owes = o.items.length > 0;
    const covered = (d.covered_open || []).map((c) => ({ c, url: safeUrl(c.paypal_url, ["paypal.me", "www.paypal.me"]) }));
    const wide = owes || covered.length > 0;
    const coveredBlocks = covered.map(({ c, url }) => h("div", { style: "margin-top:12px" },
      h("p", { class: "label" }, `Offen bei ${c.name}`),
      h("p", { class: "num" }, euro.format(c.total)),
      url && h("a", { class: "btn paypal full", href: url, target: "_blank", rel: "noopener noreferrer" }, `${c.name} per PayPal zahlen (${euro.format(c.total)})`)));
    const konto = wide
      ? h("div", { class: "tile wide" },
          h("p", { class: "label" }, owes ? "Dein Konto: offen" : "Dein Konto"),
          owes
            ? [h("p", { class: "num" }, euro.format(o.total)),
              pay && h("a", { class: "btn paypal full", href: pay, target: "_blank", rel: "noopener noreferrer" }, `Mit PayPal bezahlen (${euro.format(o.total)})`)]
            : h("p", { class: "num text zero" }, "Alles bezahlt ✓"),
          ...coveredBlocks,
          h("button", { class: "link", onclick: () => goTab("konto") }, "Posten ansehen"))
      : h("div", { class: "tile" }, h("p", { class: "label" }, "Dein Konto"), h("p", { class: "num text zero" }, "Alles bezahlt ✓"));
    // Immer volle Zeilen: Die kleinen Kacheln füllen das Raster, eine einzelne Kachel wird breit. Die Anwesenheits-Kachel ist immer breit.
    const mine = d.motions ? d.motions.mine : 0;
    const small = [
      h("div", { class: "tile" },
        h("p", { class: "label" }, "Kassenstand"),
        h("p", { class: "num" }, euro.format(Number(t.paypal) + Number(t.outstanding))),
        h("p", { class: "label" }, `inkl. ${euro.format(t.outstanding)} offen`)),
      mine > 0 ? h("button", { type: "button", class: "tile tap wide tile-vote", onclick: () => goTab("abstimmung") },
        h("p", { class: "label" }, mine === 1 ? "1 offener Antrag" : `${mine} offene Anträge`),
        h("p", { class: "num text" }, mine === 1 ? "Bitte gib deine Stimme ab" : "Bitte gib deine Stimmen ab"),
        h("p", { class: "label" }, "Jetzt abstimmen ›")) : null,
      b ? h("div", { class: "tile" },
        h("p", { class: "label" }, "Nächster Geburtstag"),
        h("p", { class: "num text" }, b.name),
        h("p", { class: "label" }, `${dateDay(b.date)} (${b.turns})`)) : null,
    ].filter(Boolean);
    // Keine Lücken im Raster: Bleibt vor einer breiten Kachel (oder am Ende) eine einzelne kleine übrig, wird sie breit.
    let lone = wide ? null : konto;
    for (const el of small) {
      if (el.classList.contains("wide")) { if (lone) lone.classList.add("wide"); lone = null; }
      else if (lone) lone = null;
      else lone = el;
    }
    if (lone) lone.classList.add("wide");
    return h("div", { class: "tiles" }, konto, ...small, attendanceTile(a));
  }

  // Stilisierter Pfeil: schräg hoch (mehr), waagerecht (ähnlich), schräg runter (weniger). Neutrale Farbe, keine Wertung.
  function arrow(direction) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "arrow" + (direction === "mehr" ? " a-up" : direction === "weniger" ? " a-down" : ""));
    const p = document.createElementNS(NS, "path"); p.setAttribute("d", "M4 12h15M13 6l6 6-6 6"); svg.append(p);
    return svg;
  }

  // Anwesenheit: Durchschnitt pro Abend im laufenden Jahr und Vergleich mit den Vorjahren zum gleichen Zeitpunkt (aus der Statistik).
  // Anwesende = heutige Mitgliederzahl minus Abwesende. Bis die Statistik da ist steht "…".
  function attendanceTile(a) {
    const body = h("div", {}, h("p", { class: "num" }, "…"));
    const fallback = () => body.replaceChildren(h("p", { class: "label" }, "Statistik gerade nicht verfügbar."));
    getStats().then((st) => {
      const t = window.Trend.absenceTrend(st);
      if (t.yearAvg == null) return fallback();
      const present = (absent) => fmt1(Math.max(st.members - absent, 0));
      const parts = [
        h("p", { class: "num" }, present(t.yearAvg), h("span", { class: "unit" }, " pro Abend")),
        h("p", { class: "label" }, `von ${st.members} Mitgliedern, Durchschnitt ${t.year}, bisher ${t.yearEvenings} ${t.yearEvenings === 1 ? "Abend" : "Abende"}`)];
      if (t.same.length) {
        // t.direction vergleicht Abwesenheiten, für die Anwesenheit ist es umgekehrt
        const dir = { mehr: "weniger", weniger: "mehr", "ähnlich": "ähnlich" }[t.direction];
        const head = { mehr: "Mehr dabei als in den Vorjahren", weniger: "Weniger dabei als in den Vorjahren", "ähnlich": "Ähnlich wie in den Vorjahren" }[dir];
        parts.push(h("div", { class: "sep trend" },
          dir ? h("span", { class: "bubble", "aria-hidden": "true" }, arrow(dir)) : null,
          h("div", {},
            h("p", {}, h("strong", {}, head || "Vorjahre")),
            h("p", { class: "label" }, `Zum gleichen Zeitpunkt, nach ${t.same[0].meetings} Abenden:`),
            ...t.same.map((r) => h("p", { class: "label" }, `${r.year}: Ø\u00a0${present(r.avg)} pro Abend`)),
            t.same.length > 1 ? h("p", { class: "label" }, `Vorjahre zusammen: Ø\u00a0${present(t.prevAvg)} pro Abend`) : null,
            dir === "ähnlich" ? h("p", { class: "label" }, "Kleine Unterschiede sind Zufall.") : null)));
      }
      body.replaceChildren(...parts);
    }).catch(fallback);
    return h("div", { class: "tile wide", "aria-label": `Anwesenheit ${a.year}` }, h("p", { class: "label" }, `Anwesenheit ${a.year}`), body);
  }

  function footer() {
    const slot = h("span", {}, [["satzung", "Satzung"], ["gebuehren", "Gebührenordnung"]].flatMap(([id, label]) => [h("button", { class: "link", onclick: () => goTab(id) }, label), " · "]));
    return h("p", { class: "center muted small", style: "margin-top:18px" },
      slot,
      h("button", { class: "link", onclick: () => load(true) }, "Aktualisieren"),
      h("br"), "Stand: " + new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
  }

  // ---------- Tabs ----------
  const TAB_KEY = "stammtisch_tab";
  const TABS = [
    ["start", "Start", "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10"],
    ["stat", "Statistik", "M5 20V11M12 20V5M19 20v-7"],
    ["abstimmung", "Anträge", "M4 5h16v14H4zM8 12l3 3 5-6"],
    ["konto", "Konto", "M3.5 7h17v12h-17zM3.5 7l2-3h13l2 3M15.5 13h2"],
    ["chronik", "Chronik", "M5 4.5h11a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3zM5 16.5a3 3 0 0 1 3-3h11"],
  ];
  const icon = (path) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path"); p.setAttribute("d", path); svg.append(p);
    return svg;
  };
  let tab = [...TABS.map(([id]) => id), "admin"].includes(session.get(TAB_KEY)) ? session.get(TAB_KEY) : "start";
  let statsCache = null; // Antwort von app_stats, wird beim Öffnen des Tabs geladen
  let statsReq = null; // laufende Anfrage, damit ein erneutes Zeichnen keine zweite startet
  let last = null; // zuletzt geladene Daten, damit ein Tab-Wechsel nicht neu lädt

  function goTab(id) {
    tab = id; if (id !== "trip" && id !== "satzung" && id !== "gebuehren") session.set(TAB_KEY, id);
    if (last) render(last.own);
    window.scrollTo(0, 0);
  }

  const ADMIN_ICON = "M12 3l7 3v5.5c0 4.5-3 8-7 9.5-4-1.5-7-5-7-9.5V6zM9 12l2.2 2.2L15 10";

  // Störer am Reiter: offene Anträge (alle) und offene Posten (eigene plus die der Mitglieder, für die ich zahle).
  function badge(id) {
    const o = last && last.own;
    if (!o) return null;
    const n = id === "abstimmung" ? (o.motions ? o.motions.open : 0)
      : id === "konto" ? o.my_open.items.length + (o.covered_open || []).reduce((sum, c) => sum + c.items.length, 0) : 0;
    const what = id === "konto" ? "offene Posten" : "offene Anträge";
    return n > 0 ? h("span", { class: "tab-badge", "aria-label": `${n} ${what}` }, String(n)) : null;
  }

  function tabBar(admin) {
    return h("nav", { class: "tabbar", "aria-label": "Bereiche" }, h("div", { class: "tabbar-in" },
      TABS.map(([id, label, path]) => h("button", { type: "button", "aria-current": id === tab ? "page" : null, onclick: () => goTab(id) }, icon(path), label,
        badge(id))),
      admin ? h("button", { type: "button", "aria-current": tab === "admin" ? "page" : null, onclick: () => goTab("admin") }, icon(ADMIN_ICON), "Admin") : null));
  }

  // Statistik (Gruppenwerte für alle): wird erst gebraucht geladen, Tab und Chronik teilen sich eine Anfrage.
  function getStats() {
    if (statsCache) return Promise.resolve(statsCache);
    if (!statsReq) statsReq = Promise.all([rpc("app_stats"), rpc("app_stats_absent").catch(() => null), rpc("app_stats_beer").catch(() => null)]).then(([d, grid, beer]) => { statsReq = null; return (statsCache = Object.assign(d, { absent_grid: grid, beer })); }, (e) => { statsReq = null; throw e; });
    return statsReq;
  }

  // Rangliste für "Wer ist als Nächstes dran?": gleiche Logik wie der Vorschlag bei der Vorsitz-Übertragung (vorsitz.js).
  function chairRanking(d) {
    if (!(d.overview && d.overview.chairs)) return null;
    return window.Vorsitz.rankMembers(memberNames(d), d.overview.chairs, chairTarget(d).chair, todayBerlin());
  }

  function statsPage(d) {
    const box = h("div", {});
    const show = (st) => box.replaceChildren(window.Charts.statsPage(st, chairRanking(d)));
    const fail = (e) => box.replaceChildren(h("div", { class: "card center" }, h("p", {}, e.message || "Die Statistik ist gerade nicht erreichbar."),
      h("button", { class: "primary", onclick: () => { box.replaceChildren(h("p", { class: "muted center pad" }, "Lade ...")); getStats().then(show, fail); } }, "Nochmal versuchen")));
    if (statsCache) show(statsCache);
    else { box.append(h("p", { class: "muted center pad" }, "Lade ...")); getStats().then(show, (e) => { if (e.invalid) { window.App.forgetToken(); showNoToken(); } else fail(e); }); }
    return box;
  }

  function render(own) {
    last = { own };
    const admin = !!own.me.is_admin;
    if (tab === "admin" && !admin) tab = "start";
    if (tab === "trip" && !window.Trip.active(todayBerlin())) tab = "start";
    const d = own;
    const today = new Date(todayBerlin() + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    // Nur der geöffnete Tab wird gebaut (der Statistik-Tab lädt Daten).
    const pages = {
      start: () => [window.Trip.active(todayBerlin()) ? tripBanner(d.me.name) : null, birthdayBanner(d), heroCard(d), window.Quotes.home(d), birthdayCard(d), recapCard(d), chairQueueCard(d), milestoneCard(d), window.Places.wishCard(d), moreCard(d), tilesBlock(d, goTab)],
      trip: () => [window.Trip.page(h, todayBerlin(), () => goTab("start"), d.me.name)],
      satzung: () => [window.Satzung.page(h, "satzung", () => goTab("start"))],
      gebuehren: () => [window.Satzung.page(h, "gebuehren", () => goTab("start"))],
      stat: () => [statsPage(d)],
      abstimmung: () => [window.Motions.render(d.me)],
      konto: () => [accountCard(d), openCard(d), pushCard()],
      chronik: () => [recentCard(d), absencesCard(d), chairsCard(d), locationsCard(d), window.Places.mapCard(d), window.Quotes.book(d)],
      admin: () => [window.AdminView.render(own)],
    };
    const root = h("div", {},
      tab === "start"
        ? [h("p", { class: "hello" }, today), h("h1", {}, `Servus, ${d.me.name}!`)]
        : tab === "trip" || tab === "satzung" || tab === "gebuehren" ? null
        : h("h1", {}, tab === "admin" ? "Admin" : TABS.find(([id]) => id === tab)[1]),
      pages[tab](),
      footer());
    $app.classList.add("tabs");
    $app.replaceChildren(root, tabBar(admin));
    window.Deckel.mount(() => ({ location: d.meeting && d.meeting.date === todayBerlin() && d.meeting.location ? d.meeting.location.name : "", meetingDate: d.meeting && d.meeting.date === todayBerlin() ? d.meeting.date : null, nudge: deckelEvening(d) && !window.Deckel.status() }));
  }

  // Für die Home-Bildschirm-App (iPhone): eigener Speicher, deshalb Link oder Code hier einfügen.
  function tokenForm() {
    const input = h("input", { id: "tok", type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: "Persönlichen Link oder Code einfügen", "aria-label": "Persönlicher Link oder Code" });
    const save = () => { if (window.App.setToken(input.value)) load(); else input.focus(); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
    return h("div", { style: "margin-top:16px;text-align:left" }, input, h("button", { class: "primary full", style: "margin-top:8px", onclick: save }, "Speichern"));
  }

  function showNoToken() {
    $app.classList.remove("tabs");
    window.Deckel.hide();
    $app.replaceChildren(h("div", { class: "card center", style: "margin-top:32px" },
      h("p", { class: "big" }, "🍻 Griassgottbeinand"),
      h("p", {}, "Bitte öffne deinen persönlichen Link. Den bekommst du vom Kassier."),
      h("p", { class: "muted small" }, "Dein Link wird auf diesem Gerät gespeichert. Danach reicht das Icon auf dem Startbildschirm."),
      tokenForm()));
  }

  let loading = false;
  async function load(manual) {
    if (!window.App.hasToken()) return showNoToken();
    if (loading) return;
    loading = true;
    try {
      const [own, overview, ratings, motions, quotes, places] = await Promise.all([rpc("app_dashboard"), rpc("app_overview").catch(() => null), rpc("app_my_ratings").catch(() => []), rpc("app_motion_counts").catch(() => ({ open: 0, mine: 0 })), rpc("app_quotes").catch(() => null), rpc("app_places").catch(() => null)]);
      own.places = places;
      own.quotes = quotes;
      own.overview = overview;
      own.motions = motions;
      own.my_ratings = ratings;
      render(own);
      if (manual) { statsCache = null; toast("Aktualisiert."); }
    } catch (e) {
      if (e.invalid) { window.App.forgetToken(); showNoToken(); }
      else if (!$app.querySelector(".card, .hero, .tile")) { $app.classList.remove("tabs"); $app.replaceChildren(h("div", { class: "card center pad" }, h("p", {}, e.message), h("button", { class: "primary", onclick: () => load() }, "Nochmal versuchen"))); }
      else toast(e.message, true);
    } finally { loading = false; }
  }

  document.addEventListener("deckel-closed", () => { if (tab === "start" && last) render(last.own); });
  hooks.reload = () => load();
  hooks.noToken = showNoToken;

  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && window.App.hasToken()) load(); });
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    // Neue Version holen: sw.js nie aus dem HTTP-Cache, beim Zurückkehren in die App nachsehen, und sobald ein neuer
    // Service Worker übernimmt, die Seite einmal neu laden (nicht beim ersten Installieren, nicht während einer Eingabe).
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloaded) return;
      const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (typing) return;
      reloaded = true; location.reload();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    }).catch(() => {});
  }
  load();
})();
