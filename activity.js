// Quno activity page. Reads the public API and renders with textContent only (no innerHTML).
(function () {
  "use strict";
  var API = "https://quno-production.up.railway.app";
  var REFRESH_MS = 30000;
  var PAGE = 50;
  var $ = function (id) { return document.getElementById(id); };
  var fmtTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", second: "2-digit" });
  var older = [];       // extra pages of calls loaded with the button
  var nextBefore = null;
  var lastOk = null;

  function usd(n) {
    if (typeof n !== "number") return "–";
    var a = Math.abs(n);
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: a >= 1 ? 2 : 3, maximumFractionDigits: a >= 1 ? 2 : 6 });
  }
  function when(iso) {
    if (!iso) return "–";
    var d = new Date(iso);
    return isNaN(d) ? "–" : fmtTime.format(d);
  }
  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  }
  function link(text, href) {
    var a = el("a", text);
    if (/^https:\/\/(sepolia\.)?basescan\.org\//.test(href)) { a.href = href; a.rel = "noopener noreferrer"; }
    return a;
  }
  function fill(tableId, rows, emptyText, cols) {
    var tb = $(tableId).tBodies[0];
    tb.textContent = "";
    if (!rows.length) {
      var tr = el("tr"), td = el("td", emptyText, "empty");
      td.colSpan = cols; tr.appendChild(td); tb.appendChild(tr);
      return;
    }
    rows.forEach(function (cells) {
      var tr = el("tr");
      cells.forEach(function (c) {
        var td = el("td");
        if (c && c.nodeType) td.appendChild(c); else td.textContent = c === null || c === undefined ? "–" : c;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
  }
  function stat(value, label) {
    var d = el("div"); d.appendChild(el("b", value)); d.appendChild(el("span", label)); return d;
  }
  function routeName(r) { return r === "unknown" ? "unknown route" : r; }
  function pill(text, cls) { return el("span", text, "pill " + cls); }

  function getJSON(path) {
    return fetch(API + path, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }

  function renderFeed(f, append) {
    var c = f.calls || {}, o = f.onchain || {};
    var t = c.totals || {};
    var ov = $("overview"); ov.textContent = "";
    ov.appendChild(stat(String(o.count || 0), "USDC payments received on Base (scanned window)"));
    ov.appendChild(stat(usd(o.total_usd || 0), "USDC received on-chain in that window"));
    ov.appendChild(stat(String(t.paid || 0), "paid calls in the current call log"));
    ov.appendChild(stat(String(t.declined || 0), "402 offers served (current log)"));
    ov.appendChild(stat(String(t.events || 0), "calls and offers listed (current log)"));
    var s = o.scanned || {};
    $("overview-note").textContent = "On-chain status: " + (o.status || "?") +
      (s.approx_days ? ", scanned about the last " + s.approx_days + " days" : "") +
      (o.updated_at ? ", updated " + when(o.updated_at) + " ET" : "") +
      (s.history_limited ? " (free public Base nodes only keep about a month of history; older payments are on Basescan)" : "") +
      ". The call log lives on the server and resets whenever Quno redeploys; on-chain payments do not.";

    var rows = (o.transfers || []).map(function (x) {
      return [when(x.time), x.from, usd(x.amount_usd), link(x.tx.slice(0, 10) + "…" + x.tx.slice(-6), x.url)];
    });
    var empty = o.status === "ok" || o.status === "backfilling" ? "No USDC payments to Quno's wallet in the scanned window yet." :
      (o.status === "disabled" ? "On-chain history is switched off." : "Loading on-chain history…");
    fill("onchain-table", rows, empty, 4);
    var note = $("onchain-note"); note.textContent = "";
    note.appendChild(document.createTextNode("USDC Transfer events into Quno's payTo wallet "));
    if (o.address_url) note.appendChild(link("(view on Basescan)", o.address_url));
    note.appendChild(document.createTextNode(". Read from public Base nodes; any USDC sent to the wallet shows here, whether or not it was a purchase."));

    var evs = (c.events || []);
    if (!append) { older = []; }
    var all = evs.concat(older);
    nextBefore = c.next_before || null;
    $("calls-note").textContent = c.enabled === false ? "Call logging is off on this deployment." :
      (c.note || "") + (t.other_requests_not_listed ? " " + t.other_requests_not_listed + " requests to unknown paths (scanners, typos) are counted but not listed." : "");
    fill("calls-table", all.map(function (e) {
      var cls = e.outcome === "paid" ? "ok" : (e.outcome === "failed" || e.outcome === "rejected" ? "bad" : "mute");
      return [when(e.time), e.route, pill(e.outcome, cls), e.price_usd === null ? "–" : usd(e.price_usd), e.payer || "–"];
    }), "No calls recorded since the last deploy.", 5);
    $("more").hidden = !nextBefore;
  }

  function renderBuyers(b) {
    var s = b.summary || {};
    var un = s.unattributed_transfers || {};
    $("buyers-note").textContent = (s.buyers || 0) + " buyer wallet(s), " + (s.purchases || 0) + " purchase(s), " +
      usd(s.spent_usd || 0) + " spent, " + (s.currently_buying || 0) + " buying in the last 24 h. " +
      (s.purchases_with_unknown_route ? s.purchases_with_unknown_route + " purchase(s) matched a Quno price on-chain but their route is unknown (the call log was reset). " : "") +
      (un.count ? un.count + " other transfer(s) totalling " + usd(un.usd) + " match no Quno price and are not counted as purchases." : "");
    fill("buyers-table", (b.buyers || []).map(function (x) {
      var routes = (x.most_bought_routes || []).slice(0, 3).map(function (r) { return routeName(r.route) + " ×" + r.purchases; }).join(", ");
      var hp = x.highest_single_price || {};
      return [x.wallet, usd(x.total_spent_usd), x.purchases, routes,
        usd(hp.price_usd) + " on " + routeName(hp.route),
        when(x.first_seen) + " → " + when(x.last_seen),
        x.currently_buying ? pill("buying now", "ok") : pill("idle", "mute")];
    }), "No buyers yet: no paid call in the log and no USDC payment on-chain in the scanned window.", 7);
    fill("toproutes-table", (b.top_routes || []).map(function (r) {
      return [routeName(r.route), r.purchases, usd(r.spent_usd)];
    }), "No purchases yet.", 3);

    var d = b.demand || {};
    $("demand-note").textContent = d.note || "";
    fill("demand-table", (d.routes || []).map(function (r) {
      return [r.route, usd(r.price_usd), r.offers_402, r.paid, r.failed, r.offers_without_payment_estimate];
    }), "No 402 offers in the current call log.", 6);

    var m = b.market;
    if (m) {
      $("market-scope").textContent = m.scope + " Snapshot from " + (m.collected_at_utc ? m.collected_at_utc.slice(0, 10) : "?") +
        (m.age_days !== null && m.age_days !== undefined ? " (" + m.age_days + " days old" + (m.stale ? ", stale" : "") + ")" : "") + ".";
      fill("market-cat", (m.categories_by_est_volume_30d || []).map(function (c) {
        return [c.category, usd(c.est_volume_30d_usd), (c.calls_30d || 0).toLocaleString("en-US"), usd(c.median_price_usd)];
      }), "No market data.", 4);
      fill("market-hosts", (m.most_called_hosts_30d || []).map(function (h) {
        return [h.host, (h.calls_30d || 0).toLocaleString("en-US"), usd(h.est_volume_30d_usd)];
      }), "No market data.", 3);
      $("market-note").textContent = m.note || "";
    } else {
      $("market-scope").textContent = "Market snapshot unavailable.";
    }
  }

  function refresh() {
    return Promise.all([getJSON("/v1/activity?limit=" + PAGE), getJSON("/v1/activity/buyers")])
      .then(function (res) {
        renderFeed(res[0], false);
        renderBuyers(res[1]);
        lastOk = new Date();
        $("status").textContent = "Updated " + fmtTime.format(lastOk) + " ET. Source: " + API.replace("https://", "") + ".";
      })
      .catch(function (e) {
        $("status").textContent = "Could not reach the Quno API (" + e.message + "). " +
          (lastOk ? "Showing data from " + fmtTime.format(lastOk) + " ET. " : "") + "Retrying…";
      });
  }

  $("more").addEventListener("click", function () {
    if (!nextBefore) return;
    getJSON("/v1/activity?limit=" + PAGE + "&before=" + encodeURIComponent(nextBefore)).then(function (f) {
      older = older.concat(f.calls.events || []);
      var cur = nextBefore;
      nextBefore = f.calls.next_before || null;
      var rows = $("calls-table").tBodies[0];
      (f.calls.events || []).forEach(function (e) {
        var tr = el("tr"), cls = e.outcome === "paid" ? "ok" : (e.outcome === "failed" || e.outcome === "rejected" ? "bad" : "mute");
        [when(e.time), e.route, pill(e.outcome, cls), e.price_usd === null ? "–" : usd(e.price_usd), e.payer || "–"].forEach(function (c) {
          var td = el("td"); if (c && c.nodeType) td.appendChild(c); else td.textContent = c; tr.appendChild(td);
        });
        rows.appendChild(tr);
      });
      $("more").hidden = !nextBefore;
      void cur;
    });
  });

  refresh();
  setInterval(function () { if (!document.hidden) refresh(); }, REFRESH_MS);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && (!lastOk || new Date() - lastOk > REFRESH_MS)) refresh(); });
})();
