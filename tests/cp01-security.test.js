'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');

// Configure deterministic test environment before importing app/models
process.env.JWT_SECRET = 'test_jwt_secret_key_for_cp01_security_suite_12345';
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const User = require('../model/user');
const Resume = require('../model/resume');
const { createApp } = require('../app');
const { escapeRegex, sanitizeLink, isValidObjectId } = require('../utils/security');

/* ------------------------------------------------------------------
   Lightweight In-Memory Mongoose Model Harness (zero prod DB touch)
   ------------------------------------------------------------------ */
const usersStore = new Map();
const resumesStore = new Map();

function genObjectId() {
  return crypto.randomBytes(12).toString('hex');
}

function makeQuery(resolveFn) {
  const state = {
    selectSpec: null,
    populateSpec: null,
    sortSpec: null,
    skipVal: 0,
    limitVal: null,
    leanFlag: false,
  };
  const q = {
    select(spec) { state.selectSpec = spec; return q; },
    populate(field, select) { state.populateSpec = { field, select }; return q; },
    sort(spec) { state.sortSpec = spec; return q; },
    skip(n) { state.skipVal = n; return q; },
    limit(n) { state.limitVal = n; return q; },
    lean() { state.leanFlag = true; return q; },
    distinct(field) {
      return Promise.resolve().then(async () => {
        const docs = await resolveFn(state);
        return Array.isArray(docs) ? docs.map((d) => d[field]) : [];
      });
    },
    then(resolve, reject) {
      return Promise.resolve().then(() => resolveFn(state)).then(resolve, reject);
    },
  };
  return q;
}

function applySelect(doc, spec) {
  if (!doc || !spec) return doc ? { ...doc } : null;
  const copy = { ...doc };
  const parts = spec.split(/\s+/).filter(Boolean);
  const excludes = parts.filter((p) => p.startsWith('-')).map((p) => p.slice(1));
  const includes = parts.filter((p) => !p.startsWith('-'));
  if (includes.length > 0) {
    const out = { _id: copy._id };
    for (const k of includes) out[k] = copy[k];
    return out;
  }
  for (const k of excludes) delete copy[k];
  return copy;
}

function matchesQuery(doc, query = {}) {
  for (const [key, cond] of Object.entries(query)) {
    if (key === '$or') {
      if (!cond.some((sub) => matchesQuery(doc, sub))) return false;
      continue;
    }
    const val = doc[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$in' in cond) {
        const ids = cond.$in.map(String);
        if (!ids.includes(String(val))) return false;
      } else if ('$ne' in cond) {
        if (String(val) === String(cond.$ne)) return false;
      } else if ('$regex' in cond) {
        const rx = new RegExp(cond.$regex, cond.$options || '');
        if (!rx.test(String(val || ''))) return false;
      }
    } else if (String(val) !== String(cond)) {
      return false;
    }
  }
  return true;
}

function attachUserMethods(record) {
  return {
    ...record,
    comparePassword(candidate) {
      return bcrypt.compare(candidate, record.password);
    },
    async save() {
      const existing = usersStore.get(String(this._id)) || {};
      const merged = { ...existing, ...this };
      if (this.password && !this.password.startsWith('$2')) {
        merged.password = await bcrypt.hash(this.password, 10);
      }
      merged.updatedAt = new Date();
      usersStore.set(String(this._id), merged);
      return this;
    },
    toJSON() {
      const copy = { ...this };
      delete copy.password;
      delete copy.__v;
      return copy;
    },
  };
}

function attachResumeMethods(record) {
  return {
    ...record,
    async save() {
      this.updatedAt = new Date();
      resumesStore.set(String(this._id), { ...this });
      return this;
    },
    toJSON() {
      const copy = { ...this };
      delete copy.__v;
      return copy;
    },
  };
}

// Install stubs on User & Resume models
User.findOne = (query) => makeQuery(({ selectSpec }) => {
  for (const raw of usersStore.values()) {
    if (matchesQuery(raw, query)) {
      const selected = applySelect(raw, selectSpec);
      return attachUserMethods(selected);
    }
  }
  return null;
});

User.findById = (id) => makeQuery(({ selectSpec }) => {
  const raw = usersStore.get(String(id));
  if (!raw) return null;
  const selected = applySelect(raw, selectSpec);
  return attachUserMethods(selected);
});

User.find = (query = {}) => makeQuery(({ selectSpec }) => {
  const results = [];
  for (const raw of usersStore.values()) {
    if (matchesQuery(raw, query)) {
      results.push(attachUserMethods(applySelect(raw, selectSpec)));
    }
  }
  return results;
});

