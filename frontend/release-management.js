import { auth } from "./firebase.js";
import { onAuthStateChanged } from
    "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const REPO = "https://api.github.com/repos/Prajwalchakkadi/CampusOS";
const ENDPOINTS = {
    docker: `${REPO}/actions/workflows/campusos-container-ci.yml/runs?per_page=10`,
    backend: `${REPO}/actions/workflows/campusos-backend-ci.yml/runs?per_page=10`,
    releases: `${REPO}/releases?per_page=10`,
    tags: `${REPO}/tags?per_page=10`
};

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
    return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function statusInfo(run) {
    if (run.status !== "completed") {
        return { label: run.status || "Unknown", className: "pending" };
    }
    if (run.conclusion === "success") {
        return { label: "Success", className: "success" };
    }
    return { label: run.conclusion || "Failed", className: "failure" };
}

async function getJson(url) {
    const response = await fetch(url, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store"
    });
    if (!response.ok) {
        throw new Error(`GitHub API returned HTTP ${response.status}`);
    }
    return response.json();
}

function makeCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value || "Not available";
    return cell;
}

function makeLink(url, label) {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = label;
    return link;
}

function makeStatus(run) {
    const info = statusInfo(run);
    const badge = document.createElement("span");
    badge.className = `status ${info.className}`;
    badge.textContent = info.label;
    const cell = document.createElement("td");
    cell.append(badge);
    return cell;
}

function renderWorkflowRuns(runs, tableId, messageId, type) {
    const rows = document.getElementById(tableId);
    rows.replaceChildren();

    if (!runs.length) {
        const row = document.createElement("tr");
        const cell = makeCell("No workflow runs found.");
        cell.colSpan = 6;
        row.append(cell);
        rows.append(row);
        setText(messageId, `No ${type} workflow runs found yet.`);
        return;
    }

    for (const run of runs) {
        const row = document.createElement("tr");
        const runCell = document.createElement("td");
        runCell.append(makeLink(run.html_url, `#${run.run_number}`));

        const detailsCell = document.createElement("td");
        detailsCell.append(makeLink(run.html_url, "Open run ↗"));

        row.append(
            runCell,
            makeStatus(run),
            makeCell(run.head_branch),
            makeCell((run.head_sha || "").slice(0, 7)),
            makeCell(formatDate(run.run_started_at || run.created_at)),
            detailsCell
        );
        rows.append(row);
    }

    setText(messageId, `Showing ${runs.length} recent ${type} workflow runs.`);
}

async function loadDocker() {
    setText("dockerMessage", "Loading Docker workflow history...");
    const data = await getJson(ENDPOINTS.docker);
    const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
    setText("dockerCount", String(runs.length));
    renderWorkflowRuns(runs, "dockerRows", "dockerMessage", "Docker build and publish");

    const latest = runs.find(run =>
        run.status === "completed" && run.conclusion === "success"
    );
    if (!latest) {
        setText("latestDocker", "No successful Docker image publish found in the recent runs.");
        return;
    }

    setText(
        "latestDocker",
        `Run #${latest.run_number} · Commit ${(latest.head_sha || "").slice(0, 7)} · ${formatDate(latest.updated_at || latest.created_at)} · `
    );
    document.getElementById("latestDocker").append(
        makeLink(latest.html_url, "Open successful workflow ↗")
    );
}

async function loadBackend() {
    setText("backendMessage", "Loading backend CI history...");
    const data = await getJson(ENDPOINTS.backend);
    const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
    setText("backendCount", String(runs.length));
    renderWorkflowRuns(runs, "backendRows", "backendMessage", "backend CI");
}

async function loadReleases() {
    setText("releaseMessage", "Loading GitHub releases...");
    const releases = await getJson(ENDPOINTS.releases);
    const rows = document.getElementById("releaseRows");
    rows.replaceChildren();
    setText("releaseCount", String(releases.length));

    if (!releases.length) {
        setText("releaseMessage", "No published releases yet. Use Create GitHub release to publish your first version.");
        const row = document.createElement("tr");
        row.append(makeCell("No published releases yet."));
        rows.append(row);
        return;
    }

    setText("releaseMessage", `Showing ${releases.length} recent published releases.`);
    for (const release of releases) {
        const row = document.createElement("tr");
        const tagCell = document.createElement("td");
        tagCell.textContent = release.tag_name || "Untitled tag";
        const nameCell = makeCell(release.name);
        const dateCell = makeCell(formatDate(release.published_at));
        const typeCell = makeCell(release.prerelease ? "Pre-release" : "Stable");
        const linkCell = document.createElement("td");
        linkCell.append(makeLink(release.html_url, "View release ↗"));
        row.append(tagCell, nameCell, dateCell, typeCell, linkCell);
        rows.append(row);
    }
}

async function loadTags() {
    setText("tagMessage", "Loading Git tags...");
    const tags = await getJson(ENDPOINTS.tags);
    const rows = document.getElementById("tagRows");
    rows.replaceChildren();
    setText("tagCount", String(tags.length));

    if (!tags.length) {
        setText("tagMessage", "No Git tags found yet. Tags can be created when preparing a versioned release.");
        const row = document.createElement("tr");
        row.append(makeCell("No repository tags yet."));
        rows.append(row);
        return;
    }

    setText("tagMessage", `Showing ${tags.length} recent repository tags.`);
    for (const tag of tags) {
        const row = document.createElement("tr");
        const nameCell = makeCell(tag.name);
        const sha = tag.commit?.sha || "";
        const commitCell = makeCell(sha.slice(0, 7));
        const linkCell = document.createElement("td");
        if (sha) {
            linkCell.append(makeLink(
                `https://github.com/Prajwalchakkadi/CampusOS/commit/${encodeURIComponent(sha)}`,
                "View commit ↗"
            ));
        } else {
            linkCell.textContent = "Not available";
        }
        row.append(nameCell, commitCell, linkCell);
        rows.append(row);
    }
}

async function refreshDashboard() {
    if (!authorized) return;
    refreshButton.disabled = true;
    refreshButton.textContent = "Refreshing...";

    const tasks = [
        ["Docker history", loadDocker],
        ["Backend CI history", loadBackend],
        ["GitHub releases", loadReleases],
        ["Git tags", loadTags]
    ];

    const results = await Promise.allSettled(
        tasks.map(([, task]) => task())
    );

    results.forEach((result, index) => {
        if (result.status === "rejected") {
            const names = ["docker", "backend", "release", "tag"];
            const messages = ["dockerMessage", "backendMessage", "releaseMessage", "tagMessage"];
            setText(messages[index], `${tasks[index][0]} unavailable: ${result.reason?.message || "Request failed"}`);
            setText(`${names[index]}Count`, "—");
        }
    });

    refreshButton.disabled = false;
    refreshButton.textContent = "↻ Refresh";
}

refreshButton.addEventListener("click", refreshDashboard);

onAuthStateChanged(auth, async user => {
    authorized = false;
    dashboardContent.hidden = true;
    accessMessage.hidden = false;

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
