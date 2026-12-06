const fs = require("fs").promises;
const path = require("path");
const { extractPdfText } = require("./pdf-text-extractor");
const { getDocumentStatus } = require("./document-metadata");

const DOCUMENTS_DIR = path.join(__dirname, "documents");
const MAX_FILE_SIZE = 1024 * 1024;
const MAX_RESULTS = 5;
const MAX_CHUNK_LENGTH = 1200;

// In-memory document cache, refreshed when knowledge-base files change.
let cachedDocuments = null;
let cachedFingerprint = null;
let documentsLoadPromise = null;


const STOP_WORDS = new Set([
    "the", "a", "an", "is", "are", "was", "were", "be", "been",
    "to", "of", "in", "on", "at", "for", "from", "with", "by",
    "and", "or", "but", "as", "it", "this", "that", "these",
    "those", "i", "you", "we", "they", "he", "she", "my",
    "your", "our", "what", "which", "who", "how", "when",
    "where", "why", "can", "could", "should", "would", "do",
    "does", "did", "have", "has", "had"
]);

function tokenize(value) {
    return String(value || "")
        .toLowerCase()
        .match(/[a-z0-9]+/g) || [];
}

function getSearchTerms(value) {
    return tokenize(value).filter(
        term => term.length > 1 && !STOP_WORDS.has(term)
    );
}

function createChunks(content, filename) {
    const lines = content.split(/\r?\n/);
    const chunks = [];
    let currentLines = [];
    let startLine = 1;
    let currentLength = 0;

    function saveChunk(endLine) {
        const text = currentLines.join("\n").trim();

        if (text) {
            chunks.push({
                filename,
                startLine,
                endLine,
                text
            });
        }

        currentLines = [];
        currentLength = 0;
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (!line.trim()) {
            if (currentLines.length) {
                saveChunk(i);
            }
            startLine = i + 2;
            continue;
        }

        if (
            currentLength + line.length > MAX_CHUNK_LENGTH &&
            currentLines.length
        ) {
            saveChunk(i);
            startLine = i + 1;
        }

        currentLines.push(line);
        currentLength += line.length + 1;
    }

    if (currentLines.length) {
        saveChunk(lines.length);
    }

    return chunks;
}

async function loadDocuments() {
    await fs.mkdir(DOCUMENTS_DIR, { recursive: true });

    const entries = await fs.readdir(DOCUMENTS_DIR, {
        withFileTypes: true
    });

    const supportedEntries = entries.filter(entry =>
        entry.isFile() &&
        !entry.name.startsWith(".") &&
        [".txt", ".md", ".pdf"].includes(
            path.extname(entry.name).toLowerCase()
        )
    );

    const fileStates = await Promise.all(
        supportedEntries.map(async entry => {
            const stats = await fs.stat(
                path.join(DOCUMENTS_DIR, entry.name)
            );

            return {
                name: entry.name,
                size: stats.size,
                modified: stats.mtimeMs
            };
        })
    );

    fileStates.sort((a, b) => a.name.localeCompare(b.name));

    let metadataState = { size: 0, modified: 0 };

    try {
        const metadataStats = await fs.stat(
            path.join(__dirname, "document-metadata.json")
        );

        metadataState = {
            size: metadataStats.size,
            modified: metadataStats.mtimeMs
        };
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }

    const fingerprint = JSON.stringify({
        files: fileStates,
        metadata: metadataState
    });

    if (cachedDocuments !== null && cachedFingerprint === fingerprint) {
        return cachedDocuments;
    }

    if (documentsLoadPromise) {
        return documentsLoadPromise;
    }

    documentsLoadPromise = (async () => {
        const documents = [];

        for (const entry of supportedEntries) {
            const filePath = path.join(DOCUMENTS_DIR, entry.name);
            const stats = await fs.stat(filePath);

            if (stats.size > MAX_FILE_SIZE) {
                console.warn(
                    `Nexus Knowledge Base: skipped oversized file ${entry.name}`
                );
                continue;
            }

            try {
                const status = await getDocumentStatus(entry.name);
                let content;

                if (path.extname(entry.name).toLowerCase() === ".pdf") {
                    const buffer = await fs.readFile(filePath);
                    const extracted = await extractPdfText(buffer);
                    content = extracted.text || "";
                } else {
                    content = await fs.readFile(filePath, "utf8");
                }

                if (!content.trim()) {
                    console.warn(
                        `Nexus Knowledge Base: skipped empty document ${entry.name}`
                    );
                    continue;
                }

                documents.push(
                    ...createChunks(content, entry.name).map(chunk => ({
                        ...chunk,
                        status
                    }))
                );
            } catch (error) {
                console.warn(
                    `Nexus Knowledge Base: could not read ${entry.name}:`,
                    error.message
                );
            }
        }

        cachedDocuments = documents;
        cachedFingerprint = fingerprint;

        console.log("[Nexus Knowledge Base] Document cache refreshed:", {
            files: supportedEntries.length,
            chunks: documents.length
        });

        return cachedDocuments;
    })();

    try {
        return await documentsLoadPromise;
    } finally {
        documentsLoadPromise = null;
    }
}

function scoreChunk(chunk, queryTerms, queryPhrase) {
    const text = chunk.text.toLowerCase();
    const documentTerms = tokenize(text);

    if (!documentTerms.length) {
        return 0;
    }

    let score = 0;
    let matchedTerms = 0;

    for (const term of queryTerms) {
        const count = documentTerms.filter(
            word => word === term
        ).length;

        if (count > 0) {
            matchedTerms++;
            score += 2 + Math.min(count - 1, 3);
        }
    }

    if (queryTerms.length > 1 && matchedTerms < 2) {
        return 0;
    }

    if (queryPhrase.length > 3 && text.includes(queryPhrase)) {
        score += 5;
    }

    return score;
}

async function searchDocuments(query, options = {}) {
    const question = String(query || "").trim();

    if (!question) {
        throw new Error("A search question is required.");
    }

    if (question.length > 1000) {
        throw new Error("Search question must be under 1000 characters.");
    }

    const queryTerms = [...new Set(getSearchTerms(question))];

    if (!queryTerms.length) {
        return [];
    }

    const documents = await loadDocuments();
    const queryPhrase = question.toLowerCase();
    const limit = Math.min(
        Math.max(Number(options.limit) || MAX_RESULTS, 1),
        MAX_RESULTS
    );

    return documents
        .map(chunk => ({
            ...chunk,
            score: scoreChunk(chunk, queryTerms, queryPhrase)
        }))
        .filter(chunk => chunk.score > 0 && ["verified", "sample"].includes(chunk.status))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ filename, startLine, endLine, text, score, status }) => ({
            source: filename,
            startLine,
            endLine,
            excerpt: text,
            score,
            status
        }));
}

module.exports = {
    searchDocuments,
    loadDocuments
};
