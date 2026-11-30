const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");
const $ = (id) => document.getElementById(id);

if (!token || role !== "Student") {
  alert("Please log in using your student account.");
  window.location.href = "index.html";
}

let expiryInterval = null;
let codeExpiresAt = 0;

function showMessage(message, isError = false) {
  const element = $("pairMessage");
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function formatDuration(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(value / 60)} min ${value % 60} sec`;
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  let date;
  if (typeof value === "string" || typeof value === "number") {
    date = new Date(value);
  } else if (value._seconds) {
    date = new Date(value._seconds * 1000);
  } else if (value.seconds) {
    date = new Date(value.seconds * 1000);
  }

  if (!date || Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString();
}

async function generatePairingCode() {
  const button = $("generateCodeBtn");
  button.disabled = true;
  button.textContent = "Generating...";
  showMessage("");

  try {
    const response = await fetch(`${API_URL}/api/focus/pairing`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({})
    });

    const result = await response.json();
    if (!response.ok || !result.success || !result.code) {
      throw new Error(result.message || "Could not generate pairing code.");
    }

    $("pairCode").textContent = result.code;
    $("pairCodeArea").hidden = false;
    $("pairStatus").textContent = "Code generated";
    codeExpiresAt = Date.now() + (Number(result.expiresIn) || 300) * 1000;

    if (expiryInterval) clearInterval(expiryInterval);
    updateExpiry();
    expiryInterval = setInterval(updateExpiry, 1000);

    showMessage("Pairing code generated. Enter it in your Android Focus Mode app.");
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Generate pairing code";
  }
}

function updateExpiry() {
  const remaining = Math.max(0, Math.ceil((codeExpiresAt - Date.now()) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;

  $("codeExpiry").textContent = remaining > 0
    ? `Expires in ${minutes}:${String(seconds).padStart(2, "0")}`
    : "This code has expired. Generate a new code.";

  if (remaining === 0) {
    clearInterval(expiryInterval);
    expiryInterval = null;
    $("pairStatus").textContent = "Code expired";
  }
}

async function loadFocusHistory() {
  const area = $("historyArea");
  area.textContent = "Loading your focus history...";

  try {
    const response = await fetch(`${API_URL}/api/focus/sessions`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.message || "Unable to load focus history.");
    }

    const sessions = Array.isArray(result.sessions) ? result.sessions : [];

    if (!sessions.length) {
      area.textContent = "No focus sessions recorded yet. Pair your Android app and complete your first session.";
      return;
    }

    area.replaceChildren();

    sessions.forEach((session) => {
      const item = document.createElement("article");
      item.className = "history-item";

      const details = document.createElement("strong");
      details.textContent = `${Number(session.durationMinutes) || 0} minute focus session`;

      const status = document.createElement("span");
      status.textContent =
        `${String(session.status || "unknown").toUpperCase()} · ${formatDuration(session.elapsedSeconds)} · ${formatDate(session.startedAt)}`;

      item.append(details, status);
      area.appendChild(item);
    });
  } catch (error) {
    area.textContent = error.message;
  }
}

$("generateCodeBtn").addEventListener("click", generatePairingCode);
$("refreshHistoryBtn").addEventListener("click", loadFocusHistory);

if (token && role === "Student") loadFocusHistory();
