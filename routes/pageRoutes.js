'use strict';

const express = require('express');
const pageRouter = express.Router();
const { requireAuthPage, softAuth } = require('../middleware/authMiddleware');

pageRouter.use(softAuth);
pageRouter.use((req, res, next) => {
  res.locals.currentPath = req.path;
  next();
});

/* ── Block admin from job seeker pages ── */
const blockAdmin = (req, res, next) => {
  if (req.user?.role === 'admin') return res.redirect('/user/admin');
  return next();
};

// PUBLIC PAGES
pageRouter.get('/', (req, res) => {
  res.render('index', { user: req.user || null });
});

pageRouter.get('/login', (req, res) => {
  if (req.user) {
    if (req.user.role === 'admin') return res.redirect('/user/admin');
    if (['recruiter', 'coach'].includes(req.user.role)) return res.redirect('/user/home');
    return res.redirect('/user/dashboard');
  }
  return res.render('login', { user: null });
});

pageRouter.get('/signup', (req, res) => {
  if (req.user) {
    if (req.user.role === 'admin') return res.redirect('/user/admin');
    if (['recruiter', 'coach'].includes(req.user.role)) return res.redirect('/user/home');
    return res.redirect('/user/dashboard');
  }
  return res.render('signup', { user: null });
});

pageRouter.get('/gallery', blockAdmin, (req, res) => {
  res.render('templateGallery', { user: req.user || null });
});

pageRouter.get('/templates', blockAdmin, (req, res) => {
  res.render('templates', { user: req.user || null });
});

pageRouter.get('/template02', blockAdmin, (req, res) => {
  res.render('template02', { user: req.user || null });
});

pageRouter.get('/template03', blockAdmin, (req, res) => {
  res.render('template03', { user: req.user || null });
});

// PROTECTED PAGES

// Dashboard — job seekers only
pageRouter.get('/dashboard', requireAuthPage, (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/user/admin');
  if (['recruiter', 'coach'].includes(req.user.role)) return res.redirect('/user/home');
  return res.render('dashboard', { user: req.user });
});

// Admin panel — admin only
pageRouter.get('/admin', requireAuthPage, (req, res) => {
  if (req.user.role !== 'admin') return res.redirect('/user/dashboard');
  return res.render('admin', { user: req.user });
});

// Profile page — authenticated non-admin users
pageRouter.get('/profile', requireAuthPage, (req, res) => {
  if (req.user.role === 'admin') return res.redirect('/user/admin');
  return res.render('profile', { user: req.user });
});

// Recruiter home page (replaces broken duplicate /home redirect)
pageRouter.get('/home', (req, res) => {
  if (!req.user) return res.redirect(req.baseUrl);
  if (req.user.role === 'admin') return res.redirect('/user/admin');
  if (['recruiter', 'coach'].includes(req.user.role)) {
    return res.render('recruiterHome', { user: req.user });
  }
  return res.redirect('/user/dashboard');
});

// Recruiter candidate pool
pageRouter.get('/recruiter', requireAuthPage, (req, res) => {
  if (!['recruiter', 'coach', 'admin'].includes(req.user.role)) {
    return res.redirect('/user/dashboard');
  }
  return res.render('recruiter', { user: req.user });
});

module.exports = pageRouter;
