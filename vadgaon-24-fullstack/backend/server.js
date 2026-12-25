const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config();
const { scrapeLiveNews } = require('./scraper');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://infilityloop_db_user:5EI4U3OznV0rDVOT@cluster0.gyzyp3q.mongodb.net/vadgaon24?retryWrites=true&w=majority';

app.use(cors());
app.use(express.json());

// MongoDB Schemas & Models
const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  name: { type: String, required: true },
  email: { type: String },
  age: { type: Number },
  role: { type: String, enum: ['admin', 'reporter'], default: 'reporter' },
  createdAt: { type: Date, default: Date.now }
});

const newsSchema = new mongoose.Schema({
  id: { type: Number, unique: true, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  summary: { type: String },
  category: { type: String, required: true },
  location: { type: String, required: true },
  date: { type: String, required: true },
  image: { type: String },
  credits: { type: String },
  sourceLink: { type: String },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const News = mongoose.model('News', newsSchema);

// Connect to MongoDB & Seed Default Data if empty
async function connectDB() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('[Database] Connected to MongoDB successfully.');

    // Ensure default users always exist (upsert)
    await User.findOneAndUpdate(
      { username: 'kshitij24' },
      { username: 'kshitij24', name: 'Kshitij Jadhav', role: 'admin', email: 'kshitij@vadgaon24.com' },
      { upsert: true, new: true }
    );
    await User.findOneAndUpdate(
      { username: 'suhas' },
      { username: 'suhas', name: 'Suhas Jadhav', role: 'reporter', email: 'suhas@vadgaon24.com' },
      { upsert: true, new: true }
    );
    console.log('[Database] Verified default users (kshitij24, suhas).');

    // Seed default news if none exist
    const newsCount = await News.countDocuments();
    if (newsCount === 0) {
      await News.insertMany([
        {
          id: 1,
          title: 'पेठ वडगाव नगरपरिषद नवीन इमारतीचे भूमिपूजन संपन्न',
          category: 'स्थानिक',
          location: 'पेठ वडगाव',
          date: '८ डिसेंबर २०२६',
          image: 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=800&q=80',
          content: 'पेठ वडगाव नगरपरिषदेच्या नवीन प्रशासकीय इमारतीचे भूमिपूजन मोठ्या उत्साहात पार पडले. या आधुनिक इमारतीमुळे नागरिकांची सर्व कामे एकाच छताखाली जलद गतीने होणार आहेत.',
          credits: 'सुहास जाधव, पेठ वडगाव'
        },
        {
          id: 2,
          title: 'छत्रपती शिवाजी महाराज चौक येथे नागरिकांची मोठी गर्दी',
          category: 'स्थानिक',
          location: 'छत्रपती शिवाजी महाराज चौक',
          date: '८ डिसेंबर २०२६',
          image: 'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=800&q=80',
          content: 'पेठ वडगाव येथील छत्रपती शिवाजी महाराज चौक परिसरात आज विविध सामाजिक उपक्रमांमुळे नागरिकांची वर्दळ पाहायला मिळाली.',
          credits: 'वडगाव २४ प्रतिनिधी'
        },
        {
          id: 3,
          title: 'कोल्हापूर जिल्ह्यात थंडीचा कडाका वाढला; तापमान ११ अंशांवर',
          category: 'हवामान',
          location: 'कोल्हापूर',
          date: '८ डिसेंबर २०२६',
          image: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80',
          content: 'डिसेंबरच्या दुसऱ्या आठवड्यात कोल्हापूर जिल्ह्यात शीतवाऱ्यांमुळे थंडीचा जोर तीव्र झाला आहे.',
          credits: 'विशेष प्रतिनिधी'
        }
      ]);
      console.log('[Database] Seeded default news.');
    }

    await checkDatabaseSizeAndPrune();
  } catch (err) {
    console.error('[Database Connection Error]:', err.message);
  }
}

connectDB();

// Smart Rule Engine & Keyword Extraction (Locations strictly: Peth Vadgaon, Kolhapur, Chhatrapati Shivaji Maharaj Chowk, National)
function applyRuleEngine(newsData) {
  const text = `${newsData.title} ${newsData.content} ${newsData.summary || ''}`.toLowerCase();

  let location = newsData.location || 'पेठ वडगाव';
  if (text.includes('शिवाजी महाराज चौक') || text.includes('shivaji chowk')) {
    location = 'छत्रपती शिवाजी महाराज चौक';
  } else if (text.includes('कोल्हापूर') || text.includes('kolhapur')) {
    location = 'कोल्हापूर';
  } else if (text.includes('राष्ट्रीय') || text.includes('india') || text.includes('delhi') || text.includes('government') || text.includes('nation')) {
    location = 'राष्ट्रीय (भारत)';
  } else if (text.includes('पेठ वडगाव') || text.includes('vadgaon') || text.includes('वडगाव')) {
    location = 'पेठ वडगाव';
  }

  let category = newsData.category || 'स्थानिक';
  if (text.includes('ऊस') || text.includes('शेतकरी') || text.includes('कृषी') || text.includes('पाणी') || text.includes('पिक') || text.includes('बाजार') || text.includes('crop') || text.includes('farming')) {
    category = 'शेतकरी/कृषी';
  } else if (text.includes('राजकारण') || text.includes('election') || text.includes('minister') || text.includes('government') || text.includes('आमदार') || text.includes('खासदार')) {
    category = 'राजकारण';
  } else if (text.includes('पाऊस') || text.includes('थंडी') || text.includes('तापमान') || text.includes('हवामान') || text.includes('weather')) {
    category = 'हवामान';
  } else if (text.includes('क्रिकेट') || text.includes('सामना') || text.includes('खेळ') || text.includes('sport')) {
    category = 'खेळ';
  } else if (text.includes('मनोरंजन') || text.includes('चित्रपट') || text.includes('movie') || text.includes('entertainment')) {
    category = 'मनोरंजन';
  } else if (location === 'राष्ट्रीय (भारत)') {
    category = 'राष्ट्रीय';
  }

  return {
    ...newsData,
    id: newsData.id || Date.now() + Math.floor(Math.random() * 1000),
    location,
    category,
    date: newsData.date || new Date().toLocaleDateString('mr-IN'),
    image: newsData.image || 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=800&q=80'
  };
}

// Automatic Database Size Monitor & Pruning (450MB threshold check)
async function checkDatabaseSizeAndPrune() {
  try {
    const dbStats = await mongoose.connection.db.stats();
    const MAX_STORAGE_BYTES = 450 * 1024 * 1024; // 450 MB limit
    const currentStorage = dbStats.storageSize || 0;
    const totalCount = await News.countDocuments();

    console.log(`[Storage Monitor] Database storage size: ${(currentStorage / (1024 * 1024)).toFixed(2)} MB | Total Articles: ${totalCount}`);

    if (currentStorage > MAX_STORAGE_BYTES || totalCount > 5000) {
      console.warn('[Storage Warning] Database storage exceeded 450MB threshold or 5000 items limit. Pruning oldest news...');
      const oldestNews = await News.find().sort({ createdAt: 1 }).limit(200);
      if (oldestNews.length > 0) {
        const oldestIds = oldestNews.map(n => n._id);
        await News.deleteMany({ _id: { $in: oldestIds } });
        console.log(`[Storage Prune] Successfully deleted ${oldestNews.length} oldest articles to free space.`);
      }
    }
  } catch (err) {
    console.error('[Storage Monitor Error]:', err.message);
  }
}

// Automatically run scraper daily / on interval
async function triggerScraper() {
  try {
    const liveItems = await scrapeLiveNews();
    if (liveItems && liveItems.length > 0) {
      for (const item of liveItems) {
        const exists = await News.findOne({ title: item.title });
        if (!exists) {
          const processed = applyRuleEngine(item);
          await News.create(processed);
        }
      }
      console.log(`[Scraper] Successfully added daily news items into Vadgaon 24 feed.`);
    }
    await checkDatabaseSizeAndPrune();
  } catch (err) {
    console.error('[Scraper Error]:', err.message);
  }
}

triggerScraper();
setInterval(triggerScraper, 10 * 60 * 1000);

// API Endpoints
app.get('/api/news', async (_req, res) => {
  try {
    const newsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, count: newsList.length, data: newsList });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/users', async (_req, res) => {
  try {
    const users = await User.find();
    res.json({ success: true, data: users });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/auth', async (req, res) => {
  const { username } = req.body;
  try {
    const user = await User.findOne({ username: new RegExp(`^${(username || '').trim()}$`, 'i') });
    if (user) {
      res.json({ success: true, user });
    } else {
      res.status(401).json({ success: false, message: 'अवैध युजरनेम (Unauthorized username)' });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/users', async (req, res) => {
  const { adminUsername, newUsername, newName, newRole, email, age } = req.body;
  try {
    const admin = await User.findOne({ username: adminUsername, role: 'admin' });
    if (!admin) {
      return res.status(403).json({ success: false, message: 'केवळ ॲडमिन नवीन युजर जोडू शकतात (Admin access required)' });
    }
    if (!newUsername || !newName) {
      return res.status(400).json({ success: false, message: 'युजरनेम आणि नाव आवश्यक आहे' });
    }
    const existing = await User.findOne({ username: new RegExp(`^${newUsername.trim()}$`, 'i') });
    if (existing) {
      return res.status(400).json({ success: false, message: 'हे युजरनेम आधीपासून अस्तित्वात आहे' });
    }
    await User.create({
      username: newUsername.trim(),
      name: newName.trim(),
      role: newRole || 'reporter',
      email: email || '',
      age: age || null
    });
    const allUsers = await User.find();
    res.json({ success: true, data: allUsers });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/news', async (req, res) => {
  const { username, title, content, summary, location, date, reporter, credits, image } = req.body;
  try {
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ success: false, message: 'अनधिकृत प्रवेश (Unauthorized)' });
    }
    if (!title || !content) {
      return res.status(400).json({ success: false, message: 'शीर्षक आणि मजकूर आवश्यक आहे' });
    }

    const rawNews = {
      title,
      content,
      summary: summary || '',
      location: location || 'पेठ वडगाव',
      date: date || new Date().toLocaleDateString('mr-IN'),
      credits: credits || `${reporter || user.name}, ${location || 'वडगाव २४'}`,
      image: image || ''
    };

    const processedNews = applyRuleEngine(rawNews);
    await News.create(processedNews);
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: processedNews, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/scrape', async (_req, res) => {
  await triggerScraper();
  const newsList = await News.find().sort({ _id: -1 });
  res.json({ success: true, count: newsList.length, data: newsList });
});

// Serve static frontend and assets
app.use(express.static(path.join(__dirname, '../frontend')));
app.use('/assets', express.static(path.join(__dirname, '../assets')));

// SPA fallback route
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.listen(PORT, () => {
  console.log(`Vadgaon 24 backend and scraper running on http://localhost:${PORT}`);

  // Keep-alive ping mechanism to prevent Render free tier cold starts (every 10 minutes)
  const KEEP_ALIVE_INTERVAL = 10 * 60 * 1000;
  setInterval(() => {
    const targetUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}/api/news`;
    const protocol = targetUrl.startsWith('https') ? require('https') : require('http');

    protocol.get(targetUrl, (res) => {
      console.log(`[Keep-Alive] Pinged ${targetUrl} - Status: ${res.statusCode}`);
    }).on('error', (err) => {
      console.warn('[Keep-Alive] Ping error:', err.message);
    });
  }, KEEP_ALIVE_INTERVAL);
});
