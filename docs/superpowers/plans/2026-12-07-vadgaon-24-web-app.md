# Vadgaon 24 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a mobile-optimized Marathi news web app named "वडगाव २४".

**Architecture:** Single-page React application using Vite and Tailwind CSS. State is managed via local storage to simulate a backend, enabling both Admin (add/edit) and Reader (view/filter) views in a single lightweight package.

**Tech Stack:** React, Vite, Tailwind CSS, Lucide Icons.

**Spec:** [Previous conversation context]

## Global Constraints

- Must be natively in Marathi language.
- Mobile-first design optimized for mobile dimensions.
- Admin access must be hidden from regular readers.
- Sorting by location must be implemented.
- Floating bar for breaking news hyperlinks must be persistent.

## Review Focus

1. **Admin Access Security**: Regular readers must not accidentally encounter admin tools; test toggle mechanism.
2. **Marathi Text Rendering**: Ensure all fonts and Marathi characters render correctly; test with long headlines.
3. **Mobile Responsiveness**: Font sizes and touch targets must be optimized for mobile; test on small viewport simulation.
4. **Data Persistence**: LocalStorage must persist data across refreshes; test via manual refresh after adding a news item.
5. **Search/Sorting Logic**: Sorting and search must function correctly even with zero or many items; test empty/populated states.

---

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `vite.config.ts`
- Create: `tailwind.config.js`
- Create: `src/main.tsx`

**Interfaces:**
- Produces: Base Vite + Tailwind development environment.

- [ ] **Step 1: Initialize project**
Run: `npm create vite@latest vadgaon-24 -- --template react-ts`
- [ ] **Step 2: Configure Tailwind**
Run: `npm install -D tailwindcss postcss autoprefixer`
Run: `npx tailwindcss init -p`
- [ ] **Step 3: Commit**
Run: `git add .`
Run: `git commit -m "feat: setup project scaffolding"`

### Task 2: UI Component Construction

**Files:**
- Create: `src/components/Header.tsx`
- Create: `src/components/BreakingTicker.tsx`
- Create: `src/components/NewsCard.tsx`
- Create: `src/components/AdminPanel.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: None.
- Produces: UI skeleton with placeholder data.

- [ ] **Step 1: Build Header**
Implement header with title "वडगाव २४", date, location, editor info, and contact.
- [ ] **Step 2: Build Breaking News Ticker**
Implement floating bar for hyperlinks.
- [ ] **Step 3: Build NewsCard**
Implement card for news display (photo, category, location, headline, time).
- [ ] **Step 4: Build Admin Form**
Implement form for adding news (headline, location, category, content, link, photoUrl).
- [ ] **Step 5: Commit**
Run: `git add src/components src/App.tsx`
Run: `git commit -m "feat: build ui components"`

### Task 3: State & Logic

**Files:**
- Create: `src/hooks/useNews.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: Admin Form inputs.
- Produces: News array in LocalStorage and filtering logic.

- [ ] **Step 1: Write failing test for LocalStorage service**
Implement test `tests/news-service.test.ts` to assert that `addNews` stores data.
- [ ] **Step 2: Implement News Service**
Implement `src/hooks/useNews.ts` to read/write to LocalStorage.
- [ ] **Step 3: Run test to verify it passes**
Run: `npm test`
- [ ] **Step 4: Commit**
Run: `git add src/hooks src/App.tsx tests/news-service.test.ts`
Run: `git commit -m "feat: implement localstorage news service"`

### Task 4: Integration & Polish

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/AdminPanel.tsx`

**Interfaces:**
- Consumes: News service data.
- Produces: Full interactive app with hidden admin link.

- [ ] **Step 1: Implement Admin Toggle**
Implement a hidden mechanism for admin panel (e.g., footer click).
- [ ] **Step 2: Integrate Filtering**
Implement sorting by location tabs.
- [ ] **Step 3: Verify Marathi Localization**
Review all UI text against spec.
- [ ] **Step 4: Commit**
Run: `git add .`
Run: `git commit -m "feat: integrate components and polish"`
