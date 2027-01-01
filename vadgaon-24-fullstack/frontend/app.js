const API_BASE = (window.location.protocol === 'file:' || (window.location.hostname === 'localhost' && window.location.port !== '5000')) ? 'http://localhost:5000' : '';

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getValidEmbedUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  const ytMatch = trimmed.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
  if (ytMatch && ytMatch[1]) {
    return `https://www.youtube.com/embed/${ytMatch[1]}`;
  }
  const vimeoMatch = trimmed.match(/(?:vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/([^\/]+)\/videos\/|album\/(\d+)\/video\/|video\/|)(\d+)(?:$|\/|\?))/);
  if (vimeoMatch && vimeoMatch[3]) {
    return `https://player.vimeo.com/video/${vimeoMatch[3]}`;
  }
  return null;
}

const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;

function getItemTimestamp(item) {
  if (item.publishedAt) {
    const t = new Date(item.publishedAt).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (item.createdAt) {
    const t = new Date(item.createdAt).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (typeof item.id === 'number' && item.id > 100000000000) {
    return item.id;
  }
  if (item._id && typeof item._id === 'string' && item._id.length === 24) {
    try {
      const timestamp = parseInt(item._id.substring(0, 8), 16) * 1000;
      if (!isNaN(timestamp) && timestamp > 0) return timestamp;
    } catch (e) {}
  }
  return 0; // Safe default for un-timestamped legacy records (classified as archived, not newly published)
}

function isFresh(item) {
  if (item.status === 'draft' || item.status === 'archived') return false;
  const pubTime = getItemTimestamp(item);
  if (pubTime === 0) return false;
  return (Date.now() - pubTime) <= FORTY_EIGHT_HOURS;
}

function getRelatedNews(currentArticle, allNews) {
  if (!currentArticle) return [];
  const candidates = allNews.filter(n => n.id !== currentArticle.id);
  const scored = candidates.map(n => {
    let score = 0;
    if (n.category === currentArticle.category) score += 5;
    if (n.location === currentArticle.location) score += 4;

    const currentWords = new Set((currentArticle.title + ' ' + (currentArticle.summary || currentArticle.content)).toLowerCase().split(/\s+/));
    const nWords = (n.title + ' ' + (n.summary || n.content)).toLowerCase().split(/\s+/);
    let overlap = 0;
    nWords.forEach(w => {
      if (w.length > 3 && currentWords.has(w)) overlap++;
    });
    score += Math.min(overlap * 2, 6);

    const ageHours = (Date.now() - getItemTimestamp(n)) / (1000 * 60 * 60);
    if (ageHours < 48) score += 2;

    return { item: n, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const relevant = scored.filter(s => s.score >= 4).map(s => s.item);
  if (relevant.length > 0) {
    return relevant.slice(0, 3);
  }
  const fallback = scored.filter(s => s.score > 0).map(s => s.item);
  return fallback.slice(0, 3);
}

async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = options.headers || {};
  options.credentials = 'include';

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    if (state.csrfToken) {
      headers['X-CSRF-Token'] = state.csrfToken;
    }
  }

  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  options.headers = headers;
  return await fetch(url, options);
}

let state = {
  newsList: [],
  usersList: [],
  blogsList: [],
  selectedBlog: null,
  blogCategoryFilter: 'सर्व',
  blogSearchQuery: '',
  dashboardBlogsList: [],
  blogEditorForm: {
    id: null,
    title: '',
    excerpt: '',
    content: '',
    coverImage: '',
    category: 'संपादकीय',
    tags: '',
    status: 'published'
  },
  blogMsg: '',
  galleryList: [],
  selectedGalleryItem: null,
  galleryMediaTypeFilter: 'all',
  galleryCategoryFilter: 'सर्व',
  gallerySearchQuery: '',
  dashboardGalleryList: [],
  galleryEditorForm: {
    id: null,
    title: '',
    description: '',
    mediaType: 'image',
    mediaUrl: '',
    thumbnailUrl: '',
    category: 'स्थानिक कार्यक्रम',
    tags: '',
    associatedNewsId: '',
    status: 'published'
  },
  galleryMsg: '',
  activeTab: 'मुख्य पृष्ठ',
  isSidebarOpen: false,
  searchQuery: '',
  archiveCategoryFilter: 'सर्व',
  archiveLimit: 10,
  dashboardStats: { totalPublished: 0, publishedLast24h: 0, drafts: 0, archived: 0, total: 0 },
  dashboardNewsList: [],
  dashboardFilterStatus: 'all',
  dashboardSearchQuery: '',
  dashboardCategoryFilter: 'सर्व',
  dashboardLimit: 10,
  homepageConfig: { leadArticleId: null, featuredArticleIds: [], categorySections: {}, hiddenArticleIds: [] },
  editingArticle: null,
  selectedArticle: null,
  activeGalleryIndex: 0,
  currentModal: null, // null | 'auth' | 'admin-dashboard' | 'create-news' | 'manage-users' | 'article-detail' | 'password-reset'
  currentUser: null,
  csrfToken: '',
  authError: '',
  authUsernameInput: '',
  authPasswordInput: '',
  passwordResetForm: { currentPassword: '', newPassword: '', confirmPassword: '' },
  passwordResetError: '',
  newUserForm: { username: '', name: '', role: 'reporter', password: '' },
  newUserMsg: '',
  newNewsForm: {
    title: '',
    content: '',
    summary: '',
    image: '',
    galleryInput: '',
    videoUrl: '',
    audioUrl: '',
    audioTitle: '',
    location: 'पेठ वडगाव',
    date: new Date().toLocaleDateString('mr-IN'),
    reporter: '',
    credits: ''
  },
  newsMsg: '',
  connectionError: false,
  showWelcomePopup: (() => {
    try {
      return !localStorage.getItem('vadgaon24_editorial_welcomed');
    } catch (e) {
      return true;
    }
  })()
};

async function fetchNews() {
  try {
    const res = await apiFetch(`${API_BASE}/api/news`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ newsList: json.data, connectionError: false });
      checkUrlHash();
    }
  } catch (err) {
    console.error('Failed to fetch news:', err);
    setState({ connectionError: true });
  }
}

async function fetchHomepageConfig() {
  try {
    const res = await apiFetch(`${API_BASE}/api/homepage/config`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ homepageConfig: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch homepage config:', err);
  }
}

async function fetchUsers() {
  try {
    const res = await apiFetch(`${API_BASE}/api/users`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ usersList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch users:', err);
  }
}

async function fetchCsrfToken() {
  try {
    const res = await apiFetch(`${API_BASE}/api/auth/csrf-token`);
    const json = await res.json();
    if (json.success && json.csrfToken) {
      state.csrfToken = json.csrfToken;
    }
  } catch (err) {
    console.error('Failed to fetch CSRF token:', err);
  }
}

async function checkAuth() {
  try {
    await fetchCsrfToken();
    const res = await apiFetch(`${API_BASE}/api/auth/me`);
    const json = await res.json();
    if (json.success && json.user) {
      if (json.user.passwordResetRequired) {
        setState({ currentUser: json.user, currentModal: 'password-reset' });
      } else {
        setState({ currentUser: json.user });
      }
    }
  } catch (err) {
    console.error('Failed to check auth:', err);
  }
}

function setState(newState) {
  state = { ...state, ...newState };
  if (state.currentModal) {
    document.body.classList.add('modal-open');
  } else {
    document.body.classList.remove('modal-open');
  }
  render();
}

function checkUrlHash() {
  const hash = window.location.hash;
  if (hash.startsWith('#article-')) {
    const artId = Number(hash.replace('#article-', ''));
    const item = state.newsList.find(n => n.id === artId);
    if (item && !state.selectedArticle) {
      state.selectedArticle = item;
      state.currentModal = 'article-detail';
      render();
    }
  } else if (hash === '#blogs' || hash.startsWith('#blog/')) {
    if (hash.startsWith('#blog/') && hash.length > 6) {
      const slug = hash.replace('#blog/', '');
      fetchSingleBlog(slug);
    } else {
      setState({ activeTab: 'ब्लॉग', selectedBlog: null });
      fetchBlogs();
    }
  } else if (hash === '#gallery' || hash.startsWith('#gallery/')) {
    if (hash.startsWith('#gallery/') && hash.length > 10) {
      const gId = hash.replace('#gallery/', '');
      fetchSingleGalleryItem(gId);
    } else {
      setState({ activeTab: 'फोटो आणि व्हिडिओ', selectedGalleryItem: null });
      fetchGallery();
    }
  }
}

async function fetchGallery() {
  try {
    let url = `${API_BASE}/api/gallery`;
    const params = [];
    if (state.galleryMediaTypeFilter && state.galleryMediaTypeFilter !== 'all') {
      params.push(`mediaType=${encodeURIComponent(state.galleryMediaTypeFilter)}`);
    }
    if (state.galleryCategoryFilter && state.galleryCategoryFilter !== 'सर्व') {
      params.push(`category=${encodeURIComponent(state.galleryCategoryFilter)}`);
    }
    if (state.gallerySearchQuery.trim()) {
      params.push(`search=${encodeURIComponent(state.gallerySearchQuery.trim())}`);
    }
    if (params.length > 0) {
      url += '?' + params.join('&');
    }
    const res = await apiFetch(url);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ galleryList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch gallery:', err);
  }
}

async function fetchDashboardGallery() {
  try {
    const res = await apiFetch(`${API_BASE}/api/dashboard/gallery`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ dashboardGalleryList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch dashboard gallery:', err);
  }
}

async function fetchSingleGalleryItem(id) {
  try {
    const res = await apiFetch(`${API_BASE}/api/gallery`);
    const json = await res.json();
    if (json.success && json.data) {
      const item = json.data.find(g => g._id === id);
      if (item) {
        setState({ selectedGalleryItem: item, activeTab: 'फोटो आणि व्हिडिओ' });
      } else {
        window.navigateToGallery();
      }
    }
  } catch (err) {
    window.navigateToGallery();
  }
}

async function fetchBlogs() {
  try {
    let url = `${API_BASE}/api/blogs`;
    const params = [];
    if (state.blogCategoryFilter && state.blogCategoryFilter !== 'सर्व') {
      params.push(`category=${encodeURIComponent(state.blogCategoryFilter)}`);
    }
    if (state.blogSearchQuery.trim()) {
      params.push(`search=${encodeURIComponent(state.blogSearchQuery.trim())}`);
    }
    if (params.length > 0) {
      url += '?' + params.join('&');
    }
    const res = await apiFetch(url);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ blogsList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch blogs:', err);
  }
}

async function fetchDashboardBlogs() {
  try {
    const res = await apiFetch(`${API_BASE}/api/dashboard/blogs`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ dashboardBlogsList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch dashboard blogs:', err);
  }
}

async function fetchSingleBlog(slug) {
  try {
    const res = await apiFetch(`${API_BASE}/api/blogs/slug/${slug}`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ selectedBlog: json.data, activeTab: 'ब्लॉग' });
    } else {
      alert('ब्लॉग लेख सापडला नाही.');
      window.navigateToBlogs();
    }
  } catch (err) {
    console.error('Failed to fetch single blog:', err);
    window.navigateToBlogs();
  }
}

/* Modular Rendering Components */

function renderHeader(breakingNewsItem) {
  const now = new Date();
  return `
    <!-- Top Bar -->
    <div class="header-top">
      <div>कोल्हापूर | २७°C | ${now.toLocaleDateString('mr-IN')} | <span id="liveTimer">${now.toLocaleTimeString('mr-IN')}</span></div>
      <div>संपादक: क्षितिज जाधव | संपादन सहायक: सुहास जाधव | संपर्क: +९१ ९१५६७४३३३३</div>
    </div>

    <!-- Clean Masthead with Increased Logo Size -->
    <div class="masthead">
      <img src="../assets/logo.jpeg" alt="Vadgaon 24 Logo" loading="lazy" />
    </div>

    <!-- Breaking News Ticker Bar with Pause on Hover -->
    <div class="breaking-news-bar" role="region" aria-label="Breaking News Ticker">
      <span class="breaking-badge">ब्रेकिंग न्यूज</span>
      <div style="overflow: hidden; width: 100%;">
        <span class="breaking-text" tabindex="0" title="Click to read breaking news" onclick="${breakingNewsItem ? `window.openArticle(${breakingNewsItem.id})` : ''}">
          ${escapeHtml(breakingNewsItem ? breakingNewsItem.title : 'पेठ वडगाव आणि कोल्हापूर परिसरातील ताज्या व महत्त्वाच्या घडामोडी - वडगाव २४ डिजिटल वृत्तपत्र')}
        </span>
      </div>
    </div>
  `;
}

function renderNavigation() {
  const navBarTabs = [
    'मुख्यपान',
    'मुख्य बातमी',
    'ताज्या बातम्या',
    'विशेष बातमी',
    'लेख',
    'ब्लॉग',
    'फोटो आणि व्हिडिओ',
    'संग्रह'
  ];

  const dropdownCategories = [
    'मुख्य पृष्ठ',
    'पेठ वडगाव',
    'छत्रपती शिवाजी महाराज चौक',
    'कोल्हापूर',
    'राज्य आणि देश',
    'राजकारण',
    'खेळ',
    'मनोरंजन',
    'हवामान',
    'शेतकरी/कृषी',
    'आरोग्य',
    'बाजारभाव',
    'लाईफस्टाईल',
    'गुन्हेगारी',
    'शिक्षण व करिअर',
    'ब्लॉग',
    'फोटो आणि व्हिडिओ',
    'संग्रह (Archive)'
  ];

  return `
    <!-- Drawer Backdrop Overlay -->
    <div class="drawer-backdrop ${state.isSidebarOpen ? 'open' : ''}" onclick="window.toggleSidebar()"></div>

    <nav class="nav-bar" role="navigation" aria-label="Main Navigation">
      <div class="nav-menu-dropdown-container">
        <button class="nav-menu-btn" aria-expanded="${state.isSidebarOpen}" onclick="window.toggleSidebar()" title="सर्व श्रेणी (Categories Menu)">
          ☰
        </button>
        <div class="nav-dropdown-menu ${state.isSidebarOpen ? 'open' : ''}" role="menu" aria-label="Categories Drawer">
          <div class="dropdown-section-title">सर्व श्रेणी (Categories)</div>
          <div class="dropdown-grid">
            ${dropdownCategories.map(cat => `
              <button class="nav-dropdown-item ${state.activeTab === cat ? 'active' : ''}" role="menuitem" onclick="window.selectSidebarTab('${cat.includes('संग्रह') ? 'संग्रह' : cat}')">
                ${cat}
              </button>
            `).join('')}
          </div>

          <div class="dropdown-section-title" style="margin-top: 14px;">संपर्क व सोशल मीडिया (Connect)</div>
          <div class="dropdown-socials">
            <a href="https://wa.me/919156743333" target="_blank" class="dropdown-social-btn">WhatsApp</a>
            <a href="https://www.facebook.com/share/14xoXg6GMTp/" target="_blank" class="dropdown-social-btn">Facebook</a>
            <a href="https://x.com/vadgaon24" target="_blank" class="dropdown-social-btn">X</a>
            <a href="https://www.linkedin.com/in/kshitij-jadhav-7b434b338/" target="_blank" class="dropdown-social-btn">LinkedIn</a>
            <a href="mailto:4141suhasjadhav@gmail.com" class="dropdown-social-btn">Email</a>
          </div>

          <div style="font-size: 12px; color: #64748b; margin-top: 12px; border-top: 1px solid #e2e8f0; padding-top: 8px;">
            कार्यालय: पेठ वडगाव, जि. कोल्हापूर | इमेल: 4141suhasjadhav@gmail.com | फोन: +९१ ९१५६७४३३३३
          </div>
        </div>
      </div>

      <div class="nav-tabs-center" role="tablist">
        ${navBarTabs.map(tab => `
          <button role="tab" aria-selected="${state.activeTab === tab}" class="cat-btn ${state.activeTab === tab ? 'active' : ''}" onclick="window.switchTab('${tab}')">${tab}</button>
        `).join('')}
      </div>

      <div class="search-container">
        <input type="text" id="searchInput" value="${escapeHtml(state.searchQuery)}" placeholder="बातम्या शोधा (Search)..." oninput="window.handleSearchInput(this.value)" />
        ${state.searchQuery ? `<button class="clear-search-btn" onclick="window.clearSearch()" title="Clear search">✕</button>` : ''}
      </div>
    </nav>
  `;
}

function renderNewsCard(n, variant = 'standard') {
  if (!n) return '';
  const hasGallery = Array.isArray(n.gallery) && n.gallery.length > 0;
  const hasVideo = Boolean(n.videoUrl);
  const hasAudio = Boolean(n.audioUrl);

  const mediaBadgesHtml = (hasGallery || hasVideo || hasAudio) ? `
    <div class="card-media-badges">
      ${hasGallery ? `<span class="media-badge" title="Photo Gallery">📷 गॅलरी</span>` : ''}
      ${hasVideo ? `<span class="media-badge" title="Video Available">🎥 व्हिडिओ</span>` : ''}
      ${hasAudio ? `<span class="media-badge" title="Audio / Podcast">🎧 ऑडिओ</span>` : ''}
    </div>
  ` : '';

  if (variant === 'lead') {
    return `
      <article class="news-card lead-card" onclick="window.openArticle(${n.id})">
        ${n.image ? `<img src="${n.image}" alt="" loading="lazy" />` : ''}
        <div style="font-size: 13px; color: var(--accent); font-weight: 700; margin-bottom: 6px;">${escapeHtml(n.category)} | ${escapeHtml(n.location)}</div>
        <h2>${escapeHtml(n.title)}</h2>
        <p style="font-size: 15px; color: var(--text-muted);">${escapeHtml(n.content)}</p>
        ${mediaBadgesHtml}
        <div style="font-size: 12px; color: #737373; margin-top: 12px;">सौजन्य/क्रेडिट्स: ${escapeHtml(n.credits || 'वडगाव २४')}</div>
      </article>
    `;
  }
  if (variant === 'compact') {
    return `
      <article class="news-card compact-card" onclick="window.openArticle(${n.id})">
        <div style="font-size: 11px; color: var(--accent); font-weight: 700; margin-bottom: 2px;">${escapeHtml(n.location)}</div>
        <h3>${escapeHtml(n.title)}</h3>
        ${mediaBadgesHtml}
      </article>
    `;
  }
  if (variant === 'horizontal') {
    return `
      <article class="news-card horizontal-card" onclick="window.openArticle(${n.id})">
        ${n.image ? `<img src="${n.image}" alt="" loading="lazy" />` : ''}
        <div style="flex-grow: 1;">
          <div style="font-size: 11px; color: var(--accent); font-weight: 700; margin-bottom: 4px;">${escapeHtml(n.location)} | ${escapeHtml(n.category)}</div>
          <h3 style="font-size: 15px; margin-bottom: 6px;">${escapeHtml(n.title)}</h3>
          <p>${escapeHtml((n.summary || n.content).substring(0, 60))}...</p>
          ${mediaBadgesHtml}
        </div>
      </article>
    `;
  }
  // Standard variant
  return `
    <article class="news-card standard-card" onclick="window.openArticle(${n.id})">
      ${n.image ? `<img src="${n.image}" alt="" loading="lazy" />` : ''}
      <div style="font-size: 11px; color: var(--accent); font-weight: 700; margin-bottom: 4px;">${escapeHtml(n.location)}</div>
      <h3>${escapeHtml(n.title)}</h3>
      <p>${escapeHtml((n.summary || n.content).substring(0, 75))}...</p>
      ${mediaBadgesHtml}
    </article>
  `;
}

function renderBlogsPage() {
  if (state.selectedBlog) {
    return renderSingleBlogPage(state.selectedBlog);
  }

  const categories = ['सर्व', 'संपादकीय', 'तंत्रज्ञान व मीडिया', 'साहित्य', 'संस्कृती', 'इतर'];
  let list = state.blogsList || [];
  if (state.blogCategoryFilter && state.blogCategoryFilter !== 'सर्व') {
    list = list.filter(b => b.category === state.blogCategoryFilter);
  }
  if (state.blogSearchQuery.trim()) {
    const q = state.blogSearchQuery.trim().toLowerCase();
    list = list.filter(b => (b.title + ' ' + b.content + ' ' + (b.excerpt || '')).toLowerCase().includes(q));
  }

  const featured = list.length > 0 ? list[0] : null;
  const others = list.length > 1 ? list.slice(1) : [];

  return `
    <div class="blog-portal-container" style="padding: 32px 24px;">
      <!-- Blog Portal Header -->
      <div style="text-align: center; margin-bottom: 32px; border-bottom: 2px solid var(--border); padding-bottom: 24px;">
        <span style="background: var(--accent); color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 13px; font-weight: 700; text-transform: uppercase;">वैचारिक व संपादकीय मंच</span>
        <h1 style="font-family: var(--font-serif); font-size: 38px; margin: 12px 0 8px 0; color: var(--primary);">वडगाव २४ ब्लॉग आणि लेख</h1>
        <p style="font-size: 16px; color: var(--text-muted); max-width: 700px; margin: 0 auto;">तज्ज्ञ लेखक, पत्रकार आणि विचारवंतांचे परिसरातील घडामोडी, इतिहास, साहित्य आणि विकासावरील सखोल लेख.</p>
      </div>

      <!-- Search & Category Filters -->
      <div class="blog-controls-bar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; margin-bottom: 28px;">
        <div class="archive-filters" style="margin-bottom: 0;">
          ${categories.map(cat => `
            <button class="archive-filter-btn ${state.blogCategoryFilter === cat ? 'active' : ''}" onclick="window.setBlogCategory('${cat}')">${cat}</button>
          `).join('')}
        </div>
        <div class="search-container" style="max-width: 320px;">
          <input type="text" value="${escapeHtml(state.blogSearchQuery)}" placeholder="ब्लॉग लेख शोधा..." oninput="window.handleBlogSearch(this.value)" />
          ${state.blogSearchQuery ? `<button class="clear-search-btn" onclick="window.clearBlogSearch()">✕</button>` : ''}
        </div>
      </div>

      ${list.length === 0 ? '<p style="text-align: center; padding: 40px; color: var(--text-light); font-size: 16px;">कोणतेही ब्लॉग लेख सापडले नाहीत.</p>' : ''}

      <!-- Featured Blog Banner -->
      ${featured && !state.blogSearchQuery && state.blogCategoryFilter === 'सर्व' ? `
        <article class="blog-featured-card" onclick="window.openBlog('${featured.slug}')">
          ${featured.coverImage ? `<img src="${featured.coverImage}" alt="${escapeHtml(featured.title)}" loading="lazy" />` : ''}
          <div class="blog-featured-info">
            <div style="font-size: 13px; color: var(--accent); font-weight: 700; margin-bottom: 8px;">${escapeHtml(featured.category)} • ⏱️ ${escapeHtml(featured.readingTime || '५ मिनिटे वाचण्यासाठी')}</div>
            <h2 style="font-family: var(--font-serif); font-size: 28px; line-height: 1.35; margin-bottom: 12px; color: var(--primary);">${escapeHtml(featured.title)}</h2>
            <p style="font-size: 16px; color: var(--text-muted); margin-bottom: 16px; line-height: 1.6;">${escapeHtml(featured.excerpt || featured.content.substring(0, 160))}...</p>
            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: var(--text-light);">
              <span>लेखक: <b>${escapeHtml(featured.author)}</b></span>
              <span>📅 ${new Date(featured.publishedAt || featured.createdAt).toLocaleDateString('mr-IN')}</span>
            </div>
          </div>
        </article>
      ` : ''}

      <!-- Blog Cards Grid -->
      <div class="blogs-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 24px; margin-top: 24px;">
        ${(featured && !state.blogSearchQuery && state.blogCategoryFilter === 'सर्व' ? others : list).map(b => `
          <article class="blog-card" onclick="window.openBlog('${b.slug}')">
            ${b.coverImage ? `<img src="${b.coverImage}" alt="${escapeHtml(b.title)}" loading="lazy" />` : ''}
            <div class="blog-card-content">
              <div style="font-size: 12px; color: var(--accent); font-weight: 700; margin-bottom: 6px;">${escapeHtml(b.category)} • ⏱️ ${escapeHtml(b.readingTime || '५ मिनिटे')}</div>
              <h3 style="font-family: var(--font-serif); font-size: 20px; line-height: 1.4; margin-bottom: 10px; color: var(--primary);">${escapeHtml(b.title)}</h3>
              <p style="font-size: 14px; color: var(--text-muted); line-height: 1.6; margin-bottom: 16px; flex-grow: 1;">${escapeHtml(b.excerpt || b.content.substring(0, 100))}...</p>
              <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--text-light); border-top: 1px solid var(--border); padding-top: 12px;">
                <span>✍️ ${escapeHtml(b.author)}</span>
                <span>📅 ${new Date(b.publishedAt || b.createdAt).toLocaleDateString('mr-IN')}</span>
              </div>
            </div>
          </article>
        `).join('')}
      </div>
    </div>
  `;
}

function renderSingleBlogPage(blog) {
  document.title = `${blog.title} — वडगाव २४ ब्लॉग`;

  return `
    <div class="blog-container">
      <div style="margin-bottom: 20px;">
        <button class="btn-secondary" style="padding: 6px 14px; font-size: 13px;" onclick="window.navigateToBlogs()">← सर्व ब्लॉगकडे परत जा (Back to Blogs)</button>
      </div>

      <div class="blog-hero">
        <div style="font-size: 14px; color: var(--accent); font-weight: 700; margin-bottom: 8px;">${escapeHtml(blog.category)} • ⏱️ ${escapeHtml(blog.readingTime || '५ मिनिटे')}</div>
        <h1>${escapeHtml(blog.title)}</h1>
        <div class="blog-meta-bar">
          <span>✍️ लेखक: <b>${escapeHtml(blog.author)}</b></span>
          <span>📅 प्रकाशन दिनांक: ${new Date(blog.publishedAt || blog.createdAt).toLocaleDateString('mr-IN')}</span>
        </div>
      </div>

      ${blog.coverImage ? `<img src="${blog.coverImage}" class="blog-cover" alt="${escapeHtml(blog.title)}" loading="lazy" />` : ''}

      <div class="blog-body">
        ${escapeHtml(blog.content).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}
      </div>

      ${Array.isArray(blog.tags) && blog.tags.length > 0 ? `
        <div style="margin: 32px 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
          <span style="font-size: 14px; font-weight: 700; color: var(--text-muted);">टॅग्ज (Tags):</span>
          ${blog.tags.map(t => `<span style="background: #f1f5f9; color: var(--primary); padding: 4px 10px; border-radius: 4px; font-size: 13px; border: 1px solid var(--border);">${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}

      <div class="article-share-bar" style="margin-top: 40px; padding: 20px; background: var(--surface-alt); border-radius: 6px; border: 1px solid var(--border);">
        <button class="share-btn" onclick="window.shareBlog('${escapeHtml(blog.title).replace(/'/g, "\\'")}', '${blog.slug}')">
          🔗 हा ब्लॉग लेख शेअर करा (Share Blog)
        </button>
        <span style="font-size: 13px; color: var(--text-light);">वडगाव २४ संपादकीय व विचार मंच</span>
      </div>
    </div>
  `;
}

function renderDashboardBlogsSection() {
  const blogs = state.dashboardBlogsList || [];
  return `
    <div style="margin-top: 30px; border-top: 2px solid var(--border); padding-top: 20px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
        <h3 style="font-size: 18px; font-family: var(--font-serif); color: var(--primary);">📝 ब्लॉग व्यवस्थापन (Blog Management)</h3>
        <button class="btn-primary" style="padding: 8px 16px; font-size: 13px;" onclick="window.openCreateBlogModal()">+ नवीन ब्लॉग लिहा</button>
      </div>
      <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 16px;">येथून तुम्ही नवीन ब्लॉग तयार करू शकता, ड्राफ्ट सेव्ह करू शकता किंवा प्रकाशित लेख एडिट/आर्काइव्ह करू शकता.</p>

      <div style="max-height: 300px; overflow-y: auto; border: 1px solid var(--border); border-radius: 6px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; background: #fff;">
          <thead>
            <tr style="background: #f8fafc; border-bottom: 1px solid var(--border); text-align: left;">
              <th style="padding: 10px;">शीर्षक (Title)</th>
              <th style="padding: 10px;">श्रेणी</th>
              <th style="padding: 10px;">लेखक</th>
              <th style="padding: 10px;">स्थिती (Status)</th>
              <th style="padding: 10px; text-align: right;">कृती (Actions)</th>
            </tr>
          </thead>
          <tbody>
            ${blogs.length === 0 ? `<tr><td colspan="5" style="padding: 20px; text-align: center; color: var(--text-light);">कोणतेही ब्लॉग लेख उपलब्ध नाहीत.</td></tr>` : blogs.map(b => `
              <tr style="border-bottom: 1px solid var(--border);">
                <td style="padding: 10px; font-weight: 600;">${escapeHtml(b.title)}</td>
                <td style="padding: 10px;">${escapeHtml(b.category)}</td>
                <td style="padding: 10px;">${escapeHtml(b.author)}</td>
                <td style="padding: 10px;"><span style="padding: 2px 8px; border-radius: 4px; font-size: 11px; background: ${b.status === 'published' ? '#dcfce7; color: #16a34a;' : (b.status === 'draft' ? '#fef9c3; color: #ca8a04;' : '#f1f5f9; color: #64748b;')};">${b.status}</span></td>
                <td style="padding: 10px; text-align: right; white-space: nowrap;">
                  <button class="btn-secondary" style="padding: 4px 8px; font-size: 12px; margin-right: 4px;" onclick="window.editBlogModal('${b._id}')">संपादित करा</button>
                  <button class="btn-secondary" style="padding: 4px 8px; font-size: 12px; background: #ffedd5; color: #c2410c;" onclick="window.deleteBlog('${b._id}')">हटवा</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderGalleryPage() {
  if (state.selectedGalleryItem) {
    return renderGalleryLightbox(state.selectedGalleryItem);
  }

  const categories = ['सर्व', 'स्थानिक कार्यक्रम', 'छत्रपती शिवाजी महाराज चौक', 'कोल्हापूर', 'हवामान', 'सांस्कृतिक', 'इतर'];
  const list = state.galleryList || [];

  return `
    <div class="gallery-portal-container" style="padding: 32px 24px;">
      <!-- Gallery Portal Header -->
      <div style="text-align: center; margin-bottom: 32px; border-bottom: 2px solid var(--border); padding-bottom: 24px;">
        <span style="background: var(--accent); color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 13px; font-weight: 700; text-transform: uppercase;">व्हिज्युअल जर्नालिझम आणि मीडिया गॅलरी</span>
        <h1 style="font-family: var(--font-serif); font-size: 38px; margin: 12px 0 8px 0; color: var(--primary);">वडगाव २४ फोटो आणि व्हिडिओ गॅलरी</h1>
        <p style="font-size: 16px; color: var(--text-muted); max-width: 700px; margin: 0 auto;">पेठ वडगाव आणि परिसरातील महत्त्वपूर्ण घडामोडी, कार्यक्रम व सभांची क्षणचित्रे आणि व्हिडिओ रिपोर्ट्स.</p>
      </div>

      <!-- Filters & Search Bar -->
      <div class="gallery-controls-bar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; margin-bottom: 28px;">
        <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
          <div class="archive-filters" style="margin-bottom: 0;">
            <button class="archive-filter-btn ${state.galleryMediaTypeFilter === 'all' ? 'active' : ''}" onclick="window.setGalleryMediaType('all')">सर्व मीडिया</button>
            <button class="archive-filter-btn ${state.galleryMediaTypeFilter === 'image' ? 'active' : ''}" onclick="window.setGalleryMediaType('image')">📸 फक्त फोटो</button>
            <button class="archive-filter-btn ${state.galleryMediaTypeFilter === 'video' ? 'active' : ''}" onclick="window.setGalleryMediaType('video')">🎥 फक्त व्हिडिओ</button>
          </div>
        </div>

        <div class="search-container" style="max-width: 300px;">
          <input type="text" value="${escapeHtml(state.gallerySearchQuery)}" placeholder="कॅप्शन किंवा टॅग शोधा..." oninput="window.handleGallerySearch(this.value)" />
          ${state.gallerySearchQuery ? `<button class="clear-search-btn" onclick="window.clearGallerySearch()">✕</button>` : ''}
        </div>
      </div>

      <!-- Category Filter Pills -->
      <div class="archive-filters" style="margin-bottom: 28px;">
        ${categories.map(cat => `
          <button class="archive-filter-btn ${state.galleryCategoryFilter === cat ? 'active' : ''}" onclick="window.setGalleryCategory('${cat}')">${cat}</button>
        `).join('')}
      </div>

      ${list.length === 0 ? '<p style="text-align: center; padding: 50px; color: var(--text-light); font-size: 16px;">कोणतेही गॅलरी मीडिया घटक सापडले नाहीत.</p>' : ''}

      <!-- Masonry / Responsive Grid -->
      <div class="gallery-masonry-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px;">
        ${list.map(item => {
          const isVideo = item.mediaType === 'video';
          const displayImg = isVideo ? (item.thumbnailUrl || 'https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&w=800&q=80') : item.mediaUrl;

          return `
            <div class="gallery-card" onclick="window.openGalleryLightbox('${item._id}')">
              <div class="gallery-card-media-wrap">
                <img src="${displayImg}" alt="${escapeHtml(item.title)}" loading="lazy" />
                <div class="gallery-card-badge">${isVideo ? '🎥 व्हिडिओ' : '📸 फोटो'}</div>
              </div>
              <div class="gallery-card-body">
                <div style="font-size: 11px; color: var(--accent); font-weight: 700; margin-bottom: 4px;">${escapeHtml(item.category)}</div>
                <h3 style="font-family: var(--font-serif); font-size: 16px; line-height: 1.4; color: var(--primary); margin-bottom: 8px;">${escapeHtml(item.title)}</h3>
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--text-light); border-top: 1px solid var(--border); padding-top: 8px;">
                  <span>👤 ${escapeHtml(item.submittedBy)}</span>
                  <span>📅 ${new Date(item.publishedAt || item.createdAt).toLocaleDateString('mr-IN')}</span>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderGalleryLightbox(item) {
  const isVideo = item.mediaType === 'video';
  const embedUrl = isVideo ? getValidEmbedUrl(item.mediaUrl) : null;

  let mediaBoxHtml = '';
  if (isVideo) {
    if (embedUrl) {
      mediaBoxHtml = `
        <div class="video-embed-container" style="margin-bottom: 20px;">
          <iframe src="${embedUrl}" title="Gallery video embed" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>
        </div>
      `;
    } else {
      mediaBoxHtml = `<div style="padding: 40px; background: #000; color: #fff; text-align: center; border-radius: 6px; margin-bottom: 20px;">[अवैध व्हिडिओ URL / सामायिकरण समर्थित नाही]</div>`;
    }
  } else {
    mediaBoxHtml = `<img src="${item.mediaUrl}" class="lightbox-main-img" alt="${escapeHtml(item.title)}" loading="lazy" />`;
  }

  let associatedNewsObj = null;
  if (item.associatedNewsId) {
    associatedNewsObj = state.newsList.find(n => n._id === item.associatedNewsId || n.id === Number(item.associatedNewsId) || String(n._id) === String(item.associatedNewsId));
  }

  return `
    <div class="blog-container" style="max-width: 860px; margin: 40px auto; padding: 0 24px;">
      <div style="margin-bottom: 20px;">
        <button class="btn-secondary" style="padding: 6px 14px; font-size: 13px;" onclick="window.navigateToGallery()">← सर्व गॅलरीकडे परत जा (Back to Gallery)</button>
      </div>

      <div class="blog-hero" style="text-align: left; margin-bottom: 20px;">
        <div style="font-size: 13px; color: var(--accent); font-weight: 700; margin-bottom: 6px;">${escapeHtml(item.category)} • ${isVideo ? '🎥 व्हिडिओ गॅलरी' : '📸 फोटो गॅलरी'}</div>
        <h1 style="font-size: 32px; font-family: var(--font-serif);">${escapeHtml(item.title)}</h1>
        <div class="blog-meta-bar" style="justify-content: flex-start;">
          <span>👤 फोटोग्राफर / प्रतिनिधी: <b>${escapeHtml(item.submittedBy)}</b></span>
          <span>📅 प्रकाशन दिनांक: ${new Date(item.publishedAt || item.createdAt).toLocaleDateString('mr-IN')}</span>
        </div>
      </div>

      ${mediaBoxHtml}

      ${item.description ? `<p style="font-size: 17px; line-height: 1.7; color: var(--text); margin-bottom: 24px;">${escapeHtml(item.description)}</p>` : ''}

      ${associatedNewsObj ? `
        <div style="background: var(--surface-alt); border: 1px solid var(--border); border-radius: 6px; padding: 16px; display: flex; justify-content: space-between; align-items: center; margin-top: 24px;">
          <div>
            <div style="font-size: 12px; color: var(--accent); font-weight: 700;">संबंधित बातमी (Associated News Article)</div>
            <div style="font-size: 16px; font-weight: 600; color: var(--primary); margin-top: 2px;">${escapeHtml(associatedNewsObj.title)}</div>
          </div>
          <button class="btn-primary" style="padding: 8px 16px; font-size: 13px;" onclick="window.openArticle(${associatedNewsObj.id})">बातमी वाचा ›</button>
        </div>
      ` : ''}

      ${Array.isArray(item.tags) && item.tags.length > 0 ? `
        <div style="margin: 28px 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
          <span style="font-size: 14px; font-weight: 700; color: var(--text-muted);">टॅग्ज:</span>
          ${item.tags.map(t => `<span style="background: #f1f5f9; color: var(--primary); padding: 4px 10px; border-radius: 4px; font-size: 13px; border: 1px solid var(--border);">${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}

      <div class="article-share-bar" style="margin-top: 40px; padding: 20px; background: var(--surface-alt); border-radius: 6px; border: 1px solid var(--border);">
        <button class="share-btn" onclick="window.shareGalleryItem('${escapeHtml(item.title).replace(/'/g, "\\'")}', '${item._id}', '${escapeHtml(item.mediaUrl)}')">
          🔗 हा गॅलरी घटक शेअर करा (Share Gallery Item)
        </button>
        <span style="font-size: 13px; color: var(--text-light);">वडगाव २४ फोटो आणि व्हिडिओ गॅलरी</span>
      </div>
    </div>
  `;
}

function renderDashboardGallerySection() {
  const items = state.dashboardGalleryList || [];
  return `
    <div style="margin-top: 30px; border-top: 2px solid var(--border); padding-top: 20px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
        <h3 style="font-size: 18px; font-family: var(--font-serif); color: var(--primary);">📷 गॅलरी व्यवस्थापन (Gallery Management)</h3>
        <button class="btn-primary" style="padding: 8px 16px; font-size: 13px;" onclick="window.openCreateGalleryModal()">+ नवीन गॅलरी घटक जोडा</button>
      </div>
      <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 16px;">येथून तुम्ही फोटो किंवा व्हिडिओ URL जोडून गॅलरी आयटम प्रकाशित करू शकता किंवा संबंधित बातमीशी जोडू शकता.</p>

      <div style="max-height: 300px; overflow-y: auto; border: 1px solid var(--border); border-radius: 6px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; background: #fff;">
          <thead>
            <tr style="background: #f8fafc; border-bottom: 1px solid var(--border); text-align: left;">
              <th style="padding: 10px;">शीर्षक / कॅप्शन</th>
              <th style="padding: 10px;">प्रकार</th>
              <th style="padding: 10px;">श्रेणी</th>
              <th style="padding: 10px;">स्थिती</th>
              <th style="padding: 10px; text-align: right;">कृती</th>
            </tr>
          </thead>
          <tbody>
            ${items.length === 0 ? `<tr><td colspan="5" style="padding: 20px; text-align: center; color: var(--text-light);">कोणतेही गॅलरी घटक उपलब्ध नाहीत.</td></tr>` : items.map(item => `
              <tr style="border-bottom: 1px solid var(--border);">
                <td style="padding: 10px; font-weight: 600;">${escapeHtml(item.title)}</td>
                <td style="padding: 10px;">${item.mediaType === 'video' ? '🎥 व्हिडिओ' : '📸 फोटो'}</td>
                <td style="padding: 10px;">${escapeHtml(item.category)}</td>
                <td style="padding: 10px;"><span style="padding: 2px 8px; border-radius: 4px; font-size: 11px; background: ${item.status === 'published' ? '#dcfce7; color: #16a34a;' : (item.status === 'draft' ? '#fef9c3; color: #ca8a04;' : '#f1f5f9; color: #64748b;')};">${item.status}</span></td>
                <td style="padding: 10px; text-align: right; white-space: nowrap;">
                  <button class="btn-secondary" style="padding: 4px 8px; font-size: 12px; margin-right: 4px;" onclick="window.editGalleryModal('${item._id}')">संपादित करा</button>
                  <button class="btn-secondary" style="padding: 4px 8px; font-size: 12px; background: #ffedd5; color: #c2410c;" onclick="window.deleteGalleryItem('${item._id}')">हटवा</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderMainContent(filtered) {
  if (state.activeTab === 'ब्लॉग') {
    return renderBlogsPage();
  }
  if (state.activeTab === 'फोटो आणि व्हिडिओ') {
    return renderGalleryPage();
  }
  const isArchive = state.activeTab === 'संग्रह';

  if (isArchive) {
    const categories = ['सर्व', 'स्थानिक', 'कोल्हापूर', 'हवामान', 'शेतकरी/कृषी', 'राजकारण', 'विशेष बातमी', 'इतर'];
    let archivedItems = state.newsList.filter(n => !isFresh(n));
    if (state.archiveCategoryFilter && state.archiveCategoryFilter !== 'सर्व') {
      archivedItems = archivedItems.filter(n => n.category === state.archiveCategoryFilter || n.location === state.archiveCategoryFilter);
    }
    const displayedItems = archivedItems.slice(0, state.archiveLimit);
    const hasMore = archivedItems.length > state.archiveLimit;

    return `
      <div style="padding: 24px;">
        <div class="column-header">📁 संग्रहित बातम्या (News Archive - Older than 48 hours)</div>
        <p style="font-size: 14px; color: var(--text-muted); margin-bottom: 16px;">येथे वडगाव २४ च्या जुन्या व संग्रहित बातम्या उपलब्ध आहेत. श्रेणीनुसार फिल्टर करा.</p>

        <div class="archive-filters">
          ${categories.map(cat => `
            <button class="archive-filter-btn ${state.archiveCategoryFilter === cat ? 'active' : ''}" onclick="window.setArchiveCategory('${cat}')">${cat}</button>
          `).join('')}
        </div>

        ${archivedItems.length === 0 ? '<p style="font-size: 14px; color: var(--text-light); padding: 20px 0;">कोणत्याही संग्रहित बातम्या उपलब्ध नाहीत.</p>' : `
          <div class="horizontal-news-grid">
            ${displayedItems.map(n => renderNewsCard(n, 'horizontal')).join('')}
          </div>
          ${hasMore ? `
            <div style="text-align: center; margin-top: 24px;">
              <button class="btn-primary" style="padding: 10px 24px;" onclick="window.loadMoreArchive()">आणखी लोड करा (Load More)</button>
            </div>
          ` : ''}
        `}
      </div>
    `;
  }

  const published = filtered.filter(n => n.status === 'published');
  const hiddenIds = state.homepageConfig.hiddenArticleIds || [];
  const visiblePublished = published.filter(n => !hiddenIds.includes(n._id) && !hiddenIds.includes(n.id) && !hiddenIds.includes(String(n._id)) && !hiddenIds.includes(String(n.id)));

  let leadStory = null;
  const leadId = state.homepageConfig.leadArticleId;
  if (leadId) {
    leadStory = visiblePublished.find(n => n._id === leadId || n.id === leadId || String(n._id) === String(leadId) || String(n.id) === String(leadId));
  }
  if (!leadStory && visiblePublished.length > 0) {
    leadStory = visiblePublished[0];
  }

  const remaining = visiblePublished.filter(n => leadStory && (n._id !== leadStory._id && n.id !== leadStory.id && String(n._id) !== String(leadStory._id) && String(n.id) !== String(leadStory.id)));
  const col1 = remaining.slice(0, 2);
  const leftOverflow = remaining.slice(2, 5);
  const col3 = remaining.slice(5, 8);
  const rightOverflow = remaining.slice(8);
  const allOverflow = [...leftOverflow, ...rightOverflow];

  return `
    <!-- Top Leaderboard Ad Space -->
    <div style="padding: 16px 24px 0 24px;">
      <div class="ad-banner">
        <span>*Rent an ad here - 728x90px (Top Leaderboard Banner)*</span>
      </div>
    </div>

    <!-- 3-Column Newspaper Grid Layout -->
    <div class="newspaper-grid">
      <!-- Left Column: Latest News -->
      <aside>
        <div class="column-header">ताज्या बातम्या</div>
        ${col1.length === 0 ? '<p style="font-size:13px; color:#737373;">कोणत्याही ताज्या बातम्या उपलब्ध नाहीत (४८ तासांतील).</p>' : ''}
        ${col1.map(n => renderNewsCard(n, 'standard')).join('')}
      </aside>

      <!-- Center Column: Main Story -->
      <main>
        <div class="column-header">मुख्य बातमी</div>
        ${leadStory ? renderNewsCard(leadStory, 'lead') : '<p>कोणतीही ताजी बातमी उपलब्ध नाही.</p>'}
      </main>

      <!-- Right Column: Recent News -->
      <aside>
        <div class="column-header">
          <span>अलीकडील बातम्या</span>
          <span style="font-size: 12px; color: var(--accent); font-weight: 700; cursor: pointer;" onclick="window.switchTab('मुख्यपान')">सर्व पहा ›</span>
        </div>
        ${col3.length === 0 ? '<p style="font-size:13px; color:#737373;">इतर ताज्या बातम्या लवकरच येत आहेत.</p>' : ''}
        ${col3.map(n => renderNewsCard(n, 'compact')).join('')}

        <!-- Sidebar Ad Space -->
        <div class="ad-banner" style="margin-top: 20px;">
          <span>*Rent an ad here - 300x250px (Sidebar Rectangle)*</span>
        </div>
      </aside>
    </div>

    <!-- Horizontal Overflow Row -->
    ${allOverflow.length > 0 ? `
      <section class="horizontal-news-section">
        <div class="column-header">अधिक ताज्या घडामोडी (More Stories)</div>
        <div class="horizontal-news-grid">
          ${allOverflow.map(n => renderNewsCard(n, 'horizontal')).join('')}
        </div>
      </section>
    ` : ''}

    <!-- Footer Sponsor Banner -->
    <div style="padding: 24px; background: #f8fafc; border-top: 1px solid var(--border); text-align: center;">
      <div class="ad-banner" style="margin: 0 auto; max-width: 800px;">
        <span>*Rent an ad here - 728x90px (Footer Sponsor Banner)*</span>
      </div>
    </div>
  `;
}

function renderFooter() {
  return `
    <footer class="portal-footer">
      <div class="footer-content">
        <div class="footer-disclaimer">
          ⚠️ बातमी बाबत संपादक सहमत असतील असे नाही. बातमी ही माहिती साठी आहे.
        </div>
        <div class="footer-links" style="margin-bottom: 10px;">
          <a href="#" onclick="window.openWelcomePopup(event)" style="color: var(--orange); font-weight: 700; text-decoration: underline; cursor: pointer;">आमच्याविषयी व संपादकीय (About Us & Editorial)</a>
        </div>
        <div class="footer-links">
          <a href="https://wa.me/919156743333" target="_blank">WhatsApp</a>
          <a href="https://www.facebook.com/share/14xoXg6GMTp/" target="_blank">Facebook</a>
          <a href="https://x.com/vadgaon24" target="_blank">X (Twitter)</a>
          <a href="https://www.linkedin.com/in/kshitij-jadhav-7b434b338/" target="_blank">LinkedIn</a>
          <a href="mailto:4141suhasjadhav@gmail.com">Email</a>
        </div>
        <div style="margin-top: 10px;">
          &copy; 2026 Vadgaon 24 News Portal. All Rights Reserved. | कार्यालय: पेठ वडगाव, जि. कोल्हापूर.
        </div>
      </div>
    </footer>
  `;
}

window.closeWelcomePopup = () => {
  if (state.showWelcomePopup === false) return;
  try {
    localStorage.setItem('vadgaon24_editorial_welcomed', 'true');
  } catch (e) {}
  state.showWelcomePopup = false;
  document.body.classList.remove('modal-open');
  render();
};

window.openWelcomePopup = (e) => {
  if (e) e.preventDefault();
  state.showWelcomePopup = true;
  document.body.classList.add('modal-open');
  render();
};

function renderWelcomeModal() {
  if (!state.showWelcomePopup) return '';
  document.body.classList.add('modal-open');

  return `
    <div class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="welcomeModalTitle" aria-describedby="welcomeModalDesc" style="z-index: 6000;">
      <div class="modal-card welcome-modal-card" style="max-width: 820px; width: 95vw; max-height: 92vh; display: flex; flex-direction: column; padding: 0; border: 3px solid var(--orange); box-shadow: 0 25px 60px rgba(0,0,0,0.35);">

        <!-- Modal Top Newspaper Banner -->
        <div style="background: var(--primary); color: #fff; padding: 20px 24px; text-align: center; border-bottom: 2px solid var(--orange); position: relative;">
          <div style="font-family: var(--font-meta); font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase; color: #fdba74; margin-bottom: 4px;">अधिकृत डिजिटल वृत्तपत्र • पेठ वडगाव</div>
          <h2 id="welcomeModalTitle" style="font-family: var(--font-serif); font-size: 26px; margin: 0; font-weight: 900; color: #fff;">वडगाव २४ (Vadgaon 24)</h2>
          <div style="font-size: 13px; color: #cbd5e1; margin-top: 4px; font-family: var(--font-sans);">संपादकीय अग्रलेख व ध्येय-धोरणे</div>
        </div>

        <!-- Scrollable Editorial Content Area -->
        <div id="welcomeModalDesc" style="padding: 28px 36px; overflow-y: auto; flex-grow: 1; font-family: var(--font-sans); color: var(--text); line-height: 1.8; background: var(--bg);">

          <div style="background: #fff; border: 1px solid var(--border); border-radius: 6px; padding: 24px; margin-bottom: 24px; box-shadow: var(--shadow-sm);">
            <p style="font-size: 16px; margin-top: 0; color: var(--primary); font-weight: 600;">
              ‘वडगाव २४’ (Vadgaon 24) या आपल्या नवीन न्यूज पोर्टलसाठी खूप खूप शुभेच्छा! पेठ वडगावच्या ऐतिहासिक, सांस्कृतिक आणि व्यावसायिक महत्त्वाचा विचार करून खाली प्रारंभिक संपादकीय अग्रलेख आणि पोर्टलची ध्येय-धोरणे तयार करून दिली आहेत. ही भाषा वाचकांशी थेट जोडणारी, प्रभावी आणि अभिमान जागवणारी आहे.
            </p>
          </div>

          <!-- Editorial Section -->
          <div style="margin-bottom: 32px;">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px; border-bottom: 2px solid var(--orange); padding-bottom: 8px;">
              <span style="background: var(--orange); color: #fff; font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 3px; font-family: var(--font-meta);">EDITORIAL</span>
              <h3 style="font-family: var(--font-serif); font-size: 20px; color: var(--primary); margin: 0;">संपादकीय अग्रलेख (Editorial)</h3>
            </div>

            <h4 style="font-family: var(--font-serif); font-size: 20px; color: var(--orange); margin: 16px 0 12px 0; line-height: 1.4;">
              शीर्षक: आपल्या मातीतील बातम्या, आपल्या लोकांसाठी... ‘वडगाव २४’ ची नवी सुरुवात!
            </h4>

            <p style="font-size: 16px; margin-bottom: 16px;">
              नमस्कार वडगावकर आणि परिसरातील सुज्ञ नागरिकहो,
            </p>
            <p style="font-size: 16px; margin-bottom: 16px;">
              सरसेनापती धनाजीराव जाधव यांच्या पराक्रमाने पावन झालेली ही ऐतिहासिक भूमी आणि आई महालक्ष्मीच्या कृपाछत्राखाली नांदणारे आपले पेठ वडगाव शहर! कोल्हापूर जिल्ह्याचे प्रवेशद्वार आणि सांगली जिल्ह्याच्या सीमेवर असलेले हे शहर आज केवळ एक गाव राहिलेले नाही, तर आसपासच्या ३२ गावांची ती हक्काची आणि मुख्य बाजारपेठ बनले आहे.
            </p>
            <p style="font-size: 16px; margin-bottom: 16px;">
              जसा काळ बदलत आहे, तसा आपल्या शहराचा विस्तारही वेगाने होत आहे. या विस्तारासोबतच विकासाची नवी दारे उघडत आहेत, पण त्याच वेळी काही नवे प्रश्न आणि नागरी समस्याही निर्माण होत आहेत. या सर्व घडामोडींवर अचूक नजर ठेवण्यासाठी आणि आपल्या भागातील प्रत्येक घडामोडींची खात्रीशीर माहिती तुमच्यापर्यंत पोहोचवण्यासाठी आजपासून आम्ही ‘वडगाव २४’ हे डिजिटल न्यूज पोर्टल सुरू करत आहोत.
            </p>
            <p style="font-size: 16px; margin-bottom: 16px; font-weight: 600; color: var(--orange); background: #ffedd5; padding: 12px 16px; border-radius: 4px; border-left: 4px solid var(--orange);">
              ‘आपल्या मातीतील बातम्या, आपल्या लोकांसाठी’ हे आमचे ब्रीदवाक्य आहे. आजच्या धावपळीच्या युगात लांबलचक बातम्या वाचण्यासाठी कोणाकडेही वेळ नाही. म्हणूनच ‘वडगाव २४’ वर तुम्हाला शॉर्ट (Short), अचूक आणि ताजे अपडेट्स मिळतील.
            </p>
            <p style="font-size: 16px; margin-bottom: 16px;">
              केवळ बातम्या देणे इतकेच आमचे काम नसेल, तर आपल्या शहरातील प्रश्नांवर वाचकांच्या मदतीने ‘सोशल वॉच’ ठेवण्याची भूमिका आम्ही बजावणार आहोत. आमच्याकडे येणाऱ्या प्रत्येक तक्रारीचा किंवा माहितीचा आम्ही प्रथम हेतू आणि सत्यता तपासू आणि मगच ती प्रसिद्ध करू. कोणाचाही द्वेष न करता, पण चुकीच्या गोष्टींवर बोट ठेवण्याचे धाडस आम्ही नक्कीच ठेवू.
            </p>
            <p style="font-size: 16px; margin-bottom: 16px;">
              यासोबतच, आपल्या लोकशाहीत सर्वसामान्य वाचकांचा आवाज सर्वात महत्त्वाचा असतो. म्हणूनच आम्ही “वाचकांसाठी माझे मत...” हे व्यासपीठ खुले करत आहोत. तसेच, शहरातील घडामोडींवर, प्रशासनाच्या कारभारावर आणि सामाजिक विषयांवर आवश्यकतेनुसार मार्मिक टीका-टिप्पणी करणारे आणि चिमटा घेणारे “थेट छ. शिवाजी महाराज चौकातून...” हे विशेष सदरही आम्ही सुरू करत आहोत.
            </p>
            <p style="font-size: 16px; margin-bottom: 16px;">
              पेठ वडगाव आणि परिसरातील ३२ गावांचा विकास, नागरिकांचे प्रश्न आणि आपली संस्कृती जपण्याचा हा आमचा प्रामाणिक प्रयत्न आहे. या प्रवासात आम्हाला गरज आहे ती फक्त तुमच्या शुभेच्छांची, सदिच्छेची आणि सक्रिय सहभागाची.
            </p>
            <p style="font-size: 16px; margin-bottom: 8px; font-weight: 700;">
              चला तर मग, जागरूकतेची ही नवी ज्योत सोबत मिळून पुढे नेऊया!
            </p>
            <p style="font-size: 15px; margin-bottom: 0; color: var(--text-muted); font-style: italic;">
              आपलाच,<br>
              संपादक, वडगाव २४
            </p>
          </div>

          <!-- Mission & Policy Section -->
          <div style="border-top: 2px dashed var(--border-dark); padding-top: 24px; margin-top: 24px;">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px; border-bottom: 2px solid var(--primary); padding-bottom: 8px;">
              <span style="background: var(--primary); color: #fff; font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 3px; font-family: var(--font-meta);">POLICY</span>
              <h3 style="font-family: var(--font-serif); font-size: 20px; color: var(--primary); margin: 0;">‘वडगाव २४’ ची ध्येय आणि धोरणे (Mission & Editorial Policy)</h3>
            </div>

            <div style="margin-bottom: 20px;">
              <h4 style="font-family: var(--font-serif); font-size: 17px; color: var(--primary); margin: 12px 0 8px 0;">
                १. आमचे ध्येय (Mission)
              </h4>
              <ul style="margin: 0; padding-left: 20px; font-size: 15px;">
                <li style="margin-bottom: 8px;"><b>स्थानिकतेला प्राधान्य:</b> पेठ वडगाव आणि परिसरातील ३२ गावांमधील प्रत्येक छोटी-मोठी घडामोड, कृषी, व्यापार, क्रीडा आणि सांस्कृतिक बातम्यांना मुख्य प्रवाहात आणणे.</li>
                <li style="margin-bottom: 8px;"><b>वेग आणि अचूकता:</b> वाचकांचा वेळ वाचवण्यासाठी 'शॉर्ट आणि ताजे अपडेट्स' च्या स्वरूपात सर्वात आधी आणि खात्रीशीर माहिती पोहोचवणे.</li>
                <li style="margin-bottom: 8px;"><b>जागरूक समाजनिर्मिती:</b> विकासकामांचे स्वागत करणे आणि नागरी समस्यांवर 'सोशल वॉच' ठेवून प्रशासनाचे लक्ष वेधणे.</li>
              </ul>
            </div>

            <div style="margin-bottom: 12px;">
              <h4 style="font-family: var(--font-serif); font-size: 17px; color: var(--primary); margin: 12px 0 8px 0;">
                २. संपादकीय धोरणे (Editorial Policy)
              </h4>
              <ul style="margin: 0; padding-left: 20px; font-size: 15px;">
                <li style="margin-bottom: 8px;"><b>सत्यता आणि हेतूची पडताळणी:</b> कोणतीही बातमी किंवा तक्रार प्रसिद्ध करण्यापूर्वी तिची दोन्ही बाजूंनी पडताळणी केली जाईल. वैयक्तिक आकस किंवा बदनामीच्या हेतूने आलेल्या कोणत्याही माहितीला पोर्टलवर स्थान दिले जाणार नाही.</li>
                <li style="margin-bottom: 8px;"><b>निष्पक्षता:</b> ‘वडगाव २४’ हे कोणत्याही एका राजकीय पक्षाचे, गटाचे किंवा व्यक्तीचे मुखपत्र नसेल. बातम्यांमध्ये पूर्णपणे निःपक्षपातीपणा राखला जाईल.</li>
                <li style="margin-bottom: 8px;"><b>लोकसहभाग आणि व्यासपीठ:</b> “वाचकांसाठी माझे मत...” या सदराद्वारे सर्वसामान्य नागरिकांना त्यांच्या भावना, सूचना आणि समस्या मांडण्याची संधी दिली जाईल (मात्र भाषा सभ्य व संविधानिक मर्यादेत असावी लागेल).</li>
                <li style="margin-bottom: 8px;"><b>रचनात्मक टीका:</b> “थेट छ. शिवाजी महाराज चौकातून...” या विशेष सदरातून जनहिताच्या मुद्द्यांवर मार्मिक भाष्य आणि चिमटा घेतला जाईल, ज्याचा उद्देश केवळ सुधारणा हाच असेल.</li>
                <li style="margin-bottom: 8px;"><b>चुकीची दुरुस्ती:</b> मानवी चुकीमुळे जर एखादी चुकीची माहिती प्रसिद्ध झाली, तर ती लपवून न ठेवता तातडीने दिलगिरी व्यक्त करून अचूक माहिती अद्ययावत (Update) केली जाईल.</li>
              </ul>
            </div>

          </div>

        </div>

        <!-- Modal Footer with Continue Button -->
        <div style="background: var(--surface-alt); padding: 20px 36px; border-top: 1px solid var(--border); text-align: center; box-shadow: 0 -4px 12px rgba(0,0,0,0.03);">
          <button id="welcomeContinueBtn" class="btn-primary" onclick="window.closeWelcomePopup()" style="background: var(--orange); color: #fff; padding: 14px 48px; font-size: 18px; font-weight: 700; border-radius: 6px; cursor: pointer; border: none; font-family: var(--font-meta); box-shadow: var(--shadow-md); transition: var(--transition-smooth); width: 100%; max-width: 400px; display: inline-flex; justify-content: center; align-items: center; gap: 8px;">
            पुढे जा आणि प्रवेश करा (CONTINUE) ➔
          </button>
          <div style="font-size: 12px; color: var(--text-light); margin-top: 8px; font-family: var(--font-meta);">
            बटण दाबून 'वडगाव २४' मुख्य पोर्टलवर प्रवेश करा. (आमच्याविषयी माहिती कधीही फुटरमधून पुन्हा वाचू शकता.)
          </div>
        </div>

      </div>
    </div>
  `;
}

function renderModalContent() {
  if (!state.currentModal) return '';

  let bodyHtml = '';
  let title = '';
  let isArticle = false;

  if (state.currentModal === 'auth') {
    title = 'अधिकृत पत्रकार पडताळणी (Authorized Reporter Login)';
    bodyHtml = `
      <div class="form-group">
        <label>युजरनेम (Username):</label>
        <input type="text" id="authInput" value="${state.authUsernameInput}" placeholder="युजरनेम..." oninput="state.authUsernameInput = this.value" />
      </div>
      <div class="form-group">
        <label>पासवर्ड (Password):</label>
        <input type="password" id="authPasswordInput" value="${state.authPasswordInput}" placeholder="पासवर्ड..." oninput="state.authPasswordInput = this.value" />
        ${state.authError ? `<div class="error-msg">${state.authError}</div>` : ''}
      </div>
      <button class="btn-primary" onclick="window.submitAuth()">प्रवेश करा (Login)</button>
    `;
  } else if (state.currentModal === 'share-panel') {
    title = 'शेअर करा (Unified Social Sharing)';
    const s = state.shareData || {};
    const shareUrl = s.url || window.location.href;
    const shareTitle = s.title || 'वडगाव २४ डिजिटल वृत्तपत्र';
    const shareText = s.text || shareTitle;
    const shareImg = s.imageUrl || '';

    bodyHtml = `
      <div style="padding: 8px;">
        ${shareImg ? `<img src="${shareImg}" alt="" style="width: 100%; height: 180px; object-fit: cover; border-radius: 6px; margin-bottom: 16px;" loading="lazy" />` : ''}
        <h3 style="font-family: var(--font-serif); font-size: 18px; margin-bottom: 8px; color: var(--primary);">${escapeHtml(shareTitle)}</h3>
        <p style="font-size: 14px; color: var(--text-muted); margin-bottom: 16px;">${escapeHtml(shareText.substring(0, 140))}...</p>

        <div class="form-group">
          <label>शेअर करण्यायोग्य स्थिर लिंक (Canonical Shareable URL):</label>
          <div style="display: flex; gap: 8px;">
            <input type="text" id="shareUrlInput" value="${escapeHtml(shareUrl)}" readonly style="background: var(--surface-alt); font-size: 13px;" />
            <button class="btn-primary" style="padding: 8px 16px; font-size: 13px; white-space: nowrap;" onclick="window.copyShareLink()">📋 कॉपी करा</button>
          </div>
        </div>

        <div style="margin-top: 20px;">
          <label style="display: block; font-weight: 700; margin-bottom: 10px; font-size: 14px;">सोशल मीडिया प्लॅटफॉर्म्स (Platforms):</label>
          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px;">
            <a href="https://api.whatsapp.com/send?text=${encodeURIComponent(shareTitle + '\n\n' + shareUrl)}" target="_blank" rel="noopener noreferrer" class="share-platform-btn whatsapp-btn">
              💬 WhatsApp वर पाठवा
            </a>
            <a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="share-platform-btn facebook-btn">
              📘 Facebook वर शेअर करा
            </a>
            <a href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareTitle)}&url=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="share-platform-btn x-btn">
              𝕏 (Twitter) वर पोस्ट करा
            </a>
            <a href="https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}" target="_blank" rel="noopener noreferrer" class="share-platform-btn telegram-btn">
              ✈️ Telegram वर पाठवा
            </a>
          </div>
        </div>

        <div style="margin-top: 20px; background: var(--surface-alt); border: 1px solid var(--border); border-radius: 6px; padding: 12px;">
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px; color: var(--primary);">📸 Instagram / इतर ॲप्ससाठी:</div>
          <p style="font-size: 12px; color: var(--text-muted); margin-bottom: 8px;">Instagram वर थेट स्वयंचलित पोस्टिंग समर्थित नाही. खालील बटण दाबून कॅप्शन व लिंक संपूर्ण कॉपी करा.</p>
          <button class="btn-secondary" style="width: 100%; font-size: 12px; padding: 6px;" onclick="window.copyFullShareMessage('${escapeHtml(shareTitle).replace(/'/g, "\\'")}', '${escapeHtml(shareUrl)}')">📋 कॅप्शन आणि लिंक संपूर्ण कॉपी करा</button>
        </div>

        ${navigator.share ? `
          <div style="margin-top: 20px; text-align: center;">
            <button class="btn-primary" style="width: 100%; background: #0f172a;" onclick="window.triggerNativeShare('${escapeHtml(shareTitle).replace(/'/g, "\\'")}', '${escapeHtml(shareText).replace(/'/g, "\\'")}', '${escapeHtml(shareUrl)}')">📱 मोबाईल नेटिव्ह शेअर (Native Share)</button>
          </div>
        ` : ''}
      </div>
    `;
  } else if (state.currentModal === 'password-reset') {
    title = 'पासवर्ड बदलणे बंधनकारक आहे (Mandatory Password Reset)';
    const pForm = state.passwordResetForm;
    bodyHtml = `
      <p style="margin-bottom: 15px; color: #ea580c; font-weight: 600;">सुरक्षिततेच्या कारणास्तव, प्रथम लॉगिनवर नवीन पासवर्ड सेट करणे आवश्यक आहे (किमान १२ अक्षरे).</p>
      <div class="form-group">
        <label>सध्याचा तात्पुरता पासवर्ड (Current Password):</label>
        <input type="password" value="${pForm.currentPassword}" oninput="state.passwordResetForm.currentPassword = this.value" placeholder="सध्याचा पासवर्ड..." />
      </div>
      <div class="form-group">
        <label>नवीन पासवर्ड (New Password - Min 12 chars):</label>
        <input type="password" value="${pForm.newPassword}" oninput="state.passwordResetForm.newPassword = this.value" placeholder="नवीन पासवर्ड (किमान १२ अक्षरे)..." />
      </div>
      <div class="form-group">
        <label>नवीन पासवर्ड पुन्हा प्रविष्ट करा (Confirm New Password):</label>
        <input type="password" value="${pForm.confirmPassword}" oninput="state.passwordResetForm.confirmPassword = this.value" placeholder="नवीन पासवर्ड पुष्टी करा..." />
        ${state.passwordResetError ? `<div class="error-msg">${state.passwordResetError}</div>` : ''}
      </div>
      <button class="btn-primary" onclick="window.submitPasswordReset()">🔒 पासवर्ड बदला (Change Password)</button>
    `;
  } else if (state.currentModal === 'homepage-curation') {
    title = 'मुख्यपृष्ठ व्यवस्थापन व क्युरेशन (Homepage Curation & Placement)';
    const publishedList = state.newsList.filter(n => n.status === 'published');
    const cfg = state.homepageConfig || {};
    const hiddenSet = new Set(cfg.hiddenArticleIds || []);
    const featuredSet = new Set(cfg.featuredArticleIds || []);

    bodyHtml = `
      <div style="padding: 16px;">
        <p style="font-size: 14px; color: var(--text-muted); margin-bottom: 20px;">
          येथून तुम्ही मुख्य बातमी (Lead Story), वैशिष्ट्यपूर्ण बातम्या (Featured Stories), श्रेणी विभाग रचना (Category Sections) आणि दृश्यमानता व्यवस्थापित करू शकता.
        </p>

        <!-- 1. Lead Story Selection -->
        <div class="form-group">
          <label><b>⭐ मुख्य बातमी (Lead Story):</b></label>
          <select id="curation-lead-select" class="dashboard-select" style="width: 100%; padding: 10px;">
            <option value="">-- स्वयंचलित (Auto: Latest Published) --</option>
            ${publishedList.map(n => `<option value="${n._id || n.id}" ${String(cfg.leadArticleId) === String(n._id || n.id) ? 'selected' : ''}>${escapeHtml(n.title)} (${n.location || 'स्थानिक'})</option>`).join('')}
          </select>
          <small style="color: var(--text-light); display: block; margin-top: 4px;">टीप: मुख्य बातमीसाठी कव्हर फोटो आणि किमान २० अक्षरांचा मजकूर असणे बंधनकारक आहे.</small>
        </div>

        <!-- 2. Featured Stories Selection -->
        <div class="form-group" style="margin-top: 20px;">
          <label><b>📌 वैशिष्ट्यपूर्ण बातम्या (Featured Stories):</b></label>
          <div style="max-height: 180px; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px; padding: 10px; background: var(--surface-alt);">
            ${publishedList.map(n => {
              const isFeat = featuredSet.has(n._id) || featuredSet.has(n.id) || featuredSet.has(String(n._id)) || featuredSet.has(String(n.id));
              return `
                <label style="display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 13px; cursor: pointer;">
                  <input type="checkbox" class="curation-featured-checkbox" value="${n._id || n.id}" ${isFeat ? 'checked' : ''} />
                  <span><b>${escapeHtml(n.title)}</b> (${escapeHtml(n.category)})</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>

        <!-- 3. Homepage Visibility & Hiding -->
        <h4 style="margin-top: 24px; border-bottom: 1px solid var(--border); padding-bottom: 8px;">📰 मुख्यपृष्ठ दृश्यमानता (Visibility / Hiding)</h4>
        <div style="max-height: 220px; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px; padding: 12px; background: var(--surface-alt);">
          ${publishedList.length === 0 ? '<p>कोणत्याही प्रकाशित बातम्या उपलब्ध नाहीत.</p>' : publishedList.map(n => {
            const isHidden = hiddenSet.has(n._id) || hiddenSet.has(n.id) || hiddenSet.has(String(n._id)) || hiddenSet.has(String(n.id));
            return `
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--border); background: #fff; margin-bottom: 4px; border-radius: 3px;">
                <div>
                  <b style="font-size: 13px;">${escapeHtml(n.title)}</b>
                  <div style="font-size: 11px; color: var(--text-light);">${escapeHtml(n.category)} | ${escapeHtml(n.date)}</div>
                </div>
                <div>
                  <label style="font-size: 12px; cursor: pointer; display: flex; align-items: center; gap: 4px; color: var(--orange);">
                    <input type="checkbox" class="curation-hide-checkbox" value="${n._id || n.id}" ${isHidden ? 'checked' : ''} /> मुख्यपृष्ठावरून लपवा
                  </label>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div style="margin-top: 24px; display: flex; gap: 12px; justify-content: flex-end;">
          <button class="btn-secondary" onclick="window.closeModal()">रद्द करा</button>
          <button class="btn-primary" onclick="window.saveHomepageConfig()">💾 बदल जतन करा (Save Configuration)</button>
        </div>
      </div>
    `;
    title = `संपादकीय डॅशबोर्ड - ${escapeHtml(state.currentUser.name)} (${escapeHtml(state.currentUser.role)})`;
    const stats = state.dashboardStats;
    const catList = ['सर्व', 'स्थानिक', 'कोल्हापूर', 'हवामान', 'शेतकरी/कृषी', 'राजकारण', 'विशेष बातमी', 'इतर'];

    let items = state.dashboardNewsList;
    if (state.dashboardFilterStatus !== 'all') {
      items = items.filter(n => n.status === state.dashboardFilterStatus);
    }
    if (state.dashboardCategoryFilter !== 'सर्व') {
      items = items.filter(n => n.category === state.dashboardCategoryFilter || n.location === state.dashboardCategoryFilter);
    }
    if (state.dashboardSearchQuery.trim()) {
      const q = state.dashboardSearchQuery.trim().toLowerCase();
      items = items.filter(n => (n.title + ' ' + n.content + ' ' + (n.summary || '')).toLowerCase().includes(q));
    }

    const displayed = items.slice(0, state.dashboardLimit);
    const hasMore = items.length > state.dashboardLimit;

    bodyHtml = `
      <!-- Stat Overview Cards -->
      <div class="dashboard-stats-grid">
        <div class="stat-card">
          <div class="stat-value">${stats.totalPublished}</div>
          <div class="stat-label">प्रकाशित (Published)</div>
        </div>
        <div class="stat-card" style="border-left: 4px solid #f59e0b;">
          <div class="stat-value">${stats.pending || 0}</div>
          <div class="stat-label">प्रलंबित / प्राप्त (Pending Inbox)</div>
        </div>
        <div class="stat-card" style="border-left: 4px solid #3b82f6;">
          <div class="stat-value">${stats.approved || 0}</div>
          <div class="stat-label">मंजूर (Approved)</div>
        </div>
        <div class="stat-card" style="border-left: 4px solid #ef4444;">
          <div class="stat-value">${stats.rejected || 0}</div>
          <div class="stat-label">नाकारले (Rejected)</div>
        </div>
        <div class="stat-card draft-stat">
          <div class="stat-value">${stats.drafts}</div>
          <div class="stat-label">ड्राफ्ट्स (Drafts)</div>
        </div>
        <div class="stat-card archive-stat">
          <div class="stat-value">${stats.archived}</div>
          <div class="stat-label">संग्रहित (Archived)</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${stats.total}</div>
          <div class="stat-label">एकूण (Total)</div>
        </div>
      </div>

      <!-- Quick Action Toolbar -->
      <div class="dashboard-toolbar">
        <button class="btn-primary" onclick="window.openCreateNewsForm()">📝 नवीन बातमी तयार करा</button>
        <button class="btn-secondary" style="background: #0f172a; color: #fff;" onclick="window.openHomepageCuration()">📰 मुख्यपृष्ठ व्यवस्थापन</button>
        <button class="btn-secondary" style="background: #0284c7; color: #fff;" onclick="window.triggerManualScrape()">🔄 नवीन बातम्या आणा (Fetch Scraper)</button>
        ${state.currentUser.role === 'admin' ? `<button class="btn-secondary" style="background: #1e293b; color: #fff;" onclick="window.openManageUsers()">👥 युजर व्यवस्थापन (Manage Users)</button>` : ''}
        <button class="btn-secondary" onclick="window.closeModal()">📁 पोर्टल पहा</button>
        <button class="btn-secondary" style="background: #ea580c; color: #fff; margin-left: auto;" onclick="window.submitLogout()">🚪 लॉगआउट</button>
      </div>

      <!-- Filters & Search Bar -->
      <div class="dashboard-filter-bar">
        <div class="status-tabs">
          <button class="status-tab ${state.dashboardFilterStatus === 'all' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('all')">सर्व (${state.dashboardNewsList.length})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'published' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('published')">प्रकाशित</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'pending' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('pending')">प्रलंबित/प्राप्त (${stats.pending || 0})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'approved' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('approved')">मंजूर (${stats.approved || 0})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'rejected' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('rejected')">नाकारले (${stats.rejected || 0})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'draft' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('draft')">ड्राफ्ट (${stats.drafts})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'archived' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('archived')">संग्रहित</button>
        </div>

        <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
          <select class="dashboard-select" onchange="window.setDashboardCategory(this.value)">
            ${catList.map(c => `<option value="${c}" ${state.dashboardCategoryFilter === c ? 'selected' : ''}>श्रेणी: ${c}</option>`).join('')}
          </select>
          <input type="text" class="dashboard-search-input" value="${escapeHtml(state.dashboardSearchQuery)}" placeholder="शीर्षकाने शोधा..." oninput="window.setDashboardSearch(this.value)" />
        </div>
      </div>

      <!-- News Management Table -->
      <div class="dashboard-table-container">
        ${displayed.length === 0 ? '<p style="padding: 24px; text-align: center; color: var(--text-light);">कोणत्याही बातम्या आढळल्या नाहीत.</p>' : `
          <table class="dashboard-table">
            <thead>
              <tr>
                <th>शीर्षक (Headline)</th>
                <th>श्रेणी / स्थान</th>
                <th>लेखक / स्त्रोत</th>
                <th>दिनांक</th>
                <th>स्थिती (Status)</th>
                <th>कृती (Actions)</th>
              </tr>
            </thead>
            <tbody>
              ${displayed.map(n => {
                let statusBadge = '<span class="badge badge-published">प्रकाशित</span>';
                if (n.status === 'draft') statusBadge = '<span class="badge badge-draft">ड्राफ्ट (Draft)</span>';
                else if (n.status === 'archived') statusBadge = '<span class="badge badge-archive">संग्रहित</span>';
                else if (n.status === 'pending') statusBadge = '<span class="badge" style="background: #f59e0b; color: #fff;">प्रलंबित (Pending)</span>';
                else if (n.status === 'approved') statusBadge = '<span class="badge" style="background: #3b82f6; color: #fff;">मंजूर (Approved)</span>';
                else if (n.status === 'rejected') statusBadge = `<span class="badge" style="background: #ef4444; color: #fff;" title="${escapeHtml(n.rejectionReason || '')}">नाकारले (Rejected)</span>`;

                const docId = n._id || n.id;
                return `
                  <tr>
                    <td>
                      <b>${escapeHtml(n.title)}</b>
                      ${n.sourceLink ? `<br><a href="${escapeHtml(n.sourceLink)}" target="_blank" style="font-size: 11px; color: #2563eb; text-decoration: underline;">🔗 मूळ स्त्रोत (Source)</a>` : ''}
                      ${n.rejectionReason ? `<br><span style="font-size: 11px; color: #ea580c;">कारण: ${escapeHtml(n.rejectionReason)}</span>` : ''}
                    </td>
                    <td>${escapeHtml(n.category || 'स्थानिक')} | ${escapeHtml(n.location)}</td>
                    <td>${escapeHtml(n.credits || state.currentUser.name)}</td>
                    <td>${escapeHtml(n.date)}</td>
                    <td>${statusBadge}</td>
                    <td>
                      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <button class="btn-action" onclick="window.openEditNewsForm(${n.id})">✏️ एडिट</button>
                        ${n.status === 'pending' ? `
                          <button class="btn-action" style="background: #10b981; color: #fff;" onclick="window.approveNews('${docId}')">✅ मंजूर</button>
                          <button class="btn-action" style="background: #ef4444; color: #fff;" onclick="window.rejectNews('${docId}')">❌ नाकार</button>
                          <button class="btn-action btn-publish-action" onclick="window.publishNewsItem('${docId}')">🚀 पब्लिश</button>
                        ` : ''}
                        ${n.status === 'approved' ? `
                          <button class="btn-action btn-publish-action" onclick="window.publishNewsItem('${docId}')">🚀 पब्लिश</button>
                        ` : ''}
                        ${n.status === 'rejected' ? `
                          <button class="btn-action" style="background: #3b82f6; color: #fff;" onclick="window.approveNews('${docId}')">🔄 पुनर्वलोकन</button>
                        ` : ''}
                        ${n.status === 'draft' ? `
                          <button class="btn-action btn-publish-action" onclick="window.publishDraftNow(${n.id})">🚀 पब्लिश</button>
                        ` : ''}
                        ${n.status === 'published' ? `
                          <button class="btn-action" onclick="window.openArticle(${n.id}); window.closeModal();">👁️ पाहा</button>
                        ` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
          ${hasMore ? `
            <div style="text-align: center; margin-top: 20px;">
              <button class="btn-primary" onclick="window.loadMoreDashboard()">आणखी लोड करा (Load More)</button>
            </div>
          ` : ''}
        `}
      </div>

      <!-- Blog Management Section inside Dashboard -->
      ${renderDashboardBlogsSection()}

      <!-- Gallery Management Section inside Dashboard -->
      ${renderDashboardGallerySection()}
    `;
  } else if (state.currentModal === 'create-gallery') {
    title = state.galleryEditorForm.id ? 'गॅलरी घटक संपादित करा (Edit Gallery Item)' : 'नवीन गॅलरी घटक जोडा (Add Gallery Item)';
    const f = state.galleryEditorForm;
    const publishedNewsList = state.dashboardNewsList || state.newsList || [];

    bodyHtml = `
      <div class="form-group">
        <label>शीर्षक किंवा कॅप्शन (Title / Caption)*:</label>
        <input type="text" value="${escapeHtml(f.title)}" oninput="state.galleryEditorForm.title = this.value" placeholder="उदा. नगरपरिषद भूमिपूजन सोहळा..." />
      </div>
      <div class="form-group">
        <label>सविस्तर वर्णन (Description - Optional):</label>
        <textarea oninput="state.galleryEditorForm.description = this.value" placeholder="फोटो किंवा व्हिडिओ बद्दल माहिती...">${escapeHtml(f.description)}</textarea>
      </div>
      <div class="form-group">
        <label>मीडिया प्रकार (Media Type):</label>
        <select onchange="state.galleryEditorForm.mediaType = this.value">
          <option value="image" ${f.mediaType === 'image' ? 'selected' : ''}>📸 फोटो (Image URL)</option>
          <option value="video" ${f.mediaType === 'video' ? 'selected' : ''}>🎥 व्हिडिओ (YouTube / Vimeo URL)</option>
        </select>
      </div>
      <div class="form-group">
        <label>मीडिया URL (Media URL - HTTPS Image or Video Link)*:</label>
        <input type="text" value="${escapeHtml(f.mediaUrl)}" oninput="state.galleryEditorForm.mediaUrl = this.value" placeholder="https://images.unsplash.com/... किंवा YouTube URL" />
      </div>
      <div class="form-group">
        <label>थंबनेल URL (Thumbnail URL for video - Optional):</label>
        <input type="text" value="${escapeHtml(f.thumbnailUrl)}" oninput="state.galleryEditorForm.thumbnailUrl = this.value" placeholder="https://..." />
      </div>
      <div class="form-group">
        <label>श्रेणी (Category):</label>
        <select onchange="state.galleryEditorForm.category = this.value">
          <option value="स्थानिक कार्यक्रम" ${f.category === 'स्थानिक कार्यक्रम' ? 'selected' : ''}>स्थानिक कार्यक्रम</option>
          <option value="छत्रपती शिवाजी महाराज चौक" ${f.category === 'छत्रपती शिवाजी महाराज चौक' ? 'selected' : ''}>छत्रपती शिवाजी महाराज चौक</option>
          <option value="कोल्हापूर" ${f.category === 'कोल्हापूर' ? 'selected' : ''}>कोल्हापूर</option>
          <option value="हवामान" ${f.category === 'हवामान' ? 'selected' : ''}>हवामान</option>
          <option value="सांस्कृतिक" ${f.category === 'सांस्कृतिक' ? 'selected' : ''}>सांस्कृतिक</option>
          <option value="इतर" ${f.category === 'इतर' ? 'selected' : ''}>इतर</option>
        </select>
      </div>
      <div class="form-group">
        <label>संबंधित बातमी निवडा (Associated News - Optional):</label>
        <select onchange="state.galleryEditorForm.associatedNewsId = this.value">
          <option value="">-- कोणतीही बातमी जोडलेली नाही (Standalone) --</option>
          ${publishedNewsList.map(n => `<option value="${n._id || n.id}" ${String(f.associatedNewsId) === String(n._id || n.id) ? 'selected' : ''}>${escapeHtml(n.title)} (${n.location || 'स्थानिक'})</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label>टॅग्ज (Tags - comma separated):</label>
        <input type="text" value="${escapeHtml(f.tags)}" oninput="state.galleryEditorForm.tags = this.value" placeholder="उदा. वडगाव, कार्यक्रम, उत्सव" />
      </div>
      ${state.galleryMsg ? `<div class="success-msg">${state.galleryMsg}</div>` : ''}
      <div style="display: flex; gap: 12px; margin-top: 20px;">
        <button class="btn-secondary" style="flex: 1; background: #e2e8f0; color: #1e293b;" onclick="window.submitGalleryForm('draft')">💾 ड्राफ्ट सेव्ह करा</button>
        <button class="btn-primary" style="flex: 1;" onclick="window.submitGalleryForm('published')">🚀 पब्लिश करा</button>
      </div>
      <div style="margin-top: 15px; border-top: 1px solid var(--border); padding-top: 10px; display: flex; justify-content: flex-end;">
        <button class="btn-secondary" style="background: #475569; color: #fff; padding: 6px 12px; font-size: 12px;" onclick="window.openEditorialDashboard()">⬅️ डॅशबोर्डवर परत जा</button>
      </div>
    `;
  } else if (state.currentModal === 'create-blog') {
    title = state.blogEditorForm.id ? 'ब्लॉग लेख संपादित करा (Edit Blog)' : 'नवीन ब्लॉग लेख लिहा (Write New Blog)';
    const f = state.blogEditorForm;
    bodyHtml = `
      <div class="form-group">
        <label>ब्लॉग शीर्षक (Title)*:</label>
        <input type="text" value="${escapeHtml(f.title)}" oninput="state.blogEditorForm.title = this.value" placeholder="ब्लॉगचे आकर्षक शीर्षक..." />
      </div>
      <div class="form-group">
        <label>थोडक्यात सारांश / Excerpt:</label>
        <textarea oninput="state.blogEditorForm.excerpt = this.value" placeholder="ब्लॉगची छोटी प्रस्तावना वा सारांश...">${escapeHtml(f.excerpt)}</textarea>
      </div>
      <div class="form-group">
        <label>मुख्य मजकूर (Main Content - Paragraphs, Headings)*:</label>
        <textarea style="min-height: 200px;" oninput="state.blogEditorForm.content = this.value" placeholder="ब्लॉगचा सविस्तर मजकूर लिहा...">${escapeHtml(f.content)}</textarea>
      </div>
      <div class="form-group">
        <label>कव्हर फोटो URL (Cover Image URL):</label>
        <input type="text" value="${escapeHtml(f.coverImage)}" oninput="state.blogEditorForm.coverImage = this.value" placeholder="https://images.unsplash.com/..." />
      </div>
      <div class="form-group">
        <label>श्रेणी (Category):</label>
        <select onchange="state.blogEditorForm.category = this.value">
          <option value="संपादकीय" ${f.category === 'संपादकीय' ? 'selected' : ''}>संपादकीय</option>
          <option value="तंत्रज्ञान व मीडिया" ${f.category === 'तंत्रज्ञान व मीडिया' ? 'selected' : ''}>तंत्रज्ञान व मीडिया</option>
          <option value="साहित्य" ${f.category === 'साहित्य' ? 'selected' : ''}>साहित्य</option>
          <option value="संस्कृती" ${f.category === 'संस्कृती' ? 'selected' : ''}>संस्कृती</option>
          <option value="इतर" ${f.category === 'इतर' ? 'selected' : ''}>इतर</option>
        </select>
      </div>
      <div class="form-group">
        <label>टॅग्ज (Tags - comma separated):</label>
        <input type="text" value="${escapeHtml(f.tags)}" oninput="state.blogEditorForm.tags = this.value" placeholder="उदा. पेठ वडगाव, इतिहास, विकास" />
      </div>
      ${state.blogMsg ? `<div class="success-msg">${state.blogMsg}</div>` : ''}
      <div style="display: flex; gap: 12px; margin-top: 20px;">
        <button class="btn-secondary" style="flex: 1; background: #e2e8f0; color: #1e293b;" onclick="window.submitBlogForm('draft')">💾 ड्राफ्ट सेव्ह करा (Save as Draft)</button>
        <button class="btn-primary" style="flex: 1;" onclick="window.submitBlogForm('published')">🚀 पब्लिश करा (Publish Blog)</button>
      </div>
      <div style="margin-top: 15px; border-top: 1px solid var(--border); padding-top: 10px; display: flex; justify-content: flex-end;">
        <button class="btn-secondary" style="background: #475569; color: #fff; padding: 6px 12px; font-size: 12px;" onclick="window.openEditorialDashboard()">⬅️ डॅशबोर्डवर परत जा</button>
      </div>
    `;
  } else if (state.currentModal === 'create-news') {
    title = 'नवीन बातमी नोंदवा (Post New News - Marathi / Mixed)';
    const f = state.newNewsForm;
    bodyHtml = `
      <div class="form-group">
        <label>बातमीचे शीर्षक (Title)*:</label>
        <input type="text" value="${f.title}" oninput="state.newNewsForm.title = this.value" placeholder="उदा. पेठ वडगाव येथे भव्य रक्तदान शिबिर संपन्न..." />
      </div>
      <div class="form-group">
        <label>मुख्य बातमी मजकूर (Main Content)*:</label>
        <textarea oninput="state.newNewsForm.content = this.value" placeholder="बातमीचा सविस्तर मजकूर मराठी किंवा इंग्रजी/मिक्स भाषेत लिहा...">${f.content}</textarea>
      </div>
      <div class="form-group">
        <label>थोडक्यात सारांश / Abstract (Optional):</label>
        <input type="text" value="${f.summary}" oninput="state.newNewsForm.summary = this.value" placeholder="थोडक्यात सारांश..." />
      </div>
      <div class="form-group">
        <label>कव्हर फोटो URL (Cover Image URL):</label>
        <input type="text" value="${f.image}" oninput="state.newNewsForm.image = this.value" placeholder="https://images.unsplash.com/..." />
      </div>
      <div class="form-group">
        <label>फोटो गॅलरी URLs (Gallery Images - comma or newline separated):</label>
        <textarea oninput="state.newNewsForm.galleryInput = this.value" placeholder="https://img1.jpg, https://img2.jpg...">${f.galleryInput}</textarea>
      </div>
      <div class="form-group">
        <label>व्हिडिओ URL (YouTube / Vimeo Video URL):</label>
        <input type="text" value="${f.videoUrl}" oninput="state.newNewsForm.videoUrl = this.value" placeholder="https://www.youtube.com/watch?v=..." />
      </div>
      <div class="form-group">
        <label>ऑडिओ / पॉडकास्ट URL (Audio File URL):</label>
        <input type="text" value="${f.audioUrl}" oninput="state.newNewsForm.audioUrl = this.value" placeholder="https://.../audio.mp3" />
      </div>
      <div class="form-group">
        <label>ऑडिओ शीर्षक (Audio Title - Optional):</label>
        <input type="text" value="${f.audioTitle}" oninput="state.newNewsForm.audioTitle = this.value" placeholder="उदा. बातमीचा पॉडकास्ट भाग १" />
      </div>
      <div class="form-group">
        <label>स्थान (Location):</label>
        <select onchange="state.newNewsForm.location = this.value">
          <option value="पेठ वडगाव" ${f.location === 'पेठ वडगाव' ? 'selected' : ''}>पेठ वडगाव</option>
          <option value="छत्रपती शिवाजी महाराज चौक" ${f.location === 'छत्रपती शिवाजी महाराज चौक' ? 'selected' : ''}>छत्रपती शिवाजी महाराज चौक</option>
          <option value="कोल्हापूर" ${f.location === 'कोल्हापूर' ? 'selected' : ''}>कोल्हापूर</option>
          <option value="राज्य आणि देश" ${f.location === 'राज्य आणि देश' ? 'selected' : ''}>राज्य आणि देश</option>
        </select>
      </div>
      <div class="form-group">
        <label>दिनांक व दिवस (Date):</label>
        <input type="text" value="${f.date}" oninput="state.newNewsForm.date = this.value" />
      </div>
      <div class="form-group">
        <label>रिपोर्टरचे नाव (Reporter Name):</label>
        <input type="text" value="${f.reporter}" oninput="state.newNewsForm.reporter = this.value" placeholder="${state.currentUser ? escapeHtml(state.currentUser.name) : ''}" />
      </div>
      <div class="form-group">
        <label>सौजन्य / क्रेडिट्स (Credits):</label>
        <input type="text" value="${f.credits}" oninput="state.newNewsForm.credits = this.value" placeholder="उदा. विशेष प्रतिनिधी, वडगाव २४" />
      </div>
      ${state.newsMsg ? `<div class="success-msg">${state.newsMsg}</div>` : ''}
      <div style="display: flex; gap: 12px; margin-top: 20px;">
        <button class="btn-secondary" style="flex: 1; background: #e2e8f0; color: #1e293b;" onclick="window.submitNewsWithStatus('draft')">💾 ड्राफ्ट म्हणून सेव्ह करा (Save as Draft)</button>
        <button class="btn-primary" style="flex: 1;" onclick="window.submitNewsWithStatus('published')">🚀 थेट पब्लिश करा (Publish Now)</button>
      </div>
      <div style="margin-top: 15px; border-top: 1px solid var(--border); padding-top: 10px; display: flex; justify-content: space-between; align-items: center;">
        <button class="btn-secondary" style="background: #475569; color: #fff; padding: 6px 12px; font-size: 12px;" onclick="window.openEditorialDashboard()">⬅️ डॅशबोर्डवर परत जा</button>
        <button class="btn-secondary" style="background: #ea580c; color: #fff; padding: 6px 12px; font-size: 12px;" onclick="window.submitLogout()">लॉगआउट</button>
      </div>
    `;
  } else if (state.currentModal === 'manage-users') {
    title = 'अधिकृत युजर आणि रिपोर्टर व्यवस्थापन (Admin User Management)';
    const uForm = state.newUserForm;
    bodyHtml = `
      <h3 style="font-size: 16px; margin-bottom: 10px;">सध्याचे अधिकृत युजर्स:</h3>
      <ul style="margin-bottom: 20px; padding-left: 20px;">
        ${state.usersList.map(u => `<li><b>${escapeHtml(u.name)}</b> (${escapeHtml(u.role)}) - @${escapeHtml(u.username)}</li>`).join('')}
      </ul>

      <h3 style="font-size: 16px; margin-bottom: 10px; border-top: 1px solid var(--border); padding-top: 15px;">नवीन युजर जोडा:</h3>
      <div class="form-group">
        <label>पूर्ण नाव (Full Name):</label>
        <input type="text" value="${uForm.name}" oninput="state.newUserForm.name = this.value" placeholder="उदा. राहुल पाटील" />
      </div>
      <div class="form-group">
        <label>युनिक युजरनेम (Unique Username):</label>
        <input type="text" value="${uForm.username}" oninput="state.newUserForm.username = this.value" placeholder="उदा. rahul24" />
      </div>
      <div class="form-group">
        <label>पासवर्ड (Password):</label>
        <input type="password" value="${uForm.password}" oninput="state.newUserForm.password = this.value" placeholder="सुरक्षित पासवर्ड..." />
      </div>
      <div class="form-group">
        <label>भूमिका (Role):</label>
        <select onchange="state.newUserForm.role = this.value">
          <option value="reporter" ${uForm.role === 'reporter' ? 'selected' : ''}>Reporter (रिपोर्टर)</option>
          <option value="admin" ${uForm.role === 'admin' ? 'selected' : ''}>Admin (ॲडमिन)</option>
        </select>
      </div>
      ${state.newUserMsg ? `<div class="success-msg">${state.newUserMsg}</div>` : ''}
      <button class="btn-primary" onclick="window.addNewUser()">➕ नवीन युजर सेव्ह करा</button>
    `;
  } else if (state.currentModal === 'article-detail' && state.selectedArticle) {
    isArticle = true;
    const art = state.selectedArticle;
    title = escapeHtml(art.title);

    // Gallery rendering
    const gallery = Array.isArray(art.gallery) ? art.gallery : [];
    const hasGallery = gallery.length > 0;
    const activeIdx = state.activeGalleryIndex || 0;

    let galleryHtml = '';
    if (hasGallery) {
      const currentImg = gallery[activeIdx] || art.image;
      galleryHtml = `
        <div class="article-gallery-wrapper">
          <div class="article-gallery-main">
            <img src="${currentImg}" alt="Gallery photo ${activeIdx + 1}" loading="lazy" onclick="window.openLightbox('${currentImg}')" />
            ${gallery.length > 1 ? `
              <button class="gallery-nav-btn gallery-prev" onclick="window.prevGallery(${gallery.length})" aria-label="Previous image">❮</button>
              <button class="gallery-nav-btn gallery-next" onclick="window.nextGallery(${gallery.length})" aria-label="Next image">❯</button>
            ` : ''}
            <div class="gallery-counter">${activeIdx + 1} / ${gallery.length}</div>
          </div>
        </div>
      `;
    } else if (art.image) {
      galleryHtml = `<img src="${art.image}" class="article-cover-img" alt="${escapeHtml(art.title)}" onclick="window.openLightbox('${art.image}')" />`;
    }

    // Video embedding
    let videoHtml = '';
    const embedUrl = getValidEmbedUrl(art.videoUrl);
    if (embedUrl) {
      videoHtml = `
        <div class="video-embed-container">
          <iframe src="${embedUrl}" title="Embedded video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>
        </div>
      `;
    }

    // Audio embedding
    let audioHtml = '';
    if (art.audioUrl) {
      audioHtml = `
        <div class="audio-player-box">
          <div class="audio-player-title">🎧 ${escapeHtml(art.audioTitle || 'पॉडकास्ट / ऑडिओ बातमी')}</div>
          <audio controls preload="none">
            <source src="${escapeHtml(art.audioUrl)}" type="audio/mpeg">
            Your browser does not support the audio element.
          </audio>
        </div>
      `;
    }

    // Related news suggestions (using intelligent relevance algorithm)
    const relatedNews = getRelatedNews(art, state.newsList);

    bodyHtml = `
      <div class="reading-progress-bar">
        <div class="reading-progress-fill" id="readingProgressFill"></div>
      </div>

      <div class="article-meta-badge">${escapeHtml(art.category)}</div>
      <h1 class="article-headline">${escapeHtml(art.title)}</h1>

      <div class="article-submeta">
        <span>📍 स्थान: <b>${escapeHtml(art.location)}</b></span>
        <span>📅 दिनांक: ${escapeHtml(art.date)}</span>
        <span>✍️ क्रेडिट्स: ${escapeHtml(art.credits || 'वडगाव २४')}</span>
      </div>

      ${galleryHtml}
      ${videoHtml}
      ${audioHtml}

      <div class="article-body-text">${escapeHtml(art.content)}</div>

      <div class="article-share-bar">
        <button class="share-btn" onclick="window.shareArticle('${escapeHtml(art.title).replace(/'/g, "\\'")}', ${art.id})">
          🔗 बातमी शेअर करा (Share)
        </button>
        <span style="font-size: 13px; color: var(--text-light);">वडगाव २४ डिजिटल वृत्तपत्र नेटवर्क</span>
      </div>

      <div style="margin-top: 30px;">
        <div class="column-header">संबंधित किंवा इतर ताज्या बातम्या (Related Stories)</div>
        <div class="related-news-grid">
          ${relatedNews.map(n => `
            <div class="news-card" onclick="window.openArticle(${n.id})" style="margin-bottom:0;">
              ${n.image ? `<img src="${n.image}" alt="" style="height: 100px;" loading="lazy" />` : ''}
              <h3 style="font-size: 14px;">${escapeHtml(n.title)}</h3>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  if (isArticle) {
    return `
      <div class="modal-overlay" onclick="window.closeModalOnOutside(event)">
        <div class="article-modal-card" role="dialog" aria-modal="true" onscroll="window.handleArticleScroll(this)">
          <div style="display: flex; justify-content: flex-end; margin-bottom: 8px;">
            <button class="close-btn" onclick="window.closeModal()" aria-label="Close article reader">&times;</button>
          </div>
          ${bodyHtml}
        </div>
      </div>
    `;
  }

  return `
    <div class="modal-overlay" onclick="window.closeModalOnOutside(event)">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>${title}</h2>
          <button class="close-btn" onclick="window.closeModal()" aria-label="Close modal">&times;</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;
}

function render() {
  const app = document.getElementById('app');
  const isArchive = state.activeTab === 'संग्रह';
  const query = state.searchQuery ? state.searchQuery.trim().toLowerCase() : '';

  const filtered = state.newsList.filter(item => {
    if (query) {
      const matchText = `${item.title} ${item.content} ${item.summary || ''} ${item.location} ${item.category}`.toLowerCase();
      return matchText.includes(query);
    }
    if (isArchive) {
      return !isFresh(item);
    }
    if (state.activeTab === 'मुख्य पृष्ठ' || state.activeTab === 'मुख्यपान' || state.activeTab === 'ताज्या बातम्या') {
      return isFresh(item);
    }
    return (item.location === state.activeTab || item.category === state.activeTab) && isFresh(item);
  });

  const breakingNewsItem = state.newsList.length > 0 ? state.newsList[0] : null;

  app.innerHTML = `
    ${state.connectionError ? `
      <div style="background: #ffedd5; color: #9a3412; padding: 12px 24px; text-align: center; font-weight: 600; border-bottom: 1px solid #fed7aa; font-size: 14px; font-family: sans-serif;">
        ⚠️ डेटाबेस / सर्व्हर कनेक्ट नाही (Database / Server Disconnected). कृपया <code style="background: #ffedd5; padding: 2px 6px; border-radius: 4px;">node server.js</code> सुरू असल्याची खात्री करा किंवा <a href="http://localhost:5000" target="_blank" style="color: #2563eb; text-decoration: underline;">http://localhost:5000</a> वर भेट द्या.
      </div>
    ` : ''}

    ${renderHeader(breakingNewsItem)}
    ${renderNavigation()}
    ${state.searchQuery ? `
      <div style="padding: 16px 24px 0 24px;">
        <div style="background: #f1f5f9; padding: 12px 16px; border-radius: 6px; font-size: 15px; font-weight: 600; border-left: 4px solid var(--accent); display: flex; justify-content: space-between; align-items: center;">
          <span>🔍 शोध निकाल (${filtered.length} परिणाम सापडले): "${escapeHtml(state.searchQuery)}" (ताज्या आणि संग्रहित बातम्या समाविष्ट)</span>
          <button class="btn-secondary" style="padding: 4px 10px; font-size: 12px;" onclick="window.clearSearch()">शोध रद्द करा</button>
        </div>
      </div>
    ` : ''}
    ${renderMainContent(filtered)}
    ${renderFooter()}
    ${renderModalContent()}
    ${renderWelcomeModal()}

    <!-- Floating Add News Button -->
    <button class="floating-add-btn" onclick="window.clickAddNewsBtn()">
      ➕ नवीन बातमी जोडा
    </button>
  `;

  setTimeout(() => {
    const continueBtn = document.getElementById('welcomeContinueBtn');
    if (continueBtn && !continueBtn._bound) {
      continueBtn._bound = true;
      continueBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.closeWelcomePopup();
      });
      continueBtn.addEventListener('touchend', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.closeWelcomePopup();
      });
    }
  }, 0);
}

// Global Actions & Handlers
window.handleArticleScroll = (el) => {
  const progressFill = document.getElementById('readingProgressFill');
  if (progressFill) {
    const scrollTop = el.scrollTop;
    const scrollHeight = el.scrollHeight - el.clientHeight;
    const progress = scrollHeight > 0 ? (scrollTop / scrollHeight) * 100 : 0;
    progressFill.style.width = `${progress}%`;
  }
};

window.nextGallery = (max) => {
  state.activeGalleryIndex = ((state.activeGalleryIndex || 0) + 1) % max;
  render();
};

window.prevGallery = (max) => {
  state.activeGalleryIndex = ((state.activeGalleryIndex || 0) - 1 + max) % max;
  render();
};

window.handleSearchInput = (val) => {
  setState({ searchQuery: val });
  setTimeout(() => {
    const input = document.getElementById('searchInput');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, 0);
};

window.clearSearch = () => {
  state.searchQuery = '';
  const inputEl = document.getElementById('searchInput');
  if (inputEl) inputEl.value = '';
  setState({ searchQuery: '' });
};

window.setArchiveCategory = (cat) => {
  setState({ archiveCategoryFilter: cat, archiveLimit: 10 });
};

window.loadMoreArchive = () => {
  setState({ archiveLimit: state.archiveLimit + 10 });
};

window.shareArticle = (title, id) => {
  const shareUrl = `${window.location.origin}/news/${id}`;
  const article = state.newsList.find(n => n.id === id);
  const img = article ? article.image : '';
  window.openShareModal(title, `${title} - पेठ वडगाव आणि कोल्हापूर ताज्या घडामोडी | वडगाव २४`, shareUrl, img);
};

window.shareBlog = (title, slug) => {
  const shareUrl = `${window.location.origin}/blog/${slug}`;
  const blog = (state.blogsList || []).find(b => b.slug === slug);
  const img = blog ? blog.coverImage : '';
  window.openShareModal(title, `${title} - विचार व संपादकीय मंच | वडगाव २४`, shareUrl, img);
};

window.shareGalleryItem = (title, id, mediaUrl) => {
  const shareUrl = `${window.location.origin}/gallery/${id}`;
  window.openShareModal(title, `${title} - फोटो आणि व्हिडिओ गॅलरी | वडगाव २४`, shareUrl, mediaUrl);
};

window.openShareModal = (title, text, url, imageUrl) => {
  setState({ currentModal: 'share-panel', shareData: { title, text, url, imageUrl } });
};

window.copyShareLink = async () => {
  const input = document.getElementById('shareUrlInput');
  if (!input) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(input.value);
    } else {
      input.select();
      document.execCommand('copy');
    }
    alert('शेअर लिंक क्लिपबोर्डवर यशस्वीपणे कॉपी झाली आहे!');
  } catch (e) {
    alert(`लिंक: ${input.value}`);
  }
};

window.copyFullShareMessage = async (title, url) => {
  const msg = `${title}\n\n${url}\n\nवडगाव २४ डिजिटल वृत्तपत्र`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(msg);
    } else {
      const textArea = document.createElement('textarea');
      textArea.value = msg;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
    alert('कॅप्शन आणि लिंक क्लिपबोर्डवर कॉपी झाले!');
  } catch (e) {
    alert(msg);
  }
};

window.triggerNativeShare = async (title, text, url) => {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
    } catch (e) {
      if (e.name !== 'AbortError') console.error(e);
    }
  }
};

window.openLightbox = (imgUrl) => {
  window.open(imgUrl, '_blank');
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.isSidebarOpen) {
      setState({ isSidebarOpen: false });
    } else if (state.currentModal) {
      window.closeModal();
    }
  }
});

window.switchTab = (tab) => {
  if (tab === 'ब्लॉग') {
    window.navigateToBlogs();
  } else if (tab === 'फोटो आणि व्हिडिओ') {
    window.navigateToGallery();
  } else {
    setState({ activeTab: tab, isSidebarOpen: false, selectedBlog: null, selectedGalleryItem: null, selectedArticle: null, currentModal: null });
  }
};
window.toggleSidebar = () => setState({ isSidebarOpen: !state.isSidebarOpen });
window.selectSidebarTab = (tab) => {
  if (tab === 'ब्लॉग') {
    window.navigateToBlogs();
  } else if (tab === 'फोटो आणि व्हिडिओ') {
    window.navigateToGallery();
  } else {
    setState({ activeTab: tab, isSidebarOpen: false, selectedBlog: null, selectedGalleryItem: null, selectedArticle: null, currentModal: null });
  }
};

window.openArticle = (id) => {
  const item = state.newsList.find(n => n.id === id);
  if (item) {
    window.location.hash = `article-${id}`;
    setState({ selectedArticle: item, activeGalleryIndex: 0, currentModal: 'article-detail' });
  }
};

window.openEditorialDashboard = async () => {
  if (state.currentUser && state.currentUser.passwordResetRequired) {
    setState({ currentModal: 'password-reset' });
    return;
  }
  try {
    const [statsRes, newsRes, blogsRes] = await Promise.all([
      apiFetch(`${API_BASE}/api/dashboard/stats`),
      apiFetch(`${API_BASE}/api/dashboard/news`),
      apiFetch(`${API_BASE}/api/dashboard/blogs`)
    ]);
    const statsJson = await statsRes.json();
    const newsJson = await newsRes.json();
    const blogsJson = await blogsRes.json();
    if (statsJson.success && newsJson.success) {
      setState({
        dashboardStats: statsJson.stats,
        dashboardNewsList: newsJson.data,
        dashboardBlogsList: blogsJson.success ? blogsJson.data : [],
        currentModal: 'editorial-dashboard',
        editingArticle: null,
        newsMsg: ''
      });
    }
  } catch (err) {
    console.error('Failed to fetch dashboard data:', err);
    setState({ currentModal: 'editorial-dashboard' });
  }
};

window.setDashboardFilterStatus = (status) => {
  setState({ dashboardFilterStatus: status, dashboardLimit: 10 });
};

window.setDashboardSearch = (query) => {
  setState({ dashboardSearchQuery: query, dashboardLimit: 10 });
};

window.setDashboardCategory = (cat) => {
  setState({ dashboardCategoryFilter: cat, dashboardLimit: 10 });
};

window.loadMoreDashboard = () => {
  setState({ dashboardLimit: state.dashboardLimit + 10 });
};

window.openCreateNewsForm = () => {
  setState({
    currentModal: 'create-news',
    editingArticle: null,
    newNewsForm: {
      title: '',
      content: '',
      summary: '',
      image: '',
      galleryInput: '',
      videoUrl: '',
      audioUrl: '',
      audioTitle: '',
      location: 'पेठ वडगाव',
      date: new Date().toLocaleDateString('mr-IN'),
      reporter: '',
      credits: state.currentUser ? `${state.currentUser.name}, वडगाव २४` : 'वडगाव २४'
    },
    newsMsg: ''
  });
};

window.openEditNewsForm = (id) => {
  const item = state.dashboardNewsList.find(n => n.id === id || n._id === id);
  if (item) {
    setState({
      currentModal: 'create-news',
      editingArticle: item,
      newNewsForm: {
        title: item.title || '',
        content: item.content || '',
        summary: item.summary || '',
        image: item.image || '',
        galleryInput: Array.isArray(item.gallery) ? item.gallery.join(', ') : '',
        videoUrl: item.videoUrl || '',
        audioUrl: item.audioUrl || '',
        audioTitle: item.audioTitle || '',
        location: item.location || 'पेठ वडगाव',
        date: item.date || new Date().toLocaleDateString('mr-IN'),
        reporter: '',
        credits: item.credits || ''
      },
      newsMsg: ''
    });
  }
};

window.submitNewsWithStatus = async (statusVal) => {
  const f = state.newNewsForm;
  if (!f.title || !f.content) {
    alert('कृपया शीर्षक (Title) आणि मुख्य मजकूर (Content) भरा.');
    return;
  }
  let galleryArr = [];
  if (typeof f.galleryInput === 'string' && f.galleryInput.trim()) {
    galleryArr = f.galleryInput.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
  }
  const payload = {
    ...f,
    gallery: galleryArr,
    status: statusVal
  };
  try {
    let res;
    if (state.editingArticle) {
      const editId = state.editingArticle._id || state.editingArticle.id;
      res = await apiFetch(`${API_BASE}/api/news/${editId}`, {
        method: 'PUT',
        body: payload
      });
    } else {
      res = await apiFetch(`${API_BASE}/api/news`, {
        method: 'POST',
        body: payload
      });
    }
    const json = await res.json();
    if (json.success) {
      alert(statusVal === 'draft' ? 'ड्राफ्ट यशस्वीपणे सेव्ह केला गेला!' : 'बातमी यशस्वीपणे पब्लिश झाली!');
      await fetchNews();
      await window.openEditorialDashboard();
    } else {
      alert(json.message || 'त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.publishDraftNow = async (id) => {
  const item = state.dashboardNewsList.find(n => n.id === id || n._id === id);
  if (!item) return;
  try {
    const editId = item._id || item.id;
    const res = await apiFetch(`${API_BASE}/api/news/${editId}`, {
      method: 'PUT',
      body: {
        title: item.title,
        content: item.content,
        summary: item.summary || '',
        location: item.location,
        category: item.category,
        date: item.date,
        credits: item.credits,
        image: item.image,
        gallery: item.gallery,
        videoUrl: item.videoUrl,
        audioUrl: item.audioUrl,
        audioTitle: item.audioTitle,
        status: 'published'
      }
    });
    const json = await res.json();
    if (json.success) {
      alert('बातमी यशस्वीपणे पब्लिश झाली!');
      await fetchNews();
      await window.openEditorialDashboard();
    } else {
      alert(json.message || 'पब्लिश करण्यात त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.clickAddNewsBtn = () => {
  if (state.currentUser) {
    if (state.currentUser.passwordResetRequired) {
      setState({ currentModal: 'password-reset' });
    } else {
      window.openEditorialDashboard();
    }
  } else {
    setState({ currentModal: 'auth', authError: '', authUsernameInput: '', authPasswordInput: '' });
  }
};

window.submitAuth = async () => {
  const username = state.authUsernameInput.trim();
  const password = state.authPasswordInput || '';
  if (!username || !password) {
    setState({ authError: 'कृपया युजरनेम आणि पासवर्ड प्रविष्ट करा.' });
    return;
  }
  try {
    const res = await apiFetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      body: { username, password }
    });
    const json = await res.json();
    if (json.success && json.user) {
      if (json.csrfToken) {
        state.csrfToken = json.csrfToken;
      }
      setState({ currentUser: json.user, authError: '', authPasswordInput: '' });
      if (json.user.passwordResetRequired) {
        setState({ currentModal: 'password-reset' });
      } else if (json.user.role === 'admin') {
        setState({ currentModal: 'admin-dashboard' });
      } else {
        setState({ currentModal: 'create-news' });
      }
    } else {
      setState({ authError: json.message || 'अवैध युजरनेम किंवा पासवर्ड!' });
    }
  } catch (err) {
    setState({ authError: 'सर्व्हर कनेक्शन त्रुटी.' });
  }
};

window.submitPasswordReset = async () => {
  const p = state.passwordResetForm;
  if (!p.currentPassword || !p.newPassword || !p.confirmPassword) {
    setState({ passwordResetError: 'सर्व फील्ड भरणे आवश्यक आहे.' });
    return;
  }
  if (p.newPassword.length < 12) {
    setState({ passwordResetError: 'नवीन पासवर्ड किमान १२ अक्षरांचा असणे आवश्यक आहे.' });
    return;
  }
  if (p.newPassword !== p.confirmPassword) {
    setState({ passwordResetError: 'नवीन पासवर्ड जुळत नाहीत.' });
    return;
  }
  try {
    const res = await apiFetch(`${API_BASE}/api/auth/change-password`, {
      method: 'POST',
      body: { currentPassword: p.currentPassword, newPassword: p.newPassword }
    });
    const json = await res.json();
    if (json.success && json.user) {
      if (json.csrfToken) {
        state.csrfToken = json.csrfToken;
      }
      setState({
        currentUser: json.user,
        currentModal: null,
        passwordResetForm: { currentPassword: '', newPassword: '', confirmPassword: '' },
        passwordResetError: ''
      });
      alert('पासवर्ड यशस्वीरित्या बदलला गेला! डॅशबोर्डमध्ये प्रवेश करत आहे.');
      if (json.user.role === 'admin') {
        setState({ currentModal: 'admin-dashboard' });
      } else {
        setState({ currentModal: 'create-news' });
      }
    } else {
      setState({ passwordResetError: json.message || 'पासवर्ड बदलण्यात त्रुटी आली.' });
    }
  } catch (err) {
    setState({ passwordResetError: 'सर्व्हर कनेक्शन त्रुटी.' });
  }
};

window.submitLogout = async () => {
  try {
    await apiFetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST'
    });
    await fetchCsrfToken();
    setState({ currentUser: null, currentModal: null, authUsernameInput: '', authPasswordInput: '', passwordResetForm: { currentPassword: '', newPassword: '', confirmPassword: '' } });
    alert('यशस्वीरित्या लॉगआउट झाले!');
  } catch (err) {
    alert('लॉगआउट करताना त्रुटी आली.');
  }
};

window.openCreateNews = () => {
  if (state.currentUser && state.currentUser.passwordResetRequired) {
    setState({ currentModal: 'password-reset' });
    return;
  }
  setState({ currentModal: 'create-news', newsMsg: '' });
};

window.openManageUsers = async () => {
  if (state.currentUser && state.currentUser.passwordResetRequired) {
    setState({ currentModal: 'password-reset' });
    return;
  }
  await fetchUsers();
  setState({ currentModal: 'manage-users', newUserMsg: '' });
};

window.submitNewsPost = async () => {
  const f = state.newNewsForm;
  if (!f.title || !f.content) {
    alert('कृपया शीर्षक (Title) आणि मुख्य मजकूर (Content) भरा.');
    return;
  }
  try {
    const res = await apiFetch(`${API_BASE}/api/news`, {
      method: 'POST',
      body: f
    });
    const json = await res.json();
    if (json.status === 403 && json.passwordResetRequired) {
      setState({ currentModal: 'password-reset' });
      alert('प्रथम पासवर्ड बदलणे बंधनकारक आहे.');
      return;
    }
    if (json.success) {
      setState({
        newsList: json.newsList,
        currentModal: null,
        newNewsForm: { title: '', content: '', summary: '', image: '', galleryInput: '', videoUrl: '', audioUrl: '', audioTitle: '', location: 'पेठ वडगाव', date: new Date().toLocaleDateString('mr-IN'), reporter: '', credits: '' }
      });
      alert('तुमची बातमी यशस्वीपणे पब्लिश झाली आहे!');
    } else {
      alert(json.message || 'बातमी पब्लिश करताना त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर त्रुटी.');
  }
};

window.addNewUser = async () => {
  const u = state.newUserForm;
  if (!u.username || !u.name || !u.password) {
    alert('कृपया नाव, युजरनेम आणि पासवर्ड भरा.');
    return;
  }
  try {
    const res = await apiFetch(`${API_BASE}/api/users`, {
      method: 'POST',
      body: {
        newUsername: u.username,
        newName: u.name,
        newRole: u.role,
        password: u.password
      }
    });
    const json = await res.json();
    if (json.status === 403 && json.passwordResetRequired) {
      setState({ currentModal: 'password-reset' });
      alert('प्रथम पासवर्ड बदलणे बंधनकारक आहे.');
      return;
    }
    if (json.success) {
      setState({
        usersList: json.data,
        newUserMsg: 'नवीन युजर यशस्वीपणे जोडला गेला!',
        newUserForm: { username: '', name: '', role: 'reporter', password: '' }
      });
    } else {
      alert(json.message || 'युजर जोडण्यात अयशस्वी.');
    }
  } catch (err) {
    alert('सर्व्हर त्रुटी.');
  }
};

window.approveNews = async (id) => {
  try {
    const res = await apiFetch(`${API_BASE}/api/news/${id}/approve`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      state.dashboardNewsList = json.newsList;
      const statsRes = await apiFetch(`${API_BASE}/api/dashboard/stats`);
      const statsJson = await statsRes.json();
      if (statsJson.success) state.dashboardStats = statsJson.stats;
      render();
      alert('बातमी यशस्वीरित्या मंजूर केली गेली!');
    } else {
      alert(json.message || 'त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.rejectNews = async (id) => {
  const reason = prompt('बातमी नाकारण्याचे कारण प्रविष्ट करा (Rejection Reason):', 'संपादकीय निकषांशी जुळत नाही');
  if (reason === null) return;
  try {
    const res = await apiFetch(`${API_BASE}/api/news/${id}/reject`, {
      method: 'POST',
      body: { rejectionReason: reason }
    });
    const json = await res.json();
    if (json.success) {
      state.dashboardNewsList = json.newsList;
      const statsRes = await apiFetch(`${API_BASE}/api/dashboard/stats`);
      const statsJson = await statsRes.json();
      if (statsJson.success) state.dashboardStats = statsJson.stats;
      render();
      alert('बातमी नाकारली गेली.');
    } else {
      alert(json.message || 'त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.publishNewsItem = async (id) => {
  try {
    const res = await apiFetch(`${API_BASE}/api/news/${id}/publish`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      state.dashboardNewsList = json.newsList;
      const statsRes = await apiFetch(`${API_BASE}/api/dashboard/stats`);
      const statsJson = await statsRes.json();
      if (statsJson.success) state.dashboardStats = statsJson.stats;
      render();
      alert('बातमी यशस्वीरित्या प्रकाशित केली गेली!');
    } else {
      alert(json.message || 'त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.triggerManualScrape = async () => {
  try {
    const res = await apiFetch(`${API_BASE}/api/scrape`, { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      state.dashboardNewsList = json.data;
      const statsRes = await apiFetch(`${API_BASE}/api/dashboard/stats`);
      const statsJson = await statsRes.json();
      if (statsJson.success) state.dashboardStats = statsJson.stats;
      render();
      alert('स्क्रॅपर द्वारे नवीन बातम्या यशस्वीरित्या प्राप्त झाल्या (इनबॉक्समध्ये समाविष्ट)!');
    } else {
      alert(json.message || 'स्क्रॅपर चालू करण्यात त्रुटी.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.openHomepageCuration = () => {
  setState({ currentModal: 'homepage-curation' });
};

window.saveHomepageConfig = async () => {
  const leadSelect = document.getElementById('curation-lead-select');
  const leadArticleId = leadSelect ? leadSelect.value : null;

  const checkboxes = document.querySelectorAll('.curation-hide-checkbox');
  const hiddenArticleIds = [];
  checkboxes.forEach(cb => {
    if (cb.checked) {
      hiddenArticleIds.push(cb.value);
    }
  });

  try {
    const res = await apiFetch(`${API_BASE}/api/homepage/config`, {
      method: 'POST',
      body: {
        leadArticleId: leadArticleId || null,
        hiddenArticleIds,
        featuredArticleIds: state.homepageConfig.featuredArticleIds || [],
        categorySections: state.homepageConfig.categorySections || {}
      }
    });
    const json = await res.json();
    if (json.success) {
      state.homepageConfig = json.data;
      setState({ currentModal: 'editorial-dashboard' });
      alert('मुख्यपृष्ठ रचना यशस्वीरित्या जतन केली गेली!');
    } else {
      alert(json.message || 'जतन करताना त्रुटी आली.');
    }
  } catch (err) {
    alert('सर्व्हर कनेक्शन त्रुटी.');
  }
};

window.closeModal = () => {
  if (state.currentUser && state.currentUser.passwordResetRequired) {
    alert('पासवर्ड बदलणे बंधनकारक आहे. तुम्ही ही विंडो बंद करू शकत नाही.');
    return;
  }
  if (window.location.hash.startsWith('#article-')) {
    history.pushState("", document.title, window.location.pathname + window.location.search);
  }
  setState({ currentModal: null, selectedArticle: null });
};

window.closeModalOnOutside = (e) => {
  if (e.target.classList.contains('modal-overlay')) {
    if (state.currentUser && state.currentUser.passwordResetRequired) {
      alert('पासवर्ड बदलणे बंधनकारक आहे.');
      return;
    }
    window.closeModal();
  }
};

window.navigateToBlogs = () => {
  window.location.hash = '#blogs';
  setState({ activeTab: 'ब्लॉग', selectedBlog: null, selectedArticle: null, currentModal: null });
  fetchBlogs();
};

window.openBlog = (slug) => {
  window.location.hash = `#blog/${slug}`;
  fetchSingleBlog(slug);
};

window.setBlogCategory = (cat) => {
  setState({ blogCategoryFilter: cat });
  fetchBlogs();
};

window.handleBlogSearch = (val) => {
  setState({ blogSearchQuery: val });
  fetchBlogs();
};

window.clearBlogSearch = () => {
  setState({ blogSearchQuery: '' });
  fetchBlogs();
};

window.shareBlog = async (title, slug) => {
  const shareUrl = `${window.location.origin}${window.location.pathname}#blog/${slug}`;
  const shareData = {
    title: title,
    text: `${title} - विचार व संपादकीय मंच | वडगाव २४`,
    url: shareUrl
  };
  try {
    if (navigator.share) {
      await navigator.share(shareData);
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      alert('ब्लॉग लेख लिंक क्लिपबोर्डवर कॉपी केली आहे!');
    }
  } catch (err) {
    console.error('Share failed:', err);
  }
};

window.openCreateBlogModal = () => {
  setState({
    currentModal: 'create-blog',
    blogEditorForm: { id: null, title: '', excerpt: '', content: '', coverImage: '', category: 'संपादकीय', tags: '', status: 'published' },
    blogMsg: ''
  });
};

window.editBlogModal = (id) => {
  const blog = state.dashboardBlogsList.find(b => b._id === id || b.slug === id);
  if (!blog) return;
  setState({
    currentModal: 'create-blog',
    blogEditorForm: {
      id: blog._id || blog.slug,
      title: blog.title || '',
      excerpt: blog.excerpt || '',
      content: blog.content || '',
      coverImage: blog.coverImage || '',
      category: blog.category || 'संपादकीय',
      tags: Array.isArray(blog.tags) ? blog.tags.join(', ') : '',
      status: blog.status || 'published'
    },
    blogMsg: ''
  });
};

window.submitBlogForm = async (status) => {
  const f = state.blogEditorForm;
  if (!f.title.trim() || !f.content.trim()) {
    alert('कृपया शीर्षक आणि मजकूर प्रविष्ट करा.');
    return;
  }
  try {
    const payload = {
      title: f.title,
      excerpt: f.excerpt,
      content: f.content,
      coverImage: f.coverImage,
      category: f.category,
      tags: f.tags,
      status: status
    };

    let res;
    if (f.id) {
      res = await apiFetch(`${API_BASE}/api/blogs/${f.id}`, {
        method: 'PUT',
        body: payload
      });
    } else {
      res = await apiFetch(`${API_BASE}/api/blogs`, {
        method: 'POST',
        body: payload
      });
    }
    const json = await res.json();
    if (json.success) {
      setState({ blogMsg: 'ब्लॉग लेख यशस्वीरित्या जतन केला गेला!' });
      await fetchDashboardBlogs();
      await fetchBlogs();
      setTimeout(() => {
        setState({ currentModal: 'editorial-dashboard', blogMsg: '' });
      }, 1000);
    } else {
      alert(json.message || 'त्रुटी आली आहे.');
    }
  } catch (err) {
    console.error('Failed to save blog:', err);
    alert('सर्व्हर एरर आली आहे.');
  }
};

window.deleteBlog = async (id) => {
  if (!confirm('तुम्हाला हा ब्लॉग लेख खरोखर हटवायचा आहे का?')) return;
  try {
    const res = await apiFetch(`${API_BASE}/api/blogs/${id}`, {
      method: 'DELETE'
    });
    const json = await res.json();
    if (json.success) {
      await fetchDashboardBlogs();
      await fetchBlogs();
    } else {
      alert(json.message || 'हटवण्यात त्रुटी आली.');
    }
  } catch (err) {
    console.error('Failed to delete blog:', err);
  }
};

window.navigateToGallery = () => {
  window.location.hash = '#gallery';
  setState({ activeTab: 'फोटो आणि व्हिडिओ', selectedGalleryItem: null, selectedArticle: null, selectedBlog: null, currentModal: null });
  fetchGallery();
};

window.openGalleryLightbox = (id) => {
  window.location.hash = `#gallery/${id}`;
  fetchDashboardGallery().then(() => {
    const item = state.dashboardGalleryList.find(g => g._id === id);
    if (item) {
      setState({ selectedGalleryItem: item, activeTab: 'फोटो आणि व्हिडिओ' });
    }
  });
};

window.setGalleryMediaType = (type) => {
  setState({ galleryMediaTypeFilter: type });
  fetchGallery();
};

window.setGalleryCategory = (cat) => {
  setState({ galleryCategoryFilter: cat });
  fetchGallery();
};

window.handleGallerySearch = (val) => {
  setState({ gallerySearchQuery: val });
  fetchGallery();
};

window.clearGallerySearch = () => {
  setState({ gallerySearchQuery: '' });
  fetchGallery();
};

window.openCreateGalleryModal = () => {
  setState({
    currentModal: 'create-gallery',
    galleryEditorForm: { id: null, title: '', description: '', mediaType: 'image', mediaUrl: '', thumbnailUrl: '', category: 'स्थानिक कार्यक्रम', tags: '', associatedNewsId: '', status: 'published' },
    galleryMsg: ''
  });
};

window.editGalleryModal = (id) => {
  const item = state.dashboardGalleryList.find(g => g._id === id);
  if (!item) return;
  setState({
    currentModal: 'create-gallery',
    galleryEditorForm: {
      id: item._id,
      title: item.title || '',
      description: item.description || '',
      mediaType: item.mediaType || 'image',
      mediaUrl: item.mediaUrl || '',
      thumbnailUrl: item.thumbnailUrl || '',
      category: item.category || 'स्थानिक कार्यक्रम',
      tags: Array.isArray(item.tags) ? item.tags.join(', ') : '',
      associatedNewsId: item.associatedNewsId || '',
      status: item.status || 'published'
    },
    galleryMsg: ''
  });
};

window.submitGalleryForm = async (status) => {
  const f = state.galleryEditorForm;
  if (!f.title.trim() || !f.mediaUrl.trim()) {
    alert('कृपया शीर्षक आणि मीडिया URL प्रविष्ट करा.');
    return;
  }
  try {
    const payload = {
      title: f.title,
      description: f.description,
      mediaType: f.mediaType,
      mediaUrl: f.mediaUrl,
      thumbnailUrl: f.thumbnailUrl,
      category: f.category,
      tags: f.tags,
      associatedNewsId: f.associatedNewsId || null,
      status: status
    };

    let res;
    if (f.id) {
      res = await apiFetch(`${API_BASE}/api/gallery/${f.id}`, {
        method: 'PUT',
        body: payload
      });
    } else {
      res = await apiFetch(`${API_BASE}/api/gallery`, {
        method: 'POST',
        body: payload
      });
    }
    const json = await res.json();
    if (json.success) {
      setState({ galleryMsg: 'गॅलरी घटक यशस्वीरित्या जतन केला गेला!' });
      await fetchDashboardGallery();
      await fetchGallery();
      setTimeout(() => {
        setState({ currentModal: 'editorial-dashboard', galleryMsg: '' });
      }, 1000);
    } else {
      alert(json.message || 'त्रुटी आली आहे.');
    }
  } catch (err) {
    console.error('Failed to save gallery item:', err);
    alert('सर्व्हर एरर आली आहे.');
  }
};

window.deleteGalleryItem = async (id) => {
  if (!confirm('तुम्हाला हा गॅलरी घटक खरोखर हटवायचा आहे का?')) return;
  try {
    const res = await apiFetch(`${API_BASE}/api/gallery/${id}`, {
      method: 'DELETE'
    });
    const json = await res.json();
    if (json.success) {
      await fetchDashboardGallery();
      await fetchGallery();
    } else {
      alert(json.message || 'हटवण्यात त्रुटी आली.');
    }
  } catch (err) {
    console.error('Failed to delete gallery item:', err);
  }
};

// Live Timer Interval
setInterval(() => {
  const timerEl = document.getElementById('liveTimer');
  if (timerEl) {
    timerEl.innerText = new Date().toLocaleTimeString('mr-IN');
  }
}, 1000);

// Initial Load
checkAuth();
fetchNews();
fetchHomepageConfig();
fetchUsers();
render();
