const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const path = require('path');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { scrapeLiveNews } = require('./scraper');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('[Database Error]: MONGODB_URI environment variable is required but not set.');
  process.exit(1);
}

const SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error('[Startup Error]: SESSION_SECRET environment variable is missing or insufficiently strong (minimum length 32 characters).');
  process.exit(1);
}

// CORS Allowlist Configuration
const allowedOrigins = [
  'http://localhost:5000',
  'http://localhost:3000',
  'http://localhost:5500',
  process.env.RENDER_EXTERNAL_URL
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(new Error('CORS policy violation: Origin not allowed'));
    }
  },
  credentials: true
}));

// Helmet Security Headers (with CSP compatible with frontend resources)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https://images.unsplash.com", "https://www.berkya.com", "https://blogger.googleusercontent.com"],
      connectSrc: ["'self'", "https://www.berkya.com", "https://news.google.com"]
    }
  },
  crossOriginEmbedderPolicy: false
}));

app.use(express.json({ limit: '1mb' }));

// Rate Limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  message: { success: false, message: 'फार विनंत्या आल्या आहेत. कृपया थोड्या वेळाने प्रयत्न करा.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'GET' && req.path === '/api/news' // Do not restrict public news browsing
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5, // max 5 failed login attempts per IP within 15 minutes
  skipSuccessfulRequests: true, // successful login does not count as failed attempt
  message: { success: false, message: 'खूप वेळा चुकीचे प्रयत्न केले. कृपया १५ मिनिटांनी पुन्हा प्रयत्न करा.' },
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api/', apiLimiter);
app.use('/api/auth/login', loginLimiter);

// Session Configuration with MongoStore
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    mongoUrl: MONGODB_URI,
    touchAfter: 24 * 3600 // 24 hours
  }),
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// CSRF Protection Middleware
function verifyCsrfToken(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  if (['/api/auth/login', '/api/auth/logout', '/api/auth/csrf-token'].includes(req.path)) {
    return next();
  }
  const clientToken = req.headers['x-csrf-token'] || (req.body && req.body._csrf);
  if (!req.session || !req.session.csrfToken || !clientToken || clientToken !== req.session.csrfToken) {
    return res.status(403).json({ success: false, message: 'CSRF token missing or invalid (Forbidden)' });
  }
  next();
}

app.use(verifyCsrfToken);

// MongoDB Schemas & Models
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

const newsSchema = new mongoose.Schema({
  id: { type: Number, unique: true, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  summary: { type: String },
  category: { type: String, required: true },
  location: { type: String, required: true },
  date: { type: String, required: true },
  image: { type: String },
  gallery: [{ type: String }],
  videoUrl: { type: String },
  audioUrl: { type: String },
  audioTitle: { type: String },
  credits: { type: String },
  sourceLink: { type: String },
  status: { type: String, enum: ['published', 'draft', 'archived', 'pending', 'approved', 'rejected'], default: 'published' },
  rejectionReason: { type: String },
  scrapedAt: { type: Date },
  publishedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const News = mongoose.model('News', newsSchema);

const blogSchema = new mongoose.Schema({
  title: { type: String, required: true },
  slug: { type: String, unique: true, required: true },
  excerpt: { type: String },
  content: { type: String, required: true },
  coverImage: { type: String },
  author: { type: String, required: true },
  category: { type: String, required: true, default: 'संपादकीय' },
  tags: [{ type: String }],
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'published' },
  readingTime: { type: String, default: '५ मिनिटे वाचण्यासाठी' },
  publishedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const Blog = mongoose.model('Blog', blogSchema);

const galleryItemSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String },
  mediaType: { type: String, enum: ['image', 'video'], required: true },
  mediaUrl: { type: String, required: true },
  thumbnailUrl: { type: String },
  category: { type: String, required: true, default: 'स्थानिक कार्यक्रम' },
  tags: [{ type: String }],
  submittedBy: { type: String, required: true },
  associatedNewsId: { type: mongoose.Schema.Types.Mixed },
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'published' },
  publishedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const GalleryItem = mongoose.model('GalleryItem', galleryItemSchema);

async function generateBlogSlug(title) {
  let base = title.trim()
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F-]/g, '')
    .replace(/\s+/g, '-');
  if (!base || base.length < 2) {
    base = 'blog-' + Date.now();
  }
  let slug = base;
  let count = 1;
  while (await Blog.findOne({ slug })) {
    slug = `${base}-${count++}`;
  }
  return slug;
}

const homepageConfigSchema = new mongoose.Schema({
  leadArticleId: { type: mongoose.Schema.Types.Mixed },
  featuredArticleIds: [{ type: mongoose.Schema.Types.Mixed }],
  categorySections: { type: Map, of: [mongoose.Schema.Types.Mixed], default: {} },
  hiddenArticleIds: [{ type: mongoose.Schema.Types.Mixed }],
  updatedAt: { type: Date, default: Date.now },
  updatedBy: { type: String }
});
const HomepageConfig = mongoose.model('HomepageConfig', homepageConfigSchema);

async function getHomepageConfig() {
  let config = await HomepageConfig.findOne();
  if (!config) {
    config = await HomepageConfig.create({
      leadArticleId: null,
      featuredArticleIds: [],
      categorySections: new Map(),
      hiddenArticleIds: []
    });
  }
  return config;
}

