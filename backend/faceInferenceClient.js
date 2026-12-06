const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SECRET_PATH = path.join(
    os.homedir(),
    ".campusos",
    "face-service-secret"
);

function getSecret() {
    const secret = process.env.FACE_SERVICE_SECRET ||
        fs.readFileSync(SECRET_PATH, "utf8").trim();

    if (Buffer.byteLength(secret) < 32) {
        throw new Error("Face service secret is invalid");
    }

    return secret;
}

async function createFaceEmbedding(imageBase64) {
    if (
        typeof imageBase64 !== "string" ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)
    ) {
        throw new Error("Invalid image encoding");
    }

    const image = Buffer.from(imageBase64, "base64");

    if (
        image.length === 0 ||
        image.length > 4 * 1024 * 1024 ||
        image.toString("base64") !== imageBase64
    ) {
        throw new Error("Image size or encoding is invalid");
    }

    const serviceUrl = new URL(
        process.env.FACE_SERVICE_URL || "http://127.0.0.1:8765"
    );

    const localHost = ["127.0.0.1", "localhost", "::1"].includes(
        serviceUrl.hostname
    );

    if (
        serviceUrl.protocol !== "https:" &&
        !(serviceUrl.protocol === "http:" && localHost)
    ) {
        throw new Error("Remote face service must use HTTPS");
    }

    const body = JSON.stringify({ image_base64: imageBase64 });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");

    const message = Buffer.concat([
        Buffer.from(`${timestamp}.${nonce}.`, "utf8"),
        Buffer.from(body, "utf8")
    ]);

    const signature = crypto
        .createHmac("sha256", getSecret())
        .update(message)
        .digest("hex");

    const response = await fetch(
        new URL("/v1/face/embedding", serviceUrl),
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Service-Timestamp": timestamp,
                "X-Service-Nonce": nonce,
                "X-Service-Signature": signature
            },
            body,
            signal: AbortSignal.timeout(45000)
        }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok || result.success !== true) {
        throw new Error(
            `Face inference rejected the request (${response.status})`
        );
    }

    if (
        !Array.isArray(result.embedding) ||
        result.embedding.length !== 128 ||
        !result.embedding.every(Number.isFinite)
    ) {
        throw new Error("Face service returned an invalid embedding");
    }

    return {
        embedding: result.embedding,
        detectionScore: result.detection_score,
        faceCount: result.face_count,
        livenessVerified: false
    };
}

module.exports = { createFaceEmbedding };
