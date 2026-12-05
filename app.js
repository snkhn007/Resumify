'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');

const connectDB = require('./config/db');
const { apiLimiter } = require('./middleware/rateLimiter');
const { getJwtSecret } = require('./utils/security');

const pageRouter = require('./routes/pageRoutes');
const authRouter = require('./routes/authRoutes');
const resumeRouter = require('./routes/resumeRoutes');
const atsRouter = require('./routes/atsRoutes');
const adminRouter = require('./routes/adminRoutes');
const recruiterRouter = require('./routes/recruiterRoutes');

// Fail fast if JWT_SECRET is missing
getJwtSecret();

function createApp() {
  const app = express();

  // Required behind Render / reverse proxies so rate limiting sees real client IPs
  app.set('trust proxy', 1);

  // Security headers (CSP deferred until inline scripts/handlers are extracted in UI checkpoints)
  app.use(helmet({ contentSecurityPolicy: false }));

  // Bounded body parsing
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // EJS
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  // Static files
  app.use(express.static(path.join(__dirname, 'public')));

  // Healthcheck
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'resumify' });
  });

  // Baseline rate limiter for API routes
  app.use('/api', apiLimiter);

  // Routes
  app.use('/api/recruiter', recruiterRouter);
  app.use('/api/admin', adminRouter);
  app.use('/user', pageRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/resumes', resumeRouter);
  app.use('/api/ats', atsRouter);

  app.get('/', (_req, res) => res.redirect('/user/'));

  // 404 handler (JSON for API routes, 404 page for browser routes)
  app.use((req, res) => {
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(404).json({ message: 'API endpoint not found' });
    }
    return res.status(404).render('404', { user: null });
  });

  // Global error handler — safe client responses without leaking internals
  app.use((err, req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ message: 'Malformed JSON payload' });
    }
    if (err?.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid identifier format' });
    }
    if (err?.name === 'ValidationError') {
      return res.status(400).json({ message: 'Validation error' });
    }

    if (process.env.NODE_ENV !== 'production') {
      console.error(err.stack || err);
    } else {
      console.error('Unhandled error:', err.message);
    }

    if (req.originalUrl.startsWith('/api/')) {
      return res.status(500).json({ message: 'Something went wrong' });
    }
    return res.status(500).render('404', { user: null });
  });

  return app;
}

if (require.main === module) {
  connectDB();
  const app = createApp();
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Resumify running on http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
