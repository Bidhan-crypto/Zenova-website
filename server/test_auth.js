const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('./models/userModel');
const userRoutes = require('./routes/user');
const auth = require('./middleware/auth');
const { authorizeRoles } = auth;
const {
  SUPERADMIN_EMAIL,
  getEffectiveRole,
  reconcileSuperadminRoles,
} = require('./services/superadmin');

function runAuthorization(role, allowedRoles) {
  const req = role ? { user: { role } } : {};
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let continued = false;
  authorizeRoles(...allowedRoles)(req, res, () => { continued = true; });
  return { res, continued };
}

test('ADMIN and SUPERADMIN can access content-management routes', () => {
  assert.equal(runAuthorization('ADMIN', ['ADMIN', 'SUPERADMIN']).continued, true);
  assert.equal(runAuthorization('SUPERADMIN', ['ADMIN', 'SUPERADMIN']).continued, true);
});

test('only SUPERADMIN can access user-management routes', () => {
  assert.equal(runAuthorization('ADMIN', ['SUPERADMIN']).res.statusCode, 403);
  assert.equal(runAuthorization('USER', ['SUPERADMIN']).res.statusCode, 403);
  assert.equal(runAuthorization('SUPERADMIN', ['SUPERADMIN']).continued, true);
});

test('unauthenticated requests are denied', () => {
  const result = runAuthorization(null, ['ADMIN', 'SUPERADMIN']);
  assert.equal(result.res.statusCode, 401);
  assert.equal(result.continued, false);
});

test('only the designated email receives the effective SUPERADMIN role', () => {
  assert.equal(getEffectiveRole({ email: ` ${SUPERADMIN_EMAIL.toUpperCase()} `, role: 'USER' }), 'SUPERADMIN');
  assert.equal(getEffectiveRole({ email: 'other@example.com', role: 'SUPERADMIN' }), 'USER');
  assert.equal(getEffectiveRole({ email: 'admin@example.com', role: 'ADMIN' }), 'ADMIN');
});

test('reconciliation demotes existing superadmins and promotes only an existing designated account', async () => {
  const calls = [];
  const fakeUsers = {
    updateMany: async (...args) => {
      calls.push(['updateMany', ...args]);
      return { modifiedCount: 2 };
    },
    updateOne: async (...args) => {
      calls.push(['updateOne', ...args]);
      return { modifiedCount: 1 };
    },
  };

  const result = await reconcileSuperadminRoles(fakeUsers);

  assert.deepEqual(result, { demotedCount: 2, promotedCount: 1 });
  assert.deepEqual(calls[0], [
    'updateMany',
    { role: 'SUPERADMIN' },
    { $set: { role: 'USER' } },
  ]);
  assert.equal(calls[1][0], 'updateOne');
  assert.equal(calls[1][1].email.test(SUPERADMIN_EMAIL), true);
  assert.deepEqual(calls[1][2], { $set: { role: 'SUPERADMIN' } });
});

test('accepts a bearer token signed with the backend secret', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousFindById = User.findById;
  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findById = () => ({
    select: async () => ({
      _id: { toString: () => 'user-id' },
      username: 'test-user',
      email: 'test@example.com',
      role: 'USER',
    }),
  });

  const token = jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json() {},
  };
  let continued = false;

  try {
    await auth(req, res, () => { continued = true; });
    assert.equal(continued, true);
    assert.equal(req.user.id, 'user-id');
  } finally {
    User.findById = previousFindById;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('a normal ADMIN cannot promote an account through the user-management API', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousFindById = User.findById;
  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findById = () => ({
    select: async () => ({
      _id: { toString: () => 'admin-id' },
      username: 'test-admin',
      email: 'admin@example.com',
      role: 'ADMIN',
    }),
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', require('./routes/admin'));
  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const token = jwt.sign({ id: 'admin-id' }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/users/012345678901234567890123/role`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'SUPERADMIN' }),
    });

    assert.equal(response.status, 403);
  } finally {
    User.findById = previousFindById;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('public registration cannot claim the reserved Superadmin email', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/users', userRoutes);
  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'claimed-address',
        email: SUPERADMIN_EMAIL,
        password: 'a-password-they-chose',
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.match(body.message, /secure Superadmin setup command/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('hashes passwords in the async save hook without requiring a database write', async () => {
  const password = 'diagnostic-password';
  const user = new User({
    username: 'diagnostic-user',
    email: 'diagnostic@example.invalid',
    password,
  });

  await User.schema.s.hooks.execPre('save', user, []);

  assert.notEqual(user.password, password);
  assert.equal(await user.comparePassword(password), true);
});

test('login accepts a trimmed username or case-insensitive email', async () => {
  const originalFindOne = User.findOne;
  const expectedQuery = {
    $or: [
      { username: 'TEST@example.com' },
      { email: 'test@example.com' },
    ],
  };
  const user = {
    _id: 'user-id',
    username: 'test-user',
    email: 'test@example.com',
    displayName: 'Test User',
    role: 'USER',
    comparePassword: async (password) => password === 'correct-password',
    generateAuthToken: () => 'test-signed-token',
  };
  User.findOne = (query) => {
    assert.deepEqual(query, expectedQuery);
    return { select: async () => user };
  };

  const app = express();
  app.use(express.json());
  app.use('/api/users', userRoutes);
  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '  TEST@example.com ', password: 'correct-password' }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.token, 'test-signed-token');
    assert.equal(body.user.username, 'test-user');
  } finally {
    User.findOne = originalFindOne;
    await new Promise((resolve) => server.close(resolve));
  }
});
