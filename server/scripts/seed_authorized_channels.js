const path = require('path');
require('dotenv').config({
  path: [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')],
});

const mongoose = require('mongoose');
const User = require('../models/userModel');
const AuthorizedChannel = require('../models/authorizedChannelModel');

const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/ZenovaTV';

const SEED_USER_EMAIL = 'admin@zenova.local';
const SEED_USER_PASSWORD = 'ZenovaAdmin2026!';

const CHANNELS = [
  {
    channelId: 'UCYYhAzgWuxPauRXdPpLAX3Q',
    channelName: 'Muse India',
    uploadsPlaylistId: 'UUYYhAzgWuxPauRXdPpLAX3Q',
    territory: 'IN',
    permittedContent: 'Full anime episodes',
    description: 'Muse India - official anime distributor for India',
  },
  {
    channelId: 'UC67pLBZ_z4Gd46t6mW7uHjA',
    channelName: 'Ani-One India',
    uploadsPlaylistId: 'UU67pLBZ_z4Gd46t6mW7uHjA',
    territory: 'IN',
    permittedContent: 'Full anime episodes',
    description: 'Ani-One India - official anime distributor for India',
  },
  {
    channelId: 'UCGbshtvS9t-8CW11W7TooQg',
    channelName: 'Muse Asia',
    uploadsPlaylistId: 'UUGbshtvS9t-8CW11W7TooQg',
    territory: 'IN',
    permittedContent: 'Full anime episodes',
    description: 'Muse Asia - official anime distributor (secondary source)',
  },
  {
    channelId: 'UCA9nLwuoOjfMJMNt6fG5Rlw',
    channelName: 'Muse Hindi Dub',
    uploadsPlaylistId: 'UUA9nLwuoOjfMJMNt6fG5Rlw',
    territory: 'IN',
    permittedContent: 'Full anime episodes',
    description: 'Muse Hindi Dub - Hindi dubbed anime (secondary source)',
  },
];

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI in .env before running this script.');
  }

  await mongoose.connect(mongoURI);
  console.log('Connected to MongoDB');

  // Ensure a seed admin user exists for createdBy reference
  let adminUser = await User.findOne({ email: SEED_USER_EMAIL });
  if (!adminUser) {
    adminUser = await User.create({
      username: 'zenova-admin',
      email: SEED_USER_EMAIL,
      password: SEED_USER_PASSWORD,
      role: 'ADMIN',
    });
    console.log('Created seed admin user:', adminUser._id);
  } else {
    console.log('Using existing seed admin user:', adminUser._id);
  }

  for (const channelData of CHANNELS) {
    const existing = await AuthorizedChannel.findOne({ channelId: channelData.channelId });
    if (existing) {
      console.log(`Channel already exists: ${channelData.channelName} (${channelData.channelId})`);
      continue;
    }

    const channel = await AuthorizedChannel.create({
      channelId: channelData.channelId,
      channelName: channelData.channelName,
      uploadsPlaylistId: channelData.uploadsPlaylistId,
      territory: channelData.territory,
      permittedContent: channelData.permittedContent,
      rightsVerificationStatus: 'verified',
      permissionExpiresAt: null,
      active: true,
      createdBy: adminUser._id,
    });
    console.log(`Added authorized channel: ${channel.channelName} (${channel.channelId})`);
  }

  const total = await AuthorizedChannel.countDocuments({ active: true, rightsVerificationStatus: 'verified' });
  console.log(`\nTotal active verified authorized channels: ${total}`);
  console.log('Seed complete. You can now run the YouTube discovery scan.');

  mongoose.connection.close();
}

main().catch((error) => {
  console.error('Seed failed:', error.message);
  process.exitCode = 1;
}).finally(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
});
