import { auth } from "./firebase.js";
import { onAuthStateChanged } from
    "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const HEALTH_URL =
    "https://campusos-backend-be2r.onrender.com/api/health";
const WORKFLOW_URL =
    "https://api.github.com/repos/Prajwalchakkadi/CampusOS/actions/workflows/campusos-cloud-monitor.yml/runs?per_page=10";

const accessMessage = document.getElementById("accessMessage");
const dashboardContent = document.getElementById("dashboardContent");
const refreshButton = document.getElementById("refreshButton");

let authorized = false;

function setText(id, value) {
    document.getElementById(id).textContent = value;
}

function formatDate(value) {
    if (!value) return "Not available";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "Not available"
        : date.toLocaleString();
}

function statusLabel(run) {
    if (run.status !== "completed") {
        return { label: run.status || "Unknown", className: "pending" };
    }
    if (run.conclusion === "success") {
        return { label: "Success", className: "success" };
    }
    return {
        label: run.conclusion || "Failed",
        className: "failure"
    };
}

async function checkHealth() {
    setText("healthStatus", "Checking...");
    setText("healthDetail", "Connecting to production backend");
    setText("healthMessage", "Checking live backend...");
    setText("responseTime", "—");

    const started = performance.now();

    try {
        const response = await fetch(HEALTH_URL, {
            method: "GET",
            cache: "no-store",
            signal: AbortSignal.timeout(30000)
        });
        const elapsed = Math.round(performance.now() - started);
        const data = await response.json();

        const healthy = response.ok &&
            data.success === true &&
            data.message === "CampusOS Backend is running!";

        setText("responseTime", `${elapsed} ms`);
        setText("lastChecked", `Checked: ${new Date().toLocaleString()}`);

        if (healthy) {
            setText("healthStatus", "Healthy");
            setText("healthDetail", `HTTP ${response.status}`);
            setText("healthMessage",
                "Backend is responding with the expected health response.");
        } else {
            setText("healthStatus", "Unhealthy");
            setText("healthDetail", `HTTP ${response.status}`);
            setText("healthMessage",
                "The backend response did not match the expected health result.");
        }
    } catch (error) {
        setText("healthStatus", "Unavailable");
        setText("healthDetail", "Connection failed");
        setText("healthMessage", error.message || "Health check failed.");
        setText("lastChecked", `Checked: ${new Date().toLocaleString()}`);
    }
}