// Connect to MongoDB & Provision Authorized Publishing Accounts
async function connectDB() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('[Database] Connected to MongoDB successfully.');

    // 1. Provision Admin account (kshitij24) if not exists
    const adminExists = await User.findOne({ username: 'kshitij24' });
    if (!adminExists) {
      const initialPassword = process.env.INITIAL_ADMIN_PASSWORD;
      if (!initialPassword || initialPassword.length < 8) {
        console.error('[Startup Error]: INITIAL_ADMIN_PASSWORD environment variable is missing or insufficiently strong (minimum length 8 characters) for first-time admin provisioning.');
        process.exit(1);
      }
      const adminPasswordHash = await bcrypt.hash(initialPassword, 10);
      await User.create({
        username: 'kshitij24',
        name: 'Kshitij Jadhav',
        role: 'admin',
        email: 'kshitij@vadgaon24.com',
        passwordHash: adminPasswordHash,
        passwordResetRequired: true
      });
      console.log('[Database] Secure initial administrator (kshitij24) provisioned with mandatory password reset.');
    } else {
      console.log('[Database] Administrator account already exists.');
    }

    // 2. Provision Reporter account (suhas) if not exists
    const reporterExists = await User.findOne({ username: 'suhas' });
    if (!reporterExists) {
      const initialReporterPassword = process.env.INITIAL_REPORTER_PASSWORD || 'SuhasTempPass@2026!';
      const reporterPasswordHash = await bcrypt.hash(initialReporterPassword, 10);
      await User.create({
        username: 'suhas',
        name: 'Suhas Jadhav',
        role: 'reporter',
        email: 'suhas@vadgaon24.com',
        passwordHash: reporterPasswordHash,
        passwordResetRequired: true
      });
      console.log('[Database] Secure initial reporter (suhas) provisioned with mandatory password reset.');
    } else {
      console.log('[Database] Reporter account already exists.');
    }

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

    // Seed default blogs if none exist
    const blogCount = await Blog.countDocuments();
    if (blogCount === 0) {
      await Blog.insertMany([
        {
          title: 'पेठ वडगावचा ऐतिहासिक वारसा आणि आधुनिक विकासाची वाटचाल',
          slug: 'peth-vadgaon-historical-heritage-and-modern-development',
          excerpt: 'छत्रपतींच्या काळात महत्त्वाचे स्थान असलेल्या पेठ वडगावची सांस्कृतिक व व्यापारी वाटचाल आणि आजच्या आधुनिक युगातील विकासाचा आढावा.',
          content: 'पेठ वडगाव हे कोल्हापूर जिल्ह्यातील एक ऐतिहासिक आणि व्यापारी दृष्ट्या अत्यंत महत्त्वाचे शहर आहे. छत्रपती शिवाजी महाराज आणि छत्रपती संभाजी महाराज यांच्या काळापासून या परिसराला ऐतिहासिक महत्त्व लाभले आहे.\n\nआजच्या आधुनिक युगात पेठ वडगाव नगरपरिषदेच्या माध्यमातून रस्ते, पाणी, आरोग्य आणि शिक्षण या क्षेत्रात उल्लेखनीय प्रगती होत आहे. येथील व्यापारी पेठ आणि साप्ताहिक बाजार संपूर्ण जिल्ह्यात प्रसिद्ध आहेत.\n\nभविष्यात वडगावला एक आदर्श स्मार्ट शहर बनवण्यासाठी नागरिकांचे सहकार्य आणि प्रशासकीय तत्परता अत्यंत आवश्यक आहे.',
          coverImage: 'https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=1200&q=80',
          author: 'क्षितिज जाधव',
          category: 'संपादकीय',
          tags: ['पेठ वडगाव', 'इतिहास', 'विकास', 'कोल्हापूर'],
          status: 'published',
          readingTime: '४ मिनिटे वाचण्यासाठी'
        },
        {
          title: 'डिजिटल पत्रकारितेचे भविष्य आणि स्थानिक बातम्यांचे महत्त्व',
          slug: 'future-of-digital-journalism-and-importance-of-local-news',
          excerpt: 'तळागाळातील बातम्या थेट वाचकांपर्यंत पोहोचवण्यात डिजिटल माध्यमांची भूमिका आणि प्रादेशिक वृत्तपत्रांचे बदलते स्वरूप.',
          content: 'आजचे युग हे डिजिटल माहितीचे युग आहे. वृत्तपत्रे आता केवळ कागदापुरती मर्यादित न राहता मोबाईल आणि इंटरनेटच्या माध्यमातून प्रत्येक नागरिकाच्या खिशात पोहोचली आहेत.\n\nस्थानिक पातळीवरील प्रत्येक घडामोड, जसे की ग्रामपंचायतीचे काम असो वा नगरपरिषदेचा विकास, ती तळागाळातील नागरिकांपर्यंत पोहोचवणे हे प्रादेशिक डिजिटल वृत्तपत्रांचे मुख्य ध्येय आहे.\n\nवडगाव २४ ने नेहमीच सत्य, निर्भिड आणि गतिमान पत्रकारितेला प्राधान्य दिले आहे.',
          coverImage: 'https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1200&q=80',
          author: 'Suhas Jadhav',
          category: 'तंत्रज्ञान व मीडिया',
          tags: ['डिजिटल मीडिया', 'पत्रकारिता', 'वडगाव २४', 'स्थानिक बातमी'],
          status: 'published',
          readingTime: '५ मिनिटे वाचण्यासाठी'
        }
      ]);
      console.log('[Database] Seeded default blogs.');
    }

    // Seed default gallery items if none exist
    const galleryCount = await GalleryItem.countDocuments();
    if (galleryCount === 0) {
      await GalleryItem.insertMany([
        {
          title: 'पेठ वडगाव नगरपरिषद नवीन इमारतीचे भूमिपूजन सोहळा क्षणचित्रे',
          description: 'पेठ वडगाव नगरपरिषदेच्या नवीन प्रशासकीय इमारतीच्या भूमिपूजन सोहळ्यातील उत्साही छायाचित्रे.',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=1200&q=80',
          category: 'स्थानिक कार्यक्रम',
          tags: ['वडगाव', 'भूमिपूजन', 'नगरपरिषद'],
          submittedBy: 'सुहास जाधव',
          status: 'published'
        },
        {
          title: 'छत्रपती शिवाजी महाराज चौक परिसर - संध्याकाळची दृश्ये',
          description: 'छत्रपती शिवाजी महाराज चौक परिसरातील गजबजलेला रस्ता व संथ संध्याकाळ.',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=1200&q=80',
          category: 'छत्रपती शिवाजी महाराज चौक',
          tags: ['शिवाजी चौक', 'कोल्हापूर'],
          submittedBy: 'क्षितिज जाधव',
          status: 'published'
        },
        {
          title: 'कोल्हापूर जिल्हा हवामान व थंडीचा कडाका विशेष व्हिडिओ रिपोर्ट',
          description: 'कोल्हापूर जिल्ह्यातील थंडीच्या लाटेवर विशेष व्हिडिओ रिपोर्ट.',
          mediaType: 'video',
          mediaUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          category: 'हवामान',
          tags: ['थंडी', 'कोल्हापूर', 'हवामान'],
          submittedBy: 'विशेष प्रतिनिधी',
          status: 'published'
        }
      ]);
      console.log('[Database] Seeded default gallery items.');
    }

    // Ensure all existing news have a status field (migration)
    await News.updateMany({ status: { $exists: false } }, { $set: { status: 'published' } });

    await checkDatabaseSizeAndPrune();
  } catch (err) {
    console.error('[Database Connection Error]:', err.message);
  }
}

