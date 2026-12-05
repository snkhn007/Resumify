'use strict';

const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: true,
    minlength: 3,
    maxlength: 50,
    trim: true
  },
  lastName: {
    type: String,
    required: true,
    minlength: 3,
    maxlength: 50,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['jobseeker', 'recruiter', 'coach', 'admin'],
    default: 'jobseeker'
  },
  status: {
    type: String,
    enum: ['active', 'pending', 'rejected'],
    default: 'active' // jobseekers are active immediately
  },
  shortlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Resume' }]
}, { timestamps: true });

userSchema.index({ role: 1, status: 1 });

// HASH PASSWORD BEFORE SAVING
userSchema.pre('save', async function () {
  if (!this.isModified('password')) {
    return;
  }
  const saltRounds = 10;
  this.password = await bcrypt.hash(this.password, saltRounds);
});

// helper for login password check
userSchema.methods.comparePassword = function (password) {
  return bcrypt.compare(password, this.password);
};

// Defense-in-depth: never serialize password or internal version key
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.password;
    delete ret.__v;
    return ret;
  }
});

const User = mongoose.model('User', userSchema);

module.exports = User;
