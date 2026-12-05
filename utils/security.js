'use strict';

const mongoose = require('mongoose');

/**
 * Return JWT_SECRET from environment or exit fast on misconfiguration.
 * Kept in one place to avoid duplication across auth routes and middleware.
 */
function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < 16) {
    if (!secret) {
      console.error('FATAL ERROR: JWT_SECRET environment variable is not set.');
      process.exit(1);
    }
    console.warn('WARNING: JWT_SECRET is shorter than 16 characters; use a strong secret in production.');
  }
  return secret;
}

/**
 * Validate a MongoDB ObjectId strictly (24 hex chars + mongoose check).
 */
function isValidObjectId(id) {
  return typeof id === 'string' && /^[a-fA-F0-9]{24}$/.test(id) && mongoose.Types.ObjectId.isValid(id);
}

/**
 * Escape special regex metacharacters so user input cannot cause ReDoS
 * or unexpected pattern behavior in MongoDB $regex queries.
 */
function escapeRegex(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Trim and bound string inputs safely; strip null bytes.
 */
function sanitizeString(value, maxLength = 500) {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLength);
}

/**
 * Reject dangerous URI schemes (javascript:, data:, vbscript:) on user-supplied links.
 * Allows http/https URLs or clean domain/path strings like linkedin.com/in/jane.
 */
function sanitizeLink(value, maxLength = 300) {
  const cleaned = sanitizeString(value, maxLength);
  if (!cleaned) return '';
  const lowered = cleaned.replace(/[\s\u0000-\u001F]+/g, '').toLowerCase();
  if (
    lowered.startsWith('javascript:') ||
    lowered.startsWith('data:') ||
    lowered.startsWith('vbscript:')
  ) {
    return '';
  }
  return cleaned;
}

module.exports = {
  getJwtSecret,
  isValidObjectId,
  escapeRegex,
  sanitizeString,
  sanitizeLink,
};
