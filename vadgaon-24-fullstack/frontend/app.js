const API_BASE = (window.location.hostname === 'localhost' && window.location.port === '5500') ? 'http://localhost:5000' : '';

let state = {
  newsList: [],
  usersList: [],
  activeTab: 'मुख्य पृष्ठ',
  isSidebarOpen: false, // used for nav bar downward dropdown menu (The Hindu style)
  searchQuery: '',
  selectedArticle: null,
  currentModal: null, // null | 'auth' | 'admin-dashboard' | 'create-news' | 'manage-users' | 'article-detail'
  currentUser: null,
  authError: '',
  authUsernameInput: '',
  newUserForm: { username: '', name: '', role: 'reporter' },
  newUserMsg: '',
  newNewsForm: {
    title: '',
    content: '',
    summary: '',
    image: '',
    location: 'पेठ वडगाव',
    date: new Date().toLocaleDateString('mr-IN'),
    reporter: '',
    credits: ''
  },
  newsMsg: ''
};

async function fetchNews() {
  try {
    const res = await fetch(`${API_BASE}/api/news`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ newsList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch news:', err);
  }
}

async function fetchUsers() {
  try {
    const res = await fetch(`${API_BASE}/api/users`);
    const json = await res.json();
    if (json.success && json.data) {
      setState({ usersList: json.data });
    }
  } catch (err) {
    console.error('Failed to fetch users:', err);
  }
}

function setState(newState) {
  state = { ...state, ...newState };
  render();
}

function render() {
  const app = document.getElementById('app');
  const now = new Date();

  const filtered = state.newsList.filter(item => {
    if (state.activeTab === 'मुख्य पृष्ठ') return true;
    return item.location === state.activeTab || item.category === state.activeTab;
  });

  const leadStory = filtered.length > 0 ? filtered[0] : null;
  const breakingNewsItem = state.newsList.length > 0 ? state.newsList[0] : null;

  // Column leveling: max 2 items in left column, max 3 items in right column
  const leftNewsAll = filtered.slice(1, 6);
  const col1 = leftNewsAll.slice(0, 2);
  const leftOverflow = leftNewsAll.slice(2);

  const rightNewsAll = filtered.slice(6);
  const col3 = rightNewsAll.slice(0, 3);
  const rightOverflow = rightNewsAll.slice(3);

  const allOverflow = [...leftOverflow, ...rightOverflow];

  // Nav bar strictly contains these 5 tabs
  const navBarTabs = [
    'मुख्य पृष्ठ',
    'पेठ वडगाव',
    'छत्रपती शिवाजी महाराज चौक',
    'कोल्हापूर',
    'राज्य आणि देश'
  ];

  // Comprehensive category list for Dropdown Menu (Strict 3 rows max grid layout, without blog)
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
    'शिक्षण व करिअर'
  ];

  app.innerHTML = `
    <!-- Top Bar -->
    <div class="header-top">
      <div>कोल्हापूर | २७°C | ${now.toLocaleDateString('mr-IN')} | <span id="liveTimer">${now.toLocaleTimeString('mr-IN')}</span></div>
      <div>संपादक: क्षितिज जाधव | संपादन सहायक: सुहास जाधव | संपर्क: +९१ ९१५६७४३३३३</div>
    </div>

    <!-- Clean Masthead with Increased Logo Size -->
    <div class="masthead">
      <img src="../assets/logo.png" alt="Vadgaon 24 Logo" />
    </div>

    <!-- Breaking News Ticker Bar (Below Logo, Above Nav Bar) -->
    <div class="breaking-news-bar">
      <span class="breaking-badge">ब्रेकिंग न्यूज</span>
      <div style="overflow: hidden; width: 100%;">
        <span class="breaking-text" onclick="${breakingNewsItem ? `window.openArticle(${breakingNewsItem.id})` : ''}">
          ${breakingNewsItem ? breakingNewsItem.title : 'पेठ वडगाव आणि कोल्हापूर परिसरातील ताज्या व महत्त्वाच्या घडामोडी - वडगाव २४ डिजिटल वृत्तपत्र'}
        </span>
      </div>
    </div>

    <!-- Navigation Bar with Leftmost 3-Line Menu Icon & Center-Aligned Category Tabs -->
    <nav class="nav-bar">
      <div class="nav-menu-dropdown-container">
        <button class="nav-menu-btn" onclick="window.toggleSidebar()" title="सर्व श्रेणी (Menu)">
          ☰
        </button>
        <div class="nav-dropdown-menu ${state.isSidebarOpen ? 'open' : ''}">
          <div class="dropdown-section-title">सर्व श्रेणी (Categories)</div>
          <div class="dropdown-grid">
            ${dropdownCategories.map(cat => `
              <button class="nav-dropdown-item ${state.activeTab === cat ? 'active' : ''}" onclick="window.selectSidebarTab('${cat}')">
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

      <div class="nav-tabs-center">
        ${navBarTabs.map(tab => `
          <button class="cat-btn ${state.activeTab === tab ? 'active' : ''}" onclick="window.switchTab('${tab}')">${tab}</button>
        `).join('')}
      </div>
    </nav>

    <!-- Top Leaderboard Ad Space (728x90px) -->
    <div style="padding: 12px 24px 0 24px;">
      <div class="ad-banner">
        <span>*Rent an ad here - 728x90px (Top Leaderboard Banner)*</span>
      </div>
    </div>

    <!-- 3-Column Newspaper Grid Layout -->
    <div class="newspaper-grid">
      <!-- Left Column: Local News -->
      <aside>
        <div class="column-header">स्थानिक घडामोडी</div>
        ${col1.length === 0 ? '<p style="font-size:13px; color:#737373;">कोणत्याही बातम्या उपलब्ध नाहीत.</p>' : ''}
        ${col1.map(n => `
          <article class="news-card" onclick="window.openArticle(${n.id})">
            ${n.image ? `<img src="${n.image}" alt="" />` : ''}
            <h3>${n.title}</h3>
            <p>${(n.summary || n.content).substring(0, 75)}...</p>
          </article>
        `).join('')}
      </aside>

      <!-- Center Column: Lead Story -->
      <main>
        <div class="column-header">प्रमुख बातमी</div>
        ${leadStory ? `
          <article class="news-card" onclick="window.openArticle(${leadStory.id})" style="border: 2px solid var(--accent); padding: 20px;">
            ${leadStory.image ? `<img src="${leadStory.image}" style="height: 300px;" alt="" />` : ''}
            <div style="font-size: 13px; color: var(--accent); font-weight: 700; margin-bottom: 6px;">${leadStory.category} | ${leadStory.location}</div>
            <h2 style="font-family: 'Martel', serif; font-size: 26px; margin: 8px 0;">${leadStory.title}</h2>
            <p style="font-size: 15px; color: var(--text-muted);">${leadStory.content}</p>
            <div style="font-size: 12px; color: #737373; margin-top: 12px;">सौजन्य/क्रेडिट्स: ${leadStory.credits || 'वडगाव २४'}</div>
          </article>
        ` : '<p>कोणतीही बातमी उपलब्ध नाही.</p>'}
      </main>

      <!-- Right Column: Other News & Sidebar Ad (300x250px) -->
      <aside>
        <div class="column-header">इतर महत्त्वाच्या बातम्या</div>
        ${col3.length === 0 ? '<p style="font-size:13px; color:#737373;">इतर बातम्या लवकरच येत आहेत.</p>' : ''}
        ${col3.map(n => `
          <article class="news-card" onclick="window.openArticle(${n.id})">
            ${n.image ? `<img src="${n.image}" alt="" />` : ''}
            <div style="font-size: 11px; color: var(--accent); font-weight: 700;">${n.location}</div>
            <h3>${n.title}</h3>
          </article>
        `).join('')}

        <!-- Sidebar Medium Rectangle Ad Space (300x250px) -->
        <div class="ad-banner" style="margin-top: 20px;">
          <span>*Rent an ad here - 300x250px (Sidebar Rectangle)*</span>
        </div>
      </aside>
    </div>

    <!-- Horizontal Overflow Row for Remaining News -->
    ${allOverflow.length > 0 ? `
      <section class="horizontal-news-section">
        <div class="column-header">अधिक ताज्या घडामोडी व संग्रहित बातम्या (More Stories)</div>
        <div class="horizontal-news-grid">
          ${allOverflow.map(n => `
            <article class="news-card" onclick="window.openArticle(${n.id})">
              ${n.image ? `<img src="${n.image}" alt="" />` : ''}
              <div style="font-size: 11px; color: var(--accent); font-weight: 700;">${n.location} | ${n.category}</div>
              <h3>${n.title}</h3>
              <p>${(n.summary || n.content).substring(0, 60)}...</p>
            </article>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <!-- Footer Sponsor Banner Space (728x90px) -->
    <div style="padding: 24px; background: #f8fafc; border-top: 1px solid var(--border); text-align: center;">
      <div class="ad-banner" style="margin: 0 auto; max-width: 800px;">
        <span>*Rent an ad here - 728x90px (Footer Sponsor Banner)*</span>
      </div>
    </div>

    <!-- Professional Organized Footer with Disclaimer -->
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

    <!-- Floating Add News Button -->
    <button class="floating-add-btn" onclick="window.clickAddNewsBtn()">
      ➕ नवीन बातमी जोडा
    </button>

    <!-- Modals -->
    ${renderModalContent()}
  `;
}

function renderModalContent() {
  if (!state.currentModal) return '';

  let bodyHtml = '';
  let title = '';

  if (state.currentModal === 'auth') {
    title = 'अधिकृत पत्रकार पडताळणी (Authorized Reporter Login)';
    bodyHtml = `
      <div class="form-group">
        <label>तुमचे अधिकृत युजरनेम प्रविष्ट करा:</label>
        <input type="text" id="authInput" value="${state.authUsernameInput}" placeholder="युजरनेम..." oninput="state.authUsernameInput = this.value" />
        ${state.authError ? `<div class="error-msg">${state.authError}</div>` : ''}
      </div>
      <button class="btn-primary" onclick="window.submitAuth()">प्रवेश करा (Login)</button>
    `;
  } else if (state.currentModal === 'admin-dashboard') {
    title = `ॲडमिन डॅशबोर्ड - स्वागत आहे, ${state.currentUser.name}`;
    bodyHtml = `
      <p style="margin-bottom: 20px;">तुम्ही 'वडगाव २४' चे ॲडमिन आहात. तुम्ही नवीन बातम्या लिहू शकता किंवा नवीन युजर्स जोडू शकता.</p>
      <div style="display: flex; gap: 12px; flex-direction: column;">
        <button class="btn-primary" onclick="window.openCreateNews()">📝 नवीन बातमी लिहा (Post New News)</button>
        <button class="btn-secondary" style="background: #1e293b; color: #fff;" onclick="window.openManageUsers()">👥 अधिकृत युजर व्यवस्थापन (Manage Users)</button>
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
        <label>फोटो / व्हिडिओ URL (Image/Video URL - Optional):</label>
        <input type="text" value="${f.image}" oninput="state.newNewsForm.image = this.value" placeholder="https://images.unsplash.com/... किंवा खालील रिकामे सोडा" />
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
        <input type="text" value="${f.reporter}" oninput="state.newNewsForm.reporter = this.value" placeholder="${state.currentUser ? state.currentUser.name : ''}" />
      </div>
      <div class="form-group">
        <label>सौजन्य / क्रेडिट्स (Credits):</label>
        <input type="text" value="${f.credits}" oninput="state.newNewsForm.credits = this.value" placeholder="उदा. विशेष प्रतिनिधी, वडगाव २४" />
      </div>
      ${state.newsMsg ? `<div class="success-msg">${state.newsMsg}</div>` : ''}
      <button class="btn-primary" onclick="window.submitNewsPost()">🚀 बातमी पब्लिश करा</button>
    `;
  } else if (state.currentModal === 'manage-users') {
    title = 'अधिकृत युजर आणि रिपोर्टर व्यवस्थापन (Admin User Management)';
    const uForm = state.newUserForm;
    bodyHtml = `
      <h3 style="font-size: 16px; margin-bottom: 10px;">सध्याचे अधिकृत युजर्स:</h3>
      <ul style="margin-bottom: 20px; padding-left: 20px;">
        ${state.usersList.map(u => `<li><b>${u.name}</b> (${u.role})</li>`).join('')}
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
    const art = state.selectedArticle;
    title = art.title;
    bodyHtml = `
      <div style="font-size: 12px; color: var(--accent); font-weight: 700; margin-bottom: 10px;">${art.category} | स्थान: ${art.location} | दिनांक: ${art.date}</div>
      ${art.image ? `<img src="${art.image}" style="width:100%; max-height: 350px; object-fit: cover; border-radius: 4px; margin-bottom: 16px;" alt="" />` : ''}
      <p style="font-size: 16px; line-height: 1.7; color: var(--text); white-space: pre-line;">${art.content}</p>
      <div style="margin-top: 20px; font-size: 12px; font-style: italic; color: #dc2626; border-top: 1px solid var(--border); padding-top: 10px;">
        ⚠️ बातमी बाबत संपादक सहमत असतील असे नाही. बातमी ही माहिती साठी आहे.
      </div>
      <div style="margin-top: 10px; font-size: 13px; color: #737373;">
        सौजन्य/क्रेडिट्स: ${art.credits || 'वडगाव २४'}
      </div>
    `;
  }

  return `
    <div class="modal-overlay" onclick="window.closeModalOnOutside(event)">
      <div class="modal-card">
        <div class="modal-header">
          <h2>${title}</h2>
          <button class="close-btn" onclick="window.closeModal()">&times;</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;
}

// Global Actions
window.switchTab = (tab) => setState({ activeTab: tab, isSidebarOpen: false });
window.toggleSidebar = () => setState({ isSidebarOpen: !state.isSidebarOpen });
window.selectSidebarTab = (tab) => {
  setState({ activeTab: tab, isSidebarOpen: false });
};

window.openArticle = (id) => {
  const item = state.newsList.find(n => n.id === id);
  if (item) {
    setState({ selectedArticle: item, currentModal: 'article-detail' });
  }
};

window.clickAddNewsBtn = () => {
  if (state.currentUser) {
    if (state.currentUser.role === 'admin') {
      setState({ currentModal: 'admin-dashboard' });
    } else {
      setState({ currentModal: 'create-news' });
    }
  } else {
    setState({ currentModal: 'auth', authError: '', authUsernameInput: '' });
  }
};

window.submitAuth = async () => {
  const username = state.authUsernameInput.trim();
  if (!username) {
    setState({ authError: 'कृपया युजरनेम प्रविष्ट करा.' });
    return;
  }
  try {
    const res = await fetch(`${API_BASE}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username })
    });
    const json = await res.json();
    if (json.success && json.user) {
      setState({ currentUser: json.user, authError: '' });
      if (json.user.role === 'admin') {
        setState({ currentModal: 'admin-dashboard' });
      } else {
        setState({ currentModal: 'create-news' });
      }
    } else {
      setState({ authError: 'चुकीचे युजरनेम! कृपया अधिकृत युजरनेम प्रविष्ट करा.' });
    }
  } catch (err) {
    setState({ authError: 'सर्व्हर कनेक्शन त्रुटी.' });
  }
};

