// Admin telemetry dashboard (telemetry.html, DESIGN.md 4.18 and 6.3). Desktop only.
import "./telemetry.css";

const TOKEN_KEY = "recipetor_telemetry_token";
const RANGE_KEY = "recipetor_telemetry_range";
const SORT_KEY = "recipetor_telemetry_recipe_sort";
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0);

/* ---------- Formatting: dates in the admin's time zone, "10 Dec 19:26" or "Today 19:26" ---------- */
let timeZone = "America/Chicago";
const partsOf = (date, options) => new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(date);
const dayKey = (date) => partsOf(date, { year: "numeric", month: "2-digit", day: "2-digit" });
const clock = (date, seconds = false) => partsOf(date, { hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hour12: false });
const dayMonth = (date) => partsOf(date, { day: "numeric", month: "short" });
function when(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  return dayKey(date) === dayKey(new Date()) ? `Today ${clock(date)}` : `${dayMonth(date)} ${clock(date)}`;
}
const dateOnly = (iso) => (iso ? dayMonth(new Date(iso)) : "—");
/** "2026-12-09" (a day key from the server) as "Dec 9". */
const dayLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const formatBytes = (bytes) => {
  if (bytes == null) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : value < 10 ? 1 : 0)} ${units[unit]}`;
};
const seconds = (ms) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)}s`);
const formatUptime = (total) => {
  if (total == null) return "—";
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
};
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/* ---------- Icons (lucide paths, 24 grid) ---------- */
const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13H8"/><path d="M16 17H8"/><path d="M16 13h-2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  externalLink: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  linkOff: '<path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><path d="M8 12h4"/><path d="m2 2 20 20"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
};
const icon = (name, className = "tl-ic") => `<svg class="${className}" aria-hidden="true" viewBox="0 0 24 24">${ICONS[name]}</svg>`;

const pill = (kind, text, iconName) => `<span class="tl-pill is-${kind}">${iconName ? icon(iconName) : ""}${escapeHtml(text)}</span>`;
const cardHead = (title, subtitle = "", right = "") =>
  `<div class="tl-card-head"><div><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}</div>${right}</div>`;
const legend = (color, label) => `<span class="tl-legend"><span class="tl-sw" style="background:${color}"></span>${escapeHtml(label)}</span>`;
const empty = (text) => `<p class="tl-empty">${escapeHtml(text)}</p>`;
const shortUrl = (url) => String(url || "").replace(/^https?:\/\/(www\.|m\.)?/, "").replace(/\/$/, "");
const isTestText = (text) => /@example\.com$|\.test$/i.test(String(text || ""));

/* ---------- Charts: inline SVG, one hue unless two things must be told apart ---------- */
function niceStep(max, lines = 5) {
  const raw = Math.max(max, 1) / lines;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((step) => step >= raw) ?? 10 * power;
}

/** Column chart. bars: [{ value, label, title, color?, mark? }]. Labels on every `labelEvery`th bar. */
function columnChart({ bars, height, unit = "", ariaLabel, labelEvery = 1, highlightTop = 0, average = null, averageLabel = "" }) {
  const width = 840;
  const left = 40;
  const right = 832;
  const top = 20;
  const bottom = height - 28;
  const max = Math.max(...bars.map((bar) => bar.value), average ?? 0, 1);
  const step = niceStep(max);
  const ceiling = Math.ceil(max / step) * step;
  const y = (value) => bottom - (value / ceiling) * (bottom - top);
  let svg = "";
  for (let value = 0; value <= ceiling + 1e-9; value += step) {
    svg += `<line x1="${left}" x2="${right}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}" stroke="var(--separator)" stroke-width="${value === 0 ? 1 : 0.5}"/>`;
    svg += `<text x="${left - 8}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--label-2)">${Number(value.toFixed(1))}${unit}</text>`;
  }
  const slot = (right - left) / Math.max(bars.length, 1);
  const barWidth = Math.min(slot * 0.62, 48);
  const topValues = [...bars].map((bar) => bar.value).sort((a, b) => b - a).slice(0, highlightTop).filter((value) => value > 0);
  bars.forEach((bar, index) => {
    const x = left + slot * index + (slot - barWidth) / 2;
    const center = x + barWidth / 2;
    const yTop = y(bar.value);
    const radius = Math.min(4, (bottom - yTop) / 2, barWidth / 2);
    const color = bar.color || "var(--tint)";
    if (bar.value > 0) {
      svg += `<path d="M${x.toFixed(1)} ${bottom} V${(yTop + radius).toFixed(1)} Q${x.toFixed(1)} ${yTop.toFixed(1)} ${(x + radius).toFixed(1)} ${yTop.toFixed(1)} H${(x + barWidth - radius).toFixed(1)} Q${(x + barWidth).toFixed(1)} ${yTop.toFixed(1)} ${(x + barWidth).toFixed(1)} ${(yTop + radius).toFixed(1)} V${bottom} Z" fill="${color}"><title>${escapeHtml(bar.title)}</title></path>`;
    } else {
      svg += `<rect x="${x.toFixed(1)}" y="${bottom - 8}" width="${barWidth.toFixed(1)}" height="8" fill="transparent"><title>${escapeHtml(bar.title)}</title></rect>`;
    }
    if (index % labelEvery === 0 || index === bars.length - 1) {
      svg += `<text x="${center.toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="11" fill="var(--label-2)">${escapeHtml(bar.label)}</text>`;
    }
    if (bar.mark) {
      svg += `<text x="${center.toFixed(1)}" y="${(yTop - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${color}">${escapeHtml(bar.mark)}</text>`;
    } else if (topValues.includes(bar.value)) {
      topValues.splice(topValues.indexOf(bar.value), 1);
      svg += `<text x="${center.toFixed(1)}" y="${(yTop - 6).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--label)">${bar.value}</text>`;
    }
  });
  if (average != null && average > 0) {
    svg += `<line x1="${left}" x2="${right}" y1="${y(average).toFixed(1)}" y2="${y(average).toFixed(1)}" stroke="var(--label-2)" stroke-width="1" stroke-dasharray="4 4"/>`;
    if (averageLabel) svg += `<text x="${right}" y="${(y(average) - 6).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--label-2)">${escapeHtml(averageLabel)}</text>`;
  }
  return `<svg class="tl-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">${svg}</svg>`;
}

