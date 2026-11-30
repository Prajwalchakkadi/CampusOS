const studyViews = {
  dashboard: [".welcome", ".learning-scene", ".goal-card"],
  timetable: ['[data-extra-view="timetable"]'],
  focus: [".timer-card"],
  subjects: [".subject-card", ".comparison-3d-card"],
  tasks: [".tasks-card"],
  analytics: [
    ".weekly-card",
    ".achievements-card",
    ".insights-3d-card",
    "#revisionAnalyticsCard",
    ".attention-3d-card"
  ],
  ai: [".ai-recommendations-3d-card"],
  revision: ['[data-extra-view="revision"]']
};

const allStudySections = Object.values(studyViews).flat();

function showStudyView(viewName) {
  const selectedSections = studyViews[viewName];

  if (!selectedSections) return;

  allStudySections.forEach(selector => {
    document.querySelectorAll(selector).forEach(section => {
      section.hidden = true;
    });
  });

  selectedSections.forEach(selector => {
    document.querySelectorAll(selector).forEach(section => {
      section.hidden = false;
    });
  });

  document.querySelectorAll(".study-nav").forEach(button => {
    const active = button.dataset.view === viewName;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
}

document.querySelectorAll(".study-nav").forEach(button => {
  button.addEventListener("click", () => {
    showStudyView(button.dataset.view);
  });
});

const requestedView = new URLSearchParams(window.location.search).get("view");
const initialView = Object.prototype.hasOwnProperty.call(studyViews, requestedView)
  ? requestedView
  : "dashboard";

showStudyView(initialView);