connectDB();

// Smart Rule Engine & Keyword Extraction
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
  if (process.env.SCRAPER_ENABLED === 'false') {
    console.log('[Scraper] Scraper is disabled via SCRAPER_ENABLED=false.');
    return;
  }
  try {
    const liveItems = await scrapeLiveNews();
    if (liveItems && liveItems.length > 0) {
      const autoPublish = process.env.SCRAPER_AUTO_PUBLISH === 'true';
      let addedCount = 0;
      for (const item of liveItems) {
        const query = item.sourceLink ? { $or: [{ title: item.title }, { sourceLink: item.sourceLink }] } : { title: item.title };
        const exists = await News.findOne(query);
        if (!exists) {
          const processed = applyRuleEngine(item);
          processed.status = autoPublish ? 'published' : 'pending';
          processed.scrapedAt = new Date();
          processed.publishedAt = autoPublish ? (item.publishedAt || new Date()) : null;
          await News.create(processed);
          addedCount++;
        }
      }
      console.log(`[Scraper] Processed live news items. Added ${addedCount} new items as ${autoPublish ? 'published' : 'pending (inbox)'}.`);
    }
    await checkDatabaseSizeAndPrune();
  } catch (err) {
    console.error('[Scraper Error]:', err.message);
  }
}

triggerScraper();
setInterval(triggerScraper, 10 * 60 * 1000);

// Authentication & Authorization Middleware
async function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ success: false, message: 'अनधिकृत प्रवेश - कृपया लॉगिन करा (Unauthorized)' });
  }
  try {
    const user = await User.findById(req.session.userId);
    if (!user) {
      req.session.destroy();
      return res.status(401).json({ success: false, message: 'युजर अस्तित्वात नाही (User not found)' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
}

async function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'केवळ ॲडमिनसाठी परवाना (Admin access required)' });
  }
  next();
}

async function requirePasswordResetCheck(req, res, next) {
  if (req.user && req.user.passwordResetRequired) {
    return res.status(403).json({
      success: false,
      passwordResetRequired: true,
      message: 'सुरक्षिततेच्या कारणास्तव पासवर्ड बदलणे बंधनकारक आहे (Password reset required)'
    });
  }
  next();
}

