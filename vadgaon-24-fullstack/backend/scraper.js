const axios = require('axios');
const cheerio = require('cheerio');

/**
 * Enhanced News Scraper for Vadgaon 24
 * Scrapes all live articles and high-res images from https://www.berkya.com (via news.js and articles.js)
 * using safe JSON extraction (completely eliminating eval) and Google RSS feeds.
 */

async function scrapeLiveNews() {
  const scrapedArticles = [];

  // 1. Scrape Berkya.com via its official data feeds (news.js & articles.js) using safe parsing
  try {
    const [newsRes, articlesRes] = await Promise.all([
      axios.get('https://www.berkya.com/news.js', { timeout: 8000 }),
      axios.get('https://www.berkya.com/articles.js', { timeout: 8000 })
    ]);

    let newsObj = {};
    let articlesObj = {};

    try {
      const newsMatch = (newsRes.data || '').match(/window\.BERKYA_NEWS\s*=\s*(\{[\s\S]*?\});?\s*(?:window\.|$)/);
      if (newsMatch) {
        newsObj = JSON.parse(newsMatch[1]);
      }
    } catch (parseErr) {
      console.warn('Failed to parse news.js safely:', parseErr.message);
    }

    try {
      const articlesMatch = (articlesRes.data || '').match(/window\.BERKYA_ARTICLES\s*=\s*(\{[\s\S]*?\});?\s*(?:window\.|$)/);
      if (articlesMatch) {
        articlesObj = JSON.parse(articlesMatch[1]);
      }
    } catch (parseErr) {
      console.warn('Failed to parse articles.js safely:', parseErr.message);
    }

    let index = 0;
    for (const cat of Object.keys(newsObj)) {
      if (!Array.isArray(newsObj[cat])) continue;
      for (const item of newsObj[cat]) {
        const art = articlesObj[item.id] || {};
        const title = item.title ? item.title.trim() : '';
        const text = art.text || item.summary || title;
        const img = item.img || (Array.isArray(art.images) && art.images[0]) || 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=800&q=80';
        const dateStr = item.date ? new Date(item.date).toLocaleDateString('mr-IN') : new Date().toLocaleDateString('mr-IN');

        if (title && title.length > 5) {
          scrapedArticles.push({
            id: Date.now() + (index * 1000) + Math.floor(Math.random() * 1000000),
            title: title,
            category: 'विशेष बातमी',
            location: 'पेठ वडगाव',
            date: dateStr !== 'Invalid Date' ? dateStr : new Date().toLocaleDateString('mr-IN'),
            publishedAt: item.date ? new Date(item.date) : new Date(),
            image: img.startsWith('http') ? img : `https://www.berkya.com/${img}`,
            content: text,
            credits: 'बेरक्या / वडगाव २४ दैनिक न्यूज नेटवर्क',
            sourceLink: item.url || 'https://www.berkya.com'
          });
          index++;
        }
      }
    }
    console.log(`[Scraper] Successfully loaded ${scrapedArticles.length} articles from berkya.com feeds safely.`);
  } catch (err) {
    console.warn('Berkya feeds scraper warning:', err.message);
  }

  // 2. Scrape Google RSS feeds
  const RSS_FEEDS = [
    { url: 'https://news.google.com/rss/search?q=Kolhapur+news&hl=mr&gl=IN&ceid=IN:mr', location: 'कोल्हापूर' },
    { url: 'https://news.google.com/rss/search?q=Peth+Vadgaon+news&hl=mr&gl=IN&ceid=IN:mr', location: 'पेठ वडगाव' },
    { url: 'https://news.google.com/rss/search?q=Shivaji+Maharaj+Chowk+Kolhapur&hl=mr&gl=IN&ceid=IN:mr', location: 'छत्रपती शिवाजी महाराज चौक' },
    { url: 'https://news.google.com/rss/search?q=India+national+news+top+stories&hl=en&gl=IN&ceid=IN:IN:en', location: 'राष्ट्रीय (भारत)' }
  ];

  for (const feed of RSS_FEEDS) {
    try {
      const response = await axios.get(feed.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 5000
      });

      const $ = cheerio.load(response.data, { xmlMode: true });

      $('item').each((i, el) => {
        if (i < 4) {
          const title = $(el).find('title').text();
          const link = $(el).find('link').text();
          const pubDate = $(el).find('pubDate').text();
          const description = $(el).find('description').text();

          const cleanDesc = cheerio.load(description).text() || 'सविस्तर वृत्त लवकरच उपलब्ध होईल.';
          const uniqueImg = 'https://images.unsplash.com/photo-1541888946425-d0fbb18f844d?auto=format&fit=crop&w=800&q=80';

          scrapedArticles.push({
            id: Date.now() + (i * 1000) + Math.floor(Math.random() * 1000000),
            title: title || 'ताज्या घडामोडी',
            category: 'इतर',
            location: feed.location,
            date: pubDate ? new Date(pubDate).toLocaleDateString('mr-IN') : new Date().toLocaleDateString('mr-IN'),
            publishedAt: pubDate ? new Date(pubDate) : new Date(),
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
