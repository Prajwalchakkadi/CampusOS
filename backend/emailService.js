"use strict";

// CampusOS email delivery through Gmail SMTP.
const nodemailer = require("nodemailer");

function getSender(name) {
    const address = (process.env.GMAIL_USER || "").trim();

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(address)) {
        throw new Error("GMAIL_USER is not configured correctly.");
    }

    return `"${name}" <${address}>`;
}

// Compatible with existing transporter.sendMail() callers.
const transporter = {
    async sendMail(options = {}) {
        const user = (process.env.GMAIL_USER || "").trim();
        const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/[[:space:]]+/g, "");

        if (!user || !pass) {
            throw new Error("GMAIL_USER or GMAIL_APP_PASSWORD is not configured.");
        }

        if (!options.to || !options.subject || (!options.text && !options.html)) {
            throw new Error("Email recipient, subject, and message are required.");
        }

        const mailer = nodemailer.createTransport({
            host: "smtp.gmail.com",
            port: 465,
            secure: true,
            auth: { user, pass },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000
        });

        try {
            return await mailer.sendMail(options);
        } finally {
            mailer.close();
        }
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