function sparkline(values) {
  if (values.length < 2) return "";
  const max = Math.max(...values, 1);
  const points = values
    .map((value, index) => `${((index / (values.length - 1)) * 160).toFixed(1)},${(26 - (value / max) * 24).toFixed(1)}`)
    .join(" ");
  return `<svg class="tl-spark" viewBox="0 0 160 28" aria-hidden="true"><polyline points="${points}" fill="none" stroke="var(--tint)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function split(parts, ariaLabel) {
  const total = parts.reduce((value, part) => value + part.value, 0);
  if (!total) return empty("No loads recorded yet.");
  const shown = parts.filter((part) => part.value > 0);
  return `<div class="tl-split" role="img" aria-label="${escapeHtml(ariaLabel)}">${shown
    .map((part, index) => `<span title="${escapeHtml(part.label)}: ${part.value}" style="${index === shown.length - 1 && shown.length > 1 ? "" : `width:${((part.value / total) * 100).toFixed(1)}%;`}background:${part.color}"></span>`)
    .join("")}</div>`;
}

function hbars(items, emptyText) {
  if (!items.length) return empty(emptyText);
  const max = Math.max(...items.map((item) => item.count), 1);
  return `<div class="tl-hbars">${items
    .map(
      (item) => `<div class="tl-hbar"><span class="tl-sh">${escapeHtml(item.label || "Other")}</span><span class="tl-hbar-fill" title="${escapeHtml(item.label || "Other")}: ${item.count}" style="width:${((item.count / max) * 100).toFixed(1)}%"></span><span class="tl-sh tl-num">${item.count}</span></div>`,
    )
    .join("")}</div>`;
}

const table = (head, rows) => `<div class="tl-scroll"><table class="tl-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;

/* ---------- Alert (DESIGN.md 3.10) ---------- */
let alertResolve = null;
function showAlert(title, message, actions) {
  $("alert-title").textContent = title;
  $("alert-message").textContent = message;
  const box = $("alert-actions");
  box.className = `ui-alert-actions${actions.length === 2 ? " is-pair" : ""}`;
  box.innerHTML = actions
    .map((action, index) => `<button type="button" class="ui-btn ${action.kind || "gray"} is-block ui-press" data-index="${index}">${escapeHtml(action.label)}</button>`)
    .join("");
  $("alert").hidden = false;
  box.querySelector("button:last-child")?.focus();
  return new Promise((resolve) => {
    alertResolve = (index) => {
      $("alert").hidden = true;
      alertResolve = null;
      resolve(actions[index]?.value);
    };
  });
}
$("alert-actions").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-index]");
  if (button && alertResolve) alertResolve(Number(button.dataset.index));
});
const notify = (title, message) => showAlert(title, message, [{ label: "OK", kind: "filled" }]);

/* ---------- Sign in ---------- */
function setStrip(html) {
  $("status-strip").innerHTML = html;
}
function showLogin(message = "") {
  $("login").hidden = false;
  $("dashboard").hidden = true;
  $("tools").hidden = true;
  setStrip('<span class="tl-status">Admin only · not part of the main app</span>');
  const footer = $("login-footer");
  footer.textContent = message || "Use the Recipetor admin account to view usage and app status.";
  footer.classList.toggle("is-error", Boolean(message));
}

/* ---------- Dashboard ---------- */
let data = null;
let range = [7, 14, 30].includes(Number(localStorage.getItem(RANGE_KEY))) ? Number(localStorage.getItem(RANGE_KEY)) : 7;
let latestExpanded = false;
let activityExpanded = false;

