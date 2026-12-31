const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: __dirname + '/.env' });

async function resetAdmin() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vadgaon24';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const UserSchema = new mongoose.Schema({
    username: String,
    name: String,
    role: String,
    email: String,
    passwordHash: String,
    passwordResetRequired: Boolean
  });
  const User = mongoose.models.User || mongoose.model('User', UserSchema);

  const username = 'kshitij24';
  const newPassword = 'Vadgaon24Admin@2026';
  const passwordHash = await bcrypt.hash(newPassword, 10);

  let admin = await User.findOne({ username });
  if (admin) {
    admin.passwordHash = passwordHash;
    admin.passwordResetRequired = false;
    admin.role = 'admin';
    await admin.save();
    console.log(`Updated admin user '${username}'. Password reset to: '${newPassword}'`);
  } else {
    await User.create({
      username,
      name: 'Kshitij Jadhav',
      role: 'admin',
      email: 'kshitij@vadgaon24.com',
      passwordHash,
      passwordResetRequired: false
    });
    console.log(`Created new admin user '${username}' with password: '${newPassword}'`);
  }

  await mongoose.connection.close();
  console.log('Done.');
}

resetAdmin().catch(err => {
  console.error('Error resetting admin:', err);
  process.exit(1);
});
