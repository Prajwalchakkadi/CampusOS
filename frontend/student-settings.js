(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  const token = sessionStorage.getItem("token");
  const role = sessionStorage.getItem("userRole");

  const THEME_KEY = "campusos_student_theme";
  const WELCOME_KEY = "campusos_show_welcome";
  const ACADEMIC_KEY = "campusos_show_academic_overview";

  if (!token || role !== "Student") {
    alert("Please log in using your student account.");
    window.location.href = "index.html";
    return;
  }

  // Apply the selected appearance.
  function applyTheme(theme) {
    const selected = ["light", "dark", "system"].includes(theme)
      ? theme
      : "light";

    const systemDark = window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;

    const dark = selected === "dark" ||
      (selected === "system" && systemDark);

    document.body.dataset.campusTheme = dark ? "dark" : "light";

    const meta = document.querySelector('meta[name="theme-color"]');

    if (meta) {
      meta.content = dark ? "#0B1713" : "#10251F";
    }
  }

  function loadTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "light";

    $("themePreference").value = saved;
    applyTheme(saved);
  }

  $("themePreference").addEventListener("change", event => {
    const theme = event.target.value;

    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);

    $("themeFeedback").textContent =
      `Your ${theme} theme preference has been saved.`;
  });

  // Update the theme when the device appearance changes.
  if (window.matchMedia) {
    const systemTheme = window.matchMedia(
      "(prefers-color-scheme: dark)"
    );

    const updateSystemTheme = () => {
      if (localStorage.getItem(THEME_KEY) === "system") {
        applyTheme("system");
      }
    };

    if (systemTheme.addEventListener) {
      systemTheme.addEventListener("change", updateSystemTheme);
    } else if (systemTheme.addListener) {
      systemTheme.addListener(updateSystemTheme);
    }
  }

  // Load dashboard preferences.
  function loadPreferences() {
    const welcome = localStorage.getItem(WELCOME_KEY);
    const academic = localStorage.getItem(ACADEMIC_KEY);

    $("welcomePreference").checked =
      welcome === null ? true : welcome === "true";

    $("academicPreference").checked =
      academic === null ? true : academic === "true";
  }

  function savePreference(key, checked, label) {
    localStorage.setItem(key, String(checked));

    $("preferenceFeedback").textContent =
      `${label} preference ${checked ? "enabled" : "disabled"} and saved.`;
  }

  $("welcomePreference").addEventListener("change", event => {
    savePreference(
      WELCOME_KEY,
      event.target.checked,
      "Welcome greeting"
    );
  });

  $("academicPreference").addEventListener("change", event => {
    savePreference(
      ACADEMIC_KEY,
      event.target.checked,
      "Academic overview"
    );
  });

  // Display account and session information.
  $("accountRole").textContent = role;
  $("sessionStatus").textContent = "Active student session";

  const email = sessionStorage.getItem("userEmail");
  $("accountEmail").textContent = email || "Email not available";

  const name = sessionStorage.getItem("userName") || "Student";
  $("avatarInitial").textContent =
    name.trim().charAt(0).toUpperCase() || "S";

  // Mobile sidebar.
  const menuBtn = $("menuBtn");
  const sidebar = $("sidebar");

  if (menuBtn && sidebar) {
    menuBtn.addEventListener("click", () => {
      sidebar.classList.toggle("open");
    });
  }

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      sidebar?.classList.remove("open");
    });
  });

  // Existing CampusOS session logout behaviour.
  function logout() {
    if (!confirm("Are you sure you want to log out?")) {
      return;
    }

    sessionStorage.clear();
    window.location.href = "index.html";
  }

  $("logoutBtn").addEventListener("click", logout);
  $("settingsLogoutBtn").addEventListener("click", logout);

  // Initialise settings.
  loadTheme();
  loadPreferences();

})();