function render() {
  if (!data) return;
  timeZone = data.timeZone || timeZone;
  const { traffic, users, recipes, extraction, queue, access } = data;
  const status = data.status;

  setStrip(
    [
      `<span class="tl-status"><span class="tl-dot"></span>App online</span>`,
      `<span class="tl-status"><span class="tl-dot${status.extractorAvailable ? "" : " is-off"}"></span>Extractor ${status.extractorAvailable ? "ready" : "offline"}</span>`,
      `<span class="tl-status">Up ${escapeHtml(formatUptime(status.uptimeSeconds))}</span>`,
      `<span class="tl-status">DB ${escapeHtml(formatBytes(data.dbSizeBytes))} · ${data.eventRetentionDays}-day retention</span>`,
      `<span class="tl-status">Updated ${escapeHtml(clock(new Date(data.now), true))}</span>`,
      statusNote ? `<span class="tl-status">${escapeHtml(statusNote)}</span>` : "",
    ].join(""),
  );
  for (const button of $("range").querySelectorAll("button")) button.setAttribute("aria-pressed", String(Number(button.dataset.range) === range));

  // KPI row
  const days = traffic.byDay.slice(-range);
  const loads = sum(days, "count");
  const anonymous = sum(days, "anonymous");
  const anonymousShare = loads ? Math.round((anonymous / loads) * 100) : null;
  const activeUsers = range === 7 ? users.activeLast7Days : range === 14 ? users.activeLast14Days : users.activeLast30Days;
  const lastTen = extraction.recent;
  const failedOfTen = lastTen.filter((job) => job.status === "failed").length;
  const kpi = (title, value, context, extra = "", after = "") =>
    `<section class="tl-card tl-kpi" aria-label="${escapeHtml(title)}"><h2>${escapeHtml(title)}</h2><span class="tl-kpi-value"><span class="tl-kv tl-num">${escapeHtml(value)}</span>${extra}</span><span class="tl-fn">${escapeHtml(context)}</span>${after}</section>`;
  $("kpis").innerHTML = [
    kpi(
      `App loads · ${range} days`,
      loads,
      [`${sum(traffic.byDay, "count")} in 30 days`, anonymousShare != null ? `${anonymousShare}% anonymous` : ""].filter(Boolean).join(" · "),
      "",
      sparkline(traffic.byDay.slice(-14).map((day) => day.count)),
    ),
    kpi("Users", users.total, [`${activeUsers} active in ${range} days`, users.notVerified ? `${users.notVerified} not verified` : ""].filter(Boolean).join(" · ")),
    kpi(
      "Recipes",
      recipes.total,
      [plural(data.favorites.total, "favorite"), `${plural(data.ratings.total, "rating")}${data.ratings.average != null ? `, avg ${data.ratings.average.toFixed(1)}` : ""}`].join(" · "),
    ),
    kpi("Avg extraction", seconds(extraction.averageMs), `${extraction.completed} completed all time`),
    kpi("Queue", queue.active, "active jobs"),
    kpi(
      "Failures · 24 h",
      queue.waiting24h,
      `${extraction.failed} all time · ${failedOfTen} of the last ${lastTen.length} jobs`,
      queue.waiting24h > 0 ? pill("alert", "Needs a look", "alert") : "",
    ),
  ].join("");

  // App loads per day
  const average = days.length ? loads / days.length : 0;
  const peak = days.reduce((best, day) => (day.count > (best?.count ?? -1) ? day : best), null);
  const low = days.reduce((best, day) => (day.count < (best?.count ?? Infinity) ? day : best), null);
  $("loads-card").innerHTML =
    cardHead("App loads per day", `Last ${range} days · ${plural(loads, "load")}`, legend("var(--tint)", "Loads")) +
    columnChart({
      bars: days.map((day) => ({ value: day.count, label: dayLabel(day.day), title: `${dayLabel(day.day)}: ${plural(day.count, "load")}` })),
      height: 240,
      labelEvery: range === 7 ? 1 : range === 14 ? 2 : 5,
      highlightTop: 2,
      average,
      averageLabel: `avg ${Number(average.toFixed(1))}/day`,
      ariaLabel: days.length
        ? `App loads per day, ${dayLabel(days[0].day)} to ${dayLabel(days.at(-1).day)}: peak ${peak.count} on ${dayLabel(peak.day)}, low ${low.count} on ${dayLabel(low.day)}`
        : "No loads",
    });

  // Devices and signed in
  const devices = Object.fromEntries(traffic.byDevice.map((row) => [row.label, row.count]));
  const mobile = devices.mobile ?? 0;
  const desktop = (devices.desktop ?? 0) + (devices.tablet ?? 0) + (devices.unknown ?? 0);
  const deviceTotal = mobile + desktop;
  const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);
  const signedIn = loads - anonymous;
  $("share-card").innerHTML = `
    <div>${cardHead("Devices", `All loads · ${deviceTotal}`)}
      ${split([{ label: "Mobile", value: mobile, color: "var(--tint)" }, { label: "Desktop", value: desktop, color: "var(--indigo)" }], `Mobile ${mobile} loads, ${pct(mobile, deviceTotal)} percent; desktop ${desktop} loads, ${pct(desktop, deviceTotal)} percent`)}
      <div class="tl-split-foot">
        <span>${legend("var(--tint)", "Mobile")}<span class="tl-sh tl-num"><b>${mobile} · ${pct(mobile, deviceTotal)}%</b></span></span>
        <span>${legend("var(--indigo)", "Desktop")}<span class="tl-sh tl-num"><b>${desktop} · ${pct(desktop, deviceTotal)}%</b></span></span>
      </div>
    </div>
    <div>${cardHead("Signed in vs anonymous", `Loads in the last ${range} days · ${loads}`)}
      ${split([{ label: "Signed in", value: signedIn, color: "var(--tint)" }, { label: "Anonymous", value: anonymous, color: "var(--fill)" }], `Signed in ${pct(signedIn, loads)} percent, anonymous ${pct(anonymous, loads)} percent`)}
      <div class="tl-split-foot">
        <span class="tl-sh tl-num"><b>${pct(signedIn, loads)}%</b> <span class="tl-l2">signed in</span></span>
        <span class="tl-sh tl-num"><b>${pct(anonymous, loads)}%</b> <span class="tl-l2">anonymous</span></span>
      </div>
    </div>`;

  // Recent extractions: chart oldest left, then the table newest first
  const chronological = [...lastTen].reverse();
  const legends = `<span class="tl-legends">${legend("var(--tint)", "Done")}${legend("var(--red)", "Failed")}<span class="tl-legend"><span class="tl-avg-sw"></span>Avg ${escapeHtml(seconds(extraction.averageMs))}</span></span>`;
  $("extractions-card").innerHTML = lastTen.length
    ? cardHead("Recent extractions", `Last ${plural(lastTen.length, "job")} · bar height is time taken`, legends) +
      columnChart({
        bars: chronological.map((job) => {
          const secs = (job.durationMs ?? 0) / 1000;
          const at = clock(new Date(job.updatedAt));
          return {
            value: Number(secs.toFixed(1)),
            label: at,
            title: `${at} · ${job.status} · ${secs.toFixed(1)}s`,
            color: job.status === "failed" ? "var(--red)" : "var(--tint)",
            mark: job.status === "failed" ? `✕ ${Math.round(secs)}s` : "",
          };
        }),
        height: 220,
        unit: "s",
        average: extraction.averageMs != null ? extraction.averageMs / 1000 : null,
        ariaLabel: `Duration of the last ${lastTen.length} extractions, ${failedOfTen} failed`,
      }) +
      `<div style="margin-top:20px">${table(
        '<th scope="col" style="width:38%">Post</th><th scope="col" style="width:14%">Status</th><th scope="col" class="is-right" style="width:11%">Duration</th><th scope="col" class="is-right" style="width:9%">Time</th><th scope="col" class="is-right" style="width:11%">Logs</th><th scope="col" class="is-right" style="width:17%"><span class="tl-sr">Action</span></th>',
        lastTen
          .map(
            (job) => `<tr>
              <th scope="row"><a class="tl-mono tl-clamp" href="${escapeHtml(job.url.startsWith("http") ? job.url : "#")}" target="_blank" rel="noopener">${escapeHtml(job.url.startsWith("text:") ? "Typed recipe" : shortUrl(job.url))}</a></th>
              <td>${job.status === "failed" ? pill("failed", "Failed", "x") : pill("done", "Done", "check")}</td>
              <td class="tl-num is-right">${escapeHtml(seconds(job.durationMs))}</td>
              <td class="tl-num tl-l2 is-right">${escapeHtml(clock(new Date(job.updatedAt)))}</td>
              <td class="is-right">${job.hasLogs || job.errorMessage ? `<button type="button" class="tl-link" data-job="${escapeHtml(job.id)}" data-error="${escapeHtml(job.errorMessage || "")}">${icon("file")}Logs</button>` : ""}</td>
              <td class="is-right is-nowrap">${failedJobAction(job)}</td>
            </tr>`,
          )
          .join(""),
      )}</div>`
    : cardHead("Recent extractions") + empty("No extraction jobs yet.");

  // Queue
  const clearsIn = extraction.averageMs && queue.active ? Math.max(1, Math.round((queue.active * extraction.averageMs) / 60000)) : null;
  $("queue-card").innerHTML = `
    ${cardHead("Queue")}
    <div style="display:flex;align-items:baseline;gap:8px;margin-top:-16px"><span class="tl-kv tl-num">${queue.active}</span><span class="tl-sh tl-l2">jobs waiting or running</span></div>
    <div class="tl-tiles">
      <div class="tl-tile"><span class="tl-fn">Done all time</span><span class="tl-t3 tl-num">${extraction.completed}</span></div>
      <div class="tl-tile"><span class="tl-fn">Failed all time</span><span class="tl-t3 tl-num" style="color:var(--red)">${extraction.failed}</span></div>
    </div>
    <p class="tl-fn">${clearsIn ? `At the current average of ${escapeHtml(seconds(extraction.averageMs))} a job, the queue clears in about ${plural(clearsIn, "minute")}.` : "Nothing is waiting."}</p>
    <div class="tl-divided">
      <button type="button" id="clear-queue" class="tl-btn is-destructive">${icon("trash")}Clear queue history</button>
      <span class="tl-fn">Deletes completed and failed jobs. Imported recipes are kept.</span>
    </div>`;

  // Recipes by meal and cuisine
  $("meal-card").innerHTML = cardHead("Recipes by meal", plural(recipes.total, "recipe")) + hbars(recipes.byCategory, "No recipes yet.");
  $("cuisine-card").innerHTML = cardHead("Recipes by cuisine", "Top 6") + hbars(recipes.byCuisine.slice(0, 6), "No cuisine data yet.");

  // Searches and a favorites summary
  const searches = access.topSearches;
  const favorites = access.topFavorited;
  const favoriteNote = !favorites.length
    ? "No favorites yet."
    : favorites.every((item) => item.saves === 1)
      ? `Favorites: ${plural(favorites.length, "recipe")} saved once each, so no favorite stands out yet. Hearts in the table below mark them.`
      : `Most favorited: ${favorites[0].title} (${plural(favorites[0].saves, "save")}). Hearts in the table below mark favorited recipes.`;
  $("search-card").innerHTML =
    cardHead("Searches", `Last 30 days · ${plural(sum(searches, "count"), "search", "searches")}`) +
    (searches.length
      ? `<ul class="tl-list">${searches
          .map(
            (item) => `<li class="tl-li"><span class="tl-sh" style="display:flex;align-items:center;gap:8px;min-width:0">${icon("search")}<span class="tl-clamp">${escapeHtml(item.term)}</span>${item.isTest ? '<span class="tl-tag">test</span>' : ""}</span><span class="tl-sh tl-num tl-l2">${item.count}</span></li>`,
          )
          .join("")}</ul>`
      : empty("No searches recorded yet.")) +
    `<p class="tl-fn" style="margin-top:16px">${escapeHtml(favoriteNote)}</p>`;

  // Most viewed
  const maxViews = Math.max(...access.topViewed.map((item) => item.views), 1);
  $("viewed-card").innerHTML =
    cardHead("Most viewed recipes", "Top 10 by all-time views, with the last 7 days beside them") +
    (access.topViewed.length
      ? table(
          `<th scope="col" style="width:52%">Recipe</th><th scope="col" style="width:30%">All-time views</th><th scope="col" class="is-right" style="width:10%">7 days</th><th scope="col" class="is-center" style="width:8%"><span class="tl-sr">Favorited</span>${icon("heart")}</th>`,
          access.topViewed
            .map(
              (item) => `<tr>
                <th scope="row"><span class="tl-clamp">${escapeHtml(item.title)}</span></th>
                <td><span class="tl-inline-bar"><span style="width:${Math.max(4, Math.round((item.views / maxViews) * 80))}%"></span><span class="tl-num">${item.views}</span></span></td>
                <td class="tl-num is-right">${item.views7d ?? 0}</td>
                <td class="is-center">${item.favorited ? `${icon("heart", "tl-ic tl-heart")}<span class="tl-sr">Favorited</span>` : ""}</td>
              </tr>`,
            )
            .join(""),
        )
      : empty("No recipe views yet."));

  // Latest recipes added
  const adders = [...new Set(recipes.latest.map((item) => item.addedBy || "anonymous"))];
  const latest = latestExpanded ? recipes.latest : recipes.latest.slice(0, 6);
  $("latest-card").innerHTML =
    cardHead(
      "Latest recipes added",
      adders.length === 1 ? `All by ${adders[0]}` : `By ${plural(adders.length, "person", "people")}`,
      recipes.latest.length > 6 ? `<button type="button" class="tl-link" data-toggle="latest">${latestExpanded ? "Show fewer" : `Show all ${recipes.latest.length}`}</button>` : "",
    ) +
    (latest.length
      ? `<ul class="tl-list">${latest
          .map(
            (item) => `<li class="tl-li"><span class="tl-li-text"><span class="tl-sh tl-clamp" style="font-weight:600">${escapeHtml(item.title)}</span><span class="tl-fn">${escapeHtml([item.category, when(item.createdAt)].filter(Boolean).join(" · "))}${adders.length > 1 ? ` · ${escapeHtml(item.addedBy || "anonymous")}` : ""}</span></span></li>`,
          )
          .join("")}</ul>`
      : empty("No recipes yet."));

  // Registered users
  $("users-card").innerHTML =
    cardHead("Registered users", [plural(users.registered.length, "account"), users.testAccounts ? plural(users.testAccounts, "test account") : ""].filter(Boolean).join(" · ")) +
    table(
      '<th scope="col" style="width:42%">Account</th><th scope="col" style="width:22%">Status</th><th scope="col" style="width:14%">Joined</th><th scope="col" class="is-right" style="width:22%">Last seen</th>',
      users.registered
        .map(
          (item) => `<tr>
            <th scope="row"><span class="tl-li-text"><span class="tl-clamp">${escapeHtml(item.email)}${item.isTest ? '<span class="tl-tag">test</span>' : ""}</span>${item.events ? `<span class="tl-fn">${plural(item.events, "event")}</span>` : ""}</span></th>
            <td>${item.verified ? pill("done", "Verified", "check") : pill("open", "Not verified")}</td>
            <td class="tl-num tl-l2">${escapeHtml(dateOnly(item.createdAt))}</td>
            <td class="tl-num is-right is-nowrap">${item.lastSeen ? escapeHtml(when(item.lastSeen)) : '<span class="tl-l2">Never</span>'}</td>
          </tr>`,
        )
        .join(""),
    );

  // Latest activity: identical events in a row are grouped ("View ×4")
  const groups = [];
  for (const item of access.latest) {
    let device = "";
    try {
      device = item.meta ? JSON.parse(item.meta).device ?? "" : "";
    } catch {
      device = "";
    }
    const previous = groups.at(-1);
    if (previous && previous.event === item.event && previous.recipe === item.recipe && previous.device === device && previous.user === item.user) {
      previous.count += 1;
    } else {
      groups.push({ event: item.event, recipe: item.recipe, device, user: item.user, at: item.at, count: 1 });
    }
  }
  const people = [...new Set(groups.map((group) => group.user || "anonymous"))];
  const oneUser = people.length === 1 ? people[0] : null;
  const shownGroups = activityExpanded ? groups : groups.slice(0, 10);
  const eventPill = (group) => {
    const names = { recipe_view: "View", app_open: "App open", search: "Search", share: "Share", import: "Import", rating: "Rating", text_entry: "Typed recipe" };
    const name = names[group.event] || group.event;
    return pill(group.event === "recipe_view" ? "view" : "open", group.count > 1 ? `${name} ×${group.count}` : name);
  };
  $("activity-card").innerHTML =
    cardHead(
      "Latest activity",
      "Newest first · repeats in a row are grouped",
      access.latest.length > 10 ? `<button type="button" class="tl-link" data-toggle="activity">${activityExpanded ? "Show fewer" : `Show all ${access.latest.length}`}</button>` : "",
    ) +
    (groups.length
      ? table(
          `<th scope="col" style="width:16%">Event</th><th scope="col" style="width:${oneUser ? 46 : 32}%">Recipe</th>${oneUser ? "" : '<th scope="col" style="width:22%">Who</th>'}<th scope="col" style="width:14%">Device</th><th scope="col" class="is-right" style="width:${oneUser ? 24 : 16}%">Time${oneUser ? ` · ${escapeHtml(oneUser.split("@")[0])}` : ""}</th>`,
          shownGroups
            .map(
              (group) => `<tr>
                <th scope="row">${eventPill(group)}</th>
                <td><span class="tl-clamp">${group.recipe ? escapeHtml(group.recipe) : '<span class="tl-l2">—</span>'}</span></td>
                ${oneUser ? "" : `<td><span class="tl-clamp tl-l2">${escapeHtml(group.user || "anonymous")}${isTestText(group.user) ? '<span class="tl-tag">test</span>' : ""}</span></td>`}
                <td class="tl-l2">${escapeHtml(group.device ? group.device[0].toUpperCase() + group.device.slice(1) : "—")}</td>
                <td class="tl-num is-right is-nowrap">${escapeHtml(dayKey(new Date(group.at)) === dayKey(new Date()) ? clock(new Date(group.at), true) : when(group.at))}</td>
              </tr>`,
            )
            .join(""),
        )
      : empty("No activity recorded yet."));
}

