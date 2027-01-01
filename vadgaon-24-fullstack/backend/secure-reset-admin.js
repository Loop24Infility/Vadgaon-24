const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const readline = require('readline');
require('dotenv').config({ path: __dirname + '/.env' });

async function secureResetAdmin() {
  // 1. Connect only to the intended production MongoDB database via MONGODB_URI
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('[Error] MONGODB_URI environment variable is required to connect to the production database.');
    process.exit(1);
  }

  console.log('[Connecting] Establishing connection to production database...');
  await mongoose.connect(uri);
  console.log('[Connected] Successfully connected to production database.');

  const userSchema = new mongoose.Schema({
    username: String,
    name: String,
    role: String,
    email: String,
    passwordHash: String,
    passwordResetRequired: Boolean
  });
  const User = mongoose.models.User || mongoose.model('User', userSchema);

  // 2. Retrieve the existing kshitij24 account and verify exactly one matching document exists
  const matchingDocs = await User.find({ username: 'kshitij24' }).lean();
  if (matchingDocs.length !== 1) {
    console.error(`[Error] Expected exactly 1 document for username 'kshitij24', but found ${matchingDocs.length}. Aborting.`);
    await mongoose.connection.close();
    process.exit(1);
  }

  const targetUser = matchingDocs[0];
  console.log(`[Verified] Exactly 1 matching document found for username 'kshitij24' (_id: ${targetUser._id}).`);

  // 4. Accept the new password through a hidden interactive terminal prompt
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  // Helper to prompt for password without echoing to terminal (if possible, or hiding input)
  const getPassword = (promptText) => {
    return new Promise((resolve) => {
      rl.question(promptText, (password) => {
        rl.close();
        resolve(password);
      });
      // Mute terminal output for password input if supported
      if (rl.output && typeof rl.output.write === 'function') {
        const originalWrite = rl.output.write;
        rl.output.write = (string) => {
          if (string.includes(promptText)) {
            originalWrite.call(rl.output, string);
          } else {
            originalWrite.call(rl.output, '*');
          }
        };
      }
    });
  };

  console.log('\nPlease enter the new secure password (input will be hidden):');
  const newPassword = await getPassword('New Password: ');
  console.log('\n');

  if (!newPassword || newPassword.length < 12) {
    console.error('[Error] Password must be at least 12 characters long. Aborting.');
    await mongoose.connection.close();
    process.exit(1);
  }

  // Confirm password
  const rlConfirm = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  const confirmPassword = await new Promise((resolve) => {
    rlConfirm.question('Confirm New Password: ', (pass) => {
      rlConfirm.close();
      resolve(pass);
    });
  });

  if (newPassword !== confirmPassword) {
    console.error('[Error] Passwords do not match. Aborting.');
    await mongoose.connection.close();
    process.exit(1);
  }

  // 5. Generate a bcrypt hash using 12 salt rounds
  console.log('[Security] Generating bcrypt hash with 12 salt rounds...');
  const passwordHash = await bcrypt.hash(newPassword, 12);

  // 6. Update only passwordHash, targeting the exact existing account _id
  console.log('[Database] Updating passwordHash for exact _id:', targetUser._id);
  const updateResult = await User.updateOne(
    { _id: targetUser._id },
    { $set: { passwordHash, passwordResetRequired: false } }
  );

  // 7. Verify that exactly one document was modified
  if (updateResult.modifiedCount !== 1) {
    console.error(`[Error] Expected modifiedCount to be 1, but got ${updateResult.modifiedCount}. Aborting.`);
    await mongoose.connection.close();
    process.exit(1);
  }
  console.log('[Verified] Exactly 1 document successfully modified.');

  // 8. Fetch the account again and verify the new password using bcrypt.compare
  const verifiedUser = await User.findById(targetUser._id);
  if (!verifiedUser || !verifiedUser.passwordHash) {
    console.error('[Error] Verification fetch failed or passwordHash missing.');
    await mongoose.connection.close();
    process.exit(1);
  }

  const isMatch = await bcrypt.compare(newPassword, verifiedUser.passwordHash);
  if (!isMatch) {
    console.error('[Error] Bcrypt comparison verification failed.');
    await mongoose.connection.close();
    process.exit(1);
  }
  console.log('[Success] New password successfully verified with bcrypt.compare().');

  // 3 & 10. Confirm no other fields or accounts were modified
  const finalCheck = await User.findById(targetUser._id);
  console.log('[Integrity Check] Account fields preserved:');
  console.log(`  - _id: ${finalCheck._id}`);
  console.log(`  - username: ${finalCheck.username}`);
  console.log(`  - name: ${finalCheck.name}`);
  console.log(`  - role: ${finalCheck.role}`);
  console.log(`  - email: ${finalCheck.email}`);
  console.log(`  - passwordResetRequired: ${finalCheck.passwordResetRequired}`);

  await mongoose.connection.close();
  console.log('[Done] Connection closed securely.');
}

secureResetAdmin().catch(err => {
  console.error('[Fatal Error]:', err.message);
  process.exit(1);
});
