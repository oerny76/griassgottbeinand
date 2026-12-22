// Zitatebuch: Sprüche vom Stammtisch mit 😂, Spruch der Woche auf der Startseite, alle Sprüche in der Chronik.
// Alle Regeln (wann eintragen, wer löschen darf, Wochenauswahl) setzt die Datenbank durch (db/quotes.sql).
// Daten kommen als d.quotes (app_quotes). Fehlen sie, zeigt die App nichts davon.
(function (root) {
  "use strict";
  if (!root.App) return;
  const { h, rpc, act, toast, dateShort, hooks } = root.App;

  // Entwurf überlebt das Neuzeichnen (z. B. beim Zurückkehren in die App).
  const st = { open: false, text: "", by: "", guest: "" };
  const GUEST = "__gast";

  const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

  // Spruch des Abends: die meisten 😂 (mindestens eines) je Datum.
  function best(list) {
    const top = new Map();
    for (const q of list) if (q.laughs > 0 && (!top.has(q.date) || q.laughs > top.get(q.date).laughs)) top.set(q.date, q);
    return new Set([...top.values()].map((q) => q.id));
  }

  function item(q, winners) {
    const laugh = h("button", { type: "button", class: "laugh", "aria-pressed": String(q.laughed), "aria-label": `Lachen, bisher ${q.laughs}`,
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await rpc("app_quote_laugh", { p_id: q.id }); await hooks.reload(); } catch (err) { toast(err.message, true); e.target.disabled = false; }
      } }, `😂 ${q.laughs}`);
    const del = q.can_delete ? h("button", { type: "button", class: "link", onclick: (e) => {
      if (root.confirm("Diesen Spruch löschen?")) act(e.currentTarget, () => rpc("app_quote_delete", { p_id: q.id }), "Spruch gelöscht.");
    } }, "Löschen") : null;
    return h("div", { class: "quote" },
      h("p", { class: "quote-text" }, `„${q.text}“`),
      h("p", { class: "muted small" }, `${q.by}${winners && winners.has(q.id) ? " · 🏆 Spruch des Abends" : ""}`),
      h("div", { class: "quote-actions" }, laugh, del));
  }

  function form(d) {
    const names = d.absences_year.list.map((x) => x.name).sort((a, b) => a.localeCompare(b, "de"));
    const text = h("textarea", { rows: "2", maxlength: "200", placeholder: "Der Spruch", "aria-label": "Spruch", oninput: (e) => { st.text = e.target.value; } });
    text.value = st.text;
    const guest = h("input", { type: "text", maxlength: "40", placeholder: "Name des Gasts", "aria-label": "Name des Gasts", hidden: st.by !== GUEST, oninput: (e) => { st.guest = e.target.value; } });
    guest.value = st.guest;
    const who = h("select", { "aria-label": "Von wem ist der Spruch?", onchange: (e) => { st.by = e.target.value; guest.hidden = st.by !== GUEST; } },
      h("option", { value: "" }, "Von wem?"),
      names.map((n) => h("option", { value: n }, n)),
      h("option", { value: GUEST }, "Gast"));
    who.value = st.by;
    const save = h("button", { type: "button", class: "primary full", onclick: (e) => {
      const by = (st.by === GUEST ? st.guest : st.by).trim(), body = st.text.trim();
      if (!body || !by) { toast("Bitte Spruch und Namen angeben.", true); return; }
      act(e.currentTarget, async () => {
        await rpc("app_quote_add", { p_text: body, p_by: by });
        Object.assign(st, { open: false, text: "", by: "", guest: "" });
      }, "Spruch festgehalten.");
    } }, "Eintragen");
    return h("div", { class: "stack quote-form", hidden: !st.open }, text, who, guest, save);
  }

  // Karte unter der Hauptkarte: am Stammtischtag und am Tag danach die Sprüche des Abends, sonst der Spruch der Woche.
  function home(d) {
    const data = d.quotes;
    if (!data) return null;
    if (data.add_date) {
      const list = data.quotes.filter((q) => q.date === data.add_date), winners = best(list);
      const f = form(d);
      return h("section", { class: "card", id: "quotes" },
        h("h2", {}, data.add_date === today() ? "💬 Sprüche von heute" : "💬 Sprüche von gestern"),
        list.map((q) => item(q, winners)),
        h("button", { type: "button", class: "full", style: "margin-top:10px", onclick: () => { st.open = !st.open; f.hidden = !st.open; } }, "Spruch festhalten"),
        f);
    }
    const q = data.quotes.find((x) => x.id === data.week);
    if (!q) return null;
    const old = (Date.parse(today()) - Date.parse(q.date)) / 86400000 > 30;
    return h("section", { class: "card", id: "quotes" },
      h("h2", {}, old ? "💬 Weißt du noch?" : "💬 Spruch der Woche"),
      item(q), h("p", { class: "muted small", style: "margin:6px 0 0" }, `Stammtisch am ${dateShort(q.date)}`));
  }

  // Knopf in der Hauptkarte, nur am Stammtischtag: öffnet das Formular in der Karte darunter.
  function button(d) {
    if (!d.quotes || d.quotes.add_date !== today()) return null;
    return h("div", { class: "locLinks" }, h("button", { type: "button", class: "btn hbtn", onclick: () => {
      const card = document.getElementById("quotes"), f = card && card.querySelector(".quote-form");
      if (!f) return;
      st.open = true; f.hidden = false;
      card.scrollIntoView({ block: "start", behavior: "smooth" });
      f.querySelector("textarea").focus({ preventScroll: true });
    } }, "💬 Spruch festhalten"));
  }

  // Chronik: alle Sprüche, nach Abenden.
  function book(d) {
    const data = d.quotes;
    if (!data) return null;
    const winners = best(data.quotes), dates = [...new Set(data.quotes.map((q) => q.date))];
    return h("section", { class: "card" },
      h("details", {},
        h("summary", {}, `Zitatebuch (${data.quotes.length})`),
        dates.length
          ? dates.flatMap((date) => [h("p", { class: "label", style: "margin:12px 0 0" }, dateShort(date)), ...data.quotes.filter((q) => q.date === date).map((q) => item(q, winners))])
          : h("p", { class: "muted", style: "margin:8px 0 0" }, "Noch keine Sprüche.")));
  }

  root.Quotes = { home, button, book };
})(typeof window !== "undefined" ? window : globalThis);