User.create = async (data) => {
  for (const u of usersStore.values()) {
    if (u.email === data.email) {
      const err = new Error('Duplicate email');
      err.code = 11000;
      throw err;
    }
  }
  const _id = genObjectId();
  const hashedPassword = await bcrypt.hash(data.password, 10);
  const now = new Date();
  const doc = {
    _id,
    firstName: data.firstName,
    lastName: data.lastName,
    email: data.email.toLowerCase(),
    password: hashedPassword,
    role: data.role || 'jobseeker',
    status: data.status || 'active',
    shortlist: [],
    createdAt: now,
    updatedAt: now,
  };
  usersStore.set(_id, doc);
  return attachUserMethods(doc);
};

User.findByIdAndUpdate = (id, update) => makeQuery(({ selectSpec }) => {
  const raw = usersStore.get(String(id));
  if (!raw) return null;
  const next = { ...raw, shortlist: [...(raw.shortlist || [])] };
  if (update.$addToSet?.shortlist) {
    const val = String(update.$addToSet.shortlist);
    if (!next.shortlist.map(String).includes(val)) next.shortlist.push(val);
  } else if (update.$pull?.shortlist) {
    const val = String(update.$pull.shortlist);
    next.shortlist = next.shortlist.filter((s) => String(s) !== val);
  } else {
    Object.assign(next, update);
  }
  next.updatedAt = new Date();
  usersStore.set(String(id), next);
  return attachUserMethods(applySelect(next, selectSpec));
});

Resume.create = async (data) => {
  const _id = genObjectId();
  const now = new Date();
  const doc = {
    _id,
    userId: String(data.userId),
    title: data.title || 'My Resume',
    templateName: data.templateName || 'Classic',
    visibility: data.visibility || 'private',
    fullName: data.fullName || '',
    tagline: data.tagline || '',
    phone: data.phone || '',
    email: data.email || '',
    linkedin: data.linkedin || '',
    github: data.github || '',
    summary: data.summary || '',
    skills: data.skills || '',
    experience: data.experience || [],
    education: data.education || [],
    projects: data.projects || [],
    createdAt: now,
    updatedAt: now,
  };
  resumesStore.set(_id, doc);
  return attachResumeMethods(doc);
};

Resume.findOne = (query) => makeQuery(({ selectSpec, populateSpec }) => {
  for (const raw of resumesStore.values()) {
    if (matchesQuery(raw, query)) {
      const selected = applySelect(raw, selectSpec);
      if (populateSpec?.field === 'userId') {
        const owner = usersStore.get(String(raw.userId));
        selected.userId = owner ? applySelect(owner, populateSpec.select) : null;
      }
      return attachResumeMethods(selected);
    }
  }
  return null;
});

Resume.find = (query = {}) => makeQuery(({ selectSpec, populateSpec, skipVal, limitVal }) => {
  let results = [];
  for (const raw of resumesStore.values()) {
    if (matchesQuery(raw, query)) {
      const selected = applySelect(raw, selectSpec);
      if (populateSpec?.field === 'userId') {
        const owner = usersStore.get(String(raw.userId));
        selected.userId = owner ? applySelect(owner, populateSpec.select) : null;
      }
      results.push(attachResumeMethods(selected));
    }
  }
  if (skipVal) results = results.slice(skipVal);
  if (limitVal !== null) results = results.slice(0, limitVal);
  return results;
});

Resume.countDocuments = async (query = {}) => {
  let count = 0;
  for (const raw of resumesStore.values()) {
    if (matchesQuery(raw, query)) count += 1;
  }
  return count;
};

Resume.findOneAndUpdate = (query, update) => makeQuery(({ selectSpec }) => {
  for (const [id, raw] of resumesStore.entries()) {
    if (matchesQuery(raw, query)) {
      const next = { ...raw, ...update, updatedAt: new Date() };
      resumesStore.set(id, next);
      return attachResumeMethods(applySelect(next, selectSpec));
    }
  }
  return null;
});

Resume.findOneAndDelete = (query) => makeQuery(() => {
  for (const [id, raw] of resumesStore.entries()) {
    if (matchesQuery(raw, query)) {
      resumesStore.delete(id);
      return attachResumeMethods(raw);
    }
  }
  return null;
});

/* ------------------------------------------------------------------
   In-Process Express Request Dispatcher (no TCP socket required)
   ------------------------------------------------------------------ */
