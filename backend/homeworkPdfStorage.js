"use strict";

const multer = require("multer");
const cloudinary = require("cloudinary").v2;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
});

const MAX_PDF_SIZE = 10 * 1024 * 1024;

const pdfUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_PDF_SIZE,
        files: 1
    },
    fileFilter(req, file, callback) {
        const validExtension = /\.pdf$/i.test(file.originalname || "");
        const validMime = [
            "application/pdf",
            "application/octet-stream"
        ].includes(file.mimetype);

        if (!validExtension || !validMime) {
            return callback(new Error("Only PDF files are allowed."));
        }

        callback(null, true);
    }
});

function validatePdfBuffer(file) {
    if (
        !file ||
        !Buffer.isBuffer(file.buffer) ||
        file.buffer.length < 5 ||
        file.buffer.length > MAX_PDF_SIZE ||
        file.buffer.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
        throw new Error("Invalid PDF file or file size. Maximum allowed size is 10 MB.");
    }
}

function uploadPdfBuffer(file, publicId) {
    validatePdfBuffer(file);

    if (
        !process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY ||
        !process.env.CLOUDINARY_API_SECRET
    ) {
        throw new Error("Cloudinary configuration is incomplete.");
    }

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                resource_type: "image",
                type: "authenticated",
                public_id: publicId,
                overwrite: false,
                filename_override: "assignment.pdf"
            },
            (error, result) => {
                if (error) return reject(error);
                if (!result || !result.public_id) {
                    return reject(new Error("Cloudinary PDF upload failed."));
                }
                resolve({
                    publicId: result.public_id,
                    format: result.format || "pdf"
                });
            }
        );

        stream.end(file.buffer);
    });
}

function createSignedPdfUrl(publicId, format = "pdf") {
    if (!publicId) {
        throw new Error("PDF file is not available.");
    }

    return cloudinary.utils.private_download_url(
        publicId,
        format,
        {
            resource_type: "image",
            type: "authenticated",
            expires_at: Math.floor(Date.now() / 1000) + 300,
            attachment: true
        }
    );
}

function deletePdf(publicId) {
    if (!publicId) return Promise.resolve();

    return cloudinary.uploader.destroy(publicId, {
        resource_type: "image",
        type: "authenticated",
        invalidate: true
    });
}

module.exports = {
    pdfUpload,
    validatePdfBuffer,
    uploadPdfBuffer,
    createSignedPdfUrl,
    deletePdf,
    MAX_PDF_SIZE
};
