const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const KEY_PATH = path.join(
    process.env.HOME || process.env.USERPROFILE || "",
    ".campusos",
    "face-template-encryption-key"
);

function getKey() {
    const value = fs.readFileSync(KEY_PATH, "utf8").trim();

    if (!/^[a-f0-9]{64}$/i.test(value)) {
        throw new Error("Invalid face-template encryption key");
    }

    return Buffer.from(value, "hex");
}

function encryptEmbedding(embedding) {
    if (
        !Array.isArray(embedding) ||
        embedding.length !== 128 ||
        !embedding.every(Number.isFinite)
    ) {
        throw new Error("Invalid face embedding");
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);

    const plaintext = Buffer.from(JSON.stringify(embedding), "utf8");
    const encrypted = Buffer.concat([
        cipher.update(plaintext),
        cipher.final()
    ]);

    return {
        algorithm: "AES-256-GCM",
        iv: iv.toString("base64"),
        ciphertext: encrypted.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        version: 1
    };
}

function decryptEmbedding(record) {
    if (
        !record ||
        record.algorithm !== "AES-256-GCM" ||
        record.version !== 1
    ) {
        throw new Error("Unsupported encrypted template");
    }

    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        getKey(),
        Buffer.from(record.iv, "base64")
    );

    decipher.setAuthTag(Buffer.from(record.authTag, "base64"));

    const plaintext = Buffer.concat([
        decipher.update(Buffer.from(record.ciphertext, "base64")),
        decipher.final()
    ]);

    const embedding = JSON.parse(plaintext.toString("utf8"));

    if (
        !Array.isArray(embedding) ||
        embedding.length !== 128 ||
        !embedding.every(Number.isFinite)
    ) {
        throw new Error("Decrypted template is invalid");
    }

    return embedding;
}

module.exports = {
    encryptEmbedding,
    decryptEmbedding
};