async function checkInfrastructure() {
    setText("firestoreStatus", "Checking...");
    setText("firestoreDetail", "Connecting to Firestore");
    setText("firestoreMessage", "Running secure administrator diagnostic...");

    try {
        const user = auth.currentUser;
        if (!user) throw new Error("Administrator session unavailable.");

        const token = await user.getIdToken();

        const response = await fetch(
            "https://campusos-backend-be2r.onrender.com/api/admin/infrastructure/health",
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${token}`
                },
                cache: "no-store",
                signal: AbortSignal.timeout(15000)
            }
        );

        const data = await response.json();
        const firestore = data.services?.firestore;

        setText("firestoreLastChecked",
            `Checked: ${formatDate(data.checkedAt || new Date().toISOString())}`);

        if (!response.ok || data.success !== true || !firestore) {
            setText("firestoreStatus", "Unavailable");
            setText("firestoreDetail", `HTTP ${response.status}`);
            setText("firestoreMessage",
                data.message || "Firestore diagnostic was unsuccessful.");
            setText("backendUptime", "Unavailable");
            return;
        }

        setText("firestoreStatus", firestore.status);
        setText("firestoreDetail",
            `${firestore.responseTimeMs} ms response time`);
        setText("firestoreMessage",
            "Authenticated Firestore connectivity check completed successfully.");
        setText("backendUptime",
            `${Math.floor(data.uptimeSeconds / 60)} min`);
    } catch (error) {
        setText("firestoreStatus", "Unavailable");
        setText("firestoreDetail", "Diagnostic failed");
        setText("firestoreMessage",
            error.message || "Unable to complete infrastructure diagnostic.");
        setText("firestoreLastChecked",
            `Checked: ${new Date().toLocaleString()}`);
        setText("backendUptime", "Unavailable");
    }
}

async function loadWorkflowRuns() {
    const rows = document.getElementById("workflowRows");
    setText("workflowMessage", "Loading GitHub Actions history...");
    rows.innerHTML = "<tr><td colspan='5'>Loading...</td></tr>";

    try {
        const response = await fetch(WORKFLOW_URL, {
            headers: {
                "Accept": "application/vnd.github+json"
            },
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error(`GitHub API returned HTTP ${response.status}`);
        }

        const data = await response.json();
        const runs = Array.isArray(data.workflow_runs)
            ? data.workflow_runs
            : [];

        setText("runCount", String(runs.length));

        const completed = runs.filter(run => run.status === "completed");
        const successful = completed.filter(
            run => run.conclusion === "success"
        );
        const rate = completed.length
            ? Math.round(successful.length / completed.length * 100)
            : null;

        setText("successRate",
            rate === null ? "—" : `${rate}%`);
        setText("workflowMessage",
            `Showing ${runs.length} recent runs. Success rate is based only on ${completed.length} completed runs in this sample.`);

        rows.replaceChildren();

        if (!runs.length) {
            rows.innerHTML =
                "<tr><td colspan='5'>No workflow runs found.</td></tr>";
            return;
        }

        for (const run of runs) {
            const tr = document.createElement("tr");
            const status = statusLabel(run);

            const name = document.createElement("td");
            const runLink = document.createElement("a");
            runLink.href = run.html_url;
            runLink.target = "_blank";
            runLink.rel = "noopener noreferrer";
            runLink.textContent = `#${run.run_number}`;
            name.append(runLink);

            const statusCell = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = `status ${status.className}`;
            badge.textContent = status.label;
            statusCell.append(badge);

            const trigger = document.createElement("td");
            trigger.textContent = run.event || "Unknown";

            const started = document.createElement("td");
            started.textContent = formatDate(run.run_started_at || run.created_at);

            const report = document.createElement("td");
            const artifactLink = document.createElement("a");
            artifactLink.href = run.html_url;
            artifactLink.target = "_blank";
            artifactLink.rel = "noopener noreferrer";
            artifactLink.textContent = "Open run ↗";
            report.append(artifactLink);

            tr.append(name, statusCell, trigger, started, report);
            rows.append(tr);
        }
    } catch (error) {
        setText("runCount", "—");
        setText("successRate", "—");
        setText("workflowMessage",
            `Unable to load GitHub Actions history: ${error.message}`);
        rows.innerHTML =
            "<tr><td colspan='5'>History is currently unavailable. Open GitHub Actions directly to inspect runs.</td></tr>";
    }
}

async function refreshDashboard() {
    if (!authorized) return;

    refreshButton.disabled = true;
    refreshButton.textContent = "Refreshing...";

    try {
        await Promise.allSettled([
            checkHealth(),
            checkInfrastructure(),
            loadWorkflowRuns()
        ]);
    } finally {
        refreshButton.disabled = false;
        refreshButton.textContent = "↻ Refresh";
    }
}

refreshButton.addEventListener("click", refreshDashboard);

onAuthStateChanged(auth, async user => {
    authorized = false;
    dashboardContent.hidden = true;

    if (!user) {
        accessMessage.textContent =
            "Administrator sign-in required. Open the main CampusOS admin dashboard and sign in first.";
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
            accessMessage.textContent =
                "Access denied. This page is restricted to authorized CampusOS administrators.";
            return;
        }

        authorized = true;
        accessMessage.hidden = true;
        dashboardContent.hidden = false;
        await refreshDashboard();
    } catch (error) {
        accessMessage.textContent =
            `Unable to verify administrator access: ${error.message}`;
    }
});