let app;

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const tokenCookie = list.find((c) => c.startsWith('token='));
  return tokenCookie ? tokenCookie.split(';')[0] : '';
}

async function request(path, { method = 'GET', body = null, cookie = '' } = {}) {
  const socket = new PassThrough();
  socket.remoteAddress = '127.0.0.1';
  socket.encrypted = false;

  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = path;
  req.headers = { host: 'localhost' };
  if (cookie) req.headers.cookie = cookie;

  let payload = null;
  if (body !== null) {
    payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    req.headers['content-type'] = 'application/json';
    req.headers['content-length'] = String(payload.length);
  }

  const res = new http.ServerResponse(req);
  const outSocket = new PassThrough();
  const chunks = [];
  outSocket.on('data', (chunk) => chunks.push(chunk));
  res.assignSocket(outSocket);

  const finished = new Promise((resolve, reject) => {
    res.on('finish', resolve);
    res.on('error', reject);
  });

  app(req, res);

  if (payload) {
    req.push(payload);
  }
  req.push(null);

  await finished;

  const rawBuffer = Buffer.concat(chunks).toString('utf8');
  const headerEnd = rawBuffer.indexOf('\r\n\r\n');
  const bodyText = headerEnd >= 0 ? rawBuffer.slice(headerEnd + 4) : rawBuffer;
  let json = null;
  try { json = JSON.parse(bodyText); } catch (_) {}

  const rawHeaders = res.getHeaders();
  const headersMap = {
    get(name) {
      const val = rawHeaders[name.toLowerCase()];
      return Array.isArray(val) ? val.join(', ') : val;
    },
  };

  return {
    status: res.statusCode,
    headers: headersMap,
    cookie: extractCookie(rawHeaders['set-cookie']),
    json,
    text: bodyText,
  };
}

test.before(() => {
  app = createApp();
});

test.beforeEach(() => {
  usersStore.clear();
  resumesStore.clear();
});

/* ------------------------------------------------------------------
   Utility Tests
   ------------------------------------------------------------------ */
test('Security utilities escape regex, validate ObjectIds, and block dangerous URLs', () => {
  assert.equal(escapeRegex('a+b*(c)?'), 'a\\+b\\*\\(c\\)\\?');
  assert.equal(isValidObjectId('507f1f77bcf86cd799439011'), true);
  assert.equal(isValidObjectId('not-an-id'), false);
  assert.equal(isValidObjectId('123456789012'), false);
  assert.equal(sanitizeLink('javascript:alert(1)'), '');
  assert.equal(sanitizeLink('  JaVaScRiPt:alert(1) '), '');
  assert.equal(sanitizeLink('data:text/html,<script>'), '');
  assert.equal(sanitizeLink('https://linkedin.com/in/jane'), 'https://linkedin.com/in/jane');
});

/* ------------------------------------------------------------------
   CP-01 Security & Functionality Integration Tests
   ------------------------------------------------------------------ */
test('1. Normal jobseeker registration succeeds with httpOnly cookie and strips password', async () => {
  const res = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      password: 'Password123',
    },
  });

  assert.equal(res.status, 201);
  assert.equal(res.json.user.role, 'jobseeker');
  assert.equal(res.json.user.status, 'active');
  assert.equal(res.json.user.password, undefined);
  assert.ok(res.cookie.startsWith('token='));
});

test('2. Public signup containing role: "admin" or unknown role cannot create an admin', async () => {
  const adminAttempt = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Evil',
      lastName: 'Admin',
      email: 'evil@example.com',
      password: 'Password123',
      role: 'admin',
    },
  });
  assert.equal(adminAttempt.status, 403);
  assert.equal(adminAttempt.cookie, '');
  assert.equal(usersStore.size, 0);

  const upperAdminAttempt = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Evil',
      lastName: 'Admin',
      email: 'evil2@example.com',
      password: 'Password123',
      role: 'ADMIN',
    },
  });
  assert.equal(upperAdminAttempt.status, 403);
  assert.equal(usersStore.size, 0);

  const unknownRoleAttempt = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Weird',
      lastName: 'Role',
      email: 'weird@example.com',
      password: 'Password123',
      role: 'superadmin',
    },
  });
  assert.equal(unknownRoleAttempt.status, 400);
  assert.equal(usersStore.size, 0);
});

