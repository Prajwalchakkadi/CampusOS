const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD
    }
});

// Existing student and teacher password setup email.
async function sendPasswordSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Admin" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS student account",
        text: `Your student account has been approved.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your college administrator.`
    });
}

// Separate Parent account activation email.
async function sendParentSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Parents" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS Parent account",
        text: `Your CampusOS Parent account has been created by your college administrator.

Open this secure link to set your password:
${link}

After setting your password, select Parent on the CampusOS login page.

If you did not expect this email, please contact your college administrator.`
    });
}

// Separate Library Admin activation email.
async function sendLibraryAdminSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Library" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS Library Admin account",
        text: `Your CampusOS Library Admin account has been created.

Open this secure link to set your password:
${link}

You can use your credentials to access the separate Library Admin Portal.

If you did not expect this email, please contact your college administrator.`
    });
}

// Separate Bus Admin activation email.
async function sendBusAdminSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Transport" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS Bus Admin account",
        text: `Your CampusOS Bus Admin account has been created.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your college administrator.`
    });
}

// Separate Main Hostel Warden activation email.
async function sendHostelWardenSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Hostel Management" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS Main Hostel Warden account",
        text: `Your CampusOS Main Hostel Warden account has been created by the Main CampusOS Administrator.

Open this secure link to set your password:
${link}

The Main Hostel Warden manages the entire CampusOS Hostel Management system.

If you did not expect this email, please contact your college administrator.`
    });
}

// Separate Bus Driver activation email.
async function sendBusDriverSetupEmail(email, link) {
    return transporter.sendMail({
        from: `"CampusOS Transport" <${process.env.GMAIL_USER}>`,
        to: email,
        subject: "Activate your CampusOS Bus Driver account",
        text: `Your CampusOS Bus Driver account has been created.

Open this secure link to set your password:
${link}

If you did not expect this email, please contact your Bus Admin.`
    });
}

module.exports = {
    transporter,
    sendPasswordSetupEmail,
    sendParentSetupEmail,
    sendLibraryAdminSetupEmail,
    sendBusAdminSetupEmail,
    sendHostelWardenSetupEmail,
    sendBusDriverSetupEmail
};
