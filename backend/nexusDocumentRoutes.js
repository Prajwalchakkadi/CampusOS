const express = require("express");
const multer = require("multer");
const fs = require("fs").promises;
const path = require("path");
const { auth } = require("./firebaseAdmin");
const { extractPdfText } = require("./knowledge-base/pdf-text-extractor");
const {
    VALID_STATUSES,
    getDocumentStatus,
    setDocumentStatus,
    deleteDocumentMetadata
} = require("./knowledge-base/document-metadata");

const router = express.Router();

const DOCUMENTS_DIR = path.join(__dirname, "knowledge-base", "documents");
const MAX_FILE_SIZE = 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([".pdf", ".txt", ".md"]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_FILE_SIZE,
        files: 1
    }
});

async function authenticateAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Administrator authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(
            header.slice(7).trim()
        );

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Main Administrator access required."
            });
        }

        req.account = decoded;
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired authentication token."
        });
    }
}

function handleUpload(req, res, next) {
    upload.single("document")(req, res, error => {
        if (error) {
            const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;

            return res.status(status).json({
                success: false,
                message: error.message || "File upload failed."
            });
        }

        next();
    });
}

function safeFilename(originalName) {
    const base = path.basename(String(originalName || ""));
    const cleaned = base
        .replace(/[^\p{L}\p{N}._ -]/gu, "_")
        .replace(/^\.+/, "")
        .trim()
        .slice(0, 120);

    return cleaned || "";
}

router.get("/", authenticateAdmin, async (req, res) => {
    try {
        await fs.mkdir(DOCUMENTS_DIR, { recursive: true });

        const entries = await fs.readdir(DOCUMENTS_DIR, {
            withFileTypes: true
        });

        const documents = [];

        for (const entry of entries) {
            if (!entry.isFile() || entry.name.startsWith(".")) continue;

            const extension = path.extname(entry.name).toLowerCase();

            if (!ALLOWED_EXTENSIONS.has(extension)) continue;

            const stats = await fs.stat(
                path.join(DOCUMENTS_DIR, entry.name)
            );

            documents.push({
                filename: entry.name,
                type: extension.slice(1).toUpperCase(),
                size: stats.size,
                uploadedAt: stats.mtime.toISOString(),
                status: await getDocumentStatus(entry.name)
            });
        }

        documents.sort((a, b) =>
            b.uploadedAt.localeCompare(a.uploadedAt)
        );

        res.json({ success: true, documents });
    } catch (error) {
        console.error("Nexus document listing error:", error);
        res.status(500).json({
            success: false,
            message: "Unable to load campus documents."
        });
    }
});

router.post(
    "/upload",
    authenticateAdmin,
    handleUpload,
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please select a document."
                });
            }

            const filename = safeFilename(req.file.originalname);
            const extension = path.extname(filename).toLowerCase();

            if (!filename || !ALLOWED_EXTENSIONS.has(extension)) {
                return res.status(400).json({
                    success: false,
                    message: "Only PDF, TXT and Markdown files are allowed."
                });
            }

            if (extension === ".pdf") {
                if (req.file.buffer.subarray(0, 5).toString() !== "%PDF-") {
                    return res.status(400).json({
                        success: false,
                        message: "The uploaded file is not a valid PDF."
                    });
                }

                const extracted = await extractPdfText(req.file.buffer);

                if (!String(extracted.text || "").trim()) {
                    return res.status(400).json({
                        success: false,
                        message: "No readable text was found in this PDF. It may be blank, damaged, or too unclear for OCR."
                    });
                }
            } else {
                const content = req.file.buffer.toString("utf8");

                if (!content.trim() || content.includes("\u0000")) {
                    return res.status(400).json({
                        success: false,
                        message: "The text document is empty or invalid."
                    });
                }
            }

            await fs.mkdir(DOCUMENTS_DIR, { recursive: true });

            const destination = path.join(DOCUMENTS_DIR, filename);

            try {
                await fs.writeFile(destination, req.file.buffer, {
                    flag: "wx"
                });
            } catch (error) {
                if (error.code === "EEXIST") {
                    return res.status(409).json({
                        success: false,
                        message: "A document with this filename already exists."
                    });
                }

                throw error;
            }

            try {
                await setDocumentStatus(filename, "pending", req.account.uid);
            } catch (metadataError) {
                await fs.unlink(destination).catch(() => {});
                throw metadataError;
            }

            res.status(201).json({
                success: true,
                message: "Document uploaded successfully and is awaiting Main Admin verification.",
                filename,
                status: "pending"
            });
        } catch (error) {
            console.error("Nexus document upload error:", error);
            res.status(500).json({
                success: false,
                message: "Unable to upload or validate the document."
            });
        }
    }
);

router.patch("/:filename/status", authenticateAdmin, async (req, res) => {
    try {
        const filename = safeFilename(req.params.filename);

        if (
            !filename ||
            filename !== req.params.filename ||
            !ALLOWED_EXTENSIONS.has(path.extname(filename).toLowerCase())
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid document filename."
            });
        }

        const status = String(req.body?.status || "").trim().toLowerCase();

        if (!VALID_STATUSES.has(status)) {
            return res.status(400).json({
                success: false,
                message: "Status must be pending, verified, sample, or rejected."
            });
        }

        const destination = path.join(DOCUMENTS_DIR, filename);
        const stats = await fs.lstat(destination);

        if (!stats.isFile() || stats.isSymbolicLink()) {
            return res.status(400).json({
                success: false,
                message: "Invalid document."
            });
        }

        await setDocumentStatus(filename, status, req.account.uid);

        res.json({
            success: true,
            message: "Document verification status updated.",
            filename,
            status
        });
    } catch (error) {
        if (error.code === "ENOENT") {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        console.error("Nexus document verification error:", error);
        res.status(500).json({
            success: false,
            message: "Unable to update document verification status."
        });
    }
});

router.delete("/:filename", authenticateAdmin, async (req, res) => {
    try {
        const filename = safeFilename(req.params.filename);

        if (!filename || filename !== req.params.filename ||
            !ALLOWED_EXTENSIONS.has(path.extname(filename).toLowerCase())) {
            return res.status(400).json({
                success: false,
                message: "Invalid document filename."
            });
        }

        const destination = path.join(DOCUMENTS_DIR, filename);
        const stats = await fs.lstat(destination);

        if (!stats.isFile() || stats.isSymbolicLink()) {
            return res.status(400).json({
                success: false,
                message: "Invalid document."
            });
        }

        await fs.unlink(destination);

        try {
            await deleteDocumentMetadata(filename);
        } catch (metadataError) {
            console.error(
                "Nexus document metadata cleanup error:",
                metadataError
            );
        }

        res.json({
            success: true,
            message: "Document deleted successfully.",
            filename
        });
    } catch (error) {
        if (error.code === "ENOENT") {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        console.error("Nexus document deletion error:", error);
        res.status(500).json({
            success: false,
            message: "Unable to delete the document."
        });
    }
});

module.exports = router;
