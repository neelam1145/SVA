import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { getUploadsSubdir } from '../config/env.js';

const ALLOWED_MIME = {
  'study-material': new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]),
  'profile-pics': new Set(['image/jpeg', 'image/png', 'image/webp']),
};

const EXT_BY_MIME = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function matchesMagicBytes(buf, mimetype) {
  if (!buf || buf.length < 4) return false;
  if (mimetype === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimetype === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimetype === 'image/webp') {
    const chunk = buf.subarray(12, 16).toString('ascii');
    return (
      buf.length >= 16 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP' &&
      (chunk === 'VP8 ' || chunk === 'VP8L' || chunk === 'VP8X')
    );
  }
  return false;
}

export function verifyUploadedMagicBytes(req, res, next) {
  if (!req.file) return next();
  try {
    const fd = fs.openSync(req.file.path, 'r');
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    if (!matchesMagicBytes(header.subarray(0, bytesRead), req.file.mimetype)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'File contents do not match declared file type.' });
    }
    return next();
  } catch (err) {
    try {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    } catch {
      // ignore cleanup error
    }
    return next(err);
  }
}

function makeUploader(folder, maxFileSizeBytes = 10 * 1024 * 1024) {
  const destDir = getUploadsSubdir(folder);
  fs.mkdirSync(destDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      const target = getUploadsSubdir(folder);
      fs.mkdirSync(target, { recursive: true });
      cb(null, target);
    },
    filename: (_req, file, cb) => {
      const ext = EXT_BY_MIME[file.mimetype] || path.extname(file.originalname).toLowerCase() || '.bin';
      const safeName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, safeName);
    },
  });

  const allowedSet = ALLOWED_MIME[folder] || ALLOWED_MIME['study-material'];

  return multer({
    storage,
    limits: { fileSize: maxFileSizeBytes },
    fileFilter: (_req, file, cb) => {
      if (!allowedSet.has(file.mimetype)) {
        return cb(new Error(`Unsupported file type: ${file.mimetype}`));
      }
      return cb(null, true);
    },
  });
}

export const uploadStudyMaterial = makeUploader('study-material', 10 * 1024 * 1024);
export const uploadProfilePic = makeUploader('profile-pics', 3 * 1024 * 1024);