/* ---------- Recent extractions: what can be done about a failed job ---------- */
function failedJobAction(job) {
  if (job.status !== "failed") return "";
  if (job.retryState === "pending") return pill("open", "Waiting");
  if (job.retryState === "processing") return pill("running", "Running");
  if (job.retryState === "done") return '<span class="tl-fn">Done since</span>';
  return `<button type="button" class="tl-btn small tinted" data-retry="${escapeHtml(job.id)}">Reprocess</button>`;
}

/* ---------- All recipes: sort, status and a Reprocess button on each ---------- */
const SORTS = ["added", "processed", "title"];
let recipeSort = SORTS.includes(localStorage.getItem(SORT_KEY)) ? localStorage.getItem(SORT_KEY) : "added";
let allRecipes = [];

function sortedRecipes() {
  const list = [...allRecipes];
  if (recipeSort === "title") return list.sort((a, b) => a.title.localeCompare(b.title));
  // Oldest first: the recipes read longest ago are the ones to reprocess. Never processed go first.
  if (recipeSort === "processed") return list.sort((a, b) => String(a.processedAt ?? "").localeCompare(String(b.processedAt ?? "")));
  return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function recipeStatus(recipe) {
  const job = recipe.reprocess;
  if (job?.status === "pending") return pill("open", "Waiting");
  if (job?.status === "processing") return pill("running", "Running");
  if (job?.status === "failed") {
    return `${pill("failed", "Failed", "x")}<span class="tl-error">${escapeHtml((job.error || "").replace(/^Extraction failed: /, ""))}</span>`;
  }
  if (!recipe.hasSource) return '<span class="tl-l2">No link</span>';
  if (job?.status === "completed") return pill("done", "Reprocessed", "check");
  return "";
}

// Under the title: the post it was read from, opening in a new tab, so it can be checked before
// reprocessing; "+N more" opens the Original videos sheet; typed-in recipes say they have no link.
const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : "#");
// "instagram.com/reel/DgVjbvspOj4": host and path, without the query string.
function postLabel(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^(www|m)\./, "")}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return shortUrl(url);
  }
}
const postLink = (url) =>
  `<a class="tl-post" href="${escapeHtml(safeUrl(url))}" target="_blank" rel="noopener"><span class="tl-clamp">${escapeHtml(postLabel(url))}</span>${icon("externalLink")}</a>`;
