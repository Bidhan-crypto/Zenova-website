const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const readline = require('readline');
const mongoose = require('mongoose');
const User = require('../models/userModel');
const {
  SUPERADMIN_EMAIL,
  SUPERADMIN_EMAIL_PATTERN,
  reconcileSuperadminRoles,
} = require('../services/superadmin');

function ask(prompt) {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => input.question(prompt, (answer) => {
    input.close();
    resolve(answer.trim());
  }));
}

function askSecret(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Run this setup command in an interactive terminal.'));
  }

  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      process.stdin.removeListener('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (key) => {
      const character = key.toString('utf8');
      if (character === '\u0003') return finish(new Error('Setup cancelled.'));
      if (character === '\r' || character === '\n') return finish();
      if (character === '\u007f' || character === '\b') {
        value = value.slice(0, -1);
        return;
      }
      value += character;
    };

    process.stdin.on('data', onData);
  });
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI in server/.env before running Superadmin setup.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  let user = await User.findOne({ email: SUPERADMIN_EMAIL_PATTERN }).select('+password');

  if (user) {
    const password = await askSecret(`Password for existing ${SUPERADMIN_EMAIL}: `);
    if (!(await user.comparePassword(password))) {
      throw new Error('The existing account password is incorrect; no changes were made.');
    }
  } else {
    const username = await ask('Choose a username for the Superadmin account: ');
    const password = await askSecret('Choose a new password (at least 12 characters): ');
    const confirmation = await askSecret('Confirm the new password: ');
    if (password.length < 12 || password !== confirmation) {
      throw new Error('Passwords must match and contain at least 12 characters.');
    }
    user = await User.create({
      username,
      email: SUPERADMIN_EMAIL,
      password,
      role: 'USER',
    });
  }

  const result = await reconcileSuperadminRoles();
  console.log(`Superadmin setup complete. Roles reconciled (${result.demotedCount} role record(s) reset).`);
}

main()
  .catch((error) => {
    console.error(`Superadmin setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