test('3. Unauthenticated user cannot access protected API or page endpoints', async () => {
  const me = await request('/api/auth/me');
  assert.equal(me.status, 401);

  const resumes = await request('/api/resumes');
  assert.equal(resumes.status, 401);

  const rec = await request('/api/recruiter/resumes');
  assert.equal(rec.status, 401);

  const adm = await request('/api/admin/users');
  assert.equal(adm.status, 401);

  const dashPage = await request('/user/dashboard');
  assert.equal(dashPage.status, 302);
  assert.equal(dashPage.headers.get('location'), '/user/login');

  const profilePage = await request('/user/profile');
  assert.equal(profilePage.status, 302);
  assert.equal(profilePage.headers.get('location'), '/user/login');
});

test('4 & 5. Jobseeker and recruiter cannot access admin-only endpoints; jobseeker cannot access recruiter endpoints', async () => {
  // Register jobseeker
  const jsRes = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Alice',
      lastName: 'Seeker',
      email: 'alice@example.com',
      password: 'Password123',
    },
  });
  assert.equal(jsRes.status, 201);

  const jsAdmin = await request('/api/admin/users', { cookie: jsRes.cookie });
  assert.equal(jsAdmin.status, 403);

  const jsRec = await request('/api/recruiter/resumes', { cookie: jsRes.cookie });
  assert.equal(jsRec.status, 403);

  // Register recruiter (pending) -> approve via seeded admin -> login -> test admin endpoint
  const recSignup = await request('/api/auth/signup', {
    method: 'POST',
    body: {
      firstName: 'Bob',
      lastName: 'Recruiter',
      email: 'bob@example.com',
      password: 'Password123',
      role: 'recruiter',
    },
  });
  assert.equal(recSignup.status, 403);
  assert.equal(recSignup.cookie, '');

  // Seed admin directly in store (trusted process)
  await User.create({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'admin@resumify.local',
    password: 'AdminPassword123',
    role: 'admin',
    status: 'active',
  });
  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@resumify.local', password: 'AdminPassword123' },
  });
  assert.equal(adminLogin.status, 200);

  // Admin approves Bob
  const pendingList = await request('/api/admin/pending', { cookie: adminLogin.cookie });
  assert.equal(pendingList.status, 200);
  assert.equal(pendingList.json.users.length, 1);
  const bobId = pendingList.json.users[0]._id;

  const approveRes = await request(`/api/admin/approve/${bobId}`, {
    method: 'PATCH',
    cookie: adminLogin.cookie,
  });
  assert.equal(approveRes.status, 200);

  // Recruiter logs in
  const recLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'bob@example.com', password: 'Password123' },
  });
  assert.equal(recLogin.status, 200);

  // Recruiter must get 403 on admin endpoints
  const recAdminUsers = await request('/api/admin/users', { cookie: recLogin.cookie });
  assert.equal(recAdminUsers.status, 403);

  const recApprove = await request(`/api/admin/approve/${bobId}`, {
    method: 'PATCH',
    cookie: recLogin.cookie,
  });
  assert.equal(recApprove.status, 403);
});

