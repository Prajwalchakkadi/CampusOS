(() => {
    "use strict";

    const $ = id => document.getElementById(id);
    const STORAGE_KEY = "campusos_placement_progress_v1";
    const TOTAL_TASKS = 20;

    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.replace("index.html");
        return;
    }

    function loadProgress() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
            return saved && typeof saved === "object" && !Array.isArray(saved)
                ? saved
                : {};
        } catch (error) {
            console.warn("Could not read placement progress:", error);
            return {};
        }
    }

    function updateProgress() {
        const progress = loadProgress();
        let completed = 0;

        for (let section = 0; section < 5; section++) {
            for (let task = 0; task < 4; task++) {
                if (progress[`placement-${section}-${task}`] === true) {
                    completed++;
                }
            }
        }

        const percentage = Math.round((completed / TOTAL_TASKS) * 100);

        $("overallProgress").textContent = percentage + "%";
        $("overallProgressBar").style.width = percentage + "%";

        $("progressMessage").textContent = percentage === 100
            ? "Excellent work! You have completed all your placement preparation milestones."
            : completed === 0
                ? "Start completing your preparation goals to track your progress."
                : `You have completed ${completed} of ${TOTAL_TASKS} milestones. Keep building your readiness!`;
    }

    const menuButton = $("menuBtn");

    if (menuButton) {
        menuButton.addEventListener("click", () => {
            $("sidebar").classList.toggle("open");
        });
    }

    updateProgress();

    window.addEventListener("pageshow", updateProgress);
    window.addEventListener("focus", updateProgress);

    window.addEventListener("storage", event => {
        if (event.key === STORAGE_KEY) {
            updateProgress();
        }
    });

    console.log("CampusOS Placement Preparation dashboard ready.");
})();
