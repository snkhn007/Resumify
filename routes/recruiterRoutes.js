'use strict';

const express = require('express');
const recruiterRouter = express.Router();
const { requireAuth, requireRoles } = require('../middleware/authMiddleware');
const { validateObjectIdParam } = require('../middleware/backendValidation');
const { escapeRegex, sanitizeString } = require('../utils/security');
const Resume = require('../model/resume');
const User = require('../model/user');

// All recruiter routes require active authenticated recruiter, coach, or admin
recruiterRouter.use(requireAuth, requireRoles('recruiter', 'coach', 'admin'));

async function getActiveJobseekerIds() {
  return User.find({ role: 'jobseeker', status: 'active' }).distinct('_id');
}

// GET /api/recruiter/resumes — browse job seeker resumes that opted into recruiter visibility
recruiterRouter.get('/resumes', async (req, res, next) => {
  try {
    const search = sanitizeString(req.query.search, 100);
    const skill = sanitizeString(req.query.skill, 60);
    const template = sanitizeString(req.query.template, 40);

    const parsedPage = parseInt(req.query.page, 10);
    const parsedLimit = parseInt(req.query.limit, 10);
    const pageNum = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;
    const limitNum = Number.isFinite(parsedLimit) ? Math.min(50, Math.max(1, parsedLimit)) : 9;
    const skip = (pageNum - 1) * limitNum;

    const jobseekerIds = await getActiveJobseekerIds();
    const matchStage = {
      userId: { $in: jobseekerIds },
      visibility: 'recruiters',
    };

    if (template) {
      matchStage.templateName = { $regex: `^${escapeRegex(template)}$`, $options: 'i' };
    }

    if (skill) {
      matchStage.skills = { $regex: escapeRegex(skill), $options: 'i' };
    }

    if (search) {
      const safeSearch = escapeRegex(search);
      matchStage.$or = [
        { fullName: { $regex: safeSearch, $options: 'i' } },
        { tagline:  { $regex: safeSearch, $options: 'i' } },
        { summary:  { $regex: safeSearch, $options: 'i' } },
        { skills:   { $regex: safeSearch, $options: 'i' } },
      ];
    }

    const [resumes, total] = await Promise.all([
      Resume.find(matchStage)
        .populate('userId', 'firstName lastName')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .select('-__v'),
      Resume.countDocuments(matchStage),
    ]);

    return res.json({
      resumes,
      pagination: {
        total,
        page: pageNum,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/recruiter/resumes/:id — full resume detail (only if active jobseeker & visibility === 'recruiters')
recruiterRouter.get('/resumes/:id', validateObjectIdParam('id'), async (req, res, next) => {
  try {
    const jobseekerIds = await getActiveJobseekerIds();
    const resume = await Resume.findOne({
      _id: req.params.id,
      visibility: 'recruiters',
      userId: { $in: jobseekerIds },
    })
      .populate('userId', 'firstName lastName')
      .select('-__v');

    if (!resume) return res.status(404).json({ message: 'Resume not found' });
    return res.json({ resume });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/recruiter/shortlist/:resumeId — toggle shortlist
recruiterRouter.patch('/shortlist/:resumeId', validateObjectIdParam('resumeId'), async (req, res, next) => {
  try {
    const recruiterId = req.user._id;
    const { resumeId } = req.params;

    const recruiter = await User.findById(recruiterId).select('shortlist');
    if (!recruiter) return res.status(404).json({ message: 'Recruiter not found' });

    const shortlist = recruiter.shortlist || [];
    const alreadySaved = shortlist.some((id) => id.toString() === resumeId);

    if (alreadySaved) {
      const updatedUser = await User.findByIdAndUpdate(
        recruiterId,
        { $pull: { shortlist: resumeId } },
        { new: true }
      ).select('shortlist');
      return res.json({ message: 'Shortlist removed', shortlist: updatedUser.shortlist });
    }

    // Only allow shortlisting resumes that exist, belong to active jobseekers, and opted into recruiter visibility
    const jobseekerIds = await getActiveJobseekerIds();
    const visibleResume = await Resume.findOne({
      _id: resumeId,
      visibility: 'recruiters',
      userId: { $in: jobseekerIds },
    }).select('_id').lean();

    if (!visibleResume) {
      return res.status(404).json({ message: 'Resume not found or is private' });
    }

    const updatedUser = await User.findByIdAndUpdate(
      recruiterId,
      { $addToSet: { shortlist: resumeId } },
      { new: true }
    ).select('shortlist');
    return res.json({ message: 'Shortlist added', shortlist: updatedUser.shortlist });
  } catch (err) {
    return next(err);
  }
});

// GET /api/recruiter/shortlist — get shortlisted resumes (still enforces visibility & active jobseeker)
recruiterRouter.get('/shortlist', async (req, res, next) => {
  try {
    const recruiter = await User.findById(req.user._id).select('shortlist');
    if (!recruiter?.shortlist?.length) return res.json({ resumes: [] });

    const jobseekerIds = await getActiveJobseekerIds();
    const resumes = await Resume.find({
      _id: { $in: recruiter.shortlist },
      visibility: 'recruiters',
      userId: { $in: jobseekerIds },
    })
      .populate('userId', 'firstName lastName')
      .select('-__v');

    return res.json({ resumes });
  } catch (err) {
    return next(err);
  }
});

module.exports = recruiterRouter;
