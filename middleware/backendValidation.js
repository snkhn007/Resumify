'use strict';

const { body, validationResult } = require('express-validator');
const { isValidObjectId } = require('../utils/security');

const PUBLIC_SIGNUP_ROLES = ['jobseeker', 'recruiter', 'coach'];
const VALID_TEMPLATES = ['Classic', 'Google SWE', 'Amazon SWE'];
const VALID_VISIBILITIES = ['private', 'recruiters'];

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      message: errors.array()[0].msg,
      errors: errors.array(),
    });
  }
  return next();
};

const validateObjectIdParam = (paramName = 'id') => (req, res, next) => {
  const value = req.params?.[paramName];
  if (!isValidObjectId(value)) {
    return res.status(400).json({ message: `Invalid ${paramName} parameter` });
  }
  return next();
};

const signupValidation = [
  body('firstName')
    .trim()
    .notEmpty().withMessage('First name is required')
    .isLength({ min: 3, max: 50 }).withMessage('First name must be 3 to 50 characters'),

  body('lastName')
    .trim()
    .notEmpty().withMessage('Last name is required')
    .isLength({ min: 3, max: 50 }).withMessage('Last name must be 3 to 50 characters'),

  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Enter a valid email')
    .normalizeEmail(),

  body('password')
    .notEmpty().withMessage('Password cannot be empty')
    .isLength({ min: 8, max: 128 }).withMessage('Password must be at least 8 characters'),
];

const loginValidation = [
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Enter a valid email')
    .normalizeEmail(),

  body('password')
    .notEmpty().withMessage('Password is required')
    .isLength({ max: 128 }).withMessage('Invalid password length'),
];

const profileUpdateValidation = [
  body('firstName')
    .trim()
    .notEmpty().withMessage('First name is required')
    .isLength({ min: 3, max: 50 }).withMessage('First name must be 3 to 50 characters'),

  body('lastName')
    .trim()
    .notEmpty().withMessage('Last name is required')
    .isLength({ min: 3, max: 50 }).withMessage('Last name must be 3 to 50 characters'),
];

const passwordUpdateValidation = [
  body('currentPassword')
    .notEmpty().withMessage('Current password is required')
    .isLength({ max: 128 }),

  body('newPassword')
    .notEmpty().withMessage('New password is required')
    .isLength({ min: 8, max: 128 }).withMessage('New password must be at least 8 characters'),
];

const resumeValidation = [
  body('resumeId')
    .optional({ values: 'falsy' })
    .custom((val) => isValidObjectId(val)).withMessage('Invalid resumeId'),

  body('title')
    .optional({ values: 'falsy' })
    .isString().withMessage('Title must be a string')
    .isLength({ max: 120 }).withMessage('Title cannot exceed 120 characters'),

  body('templateName')
    .optional({ values: 'falsy' })
    .isIn(VALID_TEMPLATES).withMessage('Unsupported resume template'),

  body('visibility')
    .optional()
    .isIn(VALID_VISIBILITIES).withMessage('Visibility must be private or recruiters'),

  body('fullName').optional().isString().isLength({ max: 120 }),
  body('tagline').optional().isString().isLength({ max: 200 }),
  body('phone').optional().isString().isLength({ max: 40 }),
  body('email').optional().isString().isLength({ max: 150 }),
  body('linkedin').optional().isString().isLength({ max: 250 }),
  body('github').optional().isString().isLength({ max: 250 }),
  body('summary').optional().isString().isLength({ max: 3000 }),
  body('skills').optional().isString().isLength({ max: 1500 }),

  body('experience')
    .optional()
    .isArray({ max: 30 }).withMessage('Experience must be an array of at most 30 entries'),

  body('education')
    .optional()
    .isArray({ max: 20 }).withMessage('Education must be an array of at most 20 entries'),

  body('projects')
    .optional()
    .isArray({ max: 30 }).withMessage('Projects must be an array of at most 30 entries'),
];

const visibilityValidation = [
  body('visibility')
    .notEmpty().withMessage('Visibility is required')
    .isIn(VALID_VISIBILITIES).withMessage('Visibility must be private or recruiters'),
];

const atsValidation = [
  body('role')
    .optional({ values: 'falsy' })
    .isString().withMessage('Target role must be text')
    .isLength({ max: 120 }).withMessage('Target role must be under 120 characters'),

  body('resume')
    .isString().withMessage('Resume content must be text')
    .trim()
    .isLength({ min: 30, max: 20000 })
    .withMessage('Resume content must be between 30 and 20,000 characters.'),
];

module.exports = {
  PUBLIC_SIGNUP_ROLES,
  VALID_TEMPLATES,
  VALID_VISIBILITIES,
  handleValidationErrors,
  validateObjectIdParam,
  signupValidation,
  loginValidation,
  profileUpdateValidation,
  passwordUpdateValidation,
  resumeValidation,
  visibilityValidation,
  atsValidation,
};
