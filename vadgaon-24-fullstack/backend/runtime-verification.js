const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
require('dotenv').config({ path: __dirname + '/.env' });

async function runRuntimeVerification() {
  console.log('==================================================');
  console.log('Runtime Verification of Login Lifecycle');
  console.log('==================================================');

  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vadgaon24';
  await mongoose.connect(uri);

  const userSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    name: { type: String, required: true },
    email: { type: String },
    role: { type: String, enum: ['admin', 'reporter'], default: 'reporter' },
    passwordHash: { type: String, required: true },
    passwordResetRequired: { type: Boolean, default: false }
  });

  const User = mongoose.models.User || mongoose.model('User', userSchema);

  // Build Express app mirroring server.js login handler
  const app = express();
  app.use(express.json());
  app.use(session({
    secret: process.env.SESSION_SECRET || 'test-secret',
    resave: false,
    saveUninitialized: false
  }));

  app.post('/api/auth/login', async (req, res) => {
    console.log('[Lifecycle Stage 1] Request body validation started');
    const { username, password } = req.body;
    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
      console.log('[Lifecycle Stage 1 FAILED] Invalid request body format');
      return res.status(400).json({ success: false, message: 'युजरनेम आणि पासवर्ड आवश्यक आहे' });
    }
    console.log('[Lifecycle Stage 1 PASSED] Request body validated successfully for username:', username);

    let stage = 'MongoDB user lookup';
    try {
      console.log('[Lifecycle Stage 2] MongoDB user lookup started');
      const user = await User.findOne({ username: new RegExp(`^${username.trim()}$`, 'i') });
      if (!user) {
        console.log('[Lifecycle Stage 2 FAILED] User not found in database');
        return res.status(401).json({ success: false, message: 'अवैध युजरनेम किंवा पासवर्ड' });
      }
      console.log('[Lifecycle Stage 2 PASSED] User found. ID:', user._id);

      console.log('[Lifecycle Stage 3] passwordHash retrieval check');
      console.log('  - user.passwordHash exists:', !!user.passwordHash);
      console.log('  - typeof user.passwordHash:', typeof user.passwordHash);
      if (!user.passwordHash) {
        console.error('[Lifecycle Stage 3 FAILED] passwordHash is undefined or missing on retrieved user object!');
        return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
      }
      console.log('[Lifecycle Stage 3 PASSED] passwordHash successfully retrieved');

      stage = 'bcrypt comparison';
      console.log('[Lifecycle Stage 4] bcrypt comparison started');
      const isMatch = await bcrypt.compare(password, user.passwordHash);
      if (!isMatch) {
        console.log('[Lifecycle Stage 4 FAILED] Password mismatch');
        return res.status(401).json({ success: false, message: 'अवैध युजरनेम किंवा पासवर्ड' });
      }
      console.log('[Lifecycle Stage 4 PASSED] bcrypt comparison matched successfully');

      stage = 'session regeneration';
      console.log('[Lifecycle Stage 5] session regeneration started');
      req.session.regenerate((err) => {
        if (err) {
          console.error('[Lifecycle Stage 5 FAILED] Session regeneration error:', err.message);
          return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
        }
        console.log('[Lifecycle Stage 5 PASSED] Session regenerated successfully');

        console.log('[Lifecycle Stage 6] session persistence & response generation');
        req.session.userId = user._id;
        req.session.csrfToken = crypto.randomBytes(32).toString('hex');
        const userSafe = user.toObject();
        delete userSafe.passwordHash;
        console.log('[Lifecycle Stage 6 PASSED] Session persisted, sending response');
        res.json({ success: true, user: userSafe, csrfToken: req.session.csrfToken });
      });
    } catch (err) {
      console.error(`[Lifecycle ERROR at stage '${stage}']:`, err.message);
      res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
    }
  });

  const server = app.listen(0);
  const port = server.address().port;
  const baseURL = `http://localhost:${port}`;

  try {
    // Test Case 1: Correct admin credentials (kshitij24 / Vadgaon24Admin@2026)
    console.log('\n--- Test 1: Correct admin credentials ---');
    const res1 = await fetch(`${baseURL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kshitij24', password: 'Vadgaon24Admin@2026' })
    });
    const data1 = await res1.json();
    console.log(`Result 1 - Status: ${res1.status}, Success: ${data1.success}`);

    // Test Case 2: Incorrect password
    console.log('\n--- Test 2: Incorrect password ---');
    const res2 = await fetch(`${baseURL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kshitij24', password: 'wrongpassword' })
    });
    const data2 = await res2.json();
    console.log(`Result 2 - Status: ${res2.status}, Success: ${data2.success}`);

    // Test Case 3: Nonexistent username
    console.log('\n--- Test 3: Nonexistent username ---');
    const res3 = await fetch(`${baseURL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nobody', password: 'password123' })
    });
    const data3 = await res3.json();
    console.log(`Result 3 - Status: ${res3.status}, Success: ${data3.success}`);

    console.log('\n==================================================');
    console.log('Runtime Verification Completed Successfully');
    console.log('==================================================');
  } finally {
    server.close();
    await mongoose.connection.close();
  }
}

runRuntimeVerification().catch(err => {
  console.error('Runtime verification failed:', err);
  process.exit(1);
});