test('6 & 7. Resume ownership isolation and private-by-default visibility with explicit consent', async () => {
  // User A & User B sign up
  const userA = await request('/api/auth/signup', {
    method: 'POST',
    body: { firstName: 'User', lastName: 'Alpha', email: 'a@example.com', password: 'Password123' },
  });
  const userB = await request('/api/auth/signup', {
    method: 'POST',
    body: { firstName: 'User', lastName: 'Bravo', email: 'b@example.com', password: 'Password123' },
  });

  // User A creates a resume (without specifying visibility)
  const createRes = await request('/api/resumes', {
    method: 'POST',
    cookie: userA.cookie,
    body: {
      title: 'Alpha Private Resume',
      templateName: 'Google SWE',
      fullName: 'Alpha Candidate',
      skills: 'Node.js, MongoDB',
      linkedin: 'javascript:alert(1)',
    },
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.json.resume.visibility, 'private');
  assert.equal(createRes.json.resume.linkedin, ''); // dangerous URL stripped
  const resumeId = createRes.json.resume._id;

  // User B cannot read, update, change visibility, or delete User A's resume
  const bRead = await request(`/api/resumes/${resumeId}`, { cookie: userB.cookie });
  assert.equal(bRead.status, 404);

  const bUpdate = await request('/api/resumes', {
    method: 'POST',
    cookie: userB.cookie,
    body: { resumeId, fullName: 'Hacked' },
  });
  assert.equal(bUpdate.status, 404);

  const bVis = await request(`/api/resumes/${resumeId}/visibility`, {
    method: 'PATCH',
    cookie: userB.cookie,
    body: { visibility: 'recruiters' },
  });
  assert.equal(bVis.status, 404);

  const bDel = await request(`/api/resumes/${resumeId}`, {
    method: 'DELETE',
    cookie: userB.cookie,
  });
  assert.equal(bDel.status, 404);

  // Active recruiter cannot see User A's private resume
  await User.create({
    firstName: 'Active',
    lastName: 'Recruiter',
    email: 'rec@example.com',
    password: 'Password123',
    role: 'recruiter',
    status: 'active',
  });
  const recLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'rec@example.com', password: 'Password123' },
  });
  assert.equal(recLogin.status, 200);

  const recListPrivate = await request('/api/recruiter/resumes', { cookie: recLogin.cookie });
  assert.equal(recListPrivate.status, 200);
  assert.equal(recListPrivate.json.resumes.length, 0);

  const recDetailPrivate = await request(`/api/recruiter/resumes/${resumeId}`, { cookie: recLogin.cookie });
  assert.equal(recDetailPrivate.status, 404);

  const recShortlistPrivate = await request(`/api/recruiter/shortlist/${resumeId}`, {
    method: 'PATCH',
    cookie: recLogin.cookie,
  });
  assert.equal(recShortlistPrivate.status, 404);

  // User A explicitly opts into recruiter visibility
  const optIn = await request(`/api/resumes/${resumeId}/visibility`, {
    method: 'PATCH',
    cookie: userA.cookie,
    body: { visibility: 'recruiters' },
  });
  assert.equal(optIn.status, 200);
  assert.equal(optIn.json.resume.visibility, 'recruiters');

  // Now recruiter CAN discover, view (without userId.email exposed), and shortlist it
  const recListShared = await request('/api/recruiter/resumes?search=Node.js(.*)+', { cookie: recLogin.cookie });
  assert.equal(recListShared.status, 200);
  assert.equal(recListShared.json.resumes.length, 0); // regex metachars escaped safely

  const recListFound = await request('/api/recruiter/resumes?skill=Node.js', { cookie: recLogin.cookie });
  assert.equal(recListFound.status, 200);
  assert.equal(recListFound.json.resumes.length, 1);
  assert.equal(recListFound.json.resumes[0].userId.email, undefined);

  const recShortlistAdd = await request(`/api/recruiter/shortlist/${resumeId}`, {
    method: 'PATCH',
    cookie: recLogin.cookie,
  });
  assert.equal(recShortlistAdd.status, 200);

  // User A switches resume back to private -> recruiter immediately loses access
  await request(`/api/resumes/${resumeId}/visibility`, {
    method: 'PATCH',
    cookie: userA.cookie,
    body: { visibility: 'private' },
  });
  const recShortlistAfter = await request('/api/recruiter/shortlist', { cookie: recLogin.cookie });
  assert.equal(recShortlistAfter.status, 200);
  assert.equal(recShortlistAfter.json.resumes.length, 0);
});

test('8 & 9. Existing pages, healthcheck, profile update, and error handling work cleanly', async () => {
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');
  assert.ok(health.headers.get('x-content-type-options'));

  const malformed = await request('/api/auth/login', {
    method: 'POST',
    body: '{"email": badjson',
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.json.message, 'Malformed JSON payload');

  const badId = await request('/api/resumes/not-valid-object-id', {
    cookie: (await request('/api/auth/signup', {
      method: 'POST',
      body: { firstName: 'Sam', lastName: 'Tester', email: 'sam@example.com', password: 'Password123' },
    })).cookie,
  });
  assert.equal(badId.status, 400);

  // Recruiter /user/home and /user/profile render 200 instead of broken redirect / 500
  await User.create({
    firstName: 'Rec',
    lastName: 'Home',
    email: 'rechome@example.com',
    password: 'Password123',
    role: 'recruiter',
    status: 'active',
  });
  const recLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'rechome@example.com', password: 'Password123' },
  });
  const recHome = await request('/user/home', { cookie: recLogin.cookie });
  assert.equal(recHome.status, 200);
  assert.match(recHome.text, /Find Your Next/);

  const recProfile = await request('/user/profile', { cookie: recLogin.cookie });
  assert.equal(recProfile.status, 200);
  assert.match(recProfile.text, /Account Profile/);

  const updProf = await request('/api/auth/profile', {
    method: 'PATCH',
    cookie: recLogin.cookie,
    body: { firstName: 'Updated', lastName: 'Recruiter' },
  });
  assert.equal(updProf.status, 200);
  assert.equal(updProf.json.user.firstName, 'Updated');
});
