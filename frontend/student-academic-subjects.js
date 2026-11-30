const searchInput = document.getElementById("subjectSearch");
const subjectCards = [...document.querySelectorAll(".subject-card")];
const subjectCount = document.getElementById("subjectCount");
const emptyState = document.getElementById("emptyState");

function filterSubjects() {
  const query = (searchInput?.value || "").trim().toLowerCase();
  let visible = 0;

  subjectCards.forEach((card) => {
    const searchable = (
      card.dataset.search + " " + card.textContent
    ).toLowerCase();

    const match = searchable.includes(query);
    card.hidden = !match;
    if (match) visible++;
  });

  if (subjectCount) {
    subjectCount.textContent = String(visible).padStart(2, "0");
  }

  if (emptyState) {
    emptyState.hidden = visible !== 0;
  }
}

searchInput?.addEventListener("input", filterSubjects);

document.querySelectorAll(".subject-open").forEach((button) => {
  button.addEventListener("click", () => {
    const subject = button.dataset.subject;
    if (!subject) return;

    window.location.href =
      "student-academic-subject-detail.html?subject=" +
      encodeURIComponent(subject);
  });
});

filterSubjects();
