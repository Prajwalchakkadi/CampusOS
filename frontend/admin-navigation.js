// ==========================================
// CAMPUSOS ADMIN WORKSPACE NAVIGATION
// ==========================================

document.addEventListener("DOMContentLoaded", () => {
    const home = document.getElementById("adminHome");
    const panels = document.querySelectorAll(".admin-panel");
    const cards = document.querySelectorAll(".admin-module-card");
    const backButtons = document.querySelectorAll(".back-home");

    function showHome() {
        home.hidden = false;
        panels.forEach(panel => panel.hidden = true);
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function showPanel(panelId) {
        const selectedPanel = document.getElementById(panelId);

        if (!selectedPanel || !selectedPanel.classList.contains("admin-panel")) {
            return;
        }

        home.hidden = true;
        panels.forEach(panel => {
            panel.hidden = panel !== selectedPanel;
        });

        if (panelId === "campus-panel") {
            const mapCard = selectedPanel.querySelector(".campus-admin-map-card");
            if (mapCard) {
                mapCard.style.animation = "none";
                void mapCard.offsetWidth;
                mapCard.style.animation = "";
            }
        }

        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    cards.forEach(card => {
        card.addEventListener("click", () => {
            showPanel(card.dataset.panel);
        });
    });

    backButtons.forEach(button => {
        button.addEventListener("click", showHome);
    });

    showHome();

    console.log("CampusOS Admin navigation ready.");
});
