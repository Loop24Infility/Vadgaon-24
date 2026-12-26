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
  connectionError: false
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
      <img src="../assets/logo.png" alt="Vadgaon 24 Logo" loading="lazy" />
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
    'संग्रह',
    'फोटो',
    'Video'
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

function renderMainContent(filtered) {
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

  const leadStory = filtered.length > 0 ? filtered[0] : null;
  const leftNewsAll = filtered.slice(1, 6);
  const col1 = leftNewsAll.slice(0, 2);
  const leftOverflow = leftNewsAll.slice(2);

  const rightNewsAll = filtered.slice(6);
  const col3 = rightNewsAll.slice(0, 3);
  const rightOverflow = rightNewsAll.slice(3);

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
        <div class="footer-links">
          <a href="https://wa.me/919156743333" target="_blank">WhatsApp</a>
          <a href="https://www.facebook.com/share/14xoXg6GMTp/" target="_blank">Facebook</a>
          <a href="https://x.com/vadgaon24" target="_blank">X (Twitter)</a>
          <a href="https://www.linkedin.com/in/kshitij-jadhav-7b434b338/" target="_blank">LinkedIn</a>
          <a href="mailto:4141suhasjadhav@gmail.com">Email</a>
        </div>
        <div>
          &copy; 2026 Vadgaon 24 News Portal. All Rights Reserved. | कार्यालय: पेठ वडगाव, जि. कोल्हापूर.
        </div>
      </div>
    </footer>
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
  } else if (state.currentModal === 'password-reset') {
    title = 'पासवर्ड बदलणे बंधनकारक आहे (Mandatory Password Reset)';
    const pForm = state.passwordResetForm;
    bodyHtml = `
      <p style="margin-bottom: 15px; color: #dc2626; font-weight: 600;">सुरक्षिततेच्या कारणास्तव, प्रथम लॉगिनवर नवीन पासवर्ड सेट करणे आवश्यक आहे (किमान १२ अक्षरे).</p>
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
  } else if (state.currentModal === 'editorial-dashboard') {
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
        <div class="stat-card">
          <div class="stat-value">${stats.publishedLast24h}</div>
          <div class="stat-label">गेल्या २४ तासांत</div>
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
        ${state.currentUser.role === 'admin' ? `<button class="btn-secondary" style="background: #1e293b; color: #fff;" onclick="window.openManageUsers()">👥 युजर व्यवस्थापन (Manage Users)</button>` : ''}
        <button class="btn-secondary" onclick="window.closeModal()">📁 पोर्टल पहा</button>
        <button class="btn-secondary" style="background: #dc2626; color: #fff; margin-left: auto;" onclick="window.submitLogout()">🚪 लॉगआउट</button>
      </div>

      <!-- Filters & Search Bar -->
      <div class="dashboard-filter-bar">
        <div class="status-tabs">
          <button class="status-tab ${state.dashboardFilterStatus === 'all' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('all')">सर्व (${state.dashboardNewsList.length})</button>
          <button class="status-tab ${state.dashboardFilterStatus === 'published' ? 'active' : ''}" onclick="window.setDashboardFilterStatus('published')">प्रकाशित</button>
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
                <th>लेखक / क्रेडिट्स</th>
                <th>दिनांक</th>
                <th>स्थिती (Status)</th>
                <th>कृती (Actions)</th>
              </tr>
            </thead>
            <tbody>
              ${displayed.map(n => {
                const statusBadge = n.status === 'draft' ? '<span class="badge badge-draft">ड्राफ्ट (Draft)</span>' : (n.status === 'archived' ? '<span class="badge badge-archive">संग्रहित</span>' : '<span class="badge badge-published">प्रकाशित</span>');
                return `
                  <tr>
                    <td><b>${escapeHtml(n.title)}</b></td>
                    <td>${escapeHtml(n.category || 'स्थानिक')} | ${escapeHtml(n.location)}</td>
                    <td>${escapeHtml(n.credits || state.currentUser.name)}</td>
                    <td>${escapeHtml(n.date)}</td>
                    <td>${statusBadge}</td>
                    <td>
                      <div style="display: flex; gap: 6px;">
                        <button class="btn-action" onclick="window.openEditNewsForm(${n.id})">✏️ एडिट</button>
                        ${n.status === 'draft' ? `<button class="btn-action btn-publish-action" onclick="window.publishDraftNow(${n.id})">🚀 पब्लिश</button>` : ''}
                        <button class="btn-action" onclick="window.openArticle(${n.id}); window.closeModal();">👁️ पाहा</button>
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
        <button class="btn-secondary" style="background: #dc2626; color: #fff; padding: 6px 12px; font-size: 12px;" onclick="window.submitLogout()">लॉगआउट</button>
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
      <div style="background: #fee2e2; color: #991b1b; padding: 12px 24px; text-align: center; font-weight: 600; border-bottom: 1px solid #fecaca; font-size: 14px; font-family: sans-serif;">
        ⚠️ डेटाबेस / सर्व्हर कनेक्ट नाही (Database / Server Disconnected). कृपया <code style="background: #fef2f2; padding: 2px 6px; border-radius: 4px;">node server.js</code> सुरू असल्याची खात्री करा किंवा <a href="http://localhost:5000" target="_blank" style="color: #2563eb; text-decoration: underline;">http://localhost:5000</a> वर भेट द्या.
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

    <!-- Floating Add News Button -->
    <button class="floating-add-btn" onclick="window.clickAddNewsBtn()">
      ➕ नवीन बातमी जोडा
    </button>
  `;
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

window.shareArticle = async (title, id) => {
  const shareUrl = `${window.location.origin}${window.location.pathname}#article-${id}`;
  const shareData = {
    title: title,
    text: `${title} - पेठ वडगाव आणि कोल्हापूर ताज्या घडामोडी | वडगाव २४`,
    url: shareUrl
  };
  try {
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (nativeErr) {
        if (nativeErr.name === 'AbortError') {
          return;
        }
        console.warn('Native share failed, falling back to copy:', nativeErr);
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      alert('बातमीची लिंक क्लिपबोर्डवर यशस्वीपणे कॉपी केली आहे! (Link Copied)');
    } else {
      const textArea = document.createElement('textarea');
      textArea.value = shareUrl;
      textArea.style.position = 'fixed';
      textArea.style.top = '0';
      textArea.style.left = '0';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      try {
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        if (successful) {
          alert('बातमीची लिंक क्लिपबोर्डवर यशस्वीपणे कॉपी केली आहे! (Link Copied)');
        } else {
          alert(`शेअर लिंक: ${shareUrl}`);
        }
      } catch (err) {
        document.body.removeChild(textArea);
        alert(`शेअर लिंक: ${shareUrl}`);
      }
    }
  } catch (err) {
    console.warn('Share error:', err);
    alert(`शेअर लिंक: ${shareUrl}`);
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

window.switchTab = (tab) => setState({ activeTab: tab, isSidebarOpen: false });
window.toggleSidebar = () => setState({ isSidebarOpen: !state.isSidebarOpen });
window.selectSidebarTab = (tab) => {
  setState({ activeTab: tab, isSidebarOpen: false });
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
    const [statsRes, newsRes] = await Promise.all([
      apiFetch(`${API_BASE}/api/dashboard/stats`),
      apiFetch(`${API_BASE}/api/dashboard/news`)
    ]);
    const statsJson = await statsRes.json();
    const newsJson = await newsRes.json();
    if (statsJson.success && newsJson.success) {
      setState({
        dashboardStats: statsJson.stats,
        dashboardNewsList: newsJson.data,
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
fetchUsers();
render();
