const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const { getEffectiveRole } = require('../services/superadmin');

const auth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Access denied. No token provided.' });
    }
    
    const token = authHeader.split(' ')[1]; // "Bearer <token>"
    
    if (!token) {
      return res.status(401).json({ message: 'Access denied. Invalid token format.' });
    }
    
    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('_id username email role');

    if (!user) {
      return res.status(401).json({ message: 'User account is unavailable.' });
    }
    
    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: getEffectiveRole(user),
    };
    
    return next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Token is not valid or has expired' });
    }
    return next(error);
  }
};

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }

    return next();
  };
}

module.exports = auth;
module.exports.authorizeRoles = authorizeRoles;