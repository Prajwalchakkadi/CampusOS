import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = `${window.location.origin}/api/study-planner/timetable`;

const days = [
  "Monday", "Tuesday", "Wednesday", "Thursday",
  "Friday", "Saturday", "Sunday"
];

const $ = id => document.getElementById(id);

let sessions = [];
let selectedDay = "Monday";
let editingId = null;
let saving = false;

function freshToken() {
  return new Promise((resolve, reject) => {
    let unsubscribe;

    unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe();

      if (!user) {
        reject(new Error("Please log in again using your student account."));
        return;
      }

      user.getIdToken().then(resolve).catch(reject);
    });
  });
}

async function apiRequest(method, body) {
  const token = await freshToken();

  const response = await fetch(API_URL, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to connect to your timetable.");
  }

  return data;
}

function setStatus(message, error = false) {
  const status = $("timetableSyncStatus");
  status.textContent = message;
  status.style.color = error ? "#b45353" : "#047857";
}

function formatTime(value) {
  const [hour, minute] = value.split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;

  return `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function durationMinutes(session) {
  const [startHour, startMinute] = session.start.split(":").map(Number);
  const [endHour, endMinute] = session.end.split(":").map(Number);

  return (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
}

function updateStats() {
  const subjects = new Set(sessions.map(item => item.subject));
  const totalMinutes = sessions.reduce(
    (total, item) => total + durationMinutes(item), 0
  );

  $("timetableSessionCount").textContent = sessions.length;
  $("timetableSubjectCount").textContent = subjects.size;
  $("timetableStudyHours").textContent =
    `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

function createSessionCard(session) {
  const card = document.createElement("article");
  card.className = "tt-session-card";

  const accent = document.createElement("div");
  accent.className = "tt-session-accent";

  const details = document.createElement("div");
  details.className = "tt-session-details";

  const title = document.createElement("h4");
  title.textContent = session.subject;

  const time = document.createElement("div");
  time.className = "tt-session-time";
  time.textContent =
    `◷ ${formatTime(session.start)} – ${formatTime(session.end)} · ${durationMinutes(session)} min`;

  details.append(title, time);

  if (session.room) {
    const room = document.createElement("div");
    room.className = "tt-session-room";
    room.textContent = `📍 ${session.room}`;
    details.appendChild(room);
  }

  const actions = document.createElement("div");
  actions.className = "tt-session-actions";

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.textContent = "✏️ Edit";
  editButton.addEventListener("click", () => editSession(session.id));

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.textContent = "🗑 Delete";
  deleteButton.addEventListener("click", () => deleteSession(session.id));

  actions.append(editButton, deleteButton);
  details.appendChild(actions);
  card.append(accent, details);

  return card;
}

function renderSessions() {
  const list = $("timetableSessionList");
  list.replaceChildren();

  const todaysSessions = sessions
    .filter(item => item.day === selectedDay)
    .sort((a, b) => a.start.localeCompare(b.start));

  $("timetableSelectedDay").textContent = `${selectedDay} Sessions`;
  $("timetableDayCount").textContent =
    `${todaysSessions.length} session${todaysSessions.length === 1 ? "" : "s"}`;

  if (!todaysSessions.length) {
    const empty = document.createElement("div");
    empty.className = "tt-empty-state";

    const icon = document.createElement("span");
    icon.textContent = "📖";

    const heading = document.createElement("h4");
    heading.textContent = "No sessions planned yet";

    const message = document.createElement("p");
    message.textContent = `Add a study session for ${selectedDay} to build your routine.`;

    empty.append(icon, heading, message);
    list.appendChild(empty);
  } else {
    todaysSessions.forEach(item => {
      list.appendChild(createSessionCard(item));
    });
  }

  document.querySelectorAll(".tt-day").forEach(button => {
    const active = button.dataset.day === selectedDay;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  updateStats();
}

function resetForm() {
  editingId = null;
  $("timetableForm").reset();
  $("ttSessionId").value = "";
  $("ttDay").value = selectedDay;
  $("ttStart").value = "09:00";
  $("ttEnd").value = "10:00";
  $("ttFormTitle").textContent = "Add a Session";
  $("ttSaveButton").textContent = "✦ Add to My Timetable";
  $("ttCancelButton").hidden = true;
}

function editSession(id) {
  const item = sessions.find(session => session.id === id);
  if (!item) return;

  editingId = id;
  $("ttSessionId").value = id;
  $("ttSubject").value = item.subject;
  $("ttDay").value = item.day;
  $("ttStart").value = item.start;
  $("ttEnd").value = item.end;
  $("ttRoom").value = item.room || "";

  $("ttFormTitle").textContent = "Edit Session";
  $("ttSaveButton").textContent = "✦ Save Changes";
  $("ttCancelButton").hidden = false;

  $("ttFormTitle").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}

async function saveSessions() {
  if (saving) return;

  saving = true;
  $("ttSaveButton").disabled = true;
  setStatus("Saving your timetable to Firebase...");

  try {
    await apiRequest("PUT", { sessions });
    setStatus("✓ Your timetable is saved securely in Firebase.");
  } catch (error) {
    setStatus(`Save failed: ${error.message}`, true);
  } finally {
    saving = false;
    $("ttSaveButton").disabled = false;
  }
}

async function deleteSession(id) {
  const item = sessions.find(session => session.id === id);
  if (!item) return;

  if (!confirm(`Delete the ${item.subject} session on ${item.day}?`)) {
    return;
  }

  const previous = [...sessions];
  sessions = sessions.filter(session => session.id !== id);

  renderSessions();
  await saveSessions();

  if ($("timetableSyncStatus").textContent.startsWith("Save failed")) {
    sessions = previous;
    renderSessions();
  }
}

$("timetableForm").addEventListener("submit", async event => {
  event.preventDefault();

  const subject = $("ttSubject").value;
  const day = $("ttDay").value;
  const start = $("ttStart").value;
  const end = $("ttEnd").value;
  const room = $("ttRoom").value.trim();

  if (!subject || !days.includes(day) || !start || !end || start >= end) {
    setStatus("Please check the subject, day and time range.", true);
    return;
  }

  const candidate = {
    id: editingId || (
      globalThis.crypto?.randomUUID?.() ||
      `session-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    ),
    subject,
    day,
    start,
    end,
    room
  };

  const conflict = sessions.some(item =>
    item.day === day &&
    item.id !== editingId &&
    start < item.end &&
    end > item.start
  );

  if (conflict) {
    setStatus("This time overlaps another session. Choose a different time.", true);
    return;
  }

  const previous = [...sessions];

  if (editingId) {
    sessions = sessions.map(item =>
      item.id === editingId ? candidate : item
    );
  } else {
    sessions.push(candidate);
  }

  selectedDay = day;
  renderSessions();
  resetForm();
  await saveSessions();

  if ($("timetableSyncStatus").textContent.startsWith("Save failed")) {
    sessions = previous;
    renderSessions();
  }
});

$("ttCancelButton").addEventListener("click", resetForm);

document.querySelectorAll(".tt-day").forEach(button => {
  button.addEventListener("click", () => {
    selectedDay = button.dataset.day;
    $("ttDay").value = selectedDay;
    resetForm();
    renderSessions();
  });
});

async function initializeTimetable() {
  const today = new Date().getDay();
  selectedDay = days[today === 0 ? 6 : today - 1];

  $("ttDay").value = selectedDay;

  try {
    setStatus("Loading your Firebase timetable...");

    const data = await apiRequest("GET");

    sessions = Array.isArray(data.sessions) ? data.sessions : [];
    renderSessions();

    setStatus("✓ Connected to your Firebase timetable.");
  } catch (error) {
    renderSessions();
    setStatus(`Unable to load timetable: ${error.message}`, true);
  }
}

initializeTimetable();
