'use strict';

const express = require('express');
const resumeRouter = express.Router();
const { requireAuth } = require('../middleware/authMiddleware');
const {
  VALID_TEMPLATES,
  VALID_VISIBILITIES,
  handleValidationErrors,
  validateObjectIdParam,
  resumeValidation,
  visibilityValidation,
} = require('../middleware/backendValidation');
const { sanitizeString, sanitizeLink } = require('../utils/security');
const Resume = require('../model/resume');

function sanitizeExperienceList(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 30).map((item) => ({
    title: sanitizeString(item?.title, 120),
    company: sanitizeString(item?.company, 120),
    start: sanitizeString(item?.start, 40),
    end: sanitizeString(item?.end, 40),
    desc: sanitizeString(item?.desc, 3000),
  }));
}

function sanitizeEducationList(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 20).map((item) => ({
    degree: sanitizeString(item?.degree, 150),
    institute: sanitizeString(item?.institute, 150),
    start: sanitizeString(item?.start, 40),
    end: sanitizeString(item?.end, 40),
    desc: sanitizeString(item?.desc, 2000),
  }));
}

function sanitizeProjectList(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 30).map((item) => ({
    name: sanitizeString(item?.name, 120),
    tech: sanitizeString(item?.tech, 300),
    link: sanitizeLink(item?.link, 300),
    desc: sanitizeString(item?.desc, 3000),
  }));
}

function buildSanitizedResumePayload(body, existing = null) {
  const fullName = sanitizeString(body.fullName, 120);
  const title = sanitizeString(body.title, 120) || existing?.title || `${fullName || 'My'} Resume`;
  const templateName = VALID_TEMPLATES.includes(body.templateName)
    ? body.templateName
    : (existing?.templateName || 'Classic');

  const payload = {
    title,
    templateName,
    fullName,
    tagline: sanitizeString(body.tagline, 200),
    phone: sanitizeString(body.phone, 40),
    email: sanitizeString(body.email, 150),
    linkedin: sanitizeLink(body.linkedin, 250),
    github: sanitizeLink(body.github, 250),
    summary: sanitizeString(body.summary, 3000),
    skills: sanitizeString(body.skills, 1500),
    experience: sanitizeExperienceList(body.experience),
    education: sanitizeEducationList(body.education),
    projects: sanitizeProjectList(body.projects),
  };

  if (VALID_VISIBILITIES.includes(body.visibility)) {
    payload.visibility = body.visibility;
  } else if (!existing) {
    // Always default new resumes to private
    payload.visibility = 'private';
  }

  return payload;
}

// All resume routes require authentication
resumeRouter.use(requireAuth);

// POST /api/resumes — save or update a resume (owner only)
resumeRouter.post('/', resumeValidation, handleValidationErrors, async (req, res, next) => {
  try {
    const { resumeId } = req.body;

    if (resumeId) {
      const existing = await Resume.findOne({ _id: resumeId, userId: req.user._id });
      if (!existing) {
        return res.status(404).json({ message: 'Resume not found' });
      }
      const updates = buildSanitizedResumePayload(req.body, existing);
      Object.assign(existing, updates);
      await existing.save();
      return res.status(200).json({ message: 'Resume updated', resume: existing });
    }

    const newResumeData = buildSanitizedResumePayload(req.body);
    const resume = await Resume.create({
      userId: req.user._id,
      ...newResumeData,
    });

    return res.status(201).json({ message: 'Resume saved', resume });
  } catch (err) {
    return next(err);
  }
});

// GET /api/resumes — get all resumes for logged-in user
resumeRouter.get('/', async (req, res, next) => {
  try {
    const resumes = await Resume.find({ userId: req.user._id })
      .sort({ updatedAt: -1 })
      .select('_id title templateName fullName visibility updatedAt createdAt');
    return res.status(200).json({ resumes });
  } catch (err) {
    return next(err);
  }
});

// GET /api/resumes/:id — get single resume (owner only)
resumeRouter.get('/:id', validateObjectIdParam('id'), async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.user._id }).select('-__v');
    if (!resume) return res.status(404).json({ message: 'Resume not found' });
    return res.status(200).json({ resume });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/resumes/:id/visibility — explicit owner opt-in/opt-out for recruiter discovery
resumeRouter.patch(
  '/:id/visibility',
  validateObjectIdParam('id'),
  visibilityValidation,
  handleValidationErrors,
  async (req, res, next) => {
    try {
      const resume = await Resume.findOneAndUpdate(
        { _id: req.params.id, userId: req.user._id },
        { visibility: req.body.visibility },
        { new: true, runValidators: true }
      ).select('_id title templateName visibility updatedAt');

      if (!resume) return res.status(404).json({ message: 'Resume not found' });
      return res.status(200).json({ message: 'Resume visibility updated', resume });
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/resumes/:id — delete a resume (owner only)
resumeRouter.delete('/:id', validateObjectIdParam('id'), async (req, res, next) => {
  try {
    const resume = await Resume.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!resume) return res.status(404).json({ message: 'Resume not found' });
    return res.status(200).json({ message: 'Resume deleted' });
  } catch (err) {
    return next(err);
  }
});

module.exports = resumeRouter;
