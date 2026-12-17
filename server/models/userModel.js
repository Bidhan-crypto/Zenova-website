const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: [true, 'Username is required'],
    unique: true,
    trim: true,
    minlength: [3, 'Username must be at least 3 characters'],
    maxlength: [20, 'Username must not exceed 20 characters'],
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    trim: true,
    lowercase: true,
    match: [/^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*\.\w{2,}$/, 'Please provide a valid email'],
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters'],
    select: false,
  },
  displayName: {
    type: String,
    trim: true,
    default: 'User',
  },
  profilePicture: {
    type: String,
    default: '',
  },
  role: {
    type: String,
    enum: ['USER', 'ADMIN', 'SUPERADMIN'],
    default: 'USER',
    required: true,
  },
  watchHistory: [
    {
      animeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Anime',
      },
      seasonNumber: {
        type: Number,
        default: 1,
      },
      episodeNumber: {
        type: Number,
        default: 0,
      },
      episodeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Episode',
      },
      watchedAt: {
        type: Date,
        default: Date.now,
      },
      lastWatchedEpisode: {
        type: Number,
        default: 0,
      },
    },
  ],
  myList: [
    {
      animeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Anime',
      },
      addedAt: {
        type: Date,
        default: Date.now,
      },
    },
  ],
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Hash password before saving
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Generate Auth Token
userSchema.methods.generateAuthToken = function () {
  const token = jwt.sign(
    { id: this._id, username: this.username },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
  return token;
};

const User = mongoose.model('User', userSchema);
module.exports = User;