const mongoose = require('mongoose');
require('dotenv').config({ path: __dirname + '/.env' });

async function inspectUsers() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vadgaon24';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB for read-only inspection');

  // Access the raw collection directly, bypassing Mongoose model hydration/schemas
  const collection = mongoose.connection.collection('users');
  const users = await collection.find({}).toArray();

  const bcryptRegex = /^\$2[aby]\$[0-9]{2}\$.{53}$/;

  for (const u of users) {
    if (u.username === 'kshitij24' || u.username === 'suhas') {
      const hasPasswordHash = Object.prototype.hasOwnProperty.call(u, 'passwordHash');
      const hasPassword = Object.prototype.hasOwnProperty.call(u, 'password');

      const passwordHashVal = u.passwordHash;
      const passwordVal = u.password;

      const passwordHashType = typeof passwordHashVal;
      const passwordType = typeof passwordVal;

      const passwordHashMatchesFormat = hasPasswordHash && typeof passwordHashVal === 'string' && bcryptRegex.test(passwordHashVal);
      const passwordMatchesFormat = hasPassword && typeof passwordVal === 'string' && bcryptRegex.test(passwordVal);

      console.log(`--- Account: ${u.username} ---`);
      console.log(`  passwordHash exists: ${hasPasswordHash} (type: ${passwordHashType}, matches bcrypt format: ${passwordHashMatchesFormat})`);
      console.log(`  password exists:     ${hasPassword} (type: ${passwordType}, matches bcrypt format: ${passwordMatchesFormat})`);
    }
  }

  await mongoose.connection.close();
  console.log('Inspection complete.');
}

inspectUsers().catch(err => {
  console.error('Inspection error:', err.message);
  process.exit(1);
});
