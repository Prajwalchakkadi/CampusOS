(() => {
  "use strict";

  const THEME_KEY = "campusos_student_theme";
  const WELCOME_KEY = "campusos_show_welcome";
  const ACADEMIC_KEY = "campusos_show_academic_overview";

  function applyTheme() {
    const theme = localStorage.getItem(THEME_KEY) || "light";
    const systemDark = window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;

    const dark = theme === "dark" ||
      (theme === "system" && systemDark);

    document.body.dataset.campusTheme = dark ? "dark" : "light";

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#0B1713" : "#10251F";
  }

  function applyPreferences() {
    const welcome = localStorage.getItem(WELCOME_KEY);
    const academic = localStorage.getItem(ACADEMIC_KEY);

    const welcomeSection = document.querySelector(".welcome-row");
    if (welcomeSection) {
      welcomeSection.hidden = welcome === "false";
    }

    const academicCard = document.querySelector(
      '.module-card[href="student-academics.html"]'
    );
    if (academicCard) {
      academicCard.hidden = academic === "false";
    }
  }

  applyTheme();
  applyPreferences();

  if (window.matchMedia) {
    const systemTheme = window.matchMedia(
      "(prefers-color-scheme: dark)"
    );

    const updateTheme = () => {
      if (localStorage.getItem(THEME_KEY) === "system") {
        applyTheme();
      }
    };

    if (systemTheme.addEventListener) {
      systemTheme.addEventListener("change", updateTheme);
    } else if (systemTheme.addListener) {
      systemTheme.addListener(updateTheme);
    }
  }
})();
