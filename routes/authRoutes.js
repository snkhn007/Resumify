'use strict';

const express = require('express');
const authRouter = express.Router();
const jwt = require('jsonwebtoken');
const {
  PUBLIC_SIGNUP_ROLES,
  handleValidationErrors,
  signupValidation,
  loginValidation,
  profileUpdateValidation,
  passwordUpdateValidation,
} = require('../middleware/backendValidation');
const { requireAuth, cookieClearOptions } = require('../middleware/authMiddleware');
const { authLimiter } = require('../middleware/rateLimiter');
const { getJwtSecret } = require('../utils/security');
const User = require('../model/user');

const JWT_SECRET = getJwtSecret();

const cookieOptions = {
  ...cookieClearOptions,
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function signAuthToken(user) {
  return jwt.sign(
    {
      _id: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '7d', algorithm: 'HS256' }
  );
}

function serializeSafeUser(user) {
  return {
    _id: user._id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    status: user.status,
  };
}

// POST /api/auth/signup
authRouter.post('/signup', authLimiter, signupValidation, handleValidationErrors, async (req, res, next) => {
  try {
    const { firstName, lastName, email, password, role } = req.body;

    // Never allow public signup to create admin accounts or arbitrary roles
    const rawRole = typeof role === 'string' ? role.trim().toLowerCase() : '';
    if (rawRole === 'admin') {
      return res.status(403).json({
        message: 'Admin accounts cannot be created via public signup.',
      });
    }
    if (rawRole && !PUBLIC_SIGNUP_ROLES.includes(rawRole)) {
      return res.status(400).json({ message: 'Invalid role selected.' });
    }

    const assignedRole = rawRole || 'jobseeker';
    const assignedStatus = (assignedRole === 'recruiter' || assignedRole === 'coach')
      ? 'pending'
      : 'active';

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail }).select('_id').lean();
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const user = await User.create({
      firstName,
      lastName,
      email: normalizedEmail,
      password, // hashed by pre-save hook
      role: assignedRole,
      status: assignedStatus,
    });

    // Block pending users from receiving a session token
    if (user.status === 'pending') {
      return res.status(403).json({
        message: 'Your account is pending admin approval.',
      });
    }

    const token = signAuthToken(user);
    res.cookie('token', token, cookieOptions);

    return res.status(201).json({
      message: 'User registered successfully',
      user: serializeSafeUser(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(400).json({ message: 'User already exists' });
    }
    return next(err);
  }
});

// POST /api/auth/login
authRouter.post('/login', authLimiter, loginValidation, handleValidationErrors, async (req, res, next) => {
  try {
    const normalizedEmail = req.body.email.trim().toLowerCase();
    const { password } = req.body;

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    if (user.status === 'pending') {
      return res.status(403).json({
        message: 'Your account is pending admin approval.',
      });
    }

    if (user.status === 'rejected') {
      return res.status(403).json({
        message: 'Your account application was not approved.',
      });
    }

    const token = signAuthToken(user);
    res.cookie('token', token, cookieOptions);

    return res.status(200).json({
      message: 'Login successful',
      user: serializeSafeUser(user),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/logout
authRouter.post('/logout', (req, res) => {
  res.clearCookie('token', cookieClearOptions);
  return res.status(200).json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password -__v');
    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/auth/profile — update current user's name safely
authRouter.patch('/profile', requireAuth, profileUpdateValidation, handleValidationErrors, async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      {
        firstName: req.body.firstName,
        lastName: req.body.lastName,
      },
      { new: true, runValidators: true }
    ).select('-password -__v');

    if (!user) return res.status(404).json({ message: 'User not found' });

    const token = signAuthToken(user);
    res.cookie('token', token, cookieOptions);

    return res.status(200).json({
      message: 'Profile updated successfully',
      user: serializeSafeUser(user),
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/auth/password — change password with current password check
authRouter.patch('/password', requireAuth, passwordUpdateValidation, handleValidationErrors, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const isMatch = await user.comparePassword(req.body.currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    user.password = req.body.newPassword;
    await user.save();

    return res.status(200).json({ message: 'Password updated successfully' });
  } catch (err) {
    return next(err);
  }
});

module.exports = authRouter;
