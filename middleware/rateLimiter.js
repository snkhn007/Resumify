'use strict';

const rateLimit = require('express-rate-limit');

const isRateLimitBypassed = () => process.env.DISABLE_RATE_LIMIT === 'true';

/**
 * Strict limiter for authentication endpoints (login / signup).
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: isRateLimitBypassed,
  message: { message: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

/**
 * Limiter for LLM-backed ATS endpoint to protect API quota and prevent abuse.
 */
const atsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: (req) => (req.user ? 30 : 8),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: isRateLimitBypassed,
  message: { error: 'Too many ATS analysis requests. Please wait a few minutes and try again.' },
});

/**
 * General baseline limiter for API routes.
 */
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: isRateLimitBypassed,
  message: { message: 'Too many requests. Please slow down and try again.' },
});

module.exports = {
  authLimiter,
  atsLimiter,
  apiLimiter,
};
