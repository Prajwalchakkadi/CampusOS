// CAMPUSOS - STUDENT EVENTS AND NOTICES

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");
const $ = (id) => document.getElementById(id);

let events = [];
let currentFilter = "upcoming";
let registering = false;

if (!token || role !== "Student") {
  alert("Please log in using your student account.");
  window.location.href = "index.html";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function setStatus(message) {
  if ($("connectionLabel")) $("connectionLabel").textContent = message;
}

function eventDate(item) {
  return item.date || item.startAt || item.startDate || null;
}

function isNotice(item) {
  return String(item.type || item.category || "").toLowerCase() === "notice";
}

function isPast(item) {
  const value = eventDate(item);
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now();
}

function formatDate(value) {
  if (!value) return "Date to be announced";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date to be announced";

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function registrationClosed(item) {
  if (item.registrationOpen === false) return true;

  if (item.registrationDeadline) {
    const deadline = new Date(item.registrationDeadline);
    if (!Number.isNaN(deadline.getTime()) && deadline.getTime() < Date.now()) {
      return true;
    }
  }

  if (item.maxCapacity && Number(item.registrationCount) >= Number(item.maxCapacity)) {
    return true;
  }

  return false;
}

function updateStats() {
  const upcoming = events.filter(item => !isNotice(item) && !isPast(item));
  const mine = events.filter(item => item.registrationStatus === "registered");

  $("totalEvents").textContent = events.length;
  $("upcomingEvents").textContent = upcoming.length;
  $("myRegistrations").textContent = mine.length;
}

function visibleEvents() {
  if (currentFilter === "notices") {
    return events.filter(isNotice);
  }

  if (currentFilter === "past") {
    return events.filter(item => !isNotice(item) && isPast(item));
  }

  if (currentFilter === "mine") {
    return events.filter(item => item.registrationStatus === "registered");
  }

  if (currentFilter === "all") return events;

  return events.filter(item => !isNotice(item) && !isPast(item));
}

function renderEvents() {
  const container = $("eventsList");
  if (!container) return;

  const filtered = visibleEvents();

  if (!filtered.length) {
    const messages = {
      upcoming: ["No upcoming events", "Published upcoming events will appear here."],
      all: ["No published events or notices yet", "Check again later for campus updates."],
      notices: ["No published notices", "Important college notices will appear here."],
      past: ["No past events", "Completed campus events will appear here."],
      mine: ["No event registrations yet", "When you register for an event, it will appear here."]
    };

    const message = messages[currentFilter];
    container.innerHTML = `
      <div class="events-state">
        <div style="font-size:38px;margin-bottom:10px">🎓</div>
        <strong>${message[0]}</strong>
        <div>${message[1]}</div>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(item => {
    const notice = isNotice(item);
    const registered = item.registrationStatus === "registered";
    const closed = registrationClosed(item);
    const past = isPast(item);
    const date = eventDate(item);
    const endDate = item.endDate || item.endAt;
    const type = notice ? "Notice" : (item.type || item.category || "Event");
    const capacity = item.maxCapacity
      ? `${Number(item.registrationCount || 0)} / ${Number(item.maxCapacity)} registered`
      : `${Number(item.registrationCount || 0)} registered`;

    let buttonText = "Register now";
    let statusText = capacity;

    if (registered) {
      buttonText = "Registered";
      statusText = "✓ Registration confirmed";
    } else if (past) {
      buttonText = "Event ended";
    } else if (closed) {
      buttonText = "Registration closed";
    }

    const disabled = registered || past || closed || notice;

    return `
      <article class="event-card">
        <div class="event-card-top">
          <span class="event-type">${escapeHTML(type)}</span>
          <span class="event-date-badge">${notice ? "CAMPUS UPDATE" : (past ? "COMPLETED" : "UPCOMING")}</span>
        </div>

        <h3>${escapeHTML(item.title || "Untitled")}</h3>
        <div class="event-description">${escapeHTML(item.description || "No description provided.")}</div>

        <div class="event-details">
          <div class="event-detail"><span>📅</span>${escapeHTML(formatDate(date))}</div>
          ${endDate ? `<div class="event-detail"><span>🕒</span>Ends: ${escapeHTML(formatDate(endDate))}</div>` : ""}
          <div class="event-detail"><span>📍</span>${escapeHTML(item.venue || "Venue to be announced")}</div>
          ${item.registrationDeadline ? `<div class="event-detail"><span>⏳</span>Registration deadline: ${escapeHTML(formatDate(item.registrationDeadline))}</div>` : ""}
        </div>

        <div class="event-footer">
          <span class="registration-status ${registered ? "registered" : ""}">
            ${escapeHTML(statusText)}
          </span>
          ${notice ? "" : `
            <button class="register-event"
              type="button"
              data-register-id="${escapeHTML(item.id)}"
              ${disabled ? "disabled" : ""}>
              ${escapeHTML(buttonText)}
            </button>`}
        </div>
      </article>`;
  }).join("");
}

async function loadEvents() {
  try {
    setStatus("Loading events...");

    const response = await fetch(`${API_URL}/api/events`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Unable to load events.");
    }

    events = Array.isArray(result.events) ? result.events : [];
    updateStats();
    renderEvents();
    setStatus("Connected");

  } catch (error) {
    console.error("CampusOS Events:", error);
    setStatus("Connection issue");

    $("eventsList").innerHTML = `
      <div class="events-state">
        <strong>Unable to load events.</strong>
        <div>${escapeHTML(error.message)}</div>
        <button class="event-retry" id="retryEvents" type="button">Try again</button>
      </div>`;
  }
}

async function registerForEvent(id) {
  if (registering) return;

  const item = events.find(event => String(event.id) === String(id));
  if (!item) return;

  if (!confirm(`Do you want to register for "${item.title}"?`)) return;

  registering = true;
  const buttons = document.querySelectorAll("[data-register-id]");
  buttons.forEach(button => button.disabled = true);

  try {
    const response = await fetch(
      `${API_URL}/api/events/${encodeURIComponent(id)}/register`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({})
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Registration failed.");
    }

    alert(result.message || "You have successfully registered!");
    await loadEvents();

  } catch (error) {
    alert(error.message);
    await loadEvents();
  } finally {
    registering = false;
  }
}

// Filter controls
document.querySelectorAll(".event-filter").forEach(button => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;

    document.querySelectorAll(".event-filter").forEach(item => {
      item.classList.toggle("active", item === button);
    });

    renderEvents();
  });
});

// Event registration and retry buttons
$("eventsList").addEventListener("click", event => {
  const registerButton = event.target.closest("[data-register-id]");
  if (registerButton && !registerButton.disabled) {
    registerForEvent(registerButton.dataset.registerId);
    return;
  }

  if (event.target.closest("#retryEvents")) loadEvents();
});

$("refreshEvents").addEventListener("click", loadEvents);

// Mobile sidebar
const menuBtn = $("menuBtn");
const sidebar = $("sidebar");

if (menuBtn && sidebar) {
  menuBtn.addEventListener("click", () => sidebar.classList.toggle("open"));
}

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    if (sidebar) sidebar.classList.remove("open");
  });
});

// Logout
const logoutBtn = $("logoutBtn");

if (logoutBtn) {
  logoutBtn.addEventListener("click", () => {
    if (confirm("Are you sure you want to log out?")) {
      sessionStorage.clear();
      window.location.href = "index.html";
    }
  });
}

if (token && role === "Student") loadEvents();
