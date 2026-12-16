const axios = require('axios');
const cheerio = require('cheerio');

/**
 * Enhanced News Scraper for Vadgaon 24
 * Focuses on: Peth Vadgaon, Kolhapur, Chhatrapati Shivaji Maharaj Chowk, and National India News.
 * Assigns distinct, highly relevant contextual thumbnail images per news topic.
 */

const RSS_FEEDS = [
  { url: 'https://news.google.com/rss/search?q=Kolhapur+news&hl=mr&gl=IN&ceid=IN:mr', location: 'कोल्हापूर' },
  { url: 'https://news.google.com/rss/search?q=Peth+Vadgaon+news&hl=mr&gl=IN&ceid=IN:mr', location: 'पेठ वडगाव' },
  { url: 'https://news.google.com/rss/search?q=Shivaji+Maharaj+Chowk+Kolhapur&hl=mr&gl=IN&ceid=IN:mr', location: 'छत्रपती शिवाजी महाराज चौक' },
  { url: 'https://news.google.com/rss/search?q=India+national+news+top+stories&hl=en&gl=IN&ceid=IN:IN:en', location: 'राष्ट्रीय (भारत)' }
];

// Diverse, topic-specific image library to ensure unique thumbnails per news item
const THUMBNAILS = {
  politics: [
    'https://images.unsplash.com/photo-1540910419892-4a36d2c3266c?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?auto=format&fit=crop&w=800&q=80'
  ],
  sports: [
    'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1517649763962-0c623266cf10?auto=format&fit=crop&w=800&q=80'
  ],
  farmer: [
    'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1595974482597-4f6c4f705ad1?auto=format&fit=crop&w=800&q=80'
  ],
  weather: [
    'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1534088568595-a066fa41088d?auto=format&fit=crop&w=800&q=80'
  ],
  entertainment: [
    'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80'
  ],
  local: [
    'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?auto=format&fit=crop&w=800&q=80'
  ]
};

function getUniqueThumbnail(text, index) {
  const lower = text.toLowerCase();
  let pool = THUMBNAILS.local;
  if (lower.includes('शेतकरी') || lower.includes('farm') || lower.includes('crop') || lower.includes('कृषी') || lower.includes('ऊस')) {
    pool = THUMBNAILS.farmer;
  } else if (lower.includes('क्रिकेट') || lower.includes('sport') || lower.includes('match') || lower.includes('game')) {
    pool = THUMBNAILS.sports;
  } else if (lower.includes('राजकारण') || lower.includes('election') || lower.includes('minister') || lower.includes('government')) {
    pool = THUMBNAILS.politics;
  } else if (lower.includes('पाऊस') || lower.includes('थंडी') || lower.includes('weather') || lower.includes('rain') || lower.includes('तापमान')) {
    pool = THUMBNAILS.weather;
  } else if (lower.includes('चित्रपट') || lower.includes('entertainment') || lower.includes('movie') || lower.includes('actor')) {
    pool = THUMBNAILS.entertainment;
  }
  return pool[index % pool.length];
}

async function scrapeLiveNews() {
  const scrapedArticles = [];

  for (const feed of RSS_FEEDS) {
    try {
      const response = await axios.get(feed.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 5000
      });

      const $ = cheerio.load(response.data, { xmlMode: true });

      $('item').each((i, el) => {
        if (i < 4) { // Pull top 4 per feed daily
          const title = $(el).find('title').text();
          const link = $(el).find('link').text();
          const pubDate = $(el).find('pubDate').text();
          const description = $(el).find('description').text();

          const cleanDesc = cheerio.load(description).text() || 'सविस्तर वृत्त लवकरच उपलब्ध होईल.';
          const combinedText = `${title} ${cleanDesc}`;
          const uniqueImg = getUniqueThumbnail(combinedText, i);

          scrapedArticles.push({
            id: Date.now() + Math.random(),
            title: title || 'ताज्या घडामोडी',
            category: 'इतर',
            location: feed.location,
            date: pubDate ? new Date(pubDate).toLocaleDateString('mr-IN') : new Date().toLocaleDateString('mr-IN'),
            image: uniqueImg,
            content: cleanDesc,
            credits: 'वडगाव २४ दैनिक न्यूज नेटवर्क',
            sourceLink: link
          });
        }
      });
    } catch (err) {
      console.warn(`Scraper feed warning (${feed.url}):`, err.message);
    }
  }

  return scrapedArticles;
}

module.exports = { scrapeLiveNews };
