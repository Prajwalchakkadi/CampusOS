const fs = require("fs").promises;
const path = require("path");

const METADATA_FILE = path.join(__dirname, "document-metadata.json");

const VALID_STATUSES = new Set([
    "pending",
    "verified",
    "sample",
    "rejected"
]);

let writeQueue = Promise.resolve();

async function readMetadata() {
    try {
        const content = await fs.readFile(METADATA_FILE, "utf8");
        const parsed = JSON.parse(content);

        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? parsed
            : {};
    } catch (error) {
        if (error.code === "ENOENT") return {};
        throw error;
    }
}

async function getDocumentStatus(filename) {
    const metadata = await readMetadata();
    const entry = metadata[filename];

    if (
        entry &&
        typeof entry === "object" &&
        VALID_STATUSES.has(entry.status)
    ) {
        return entry.status;
    }

    return "pending";
}

async function setDocumentStatus(filename, status, adminUid) {
    if (!VALID_STATUSES.has(status)) {
        throw new Error("Invalid document verification status.");
    }

    const operation = writeQueue.then(async () => {
        const metadata = await readMetadata();

        metadata[filename] = {
            status,
            updatedAt: new Date().toISOString(),
            updatedBy: String(adminUid || "admin")
        };

        const temporaryFile = `${METADATA_FILE}.tmp`;

        await fs.writeFile(
            temporaryFile,
            JSON.stringify(metadata, null, 2),
            { mode: 0o600 }
        );

        await fs.rename(temporaryFile, METADATA_FILE);
    });

    writeQueue = operation.catch(() => {});
    await operation;

    return status;
}

async function deleteDocumentMetadata(filename) {
    const operation = writeQueue.then(async () => {
        const metadata = await readMetadata();

        if (!Object.prototype.hasOwnProperty.call(metadata, filename)) {
            return;
        }

        delete metadata[filename];

        const temporaryFile = `${METADATA_FILE}.tmp`;

        await fs.writeFile(
            temporaryFile,
            JSON.stringify(metadata, null, 2),
            { mode: 0o600 }
        );

        await fs.rename(temporaryFile, METADATA_FILE);
    });

    writeQueue = operation.catch(() => {});
    await operation;
}

module.exports = {
    VALID_STATUSES,
    getDocumentStatus,
    setDocumentStatus,
    deleteDocumentMetadata
};