function recipeSourceLine(recipe) {
  const urls = recipe.sourceUrls ?? [];
  if (urls.length === 0) return `<span class="tl-fn tl-no-source">${icon("linkOff")}No source link</span>`;
  const more = urls.length > 1
    ? `<button type="button" class="tl-link tl-more" data-videos="${escapeHtml(recipe.id)}">+${urls.length - 1} more</button>`
    : "";
  return `<span class="tl-post-line">${postLink(urls[0])}${more}</span>`;
}

function renderRecipes() {
  for (const button of $("recipe-sort").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.sort === recipeSort));
  const waiting = allRecipes.filter((recipe) => ["pending", "processing"].includes(recipe.reprocess?.status)).length;
  $("recipes-sub").textContent = [
    plural(allRecipes.length, "recipe"),
    waiting ? `${waiting} reprocessing` : "",
    recipeSort === "processed" ? "processed longest ago first" : recipeSort === "added" ? "newest first" : "A to Z",
  ]
    .filter(Boolean)
    .join(" · ");
  $("all-recipes").innerHTML = allRecipes.length
    ? table(
        '<th scope="col" style="width:38%">Recipe</th><th scope="col" style="width:14%">Added</th><th scope="col" style="width:14%">Processed</th><th scope="col" style="width:22%">Status</th><th scope="col" class="is-right" style="width:12%"><span class="tl-sr">Action</span></th>',
        sortedRecipes()
          .map((recipe) => {
            const busy = ["pending", "processing"].includes(recipe.reprocess?.status);
            return `<tr>
              <th scope="row"><span class="tl-li-text"><span class="tl-clamp">${escapeHtml(recipe.title)}</span>${recipeSourceLine(recipe)}</span></th>
              <td class="tl-num is-nowrap"><span class="tl-li-text"><span class="tl-l2">${escapeHtml(when(recipe.createdAt))}</span>${recipe.addedBy ? `<span class="tl-fn tl-clamp">${escapeHtml(recipe.addedBy)}</span>` : ""}</span></td>
              <td class="tl-num is-nowrap">${escapeHtml(when(recipe.processedAt))}</td>
              <td>${recipeStatus(recipe)}</td>
              <td class="is-right">${recipe.hasSource ? `<button type="button" class="tl-btn small tinted" data-reprocess="${escapeHtml(recipe.id)}"${busy ? " disabled" : ""}>Reprocess</button>` : ""}</td>
            </tr>`;
          })
          .join(""),
      )
    : empty("No recipes yet.");
}

