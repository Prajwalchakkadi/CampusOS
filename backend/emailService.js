"use strict";

// CampusOS email delivery through Resend HTTPS API.
// Uses Node.js built-in fetch; no additional package required.

function getSender(name) {
    const configured = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev";
    const match = configured.match(/<([^>]+)>/);
    const address = match ? match[1].trim() : configured.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        throw new Error("Invalid RESEND_FROM_EMAIL configuration.");
    }

    return `"${name}" <${address}>`;
}

// Compatible with existing transporter.sendMail() callers.
const transporter = {
    async sendMail(options = {}) {
        const apiKey = process.env.RESEND_API_KEY;

        if (!apiKey) {
            throw new Error("RESEND_API_KEY is not configured.");
        }

        if (!options.to || !options.subject || (!options.text && !options.html)) {
            throw new Error("Email recipient, subject, and message are required.");
        }

        const payload = {
            from: options.from || getSender("CampusOS"),
            to: Array.isArray(options.to) ? options.to : [options.to],
            subject: options.subject
        };

        if (options.text) payload.text = options.text;
        if (options.html) payload.html = options.html;

        const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(15000)
        });

        let result = {};
        try {
            result = await response.json();
        } catch {
            // Keep the error message safe if the API returns non-JSON.
        }

        if (!response.ok) {
            const reason = result.message || result.error || `HTTP ${response.status}`;
            throw new Error(`Resend email failed: ${reason}`);
        }

        return {
            messageId: result.id,
            response: "Email accepted by Resend"
        };
    }
};

// Student and teacher password setup email.
async function sendPasswordSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Admin"),
        to: email,
        subject: "Activate your CampusOS student account",
        text: `Your student account has been approved.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your college administrator.`
    });
}

// Parent account activation email.
async function sendParentSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Parents"),
        to: email,
        subject: "Activate your CampusOS Parent account",
        text: `Your CampusOS Parent account has been created by your college administrator.

Open this secure link to set your password:
${link}

After setting your password, select Parent on the CampusOS login page.

If you did not expect this email, please contact your college administrator.`
    });
}

// Library Admin activation email.
async function sendLibraryAdminSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Library"),
        to: email,
        subject: "Activate your CampusOS Library Admin account",
        text: `Your CampusOS Library Admin account has been created.

Open this secure link to set your password:
${link}

You can use your credentials to access the separate Library Admin Portal.

If you did not expect this email, please contact your college administrator.`
    });
}

// Bus Admin activation email.
async function sendBusAdminSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Transport"),
        to: email,
        subject: "Activate your CampusOS Bus Admin account",
        text: `Your CampusOS Bus Admin account has been created.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your college administrator.`
    });
}

// Main Hostel Warden activation email.
async function sendHostelWardenSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Hostel Management"),
        to: email,
        subject: "Activate your CampusOS Main Hostel Warden account",
        text: `Your CampusOS Main Hostel Warden account has been created by the Main CampusOS Administrator.

Open this secure link to set your password:
${link}

The Main Hostel Warden manages the entire CampusOS Hostel Management system.

If you did not expect this email, please contact your college administrator.`
    });
}

// Bus Driver activation email.
async function sendBusDriverSetupEmail(email, link) {
    return transporter.sendMail({
        from: getSender("CampusOS Transport"),
        to: email,
        subject: "Activate your CampusOS Bus Driver account",
        text: `Your CampusOS Bus Driver account has been created.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your Bus Admin.`
    });
}

// Student registration email verification OTP.
async function sendRegistrationOtpEmail(email, otp) {
    return transporter.sendMail({
        from: getSender("CampusOS Registration"),
        to: email,
        subject: "Your CampusOS registration verification code",
        text: `Your CampusOS email verification code is: ${otp}

This code expires in 5 minutes. Do not share it with anyone.

If you did not request this code, you can ignore this email.`
    });
}

module.exports = {
    transporter,
    sendPasswordSetupEmail,
    sendParentSetupEmail,
    sendLibraryAdminSetupEmail,
    sendBusAdminSetupEmail,
    sendHostelWardenSetupEmail,
    sendBusDriverSetupEmail,
    sendRegistrationOtpEmail
};
