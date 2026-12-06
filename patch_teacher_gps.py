from pathlib import Path
from datetime import datetime
import shutil, re, sys

hp = Path("frontend/teacher-dashboard.html")
jp = Path("frontend/teacher-dashboard.js")
sp = Path("backend/server.js")

html, js, server = hp.read_text(), jp.read_text(), sp.read_text()

# Find exact frontend block
attendance_pos = js.find("const attendance = document.createElement")
card_start = js.find("card.append(", attendance_pos)
card_end = js.find("sessionsList.appendChild(card);", card_start)

if min(attendance_pos, card_start, card_end) < 0:
    sys.exit("STOP: Expected teacher session card block not found. No changes made.")

# Check backend QR generation and student session route
if 'const qrToken = crypto.randomBytes(32).toString("hex");' not in server:
    sys.exit("STOP: Expected backend QR token line not found. No changes made.")

if '"/api/student/attendance/sessions"' not in server:
    sys.exit("STOP: Student session route not found. No changes made.")

if '"/api/teacher/sessions"' not in server:
    sys.exit("STOP: Teacher session route not found. No changes made.")

# Backup before editing
backup = Path("backups/qr-free-attendance") / datetime.now().strftime("%Y%m%d-%H%M%S")
backup.mkdir(parents=True, exist_ok=True)
for p in (hp, jp, sp):
    shutil.copy2(p, backup / (p.name + ".bak"))

# HTML wording; all original IDs and form fields remain unchanged
for old, new in {
    "QR Attendance Generator": "GPS Classroom Attendance",
    "Create a temporary QR code for a lecture or laboratory session.": "Start a classroom attendance session using the administrator-registered venue.",
    "GENERATE ATTENDANCE QR": "START ATTENDANCE SESSION",
    "Generated QR codes and student scan counts.": "GPS sessions, verification progress and student counts.",
}.items():
    html = html.replace(old, new)

html = html.replace(
    "This is a reference count only. Attendance is recorded only after student QR, classroom GPS, face matching and liveness verification.",
    "This is a reference count only. GPS verification does not mark attendance. Attendance remains disabled until face identity and liveness verification are implemented and validated."
)

# Replace session card QR display with GPS session details and close control
new_card = '''
            status.textContent = session.status === "Closed"
                ? "CLOSED"
                : (isExpired ? "EXPIRED" : "ACTIVE");

            if (isExpired || session.status === "Closed") {
                status.classList.add("expired");
            }

            attendance.textContent =
                `Student verifications: ${Number(session.attendanceCount || 0)}`;

            const expiry = document.createElement("p");
            expiry.textContent = `Session expires: ${formatDate(session.expiresAt)}`;

            card.append(title, type, room, created, status, attendance, expiry);

            if (!isExpired && session.status !== "Closed") {
                const closeButton = document.createElement("button");
                closeButton.type = "button";
                closeButton.textContent = "CLOSE SESSION";

                closeButton.addEventListener("click", async () => {
                    if (!confirm("Close this classroom attendance session?")) return;

                    closeButton.disabled = true;
                    try {
                        const response = await fetch(
                            `${API_URL}/api/teacher/sessions/${encodeURIComponent(session.id)}/close`,
                            {
                                method: "POST",
                                headers: { Authorization: `Bearer ${token}` }
                            }
                        );

                        const result = await response.json();
                        if (!response.ok) {
                            throw new Error(result.message || "Could not close session.");
                        }

                        sessionMessage.textContent = "Classroom session closed.";
                        await loadTeacherDashboard();
                    } catch (error) {
                        sessionMessage.textContent = error.message;
                        closeButton.disabled = false;
                    }
                });

                card.appendChild(closeButton);
            }

            sessionsList.appendChild(card);
'''
js = js[:card_start] + new_card + js[card_end + len("sessionsList.appendChild(card);"):]

# Remove QR countdown call and interval
js = re.sub(
    r'\s*updateCountdowns\(\);\s*countdownInterval\s*=\s*setInterval\(updateCountdowns,\s*1000\);',
    '',
    js,
    count=1
)

# Remove the QR countdown function
js = re.sub(
    r'// UPDATE QR EXPIRY COUNTDOWN[\s\S]*?(?=// REFRESH)',
    '',
    js,
    count=1
)

js = js.replace("GENERATING QR...", "STARTING SESSION...")
js = js.replace("＋ GENERATE ATTENDANCE QR", "START ATTENDANCE SESSION")
js = js.replace("GENERATE ATTENDANCE QR", "START ATTENDANCE SESSION")

# Backend: remove only QR-specific lines; preserve createdAt and expiresAt
server = server.replace('const QRCode = require("qrcode");\n', '')
server = server.replace('            const qrToken = crypto.randomBytes(32).toString("hex");\n', '')

server = re.sub(
    r'\s*const qrPayload = JSON\.stringify\(\{\s*sessionId,\s*qrToken\s*\}\);\s*const qrCodeDataUrl = await QRCode\.toDataURL\(qrPayload\);',
    '',
    server,
    count=1
)

server = server.replace('                qrToken,\n', '')
server = server.replace('                qrCodeDataUrl,\n', '')
server = server.replace('                    qrCodeDataUrl: session.qrCodeDataUrl,\n', '')
server = server.replace('Firestore attendance QR created:', 'Firestore GPS attendance session created:')
server = server.replace('Attendance QR created!', 'Classroom attendance session created!')

# Teacher session history: omit QR data and honor closed status
server = server.replace('                    qrCodeDataUrl: session.qrCodeDataUrl,\n', '')
server = server.replace(
    'status: expired ? "Expired" : "Active",',
    'status: session.status === "Closed" ? "Closed" : (expired ? "Expired" : "Active"),'
)

# Insert teacher-owned close endpoint before student sessions endpoint
marker = 'app.get(\n    "/api/student/attendance/sessions",'
if marker not in server:
    sys.exit("STOP: Could not find student sessions route insertion point. No changes made.")

close_route = '''app.post(
    "/api/teacher/sessions/:sessionId/close",
    authenticateToken,
    requireRole("Teacher"),
    async (req, res) => {
        try {
            const ref = db.collection("teacherAttendanceSessions").doc(String(req.params.sessionId));
            const snapshot = await ref.get();

            if (!snapshot.exists) {
                return res.status(404).json({ success: false, message: "Session not found." });
            }

            const session = snapshot.data();

            if (String(session.teacherId) !== String(req.user.sub)) {
                return res.status(403).json({ success: false, message: "You cannot close another teacher's session." });
            }

            if (session.status === "Closed") {
                return res.json({ success: true, message: "Session is already closed." });
            }

            await ref.update({
                status: "Closed",
                closedAt: new Date().toISOString()
            });

            return res.json({ success: true, message: "Classroom session closed." });
        } catch (error) {
            console.error("Teacher session close error:", error);
            return res.status(500).json({ success: false, message: "Unable to close session." });
        }
    }
);

'''
server = server.replace(marker, close_route + marker, 1)

# Guard checks before writing
if "QRCode.toDataURL" in server:
    sys.exit("STOP: QR generation remains in backend. No changes written.")
if "qrCodeDataUrl" in js:
    sys.exit("STOP: QR image rendering remains in frontend. No changes written.")
if "const createdAt = new Date();" not in server or "const expiresAt = new Date(" not in server:
    sys.exit("STOP: Session timestamps were not preserved. No changes written.")

hp.write_text(html)
jp.write_text(js)
sp.write_text(server)

print("PATCH APPLIED")
print("Backup directory:", backup)
