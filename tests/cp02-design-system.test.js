'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_cp02_design_system_12345';
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const User = require('../model/user');
const { createApp } = require('../app');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const mockUsers = new Map([
  ['507f1f77bcf86cd799439011', { _id: '507f1f77bcf86cd799439011', firstName: 'Jane', lastName: 'Seeker', email: 'jane@test.local', role: 'jobseeker', status: 'active' }],
  ['507f1f77bcf86cd799439012', { _id: '507f1f77bcf86cd799439012', firstName: 'Bob', lastName: 'Recruiter', email: 'bob@test.local', role: 'recruiter', status: 'active' }],
  ['507f1f77bcf86cd799439013', { _id: '507f1f77bcf86cd799439013', firstName: 'Root', lastName: 'Admin', email: 'admin@test.local', role: 'admin', status: 'active' }],
]);

let originalFindById;
let app;

function makeCookieFor(userId) {
  const u = mockUsers.get(userId);
  const token = jwt.sign(
    { _id: u._id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role },
    process.env.JWT_SECRET,
    { expiresIn: '1h', algorithm: 'HS256' }
  );
  return `token=${token}`;
}

async function renderPath(urlPath, cookie = '') {
  const socket = new PassThrough();
  socket.remoteAddress = '127.0.0.1';
  const req = new http.IncomingMessage(socket);
  req.method = 'GET';
  req.url = urlPath;
  req.headers = { host: 'localhost' };
  if (cookie) req.headers.cookie = cookie;

  const res = new http.ServerResponse(req);
  const outSocket = new PassThrough();
  const chunks = [];
  outSocket.on('data', (c) => chunks.push(c));
  res.assignSocket(outSocket);

  const done = new Promise((resolve, reject) => {
    res.on('finish', resolve);
    res.on('error', reject);
  });

  app(req, res);
  req.push(null);
  await done;

  const raw = Buffer.concat(chunks).toString('utf8');
  const idx = raw.indexOf('\r\n\r\n');
  return {
    status: res.statusCode,
    html: idx >= 0 ? raw.slice(idx + 4) : raw,
  };
}

function extractLocalAssetPaths(html) {
  const matches = [];
  const regex = /(?:href|src)="(\/(?:css|js)\/[^"?]+)(?:\?[^"]*)?"/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

test.before(() => {
  originalFindById = User.findById;
  User.findById = (id) => ({
    select() {
      return {
        lean() {
          return Promise.resolve(mockUsers.get(String(id)) || null);
        },
      };
    },
  });
  app = createApp();
});

test.after(() => {
  User.findById = originalFindById;
});

test('Public & Auth pages use unified Resumify brand, design tokens, and valid local assets', async () => {
  const routes = [
    { path: '/user/', expectedStatus: 200 },
    { path: '/user/login', expectedStatus: 200 },
    { path: '/user/signup', expectedStatus: 200 },
    { path: '/user/gallery', expectedStatus: 200 },
    { path: '/user/templates', expectedStatus: 200 },
    { path: '/user/template02', expectedStatus: 200 },
    { path: '/user/template03', expectedStatus: 200 },
    { path: '/user/does-not-exist-404', expectedStatus: 404 },
  ];

  for (const { path: routePath, expectedStatus } of routes) {
    const { status, html } = await renderPath(routePath);
    assert.equal(status, expectedStatus, `Unexpected status for ${routePath}`);
    assert.match(html, /Resumify/, `${routePath} should render Resumify branding`);
    assert.doesNotMatch(html, /ResumeBuilder|ResumeHub/, `${routePath} should not contain legacy brand names`);
    assert.match(html, /\/css\/all\/tokens\.css/, `${routePath} must load tokens.css`);
    assert.match(html, /\/css\/all\/components\.css/, `${routePath} must load components.css`);

    const assets = extractLocalAssetPaths(html);
    assert.ok(assets.length > 0, `${routePath} should reference local assets`);
    for (const asset of assets) {
      const diskPath = path.join(PUBLIC_DIR, asset);
      assert.ok(fs.existsSync(diskPath), `Missing static asset ${asset} referenced in ${routePath}`);
    }
  }
});

test('Authenticated role workspaces render SaaS App Shell with role-specific sidebar & valid assets', async () => {
  const jsCookie = makeCookieFor('507f1f77bcf86cd799439011');
  const recCookie = makeCookieFor('507f1f77bcf86cd799439012');
  const admCookie = makeCookieFor('507f1f77bcf86cd799439013');

  const checks = [
    { path: '/user/dashboard', cookie: jsCookie, mustContain: ['app-sidebar', 'My Resumes', 'Resume Builder'] },
    { path: '/user/gallery', cookie: jsCookie, mustContain: ['app-sidebar', 'Resume Templates'] },
    { path: '/user/templates', cookie: jsCookie, mustContain: ['app-sidebar', 'builder-grid', 'atsCheckBtn'] },
    { path: '/user/template02', cookie: jsCookie, mustContain: ['app-sidebar', 'builder-grid', 'atsCheckBtn'] },
    { path: '/user/template03', cookie: jsCookie, mustContain: ['app-sidebar', 'builder-grid', 'atsCheckBtn'] },
    { path: '/user/profile', cookie: jsCookie, mustContain: ['app-sidebar', 'Profile &amp; Settings'] },
    { path: '/user/home', cookie: recCookie, mustContain: ['app-sidebar', 'Recruiter Overview', 'Candidate Pool'] },
    { path: '/user/recruiter', cookie: recCookie, mustContain: ['app-sidebar', 'Candidate Pool', 'Google SWE', 'Amazon SWE'] },
    { path: '/user/admin', cookie: admCookie, mustContain: ['app-sidebar', 'Admin Governance', 'User Approvals'] },
  ];

  for (const c of checks) {
    const { status, html } = await renderPath(c.path, c.cookie);
    assert.equal(status, 200, `Expected 200 for ${c.path}`);
    assert.doesNotMatch(html, /ResumeBuilder|ResumeHub/, `${c.path} should not contain legacy brand names`);
    assert.match(html, /\/css\/all\/app-shell\.css/, `${c.path} must load app-shell.css`);

    for (const token of c.mustContain) {
      assert.ok(html.includes(token), `${c.path} missing expected content: ${token}`);
    }

    for (const asset of extractLocalAssetPaths(html)) {
      const diskPath = path.join(PUBLIC_DIR, asset);
      assert.ok(fs.existsSync(diskPath), `Missing static asset ${asset} referenced in ${c.path}`);
    }
  }
});
