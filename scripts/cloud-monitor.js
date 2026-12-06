const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");

const healthUrl =
  process.env.HEALTH_URL ||
  "https://campusos-backend-be2r.onrender.com/api/health";

const reportDirectory = path.join(process.cwd(), "monitoring-reports");

async function main() {
  const startedAt = new Date().toISOString();
  const attempts = [];
  let healthy = false;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const start = performance.now();
    let httpStatus = null;
    let error = null;
    let responseData = null;

    try {
      const response = await fetch(healthUrl, {
        signal: AbortSignal.timeout(120000),
        redirect: "follow"
      });

      httpStatus = response.status;

      const body = await response.text();

      try {
        responseData = JSON.parse(body);
      } catch {
        error = "Invalid JSON response";
      }

      if (
        response.ok &&
        responseData?.success === true &&
        responseData?.message === "CampusOS Backend is running!"
      ) {
        healthy = true;
      } else if (!error) {
        error = "Unexpected HTTP status or health response";
      }
    } catch (err) {
      error = err.message;
    }

    const responseTimeMs = Math.round(performance.now() - start);

    attempts.push({
      attempt,
      timestamp: new Date().toISOString(),
      httpStatus,
      responseTimeMs,
      success: healthy,
      error
    });

    console.log(
      `Attempt ${attempt}: HTTP ${httpStatus ?? "N/A"}, ${responseTimeMs} ms`
    );

    if (healthy) break;

    if (attempt < 3) {
      await new Promise(resolve => setTimeout(resolve, 15000));
    }
  }

  const report = {
    project: "CampusOS",
    checkStartedAt: startedAt,
    checkCompletedAt: new Date().toISOString(),
    healthUrl,
    status: healthy ? "Healthy" : "Unhealthy",
    totalAttempts: attempts.length,
    averageResponseTimeMs: Math.round(
      attempts.reduce((sum, item) => sum + item.responseTimeMs, 0) /
      attempts.length
    ),
    attempts,
    commit: process.env.GITHUB_SHA || "local",
    workflowRun: process.env.GITHUB_RUN_ID || "local"
  };

  fs.mkdirSync(reportDirectory, { recursive: true });

  const filename = `cloud-monitor-${startedAt.replace(/[:.]/g, "-")}.json`;
  const reportPath = path.join(reportDirectory, filename);

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");

  console.log(`Monitoring report saved: ${reportPath}`);
  console.log(`Final status: ${report.status}`);

  if (!healthy) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("Monitoring script error:", error);
  process.exitCode = 1;
});