/* ---------- Logs sheet (DESIGN.md 3.8) ---------- */
let lastFocus = null;
async function openLogs(jobId, errorMessage) {
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    const response = await fetch(`/api/telemetry/extraction/${encodeURIComponent(jobId)}/logs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return void notify("Couldn’t load the logs", "The server didn’t return logs for this job.");
    const body = await response.json();
    $("log-error").textContent = errorMessage || "";
    $("log-error").hidden = !errorMessage;
    // What was entered: the post's link, or the whole typed recipe.
    const isLink = /^https?:/.test(body.url || "");
    $("log-link").hidden = !isLink;
    if (isLink) {
      $("log-link").firstElementChild.href = body.url;
      $("log-link").firstElementChild.textContent = shortUrl(body.url);
    }
    $("log-source").hidden = !body.sourceText;
    $("log-text").textContent = body.sourceText || "";
    $("log-content").textContent = body.logs || "No log lines were recorded.";
    lastFocus = document.activeElement;
    $("log-sheet").hidden = false;
    $("log-sheet").querySelector("[data-close].ui-toolbar-btn")?.focus();
  } catch {
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
}
function closeSheet(id) {
  $(id).hidden = true;
  lastFocus?.focus?.();
}
const SHEETS = ["log-sheet", "videos-sheet"];
for (const id of SHEETS) {
  $(id).addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) closeSheet(id);
  });
}
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (alertResolve) return alertResolve(0);
  const open = SHEETS.find((id) => !$(id).hidden);
  if (open) closeSheet(open);
});

/* ---------- Original videos sheet: every post a recipe was read from ---------- */
function openVideos(recipeId) {
  const recipe = allRecipes.find((item) => item.id === recipeId);
  if (!recipe) return;
  const urls = recipe.sourceUrls ?? [];
  $("videos-recipe").textContent = `${recipe.title} · ${plural(urls.length, "post")}`;
  $("videos-list").innerHTML = urls
    .map(
      (url, index) => `<li class="ui-row-item"><a class="ui-row" href="${escapeHtml(safeUrl(url))}" target="_blank" rel="noopener">
        <span class="ui-row-text"><span class="ui-row-title tl-mono">${escapeHtml(postLabel(url))}</span>${index === 0 ? '<span class="ui-row-subtitle">First found</span>' : ""}</span>
        <span class="ui-row-external">${icon("externalLink")}</span>
      </a></li>`,
    )
    .join("");
  lastFocus = document.activeElement;
  $("videos-sheet").hidden = false;
  $("videos-sheet").querySelector("[data-close].ui-toolbar-btn")?.focus();
}

/* ---------- Data ---------- */
let statusNote = "";
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` });

