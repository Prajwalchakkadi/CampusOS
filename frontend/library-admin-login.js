import { auth } from "./firebase.js";

import {
    signInWithEmailAndPassword,
    signOut,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const form = document.getElementById("libraryLoginForm");
const emailInput = document.getElementById("libraryEmail");
const passwordInput = document.getElementById("libraryPassword");
const loginButton = document.getElementById("libraryLoginButton");
const message = document.getElementById("libraryLoginMessage");
const forgotButton = document.getElementById("forgotLibraryPassword");

function showMessage(text, type = "error") {
    message.textContent = text;
    message.style.color = type === "success" ? "#087443" : "#dc2626";
}

form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
        showMessage("Enter your email and password.");
        return;
    }

    loginButton.disabled = true;
    loginButton.textContent = "Verifying access...";
    showMessage("Checking your Library Admin account...", "success");

    try {
        const credential = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        const user = credential.user;
        const tokenResult = await user.getIdTokenResult(true);
        const claims = tokenResult.claims;

        if (
            claims.role !== "LibraryAdmin" ||
            claims.libraryAdmin !== true
        ) {
            await signOut(auth);
            throw new Error(
                "This account does not have Library Admin access."
            );
        }

        const response = await fetch("/api/library/admin/me", {
            method: "GET",
            headers: {
                Authorization: `Bearer ${tokenResult.token}`
            }
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok || result.success !== true) {
            await signOut(auth);
            throw new Error(
                result.message || "Your Library Admin account could not be verified."
            );
        }

        if (result.libraryAdmin?.accountStatus !== "active") {
            await signOut(auth);
            throw new Error("Your Library Admin account is not active.");
        }

        sessionStorage.setItem("token", tokenResult.token);
        sessionStorage.setItem("userRole", "LibraryAdmin");
        sessionStorage.setItem("userName", user.displayName || user.email);
        sessionStorage.setItem("userEmail", user.email || "");
        sessionStorage.setItem("userUid", user.uid);

        sessionStorage.setItem("user", JSON.stringify({
            uid: user.uid,
            email: user.email,
            name: user.displayName || user.email,
            role: "LibraryAdmin"
        }));

        showMessage("Login successful. Opening Library Admin Portal...", "success");
        window.location.replace("library-admin-dashboard.html");

    } catch (error) {
        console.error("Library Admin login error:", error);

        const messages = {
            "auth/invalid-email": "Enter a valid email address.",
            "auth/invalid-credential": "Incorrect email or password.",
            "auth/user-disabled": "This account has been disabled.",
            "auth/too-many-requests": "Too many attempts. Please try again later.",
            "auth/network-request-failed": "Network error. Check your internet connection."
        };

        showMessage(messages[error.code] || error.message || "Login failed. Please try again.");

    } finally {
        loginButton.disabled = false;
        loginButton.textContent = "Sign in to Library Portal";
    }
});

forgotButton.addEventListener("click", async () => {
    const email = emailInput.value.trim();

    if (!email) {
        showMessage("Enter your registered email address first.");
        emailInput.focus();
        return;
    }

    try {
        await sendPasswordResetEmail(auth, email);
        showMessage("If this account exists, a password reset email has been sent.", "success");
    } catch (error) {
        console.error("Library password reset error:", error);
        showMessage(
            error.code === "auth/invalid-email"
                ? "Enter a valid email address."
                : "Unable to send the reset email. Please try again."
        );
    }
});
