const mongoose = require('mongoose');
require('dotenv').config({ path: __dirname + '/.env' });

async function investigateDiscrepancy() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vadgaon24';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB for discrepancy investigation');

  const userSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    name: { type: String, required: true },
    email: { type: String },
    age: { type: Number },
    role: { type: String, enum: ['admin', 'reporter'], default: 'reporter' },
    passwordHash: { type: String, required: true },
    passwordResetRequired: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now }
  });

  const User = mongoose.models.User || mongoose.model('User', userSchema);

  // 1 & 2: Check for multiple or case-variant usernames matching kshitij24 or suhas case-insensitively
  const targetUsernames = ['kshitij24', 'suhas'];
  for (const t of targetUsernames) {
    const regex = new RegExp(`^${t}$`, 'i');
    const matches = await User.find({ username: regex });
    console.log(`--- Case-insensitive search for '${t}' ---`);
    console.log(`Found ${matches.length} matching document(s):`);
    matches.forEach((m, idx) => {
      console.log(`  [${idx}] _id: ${m._id}, username: "${m.username}", hasPasswordHash: ${!!m.passwordHash}, type: ${typeof m.passwordHash}`);
    });
  }

  // 3 & 4 & 5 & 6: Simulate login query for kshitij24 and inspect Mongoose vs collection.findOne by _id
  const testUsername = 'kshitij24';
  console.log(`--- Simulating login query for '${testUsername}' ---`);
  const userMongoose = await User.findOne({ username: new RegExp(`^${testUsername.trim()}$`, 'i') });

  if (userMongoose) {
    console.log('Mongoose findOne result:');
    console.log('  matched document _id:', userMongoose._id);
    console.log('  matched username:', userMongoose.username);
    console.log('  passwordHash exists:', Object.prototype.hasOwnProperty.call(userMongoose.toObject(), 'passwordHash'));
    console.log('  typeof passwordHash:', typeof userMongoose.passwordHash);

    // 4. Using matched _id, query User.collection.findOne() directly
    const rawMatch = await User.collection.findOne({ _id: userMongoose._id });
    console.log('User.collection.findOne by same _id:');
    console.log('  has passwordHash:', Object.prototype.hasOwnProperty.call(rawMatch, 'passwordHash'));
    console.log('  typeof passwordHash:', typeof rawMatch.passwordHash);
  } else {
    console.log('No user matched by Mongoose findOne');
  }

  await mongoose.connection.close();
  console.log('Investigation complete.');
}

investigateDiscrepancy().catch(err => {
  console.error('Investigation error:', err);
  process.exit(1);
});
