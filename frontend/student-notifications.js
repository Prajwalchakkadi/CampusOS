// CAMPUSOS - STUDENT NOTIFICATIONS

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

const $ = (id) => document.getElementById(id);

let notifications = [];
let currentFilter = "all";

if (!token || role !== "Student") {
  alert("Please log in using your student account.");
  window.location.href = "index.html";
}

function setStatus(message) {
  const label = $("connectionLabel");
  if (label) label.textContent = message;
}

function notificationIcon(type) {
  const icons = {
    attendance: "📅",
    timetable: "🗓️",
    assignment: "📝",
    exam: "📊",
    announcement: "📢",
    event: "🎉",
    hostel: "🏢",
    general: "🔔"
  };

  return icons[String(type || "general").toLowerCase()] || "🔔";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function updateUnreadCount() {
  const count = notifications.filter(item => !item.read).length;

  if ($("unreadCount")) {
    $("unreadCount").textContent = count;
  }

  const badge = $("sidebarUnread");

  if (badge) {
    badge.textContent = count > 99 ? "99+" : count;
    badge.hidden = count === 0;
  }

  if ($("markAllRead")) {
    $("markAllRead").disabled = count === 0;
  }
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function renderNotifications() {
  const container = $("notificationList");
  if (!container) return;

  const filtered = notifications.filter(item =>
    currentFilter === "unread" ? !item.read : true
  );

  if (!filtered.length) {
    container.innerHTML = `
      <div class="notification-state">
        <div style="font-size:38px;margin-bottom:10px">🔔</div>
        <strong>${currentFilter === "unread"
          ? "You're all caught up!"
          : "No notifications yet."}</strong>
        <div>Your CampusOS updates will appear here.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => `
    <article class="notification-card ${item.read ? "" : "unread"}">
      <div class="notification-icon">
        ${notificationIcon(item.type)}
      </div>

      <div class="notification-content">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.message)}</p>

        <div class="notification-meta">
          <span>${escapeHTML(item.sender || "CampusOS")}</span>
          <span>${escapeHTML(formatDate(item.createdAt))}</span>
        </div>
      </div>

      <div class="notification-actions">
        ${item.read
          ? '<span class="read-status">✓ Read</span>'
          : `<button class="read-btn" type="button"
              data-read-id="${escapeHTML(item.id)}">
              Mark read
            </button>`}
      </div>
    </article>
  `).join("");
}

async function loadNotifications() {
  try {
    setStatus("Loading notifications...");

    const response = await fetch(`${API_URL}/api/notifications`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Unable to load notifications.");
    }

    notifications = Array.isArray(result.notifications)
      ? result.notifications
      : [];

    updateUnreadCount();
    renderNotifications();
    setStatus("Connected");

  } catch (error) {
    console.error("CampusOS Notifications:", error);
    setStatus("Connection issue");

    if ($("notificationList")) {
      $("notificationList").innerHTML = `
        <div class="notification-state">
          <strong>Unable to load notifications.</strong>
          <div>${escapeHTML(error.message)}</div>
          <button class="read-btn" id="retryNotifications" type="button">
            Try again
          </button>
        </div>
      `;
    }
  }
}

async function markAsRead(id) {
  try {
    const response = await fetch(
      `${API_URL}/api/notifications/${encodeURIComponent(id)}/read`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Unable to mark notification as read.");
    }

    const item = notifications.find(notification => notification.id === id);

    if (item) item.read = true;

    updateUnreadCount();
    renderNotifications();

  } catch (error) {
    console.error(error);
    alert(error.message);
  }
}

async function markAllAsRead() {
  try {
    const button = $("markAllRead");
    if (button) button.disabled = true;

    const response = await fetch(`${API_URL}/api/notifications/read-all`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Unable to update notifications.");
    }

    notifications.forEach(item => {
      item.read = true;
    });

    updateUnreadCount();
    renderNotifications();

  } catch (error) {
    console.error(error);
    alert(error.message);
  } finally {
    updateUnreadCount();
  }
}

// Notification filters
document.querySelectorAll(".filter-btn").forEach(button => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;

    document.querySelectorAll(".filter-btn").forEach(item => {
      item.classList.toggle("active", item === button);
    });

    renderNotifications();
  });
});

// Notification actions
$("notificationList")?.addEventListener("click", event => {
  const readButton = event.target.closest("[data-read-id]");

  if (readButton) {
    markAsRead(readButton.dataset.readId);
  }

  if (event.target.closest("#retryNotifications")) {
    loadNotifications();
  }
});

$("markAllRead")?.addEventListener("click", markAllAsRead);

// Mobile sidebar
$("menuBtn")?.addEventListener("click", () => {
  $("sidebar")?.classList.toggle("open");
});

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    $("sidebar")?.classList.remove("open");
  });
});

// Logout
$("logoutBtn")?.addEventListener("click", () => {
  if (confirm("Are you sure you want to log out?")) {
    sessionStorage.clear();
    window.location.href = "index.html";
  }
});

if (token && role === "Student") {
  loadNotifications();
}