async function loadRecipes() {
  try {
    const response = await fetch("/api/telemetry/recipes", { headers: authHeaders() });
    if (!response.ok) return;
    allRecipes = (await response.json()).recipes;
    renderRecipes();
  } catch {
    // The status strip already shows when the server can't be reached.
  }
}

async function load() {
  if (!localStorage.getItem(TOKEN_KEY)) return showLogin();
  try {
    const response = await fetch("/api/telemetry", { headers: authHeaders() });
    if (!response.ok) {
      localStorage.removeItem(TOKEN_KEY);
      if (response.status === 401) return showLogin("Session expired. Sign in again.");
      if (response.status === 403) {
        const body = await response.json().catch(() => ({}));
        return showLogin(body.error || "This account isn’t the site admin.");
      }
      return showLogin("Couldn’t load telemetry.");
    }
    data = await response.json();
    $("login").hidden = true;
    $("dashboard").hidden = false;
    $("tools").hidden = false;
    render();
    void loadRecipes();
  } catch {
    showLogin("Couldn’t reach the server.");
  }
}

$("login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  if (!email || !password) return showLogin("Enter your email and password.");
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.token) return showLogin(body.error || "Sign in failed.");
    localStorage.setItem(TOKEN_KEY, body.token);
    $("password").value = "";
    await load();
  } catch {
    showLogin("Couldn’t reach the server.");
  }
});

