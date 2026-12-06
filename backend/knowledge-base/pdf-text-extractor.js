const fs = require("fs").promises;
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const pdfParse = require("pdf-parse");

const execFileAsync = promisify(execFile);

const MAX_OCR_PAGES = 10;
const OCR_DPI = 160;

async function runCommand(command, args, timeout = 30000) {
    return execFileAsync(command, args, {
        timeout,
        maxBuffer: 5 * 1024 * 1024,
        windowsHide: true
    });
}

async function extractPdfText(buffer) {
    if (!Buffer.isBuffer(buffer) ||
        buffer.subarray(0, 5).toString() !== "%PDF-") {
        throw new Error("Invalid PDF file.");
    }

    let parsedText = "";

    try {
        const parsed = await pdfParse(buffer);
        parsedText = String(parsed.text || "").trim();
    } catch (error) {
        console.warn("Normal PDF extraction failed:", error.message);
    }

    if (parsedText.length >= 40) {
        return {
            text: parsedText,
            method: "text",
            pagesProcessed: null,
            totalPages: null,
            truncated: false
        };
    }

    const tempDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "campusos-ocr-")
    );

    try {
        const pdfPath = path.join(tempDir, "document.pdf");
        const outputPrefix = path.join(tempDir, "page-");

        await fs.writeFile(pdfPath, buffer);

        const { stdout: info } = await runCommand(
            "pdfinfo",
            [pdfPath],
            15000
        );

        const pageMatch = info.match(/^Pages:\s+(\d+)/m);
        const totalPages = pageMatch ? Number(pageMatch[1]) : 0;

        if (!totalPages) {
            throw new Error("Unable to determine the PDF page count.");
        }

        const pagesToProcess = Math.min(totalPages, MAX_OCR_PAGES);

        await runCommand(
            "pdftoppm",
            [
                "-f", "1",
                "-l", String(pagesToProcess),
                "-r", String(OCR_DPI),
                "-png",
                pdfPath,
                outputPrefix
            ],
            60000
        );

        const generatedFiles = await fs.readdir(tempDir);

        const imageFiles = generatedFiles
            .filter(name => /^page--?\d+\.png$/i.test(name))
            .sort((a, b) => {
                const pageA = Number(a.match(/\d+/)[0]);
                const pageB = Number(b.match(/\d+/)[0]);
                return pageA - pageB;
            });

        if (!imageFiles.length) {
            throw new Error("PDF pages could not be converted into images.");
        }

        const extractedPages = [];

        for (const imageFile of imageFiles) {
            const imagePath = path.join(tempDir, imageFile);

            const { stdout } = await runCommand(
                "tesseract",
                [imagePath, "stdout", "-l", "eng", "--psm", "3"],
                30000
            );

            extractedPages.push(String(stdout || "").trim());
        }

        const text = extractedPages
            .map((page, index) =>
                `Page ${index + 1}\n${page}`
            )
            .filter(Boolean)
            .join("\n\n")
            .trim();

        if (!text) {
            throw new Error(
                "OCR could not recognize readable text in this PDF."
            );
        }

        return {
            text,
            method: "ocr",
            pagesProcessed: imageFiles.length,
            totalPages,
            truncated: totalPages > imageFiles.length
        };
    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
}

module.exports = { extractPdfText };
