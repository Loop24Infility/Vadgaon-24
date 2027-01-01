const mongoose = require('mongoose');
require('dotenv').config({ path: __dirname + '/.env' });

async function runDiagnostics() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vadgaon24';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB for targeted diagnostics');

  // Define User model matching server.js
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

  const usernameTest = 'kshitij24';

  console.log('--- Check 4: Runtime schema path exists ---');
  const schemaPath = User.schema.path('passwordHash');
  console.log('User.schema.path("passwordHash"):', !!schemaPath, schemaPath ? schemaPath.options : 'none');

  console.log('--- Check 1 & 3: Query comparisons for username:', usernameTest, '---');

  // 1. Standard findOne
  const user1 = await User.findOne({ username: new RegExp(`^${usernameTest}$`, 'i') });
  if (user1) {
    console.log('User1 (User.findOne):');
    console.log('  Object.keys(user.toObject()):', Object.keys(user1.toObject()));
    console.log('  user.isSelected("passwordHash"):', user1.isSelected('passwordHash'));
    console.log('  typeof user.passwordHash:', typeof user1.passwordHash);
    console.log('  user.get("passwordHash") exists:', !!user1.get('passwordHash'));
  } else {
    console.log('User1 not found');
  }

  // 2. findOne with .select('+passwordHash')
  const user2 = await User.findOne({ username: new RegExp(`^${usernameTest}$`, 'i') }).select('+passwordHash');
  if (user2) {
    console.log('User2 (User.findOne(...).select("+passwordHash")):');
    console.log('  Object.keys(user.toObject()):', Object.keys(user2.toObject()));
    console.log('  user.isSelected("passwordHash"):', user2.isSelected('passwordHash'));
    console.log('  typeof user.passwordHash:', typeof user2.passwordHash);
    console.log('  user.get("passwordHash") exists:', !!user2.get('passwordHash'));
  } else {
    console.log('User2 not found');
  }

  // 3. Native collection findOne
  const rawDoc = await User.collection.findOne({ username: new RegExp(`^${usernameTest}$`, 'i') });
  if (rawDoc) {
    console.log('RawDoc (User.collection.findOne):');
    console.log('  Object.keys(rawDoc):', Object.keys(rawDoc));
    console.log('  has passwordHash:', Object.prototype.hasOwnProperty.call(rawDoc, 'passwordHash'));
    console.log('  typeof rawDoc.passwordHash:', typeof rawDoc.passwordHash);
  } else {
    console.log('RawDoc not found');
  }

  console.log('--- Check 5: mongoose.models check ---');
  console.log('mongoose.modelNames():', mongoose.modelNames());

  await mongoose.connection.close();
  console.log('Diagnostics complete.');
}

runDiagnostics().catch(err => {
  console.error('Diagnostic error:', err);
  process.exit(1);
});
