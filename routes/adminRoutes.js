'use strict';

const express = require('express');
const adminRouter = express.Router();
const { requireAuth, requireRoles } = require('../middleware/authMiddleware');
const { validateObjectIdParam } = require('../middleware/backendValidation');
const User = require('../model/user');

// Every admin route requires active authenticated admin
adminRouter.use(requireAuth, requireRoles('admin'));

// GET /api/admin/users — list non-admin users safely
adminRouter.get('/users', async (req, res, next) => {
  try {
    const users = await User.find({ role: { $ne: 'admin' } })
      .select('-password -__v')
      .sort({ createdAt: -1 });
    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/pending — pending users only
adminRouter.get('/pending', async (req, res, next) => {
  try {
    const users = await User.find({ status: 'pending', role: { $ne: 'admin' } })
      .select('-password -__v')
      .sort({ createdAt: -1 });
    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/admin/approve/:id
adminRouter.patch('/approve/:id', validateObjectIdParam('id'), async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id).select('-password -__v');
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target.role === 'admin') {
      return res.status(403).json({ message: 'Cannot modify admin accounts via this endpoint' });
    }

    target.status = 'active';
    await target.save();
    return res.json({ message: 'User approved', user: target });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/admin/reject/:id
adminRouter.patch('/reject/:id', validateObjectIdParam('id'), async (req, res, next) => {
  try {
    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'Cannot reject your own account' });
    }

    const target = await User.findById(req.params.id).select('-password -__v');
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target.role === 'admin') {
      return res.status(403).json({ message: 'Cannot modify admin accounts via this endpoint' });
    }

    target.status = 'rejected';
    await target.save();
    return res.json({ message: 'User rejected', user: target });
  } catch (err) {
    return next(err);
  }
});

module.exports = adminRouter;