/* ---------- Controls ---------- */
$("range").addEventListener("click", (event) => {
  const button = event.target.closest("[data-range]");
  if (!button) return;
  range = Number(button.dataset.range);
  localStorage.setItem(RANGE_KEY, String(range));
  render();
});
$("refresh").addEventListener("click", () => void load());
$("logout").addEventListener("click", () => {
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
});

$("recipe-sort").addEventListener("click", (event) => {
  const button = event.target.closest("[data-sort]");
  if (!button) return;
  recipeSort = button.dataset.sort;
  localStorage.setItem(SORT_KEY, recipeSort);
  renderRecipes();
});

// Cards are redrawn on every refresh, so their buttons are handled here.
$("dashboard").addEventListener("click", async (event) => {
  const logs = event.target.closest("[data-job]");
  if (logs) return void openLogs(logs.dataset.job, logs.dataset.error);
  const videos = event.target.closest("[data-videos]");
  if (videos) return void openVideos(videos.dataset.videos);
  const toggle = event.target.closest("[data-toggle]");
  if (toggle) {
    if (toggle.dataset.toggle === "latest") latestExpanded = !latestExpanded;
    else activityExpanded = !activityExpanded;
    return render();
  }
  if (event.target.closest("#clear-queue")) return void clearQueue();
  const retryButton = event.target.closest("[data-retry]");
  if (retryButton && !retryButton.disabled) return void retryFailedJob(retryButton);
  const reprocessButton = event.target.closest("[data-reprocess]");
  if (reprocessButton && !reprocessButton.disabled) {
    reprocessButton.disabled = true;
    try {
      await reprocess({ recipeIds: [reprocessButton.dataset.reprocess] });
      await Promise.all([load(), loadRecipes()]);
    } catch {
      reprocessButton.disabled = false;
      notify("Couldn’t start reprocessing", "Try again in a moment.");
    }
  }
});

async function retryFailedJob(button) {
  button.disabled = true;
  try {
    const response = await fetch(`/api/telemetry/extraction/${encodeURIComponent(button.dataset.retry)}/retry`, {
      method: "POST",
      headers: authHeaders(),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      notify("Couldn’t start reprocessing", body.error || "Try again in a moment.");
    }
    await load();
  } catch {
    button.disabled = false;
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
}

async function reprocess(body) {
  const response = await fetch("/api/telemetry/reprocess", {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function clearQueue() {
  const confirmed = await showAlert("Clear queue history?", "Completed and failed jobs are deleted. Imported recipes are kept.", [
    { label: "Cancel", kind: "gray", value: false },
    { label: "Clear", kind: "danger", value: true },
  ]);
  if (!confirmed) return;
  try {
    const response = await fetch("/api/telemetry/clear-queue", { method: "POST", headers: authHeaders() });
    if (!response.ok) return void notify("Couldn’t clear the history", "Try again in a moment.");
    const body = await response.json();
    statusNote = `Cleared ${plural(body.removed, "queue job")}`;
    await load();
  } catch {
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
}

$("reprocess").addEventListener("click", async () => {
  const confirmed = await showAlert(
    "Reprocess all recipes?",
    "Every recipe with a source link is extracted again, one at a time. Its ingredients, steps and nutrition are replaced, so hand edits to them are lost. Title, photo, tags, favorites and ratings stay.",
    [
      { label: "Cancel", kind: "gray", value: false },
      { label: "Reprocess", kind: "danger", value: true },
    ],
  );
  if (!confirmed) return;
  let body;
  try {
    body = await reprocess({ all: true });
  } catch (error) {
    return void (error instanceof TypeError
      ? notify("Couldn’t reach the server", "Check the connection and try again.")
      : notify("Couldn’t start reprocessing", "Try again in a moment."));
  }
  const waiting = body.skipped.filter((item) => item.reason === "ALREADY_QUEUED").length;
  statusNote = `Queued ${plural(body.queued.length, "recipe")} to reprocess${waiting ? ` · ${waiting} already waiting` : ""}`;
  await load();
});

setInterval(() => {
  if (!$("dashboard").hidden && SHEETS.every((id) => $(id).hidden) && $("alert").hidden) void load();
}, 30000);

void load();
