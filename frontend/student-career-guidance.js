(() => {
    "use strict";

    const API_URL = window.location.origin;
    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");
    const $ = id => document.getElementById(id);

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.replace("index.html");
        return;
    }

    const generateCareerPlanBtn = $("generateCareerPlanBtn");

    $("menuBtn").addEventListener("click", () => {
        $("sidebar").classList.toggle("open");
    });

    async function generateCareerRoadmap() {
        const status = $("careerGuidanceStatus");
        const resultCard = $("careerGuidanceResult");
        const answer = $("careerGuidanceAnswer");

        if (generateCareerPlanBtn.disabled) return;

        const target = $("careerTarget").value;
        const year = $("careerYear").value;
        const skills = $("careerSkills").value.trim();
        const weeklyHours = Number($("careerWeeklyHours").value);
        const goal = $("careerGoal").value.trim();

        if (!Number.isInteger(weeklyHours) || weeklyHours < 1 || weeklyHours > 60) {
            status.textContent = "Please enter between 1 and 60 hours per week.";
            return;
        }

        const prompt = [
            "Act as Nexus AI, a practical and beginner-friendly engineering career and placement coach.",
            "Create a personalised career and placement roadmap using this student profile:",
            "Target career: " + target,
            "Current engineering year: " + year,
            "Current skills: " + (skills || "Not specified; assume beginner level and do not invent skills."),
            "Available preparation time: " + weeklyHours + " hours per week",
            "Placement goal or interests: " + (goal || "General internship and placement preparation"),
            "",
            "Write a structured, actionable response with these sections:",
            "1. Career overview: explain the target career, suitable entry-level roles, and what the work involves.",
            "2. Skill-gap analysis: separate known skills from skills to learn; mark assumptions clearly.",
            "3. Learning roadmap: beginner, intermediate, and advanced phases with topics, order, and realistic milestones.",
            "4. Project portfolio: suggest at least three projects of increasing difficulty, with features and skills demonstrated.",
            "5. Placement preparation: coding/problem-solving, aptitude, CS fundamentals, technical interviews, and HR interviews.",
            "6. Resume and profile: practical resume, GitHub, LinkedIn, and project presentation guidance.",
            "7. Weekly timetable: distribute the available " + weeklyHours + " hours across learning, practice, projects, and revision.",
            "8. Progress milestones: measurable goals for the next 30, 60, and 90 days.",
            "9. Job-readiness checklist: explain how the student can assess readiness for internships and placements.",
            "",
            "Adapt expectations to the student's current engineering year. For a first-year student, prioritise programming fundamentals, mathematics, communication, and consistent project practice; do not create unnecessary pressure to apply immediately.",
            "Use clear headings, numbered steps, practical examples, and simple language. Explain unfamiliar technical terms briefly.",
            "Be realistic. Do not guarantee jobs, salaries, internships, or placement outcomes. Do not invent the student's qualifications or claim that company requirements are universal.",
            "Finish with three concrete actions the student can start this week."
        ].join("\n");

        generateCareerPlanBtn.disabled = true;
        generateCareerPlanBtn.textContent = "Generating your roadmap...";
        status.textContent = "Nexus AI is analysing your career profile...";
        resultCard.hidden = true;

        try {
            const response = await fetch(`${API_URL}/api/student/ai/chat`, {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${sessionStorage.getItem("token")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    message: prompt,
                    searchQuery: (
                        "Career roadmap skills gap learning projects aptitude coding technical interviews resume placement preparation " +
                        target
                    ).slice(0, 999)
                })
            });

            const result = await response.json().catch(() => ({}));

            if (response.status === 401) {
                sessionStorage.clear();
                alert("Your login session has expired. Please log in again.");
                window.location.replace("index.html");
                return;
            }

            if (!response.ok || !result.success || !result.answer) {
                throw new Error(result.message || "Could not generate your career roadmap.");
            }

            answer.textContent = result.answer;
            resultCard.hidden = false;
            status.textContent = "Your personalised career roadmap is ready.";

        } catch (error) {
            console.error("Nexus AI Career Guidance error:", error);
            status.textContent = error.message ||
                "Unable to generate your career roadmap. Please try again.";
        } finally {
            generateCareerPlanBtn.disabled = false;
            generateCareerPlanBtn.textContent = "✦ Generate my career roadmap";
        }
    }

    generateCareerPlanBtn.addEventListener("click", generateCareerRoadmap);


    // Career centre: independent tab navigation
    const careerTabs = document.querySelectorAll("#careerTabs [data-tab]");
    const careerSections = document.querySelectorAll("[data-section]");

    careerTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const selected = tab.dataset.tab;

            careerTabs.forEach(item => {
                const active = item === tab;
                item.classList.toggle("active", active);
                item.setAttribute("aria-pressed", String(active));
            });

            careerSections.forEach(section => {
                const active = section.dataset.section === selected;
                section.hidden = !active;
                section.classList.toggle("active", active);
            });
        });
    });

    // Resume builder: update the preview safely using textContent
    const resumeFields = [
        ["resumeName", "previewName", "Your Name"],
        ["resumeEmail", "previewContact", "Email"],
        ["resumePhone", "previewContact", "Phone"],
        ["resumeLocation", "previewContact", "Location"],
        ["resumeSummary", "previewSummary", "Add a short professional summary."],
        ["resumeEducation", "previewEducation", "Add your education details."],
        ["resumeSkills", "previewSkills", "Add your technical and soft skills."],
        ["resumeProjects", "previewProjects", "Add your projects and achievements."],
        ["resumeLinks", "previewLinks", "Add your GitHub or LinkedIn links."]
    ];

    function updateResumePreview() {
        const name = $("resumeName");
        const previewName = $("previewName");
        if (previewName) {
            previewName.textContent = name && name.value.trim()
                ? name.value.trim()
                : "Your Name";
        }

        const contact = [
            $("resumeEmail")?.value.trim(),
            $("resumePhone")?.value.trim(),
            $("resumeLocation")?.value.trim()
        ].filter(Boolean);

        if ($("previewContact")) {
            $("previewContact").textContent = contact.join(" | ") || "Email | Phone | Location";
        }

        [
            ["resumeSummary", "previewSummary", "Add a short professional summary."],
            ["resumeEducation", "previewEducation", "Add your education details."],
            ["resumeSkills", "previewSkills", "Add your technical and soft skills."],
            ["resumeProjects", "previewProjects", "Add your projects and achievements."],
            ["resumeLinks", "previewLinks", "Add your GitHub or LinkedIn links."]
        ].forEach(([fieldId, previewId, fallback]) => {
            const field = $(fieldId);
            const preview = $(previewId);
            if (preview) {
                preview.textContent = field && field.value.trim()
                    ? field.value.trim()
                    : fallback;
            }
        });
    }

    resumeFields.forEach(([fieldId]) => {
        const field = $(fieldId);
        if (field) {
            field.addEventListener("input", updateResumePreview);
        }
    });

    $("updateResumePreview")?.addEventListener("click", updateResumePreview);
    $("printResumeBtn")?.addEventListener("click", () => {
        updateResumePreview();
        window.print();
    });
    updateResumePreview();

    // Placement tracker: share progress with the existing placement roadmap
    const PLACEMENT_STORAGE_KEY = "campusos_placement_progress_v1";

    const placementRoadmaps = [
        {
            title: "Aptitude Preparation",
            tasks: [
                "Practise quantitative aptitude",
                "Complete logical reasoning exercises",
                "Improve verbal ability",
                "Attempt a timed aptitude mock test"
            ]
        },
        {
            title: "Coding Preparation",
            tasks: [
                "Revise programming fundamentals",
                "Practise arrays and strings",
                "Solve basic data structure problems",
                "Complete a timed coding practice test"
            ]
        },
        {
            title: "Technical Preparation",
            tasks: [
                "Revise OOP and programming concepts",
                "Study DBMS and SQL fundamentals",
                "Revise operating systems and computer networks",
                "Practise explaining your projects"
            ]
        },
        {
            title: "HR Interview Preparation",
            tasks: [
                "Prepare your self-introduction",
                "Practise common HR interview questions",
                "Prepare examples of teamwork and problem-solving",
                "Complete a mock HR interview"
            ]
        },
        {
            title: "Resume and Profile",
            tasks: [
                "Prepare or update your student resume",
                "Organise your GitHub projects",
                "Update your LinkedIn profile",
                "Prepare a project demonstration"
            ]
        }
    ];

    let placementProgress = {};

    try {
        const saved = JSON.parse(localStorage.getItem(PLACEMENT_STORAGE_KEY) || "{}");
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
            placementProgress = saved;
        }
    } catch (error) {
        console.warn("Could not read placement progress:", error);
    }

    function renderPlacementTracker() {
        const container = $("careerTrackerContent");
        if (!container) return;

        container.replaceChildren();

        placementRoadmaps.forEach((roadmap, sectionIndex) => {
            const card = document.createElement("section");
            card.className = "career-tracker-card";

            const heading = document.createElement("h3");
            heading.textContent = roadmap.title;
            card.appendChild(heading);

            roadmap.tasks.forEach((task, taskIndex) => {
                const taskId = `placement-${sectionIndex}-${taskIndex}`;
                const label = document.createElement("label");
                label.className = "career-tracker-task";

                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.checked = placementProgress[taskId] === true;
                checkbox.addEventListener("change", () => {
                    placementProgress[taskId] = checkbox.checked;
                    savePlacementProgress();
                    updatePlacementSummary();
                });

                const text = document.createElement("span");
                text.textContent = task;

                label.append(checkbox, text);
                card.appendChild(label);
            });

            container.appendChild(card);
        });

        updatePlacementSummary();
    }

    function savePlacementProgress() {
        try {
            localStorage.setItem(
                PLACEMENT_STORAGE_KEY,
                JSON.stringify(placementProgress)
            );
            const status = $("careerTrackerStatus");
            if (status) status.textContent = "Your placement progress has been saved.";
        } catch (error) {
            console.error("Could not save placement progress:", error);
            const status = $("careerTrackerStatus");
            if (status) status.textContent = "Unable to save progress. Check browser storage.";
        }
    }

    function updatePlacementSummary() {
        const total = placementRoadmaps.reduce(
            (sum, roadmap) => sum + roadmap.tasks.length, 0
        );
        const completed = Object.values(placementProgress)
            .filter(value => value === true).length;
        const percentage = Math.round((completed / total) * 100);

        if ($("careerTrackerPercentage")) {
            $("careerTrackerPercentage").textContent = percentage + "%";
        }
        if ($("careerTrackerCompleted")) {
            $("careerTrackerCompleted").textContent =
                completed + " / " + total + " completed";
        }
        if ($("careerTrackerProgressBar")) {
            $("careerTrackerProgressBar").style.width = percentage + "%";
            $("careerTrackerProgressBar").setAttribute("aria-valuenow", String(percentage));
        }
    }

    $("careerResetProgress")?.addEventListener("click", () => {
        if (!confirm("Are you sure you want to reset all placement preparation progress?")) {
            return;
        }

        placementProgress = {};
        savePlacementProgress();
        renderPlacementTracker();

        const status = $("careerTrackerStatus");
        if (status) status.textContent = "Your placement progress has been reset.";
    });

    renderPlacementTracker();

})();