// API Endpoints
app.get('/api/blogs', async (req, res) => {
  try {
    const { category, search, tag } = req.query;
    let query = { status: 'published' };
    if (category && category !== 'सर्व') {
      query.category = category;
    }
    if (tag) {
      query.tags = tag;
    }
    if (search) {
      const q = search.trim();
      query.$or = [
        { title: new RegExp(q, 'i') },
        { content: new RegExp(q, 'i') },
        { excerpt: new RegExp(q, 'i') }
      ];
    }
    const blogs = await Blog.find(query).sort({ publishedAt: -1, _id: -1 });
    res.json({ success: true, count: blogs.length, data: blogs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/blogs/slug/:slug', async (req, res) => {
  try {
    const slug = req.params.slug;
    const blog = await Blog.findOne({ slug });
    if (!blog) {
      return res.status(404).json({ success: false, message: 'ब्लॉग लेख सापडला नाही' });
    }
    if (blog.status !== 'published') {
      if (!req.session || !req.session.userId) {
        return res.status(403).json({ success: false, message: 'हा ब्लॉग लेख राखीव आहे (Draft/Archived)' });
      }
    }
    res.json({ success: true, data: blog });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/dashboard/blogs', requireAuth, requirePasswordResetCheck, async (req, res) => {
  try {
    const blogs = await Blog.find().sort({ _id: -1 });
    res.json({ success: true, count: blogs.length, data: blogs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/blogs', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const { title, excerpt, content, coverImage, category, tags, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'ब्लॉग शीर्षक आवश्यक आहे (अधिकतम ३०० अक्षरे)' });
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 50000) {
      return res.status(400).json({ success: false, message: 'ब्लॉग मजकूर आवश्यक आहे' });
    }

    const slug = await generateBlogSlug(title);
    let tagsArr = [];
    if (Array.isArray(tags)) {
      tagsArr = tags.map(s => String(s).trim()).filter(Boolean);
    } else if (typeof tags === 'string') {
      tagsArr = tags.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
    }

    const targetStatus = status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published');
    const wordCount = content.trim().split(/\s+/).length;
    const minutes = Math.max(1, Math.ceil(wordCount / 180));
    const readingTime = `${minutes} मिनिटे वाचण्यासाठी`;

    const newBlog = await Blog.create({
      title: title.trim(),
      slug,
      excerpt: typeof excerpt === 'string' && excerpt.trim() ? excerpt.trim() : title.trim().substring(0, 120),
      content: content.trim(),
      coverImage: typeof coverImage === 'string' && coverImage.trim() ? coverImage.trim() : 'https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=1200&q=80',
      author: req.user.name,
      category: typeof category === 'string' && category.trim() ? category.trim() : 'संपादकीय',
      tags: tagsArr,
      status: targetStatus,
      readingTime,
      publishedAt: targetStatus === 'published' ? new Date() : null
    });

    const allBlogs = await Blog.find().sort({ _id: -1 });
    res.json({ success: true, data: newBlog, blogsList: allBlogs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.put('/api/blogs/:id', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const blogId = req.params.id;
  const { title, excerpt, content, coverImage, category, tags, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'ब्लॉग शीर्षक आवश्यक आहे' });
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 50000) {
      return res.status(400).json({ success: false, message: 'ब्लॉग मजकूर आवश्यक आहे' });
    }

    const query = blogId.match(/^[0-9a-fA-F]{24}$/) ? { _id: blogId } : { slug: blogId };
    const existing = await Blog.findOne(query);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'ब्लॉग लेख सापडला नाही' });
    }

    let tagsArr = existing.tags;
    if (tags !== undefined) {
      if (Array.isArray(tags)) {
        tagsArr = tags.map(s => String(s).trim()).filter(Boolean);
      } else if (typeof tags === 'string') {
        tagsArr = tags.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
      }
    }

    const targetStatus = status !== undefined ? (status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published')) : existing.status;
    let pubAt = existing.publishedAt;
    if (targetStatus === 'published' && (!pubAt || existing.status === 'draft')) {
      pubAt = new Date();
    } else if (targetStatus === 'draft') {
      pubAt = null;
    }

    const wordCount = content.trim().split(/\s+/).length;
    const minutes = Math.max(1, Math.ceil(wordCount / 180));
    const readingTime = `${minutes} मिनिटे वाचण्यासाठी`;

    const updatedData = {
      title: title.trim(),
      excerpt: typeof excerpt === 'string' && excerpt.trim() ? excerpt.trim() : existing.excerpt,
      content: content.trim(),
      coverImage: typeof coverImage === 'string' && coverImage.trim() ? coverImage.trim() : existing.coverImage,
      category: typeof category === 'string' && category.trim() ? category.trim() : existing.category,
      tags: tagsArr,
      status: targetStatus,
      readingTime,
      publishedAt: pubAt,
      updatedAt: new Date()
    };

    const updated = await Blog.findOneAndUpdate(query, updatedData, { new: true });
    const allBlogs = await Blog.find().sort({ _id: -1 });
    res.json({ success: true, data: updated, blogsList: allBlogs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.delete('/api/blogs/:id', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const blogId = req.params.id;
  try {
    const query = blogId.match(/^[0-9a-fA-F]{24}$/) ? { _id: blogId } : { slug: blogId };
    const blog = await Blog.findOne(query);
    if (!blog) {
      return res.status(404).json({ success: false, message: 'ब्लॉग लेख सापडला नाही' });
    }
    if (req.user.role !== 'admin' && blog.author !== req.user.name) {
      return res.status(403).json({ success: false, message: 'हा लेख हटवण्यासाठी परवानगी नाही' });
    }
    await Blog.deleteOne(query);
    const allBlogs = await Blog.find().sort({ _id: -1 });
    res.json({ success: true, message: 'ब्लॉग लेख यशस्वीरित्या हटवला गेला', blogsList: allBlogs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Gallery API Endpoints
app.get('/api/gallery', async (req, res) => {
  try {
    const { mediaType, category, search } = req.query;
    let query = { status: 'published' };
    if (mediaType && mediaType !== 'all') {
      query.mediaType = mediaType;
    }
    if (category && category !== 'सर्व') {
      query.category = category;
    }
    if (search) {
      const q = search.trim();
      query.$or = [
        { title: new RegExp(q, 'i') },
        { description: new RegExp(q, 'i') },
        { tags: new RegExp(q, 'i') }
      ];
    }
    const items = await GalleryItem.find(query).sort({ publishedAt: -1, _id: -1 });
    res.json({ success: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/dashboard/gallery', requireAuth, requirePasswordResetCheck, async (req, res) => {
  try {
    const items = await GalleryItem.find().sort({ _id: -1 });
    res.json({ success: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/gallery', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const { title, description, mediaType, mediaUrl, thumbnailUrl, category, tags, associatedNewsId, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'शीर्षक / कॅप्शन आवश्यक आहे' });
    }
    if (!mediaUrl || typeof mediaUrl !== 'string' || mediaUrl.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'मीडिया URL (Image / Video URL) आवश्यक आहे' });
    }
    const type = mediaType === 'video' ? 'video' : 'image';
    let tagsArr = [];
    if (Array.isArray(tags)) {
      tagsArr = tags.map(s => String(s).trim()).filter(Boolean);
    } else if (typeof tags === 'string') {
      tagsArr = tags.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
    }

    const targetStatus = status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published');

    const newItem = await GalleryItem.create({
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      mediaType: type,
      mediaUrl: mediaUrl.trim(),
      thumbnailUrl: typeof thumbnailUrl === 'string' ? thumbnailUrl.trim() : '',
      category: typeof category === 'string' && category.trim() ? category.trim() : 'स्थानिक कार्यक्रम',
      tags: tagsArr,
      submittedBy: req.user.name,
      associatedNewsId: associatedNewsId || null,
      status: targetStatus,
      publishedAt: targetStatus === 'published' ? new Date() : null
    });

    const allItems = await GalleryItem.find().sort({ _id: -1 });
    res.json({ success: true, data: newItem, galleryList: allItems });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.put('/api/gallery/:id', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const itemId = req.params.id;
  const { title, description, mediaType, mediaUrl, thumbnailUrl, category, tags, associatedNewsId, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'शीर्षक / कॅप्शन आवश्यक आहे' });
    }
    if (!mediaUrl || typeof mediaUrl !== 'string' || mediaUrl.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'मीडिया URL आवश्यक आहे' });
    }

    const existing = await GalleryItem.findById(itemId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'गॅलरी घटक सापडला नाही' });
    }

    let tagsArr = existing.tags;
    if (tags !== undefined) {
      if (Array.isArray(tags)) {
        tagsArr = tags.map(s => String(s).trim()).filter(Boolean);
      } else if (typeof tags === 'string') {
        tagsArr = tags.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
      }
    }

    const targetStatus = status !== undefined ? (status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published')) : existing.status;
    let pubAt = existing.publishedAt;
    if (targetStatus === 'published' && (!pubAt || existing.status === 'draft')) {
      pubAt = new Date();
    } else if (targetStatus === 'draft') {
      pubAt = null;
    }

    const updatedData = {
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : existing.description,
      mediaType: mediaType === 'video' ? 'video' : 'image',
      mediaUrl: mediaUrl.trim(),
      thumbnailUrl: typeof thumbnailUrl === 'string' ? thumbnailUrl.trim() : existing.thumbnailUrl,
      category: typeof category === 'string' && category.trim() ? category.trim() : existing.category,
      tags: tagsArr,
      associatedNewsId: associatedNewsId !== undefined ? associatedNewsId : existing.associatedNewsId,
      status: targetStatus,
      publishedAt: pubAt,
      updatedAt: new Date()
    };

    const updated = await GalleryItem.findByIdAndUpdate(itemId, updatedData, { new: true });
    const allItems = await GalleryItem.find().sort({ _id: -1 });
    res.json({ success: true, data: updated, galleryList: allItems });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.delete('/api/gallery/:id', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const itemId = req.params.id;
  try {
    const existing = await GalleryItem.findById(itemId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'गॅलरी घटक सापडला नाही' });
    }
    if (req.user.role !== 'admin' && existing.submittedBy !== req.user.name) {
      return res.status(403).json({ success: false, message: 'हा घटक हटवण्यासाठी परवानगी नाही' });
    }
    await GalleryItem.deleteOne({ _id: itemId });
    const allItems = await GalleryItem.find().sort({ _id: -1 });
    res.json({ success: true, message: 'गॅलरी घटक यशस्वीरित्या हटवला गेला', galleryList: allItems });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/news', async (_req, res) => {
  try {
    const newsList = await News.find({ status: 'published' }).sort({ _id: -1 });
    res.json({ success: true, count: newsList.length, data: newsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/dashboard/stats', requireAuth, requirePasswordResetCheck, async (_req, res) => {
  try {
    const totalPublished = await News.countDocuments({ status: 'published' });
    const last24Hours = new Date(Date.now() - 24 * 3600 * 1000);
    const publishedLast24h = await News.countDocuments({ status: 'published', publishedAt: { $gte: last24Hours } });
    const pending = await News.countDocuments({ status: 'pending' });
    const approved = await News.countDocuments({ status: 'approved' });
    const rejected = await News.countDocuments({ status: 'rejected' });
    const drafts = await News.countDocuments({ status: 'draft' });
    const archived = await News.countDocuments({ status: 'archived' });
    const total = await News.countDocuments();

    res.json({
      success: true,
      stats: {
        totalPublished,
        publishedLast24h,
        pending,
        approved,
        rejected,
        drafts,
        archived,
        total
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/dashboard/news', requireAuth, requirePasswordResetCheck, async (_req, res) => {
  try {
    const newsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, count: newsList.length, data: newsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/users', requireAuth, requireAdmin, requirePasswordResetCheck, async (_req, res) => {
  try {
    const users = await User.find().select('-passwordHash');
    res.json({ success: true, data: users });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.get('/api/auth/csrf-token', (req, res) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  res.json({ success: true, csrfToken: req.session.csrfToken });
});

app.get('/api/auth/me', async (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.json({ success: true, user: null });
  }
  try {
    const user = await User.findById(req.session.userId).select('-passwordHash');
    res.json({ success: true, user: user || null });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ success: false, message: 'युजरनेम आणि पासवर्ड आवश्यक आहे' });
  }
  let stage = 'MongoDB user lookup';
  try {
    const user = await User.findOne({ username: new RegExp(`^${username.trim()}$`, 'i') });
    if (!user) {
      return res.status(401).json({ success: false, message: 'अवैध युजरनेम किंवा पासवर्ड' });
    }
    stage = 'bcrypt comparison';
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'अवैध युजरनेम किंवा पासवर्ड' });
    }

    stage = 'session regeneration';
    req.session.regenerate((err) => {
      if (err) {
        console.error('[Auth Error] Session regeneration failed:', err.message);
        return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
      }
      req.session.userId = user._id;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      const userSafe = user.toObject();
      delete userSafe.passwordHash;
      res.json({ success: true, user: userSafe, csrfToken: req.session.csrfToken });
    });
  } catch (err) {
    if (stage === 'MongoDB user lookup') {
      console.error('[Auth Error] MongoDB user lookup failed:', err.message);
    } else if (stage === 'bcrypt comparison') {
      console.error('[Auth Error] Bcrypt comparison failed:', err.message);
    } else {
      console.error(`[Auth Error] Login handler failed at stage '${stage}':`, err.message);
    }
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) {
      return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
    }
    res.clearCookie('connect.sid');
    res.json({ success: true, message: 'यशस्वीरित्या लॉगआउट झाले' });
  });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword || typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ success: false, message: 'सध्याचा पासवर्ड आणि नवीन पासवर्ड आवश्यक आहे' });
  }
  if (newPassword.length < 12) {
    return res.status(400).json({ success: false, message: 'नवीन पासवर्ड किमान १२ अक्षरांचा असणे आवश्यक आहे (Minimum 12 characters required)' });
  }
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'युजर सापडला नाही' });
    }
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'सध्याचा पासवर्ड चुकीचा आहे' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    user.passwordHash = passwordHash;
    user.passwordResetRequired = false;
    await user.save();

    // Invalidate other active sessions belonging to this user
    if (req.sessionStore && req.sessionStore.all) {
      req.sessionStore.all((err, sessions) => {
        if (!err && sessions) {
          for (const sessionId in sessions) {
            const sess = sessions[sessionId];
            if (sess && sess.userId && sess.userId.toString() === user._id.toString() && sessionId !== req.sessionID) {
              req.sessionStore.destroy(sessionId, (err) => {
                if (err) console.error('Failed to destroy session:', err);
              });
            }
          }
        }
      });
    }

    req.session.regenerate((err) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
      }
      req.session.userId = user._id;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      const userSafe = user.toObject();
      delete userSafe.passwordHash;
      res.json({ success: true, message: 'पासवर्ड यशस्वीरित्या बदलला गेला', user: userSafe, csrfToken: req.session.csrfToken });
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Protected & validated User creation endpoint (preventing mass assignment)
app.post('/api/users', requireAuth, requireAdmin, requirePasswordResetCheck, async (req, res) => {
  const { newUsername, newName, newRole, email, age, password } = req.body;
  try {
    if (!newUsername || typeof newUsername !== 'string' || newUsername.trim().length === 0 || newUsername.length > 50) {
      return res.status(400).json({ success: false, message: 'अवैध युजरनेम' });
    }
    if (!newName || typeof newName !== 'string' || newName.trim().length === 0 || newName.length > 100) {
      return res.status(400).json({ success: false, message: 'अवैध नाव' });
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ success: false, message: 'पासवर्ड किमान ८ अक्षरांचा असावा' });
    }
    const existing = await User.findOne({ username: new RegExp(`^${newUsername.trim()}$`, 'i') });
    if (existing) {
      return res.status(400).json({ success: false, message: 'हे युजरनेम आधीपासून अस्तित्वात आहे' });
    }
    const roleToAssign = (newRole === 'admin' || newRole === 'reporter') ? newRole : 'reporter';
    const passwordHash = await bcrypt.hash(password, 10);

    // Explicit pick to prevent mass assignment
    await User.create({
      username: newUsername.trim(),
      name: newName.trim(),
      role: roleToAssign,
      email: typeof email === 'string' ? email.trim() : '',
      age: typeof age === 'number' ? age : null,
      passwordHash
    });
    const allUsers = await User.find().select('-passwordHash');
    res.json({ success: true, data: allUsers });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Protected & validated News creation endpoint
app.post('/api/news', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const { title, content, summary, location, date, credits, image, gallery, videoUrl, audioUrl, audioTitle, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'शीर्षक आवश्यक आहे (अधिकतम ३०० अक्षरे)' });
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 50000) {
      return res.status(400).json({ success: false, message: 'मजकूर आवश्यक आहे (अधिकतम ५०००० अक्षरे)' });
    }

    let galleryArr = [];
    if (Array.isArray(gallery)) {
      galleryArr = gallery.map(s => String(s).trim()).filter(Boolean).slice(0, 10);
    } else if (typeof gallery === 'string') {
      galleryArr = gallery.split(/[\n,]/).map(s => s.trim()).filter(Boolean).slice(0, 10);
    }

    const targetStatus = status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published');
    const rawNews = {
      title: title.trim(),
      content: content.trim(),
      summary: typeof summary === 'string' ? summary.trim() : '',
      location: typeof location === 'string' ? location.trim() : 'पेठ वडगाव',
      date: typeof date === 'string' ? date.trim() : new Date().toLocaleDateString('mr-IN'),
      credits: typeof credits === 'string' ? credits.trim() : `${req.user.name}, वडगाव २४`,
      image: typeof image === 'string' ? image.trim() : '',
      gallery: galleryArr,
      videoUrl: typeof videoUrl === 'string' ? videoUrl.trim() : '',
      audioUrl: typeof audioUrl === 'string' ? audioUrl.trim() : '',
      audioTitle: typeof audioTitle === 'string' ? audioTitle.trim() : '',
      status: targetStatus,
      publishedAt: targetStatus === 'published' ? new Date() : null
    };

    const processedNews = applyRuleEngine(rawNews);
    processedNews.status = targetStatus;
    if (targetStatus === 'draft') {
      processedNews.publishedAt = null;
    }
    await News.create(processedNews);
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: processedNews, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Protected & validated News update endpoint
app.put('/api/news/:id', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const newsId = req.params.id;
  const { title, content, summary, location, date, credits, image, gallery, videoUrl, audioUrl, audioTitle, status } = req.body;
  try {
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 300) {
      return res.status(400).json({ success: false, message: 'शीर्षक आवश्यक आहे (अधिकतम ३०० अक्षरे)' });
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 50000) {
      return res.status(400).json({ success: false, message: 'मजकूर आवश्यक आहे (अधिकतम ५०००० अक्षरे)' });
    }

    let galleryArr = [];
    if (Array.isArray(gallery)) {
      galleryArr = gallery.map(s => String(s).trim()).filter(Boolean).slice(0, 10);
    } else if (typeof gallery === 'string') {
      galleryArr = gallery.split(/[\n,]/).map(s => s.trim()).filter(Boolean).slice(0, 10);
    }

    const query = newsId.match(/^[0-9a-fA-F]{24}$/) ? { _id: newsId } : { id: Number(newsId) };
    const existingDoc = await News.findOne(query);
    if (!existingDoc) {
      return res.status(404).json({ success: false, message: 'बातमी सापडली नाही' });
    }

    const targetStatus = status !== undefined ? (status === 'draft' ? 'draft' : (status === 'archived' ? 'archived' : 'published')) : existingDoc.status;
    let pubAt = existingDoc.publishedAt;
    if (targetStatus === 'published' && (!pubAt || existingDoc.status === 'draft')) {
      pubAt = new Date();
    } else if (targetStatus === 'draft') {
      pubAt = null;
    }

    const updatedData = {
      title: title.trim(),
      content: content.trim(),
      summary: typeof summary === 'string' ? summary.trim() : '',
      location: typeof location === 'string' ? location.trim() : 'पेठ वडगाव',
      date: typeof date === 'string' ? date.trim() : new Date().toLocaleDateString('mr-IN'),
      credits: typeof credits === 'string' ? credits.trim() : `${req.user.name}, वडगाव २४`,
      image: typeof image === 'string' ? image.trim() : '',
      gallery: galleryArr,
      videoUrl: typeof videoUrl === 'string' ? videoUrl.trim() : '',
      audioUrl: typeof audioUrl === 'string' ? audioUrl.trim() : '',
      audioTitle: typeof audioTitle === 'string' ? audioTitle.trim() : '',
      status: targetStatus,
      publishedAt: pubAt
    };

    const updated = await News.findOneAndUpdate(query, updatedData, { new: true });
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: updated, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Approve scraped news article
// Homepage Curation Endpoints
app.get('/api/homepage/config', async (_req, res) => {
  try {
    const config = await getHomepageConfig();
    res.json({ success: true, data: config });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/homepage/config', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const { leadArticleId, featuredArticleIds, categorySections, hiddenArticleIds } = req.body;
  try {
    if (leadArticleId !== undefined && leadArticleId !== null && leadArticleId !== '') {
      const query = String(leadArticleId).match(/^[0-9a-fA-F]{24}$/) ? { _id: leadArticleId } : { id: Number(leadArticleId) };
      const leadDoc = await News.findOne(query);
      if (!leadDoc) {
        return res.status(400).json({ success: false, message: 'निवडलेली मुख्य बातमी सापडली नाही.' });
      }
      if (leadDoc.status !== 'published') {
        return res.status(400).json({ success: false, message: 'केवळ प्रकाशित बातमी मुख्य बातमी (Lead Story) म्हणून निवडली जाऊ शकते.' });
      }
      if (!leadDoc.image || !leadDoc.image.startsWith('http')) {
        return res.status(400).json({ success: false, message: 'मुख्य बातमीसाठी वैध कव्हर फोटो (Cover Image URL) आवश्यक आहे.' });
      }
      if (!leadDoc.content || leadDoc.content.trim().length < 20) {
        return res.status(400).json({ success: false, message: 'मुख्य बातमीचा मजकूर खूप लहान आहे (किमान २० अक्षरे आवश्यक).' });
      }
    }

    let config = await HomepageConfig.findOne();
    if (!config) {
      config = new HomepageConfig();
    }

    if (leadArticleId !== undefined) config.leadArticleId = leadArticleId;
    if (Array.isArray(featuredArticleIds)) config.featuredArticleIds = featuredArticleIds;
    if (categorySections && typeof categorySections === 'object') {
      config.categorySections = categorySections;
    }
    if (Array.isArray(hiddenArticleIds)) config.hiddenArticleIds = hiddenArticleIds;

    config.updatedAt = new Date();
    config.updatedBy = req.user.username;
    await config.save();

    res.json({ success: true, message: 'मुख्यपृष्ठ रचना यशस्वीरित्या जतन केली गेली.', data: config });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/news/:id/approve', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const newsId = req.params.id;
  try {
    const query = newsId.match(/^[0-9a-fA-F]{24}$/) ? { _id: newsId } : { id: Number(newsId) };
    const doc = await News.findOne(query);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'बातमी सापडली नाही' });
    }
    doc.status = 'approved';
    await doc.save();
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: doc, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Reject scraped news article
app.post('/api/news/:id/reject', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const newsId = req.params.id;
  const { rejectionReason } = req.body;
  try {
    const query = newsId.match(/^[0-9a-fA-F]{24}$/) ? { _id: newsId } : { id: Number(newsId) };
    const doc = await News.findOne(query);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'बातमी सापडली नाही' });
    }
    doc.status = 'rejected';
    doc.rejectionReason = typeof rejectionReason === 'string' ? rejectionReason.trim() : 'संपादकीय छाननी दरम्यान नाकारले';
    await doc.save();
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: doc, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Publish approved or pending news article
app.post('/api/news/:id/publish', requireAuth, requirePasswordResetCheck, async (req, res) => {
  const newsId = req.params.id;
  try {
    const query = newsId.match(/^[0-9a-fA-F]{24}$/) ? { _id: newsId } : { id: Number(newsId) };
    const doc = await News.findOne(query);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'बातमी सापडली नाही' });
    }
    doc.status = 'published';
    doc.publishedAt = new Date();
    await doc.save();
    const updatedNewsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, data: doc, newsList: updatedNewsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

app.post('/api/scrape', async (_req, res) => {
  try {
    await triggerScraper();
    const newsList = await News.find().sort({ _id: -1 });
    res.json({ success: true, count: newsList.length, data: newsList });
  } catch (err) {
    res.status(500).json({ success: false, message: 'सर्व्हर एरर आली आहे' });
  }
});

// Safe Error Handling Middleware
app.use((err, req, res, _next) => {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    console.error(`[Server Error]: ${err.message || 'Internal Server Error'} (Path: ${req.path}, Method: ${req.method})`);
  } else {
    console.error('[Server Error Details]:', err.stack || err.message);
  }
  const statusCode = err.status || 500;
  const message = isProduction
    ? 'सर्व्हर एरर आली आहे. कृपया नंतर प्रयत्न करा.'
    : err.message;
  res.status(statusCode).json({ success: false, message });
});

// Social Crawler Open Graph Route Handlers
app.get('/news/:id', async (req, res) => {
  try {
    const newsId = req.params.id;
    const query = newsId.match(/^[0-9a-fA-F]{24}$/) ? { _id: newsId } : { id: Number(newsId) };
    const item = await News.findOne(query);
    if (!item) return res.sendFile(path.join(__dirname, '../frontend/index.html'));

    const title = item.title;
    const description = item.summary || item.content.substring(0, 160);
    const image = item.image || 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d';
    const url = `${req.protocol}://${req.get('host')}/#article-${item.id}`;

    const html = `<!DOCTYPE html>
    <html lang="mr">
    <head>
    <meta charset="UTF-8">
    <title>${title} — वडगाव २४</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:url" content="${url}">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">
    <meta http-equiv="refresh" content="0;url=/#article-${item.id}">
    </head>
    <body>
      <p>Redirecting to <a href="/#article-${item.id}">${title}</a>...</p>
    </body>
    </html>`;
    res.send(html);
  } catch (e) {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
  }
});

app.get('/blog/:slug', async (req, res) => {
  try {
    const slug = req.params.slug;
    const blog = await Blog.findOne({ slug });
    if (!blog) return res.sendFile(path.join(__dirname, '../frontend/index.html'));

    const title = blog.title;
    const description = blog.excerpt || blog.content.substring(0, 160);
    const image = blog.coverImage || 'https://images.unsplash.com/photo-1499750310107-5fef28a66643';
    const url = `${req.protocol}://${req.get('host')}/#blog/${blog.slug}`;

    const html = `<!DOCTYPE html>
    <html lang="mr">
    <head>
    <meta charset="UTF-8">
    <title>${title} — वडगाव २४ ब्लॉग</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:url" content="${url}">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">
    <meta http-equiv="refresh" content="0;url=/#blog/${blog.slug}">
    </head>
    <body>
      <p>Redirecting to <a href="/#blog/${blog.slug}">${title}</a>...</p>
    </body>
    </html>`;
    res.send(html);
  } catch (e) {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
  }
});

app.get('/gallery/:id', async (req, res) => {
  try {
    const gId = req.params.id;
    const item = await GalleryItem.findById(gId);
    if (!item) return res.sendFile(path.join(__dirname, '../frontend/index.html'));

    const title = item.title;
    const description = item.description || 'वडगाव २४ फोटो आणि व्हिडिओ गॅलरी';
    const image = item.mediaType === 'video' ? (item.thumbnailUrl || 'https://images.unsplash.com/photo-1492691527719-9d1e07e534b4') : item.mediaUrl;
    const url = `${req.protocol}://${req.get('host')}/#gallery/${item._id}`;

    const html = `<!DOCTYPE html>
    <html lang="mr">
    <head>
    <meta charset="UTF-8">
    <title>${title} — वडगाव २४ गॅलरी</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:url" content="${url}">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">
    <meta http-equiv="refresh" content="0;url=/#gallery/${item._id}">
    </head>
    <body>
      <p>Redirecting to <a href="/#gallery/${item._id}">${title}</a>...</p>
    </body>
    </html>`;
    res.send(html);
  } catch (e) {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
  }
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
