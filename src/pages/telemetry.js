// Admin telemetry page (telemetry.html, DESIGN.md 4.18 and 6.3).
const TOKEN_KEY = "recipetor_telemetry_token";
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);

const formatBytes = (bytes) => {
  if (bytes == null) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
};
const formatMs = (ms) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)}s`);
const formatUptime = (seconds) => {
  if (seconds == null) return "—";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};
const formatDate = (iso) => (iso ? new Date(iso).toLocaleString() : "—");
const join = (...parts) => parts.filter((part) => part != null && part !== "").join(" · ");

/** One inset grouped row (DESIGN.md 3.3): title, optional subtitle, optional trailing value. */
const row = ({ title, subtitle, trailing, extra = "" }) => `<li class="ui-row-item"><div class="ui-row">
    <span class="ui-row-text">
      <span class="ui-row-title">${escapeHtml(title)}</span>
      ${subtitle ? `<span class="ui-row-subtitle">${escapeHtml(subtitle)}</span>` : ""}
      ${extra}
    </span>
    ${trailing != null && trailing !== "" ? `<span class="ui-row-trailing">${trailing}</span>` : ""}
  </div></li>`;
const emptyRow = (text) => `<li class="ui-row-item"><div class="ui-row page-empty">${escapeHtml(text)}</div></li>`;
const rows = (items, render, emptyText) => (items.length ? items.map(render).join("") : emptyRow(emptyText));

/** Counts as rows with a progress bar under the label (DESIGN.md 3.11). */
const bars = (items, emptyText) => {
  if (!items.length) return emptyRow(emptyText);
  const max = Math.max(...items.map((item) => item.count), 1);
  return items
    .map((item) =>
      row({
        title: item.label || "Other",
        trailing: escapeHtml(item.count),
        extra: `<span class="ui-progress page-bar" aria-hidden="true"><span style="width:${Math.round((item.count / max) * 100)}%"></span></span>`,
      }),
    )
    .join("");
};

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
function showLogin(message = "") {
  $("login").hidden = false;
  $("dashboard").hidden = true;
  $("status-line").textContent = "Admin only · not part of the main app";
  const footer = $("login-footer");
  footer.textContent = message || "Use the Recipetor admin account to view usage and app status.";
  footer.classList.toggle("is-error", Boolean(message));
}

function showDashboard(data) {
  $("login").hidden = true;
  $("dashboard").hidden = false;
  $("status-line").textContent = `Updated ${formatDate(data.now)} · version ${data.status.version || "dev"}`;
  render(data);
}

/* ---------- Dashboard ---------- */
function render(data) {
  const stat = ([title, value, hint]) => row({ title, subtitle: hint, trailing: escapeHtml(value) });
  $("stats-app").innerHTML = [
    ["App", data.status.ok ? "Online" : "Offline", `version ${data.status.version || "dev"}`],
    ["Extractor", data.status.extractorAvailable ? "Ready" : "Offline", data.status.extractorBackend || "unknown"],
    ["Uptime", formatUptime(data.status.uptimeSeconds), "since last restart"],
    ["Database", formatBytes(data.dbSizeBytes), `${data.eventRetentionDays}d event retention`],
  ].map(stat).join("");
  $("stats-usage").innerHTML = [
    ["App loads (7d)", data.traffic.appOpens7d, `${data.traffic.appOpensAll} all time`],
    ["Anonymous loads", data.traffic.anonymousShare != null ? `${data.traffic.anonymousShare}%` : "—", `${data.traffic.appOpens30d} loads in 30d`],
    ["Users", data.users.total, `${data.users.activeLast7Days} active in 7d`],
    ["Active users", data.users.activeLast30Days, "last 30 days"],
  ].map(stat).join("");
  $("stats-recipes").innerHTML = [
    ["Recipes", data.recipes.total, `${data.recipes.latest.length} latest shown`],
    ["Favorites", data.favorites.total, "saved by users"],
    ["Ratings", data.ratings.total, data.ratings.average != null ? `avg ${data.ratings.average}` : "no average"],
  ].map(stat).join("");
  $("stats-extraction").innerHTML = [
    ["Avg extraction", formatMs(data.extraction.averageMs), `${data.extraction.completed} completed`],
    ["Queue", data.queue.active, "active jobs"],
    ["Failures", data.extraction.failed, "all time"],
    ["Failures 24h", data.queue.waiting24h, "still visible"],
  ].map(stat).join("");

  $("by-category").innerHTML = bars(data.recipes.byCategory, "No recipes yet.");
  $("by-cuisine").innerHTML = bars(data.recipes.byCuisine, "No cuisine data yet.");
  $("traffic-by-day").innerHTML = bars(
    data.traffic.byDay.map((item) => ({ label: item.day.slice(5), count: item.count })),
    "No loads recorded yet.",
  );
  $("traffic-by-device").innerHTML = bars(data.traffic.byDevice, "No device data yet.");

  $("top-users").innerHTML = rows(
    data.users.top,
    (item) => row({ title: item.email, subtitle: join(`${item.events} events`, `${item.recipeViews} views`, `last seen ${formatDate(item.lastSeen)}`) }),
    "No user activity yet.",
  );
  $("registered-users").innerHTML = rows(
    data.users.registered,
    (item) =>
      row({
        title: item.email,
        subtitle: join(item.verified ? "Verified" : "Not verified", `registered ${formatDate(item.createdAt)}`, `last seen ${formatDate(item.lastSeen)}`),
      }),
    "No users registered yet.",
  );
  const viewed = (item) => row({ title: item.title, trailing: escapeHtml(item.views) });
  $("top-recipes").innerHTML = rows(data.access.topViewed, viewed, "No recipe views yet.");
  $("top-recipes-7d").innerHTML = rows(data.access.topViewed7d, viewed, "No views in the last 7 days.");
  $("top-searches").innerHTML = rows(data.access.topSearches, (item) => row({ title: item.term, trailing: escapeHtml(item.count) }), "No searches recorded yet.");
  $("top-favorited").innerHTML = rows(data.access.topFavorited, (item) => row({ title: item.title, trailing: escapeHtml(item.saves) }), "No favorites yet.");
  $("latest-recipes").innerHTML = rows(
    data.recipes.latest,
    (item) => row({ title: item.title, subtitle: join(item.category, `by ${item.addedBy || "anonymous"}`, formatDate(item.createdAt)) }),
    "No recipes yet.",
  );
  $("latest-access").innerHTML = rows(
    data.access.latest,
    (item) => {
      let device = "";
      if (item.meta) {
        try {
          device = JSON.parse(item.meta).device ?? "";
        } catch {
          device = "";
        }
      }
      return row({ title: join(item.event, item.recipe), subtitle: join(item.user || "anonymous", device, formatDate(item.at)) });
    },
    "No accesses recorded yet.",
  );
  $("recent-extractions").innerHTML = rows(
    data.extraction.recent,
    (item) =>
      row({
        title: item.url,
        subtitle: join(item.status, formatMs(item.durationMs), formatDate(item.updatedAt)),
        trailing: item.hasLogs
          ? `<button type="button" class="ui-btn tinted small ui-press" data-job="${escapeHtml(item.id)}" data-error="${escapeHtml(item.errorMessage || "")}">Logs</button>`
          : "",
      }),
    "No extraction jobs yet.",
  );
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
    $("log-content").textContent = body.logs || "No log lines were recorded.";
    lastFocus = document.activeElement;
    $("log-sheet").hidden = false;
    $("log-sheet").querySelector("[data-close].ui-toolbar-btn")?.focus();
  } catch {
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
}
function closeLogs() {
  $("log-sheet").hidden = true;
  lastFocus?.focus?.();
}
$("recent-extractions").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-job]");
  if (button) void openLogs(button.dataset.job, button.dataset.error);
});
$("log-sheet").addEventListener("click", (event) => {
  if (event.target.closest("[data-close]")) closeLogs();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (alertResolve) alertResolve(0);
  else if (!$("log-sheet").hidden) closeLogs();
});

/* ---------- Data ---------- */
async function load() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return showLogin();
  try {
    const response = await fetch("/api/telemetry", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      localStorage.removeItem(TOKEN_KEY);
      if (response.status === 401) return showLogin("Session expired. Sign in again.");
      if (response.status === 403) {
        const body = await response.json().catch(() => ({}));
        return showLogin(body.error || "This account isn’t the site admin.");
      }
      return showLogin("Couldn’t load telemetry.");
    }
    showDashboard(await response.json());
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

$("clear-queue").addEventListener("click", async () => {
  const confirmed = await showAlert(
    "Clear queue history?",
    "Completed and failed jobs are deleted. Imported recipes are kept.",
    [
      { label: "Cancel", kind: "gray", value: false },
      { label: "Clear", kind: "danger", value: true },
    ],
  );
  if (!confirmed) return;
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    const response = await fetch("/api/telemetry/clear-queue", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return void notify("Couldn’t clear the history", "Try again in a moment.");
    const body = await response.json();
    await load();
    $("status-line").textContent = `Cleared ${body.removed} queue ${body.removed === 1 ? "job" : "jobs"}`;
  } catch {
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
});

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
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    const response = await fetch("/api/telemetry/reprocess", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (!response.ok) return void notify("Couldn’t start reprocessing", "Try again in a moment.");
    const body = await response.json();
    await load();
    const waiting = body.skipped.filter((item) => item.reason === "ALREADY_QUEUED").length;
    $("status-line").textContent =
      `Queued ${body.queued.length} ${body.queued.length === 1 ? "recipe" : "recipes"} to reprocess` +
      (waiting ? ` · ${waiting} already waiting` : "");
  } catch {
    notify("Couldn’t reach the server", "Check the connection and try again.");
  }
});

$("logout").addEventListener("click", () => {
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
});

setInterval(() => {
  if (!$("dashboard").hidden && $("log-sheet").hidden) void load();
}, 30000);

void load();
