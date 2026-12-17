const User = require('../models/userModel');

const SUPERADMIN_EMAIL = 'hellobidhan3@gmail.com';
const SUPERADMIN_EMAIL_PATTERN = new RegExp(
  `^${SUPERADMIN_EMAIL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
  'i'
);

function isSuperadminEmail(email) {
  return typeof email === 'string' && email.trim().toLowerCase() === SUPERADMIN_EMAIL;
}

function getEffectiveRole(user) {
  if (isSuperadminEmail(user?.email)) return 'SUPERADMIN';
  return user?.role === 'ADMIN' ? 'ADMIN' : 'USER';
}

async function reconcileSuperadminRoles(UserModel = User) {
  const demoted = await UserModel.updateMany(
    { role: 'SUPERADMIN' },
    { $set: { role: 'USER' } }
  );
  const promoted = await UserModel.updateOne(
    { email: SUPERADMIN_EMAIL_PATTERN },
    { $set: { role: 'SUPERADMIN' } }
  );

  return {
    demotedCount: demoted.modifiedCount ?? demoted.nModified ?? 0,
    promotedCount: promoted.modifiedCount ?? promoted.nModified ?? 0,
  };
}

module.exports = {
  SUPERADMIN_EMAIL,
  SUPERADMIN_EMAIL_PATTERN,
  isSuperadminEmail,
  getEffectiveRole,
  reconcileSuperadminRoles,
};
