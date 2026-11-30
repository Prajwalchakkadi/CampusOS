
const { auth } = require("./firebaseAdmin");

async function checkAdmin() {
    try {
        const result = await auth.listUsers(1000);

        console.log("\nCAMPUSOS FIREBASE USERS\n");

        for (const user of result.users) {
            const claims = user.customClaims || {};

            console.log({
                email: user.email || "No email",
                uid: user.uid,
                role: claims.role || "Not assigned",
                admin: claims.admin === true,
                disabled: user.disabled
            });
        }

    } catch (error) {
        console.error("Diagnostic failed:", error.message);
    }
}

checkAdmin();
