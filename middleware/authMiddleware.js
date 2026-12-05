'use strict';

const jwt = require('jsonwebtoken');
const User = require('../model/user');
const { getJwtSecret } = require('../utils/security');

const JWT_SECRET = getJwtSecret();

const cookieClearOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
};

/**
 * Verify JWT and confirm the user still exists and is active in MongoDB.
 * Returns sanitized user object or null.
 */
async function resolveActiveUserFromToken(token) {
  if (!token) return { user: null, reason: 'missing' };

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    return { user: null, reason: 'invalid' };
  }

  if (!decoded?._id) {
    return { user: null, reason: 'invalid' };
  }

  const user = await User.findById(decoded._id)
    .select('_id email firstName lastName role status')
    .lean();

  if (!user) {
    return { user: null, reason: 'not_found' };
  }

  if (user.status !== 'active') {
    return { user: null, reason: 'inactive', status: user.status };
  }

  return {
    user: {
      _id: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      status: user.status,
    },
    reason: 'ok',
  };
}

// For API routes — returns 401/403 JSON if not authenticated or not active
const requireAuth = async (req, res, next) => {
  try {
    const token = req.cookies?.token;
    const result = await resolveActiveUserFromToken(token);

    if (!result.user) {
      if (result.reason === 'inactive') {
        res.clearCookie('token', cookieClearOptions);
        return res.status(403).json({ message: 'Your account is not active.' });
      }
      if (result.reason === 'invalid' || result.reason === 'not_found') {
        res.clearCookie('token', cookieClearOptions);
      }
      return res.status(401).json({ message: result.reason === 'missing' ? 'Not authenticated' : 'Invalid or expired token' });
    }

    req.user = result.user;
    return next();
  } catch (err) {
    return next(err);
  }
};

// For page routes — redirects to /user/login if not authenticated or inactive
const requireAuthPage = async (req, res, next) => {
  try {
    const token = req.cookies?.token;
    const result = await resolveActiveUserFromToken(token);

    if (!result.user) {
      if (token) {
        res.clearCookie('token', cookieClearOptions);
      }
      return res.redirect('/user/login');
    }

    req.user = result.user;
    return next();
  } catch (err) {
    return next(err);
  }
};

// Soft auth — attaches active user if valid token exists, never blocks
const softAuth = async (req, res, next) => {
  try {
    const token = req.cookies?.token;
    if (!token) {
      req.user = null;
      return next();
    }

    const result = await resolveActiveUserFromToken(token);
    if (!result.user) {
      res.clearCookie('token', cookieClearOptions);
      req.user = null;
      return next();
    }

    req.user = result.user;
    return next();
  } catch (err) {
    req.user = null;
    return next();
  }
};

/**
 * Role-based authorization middleware factory for API routes.
 * Must run after requireAuth.
 */
const requireRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Not authenticated' });
  }
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Insufficient permissions for this resource' });
  }
  if (req.user.status !== 'active') {
    return res.status(403).json({ message: 'Your account is not active.' });
  }
  return next();
};

module.exports = {
  requireAuth,
  requireAuthPage,
  softAuth,
  requireRoles,
  cookieClearOptions,
};