window.openCreateNews = () => setState({ currentModal: 'create-news', newsMsg: '' });
window.openManageUsers = async () => {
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
    const res = await fetch(`${API_BASE}/api/news`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: state.currentUser.username,
        ...f
      })
    });
    const json = await res.json();
    if (json.success) {
      setState({
        newsList: json.newsList,
        currentModal: null,
        newNewsForm: { title: '', content: '', summary: '', image: '', location: 'पेठ वडगाव', date: new Date().toLocaleDateString('mr-IN'), reporter: '', credits: '' }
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
  if (!u.username || !u.name) {
    alert('कृपया नाव आणि युजरनेम भरा.');
    return;
  }
  try {
    const res = await fetch(`${API_BASE}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminUsername: state.currentUser.username,
        newUsername: u.username,
        newName: u.name,
        newRole: u.role
      })
    });
    const json = await res.json();
    if (json.success) {
      setState({
        usersList: json.data,
        newUserMsg: 'नवीन युजर यशस्वीपणे जोडला गेला!',
        newUserForm: { username: '', name: '', role: 'reporter' }
      });
    } else {
      alert(json.message || 'युजर जोडण्यात अयशस्वी.');
    }
  } catch (err) {
    alert('सर्व्हर त्रुटी.');
  }
};

window.closeModal = () => setState({ currentModal: null });
window.closeModalOnOutside = (e) => {
  if (e.target.classList.contains('modal-overlay')) {
    window.closeModal();
  }
};

// Live Timer Interval (Ticks every second)
setInterval(() => {
  const timerEl = document.getElementById('liveTimer');
  if (timerEl) {
    timerEl.innerText = new Date().toLocaleTimeString('mr-IN');
  }
}, 1000);

// Initial Load
fetchNews();
fetchUsers();
render();
