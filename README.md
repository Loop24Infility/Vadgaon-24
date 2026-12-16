# वडगाव २४ (Vadgaon 24) — अधिकृत डिजिटल वृत्तपत्र & Portal

Vadgaon 24 is a production-ready, mobile-optimized Marathi news web application for Peth Vadgaon, Chhatrapati Shivaji Maharaj Chowk, Kolhapur, and surrounding regions. It features automated live news scraping, rule-based categorization, multi-user role management (Admins & Reporters), and real-time publishing.

---

## Tech Stack

- **Frontend:** HTML5, Modern CSS (Responsive, Mobile-First, The Hindu style news layout), Vanilla JavaScript.
- **Backend:** Node.js, Express.
- **Database:** MongoDB / Mongoose with automated size monitoring and pruning.
- **Scraper:** Axios + Cheerio automated daily news feed.
- **Deployment:** Docker & Render Blueprint (`render.yaml`).

---

## Local Development

### Prerequisites
- Node.js (v18+)
- MongoDB running locally or a MongoDB Atlas URI.

### 1. Setup Backend
```bash
cd vadgaon-24-fullstack/backend
npm install
cp .env.example .env
# Edit .env and set MONGODB_URI if needed
npm start
```

### 2. Run Frontend
Open `vadgaon-24-fullstack/frontend/index.html` in your browser (or use Live Server on port 5500).

---

## Deployment on Render

This project includes a `render.yaml` Blueprint and a `Dockerfile` for instant, one-click deployment on [Render](https://render.com).

### Steps to Deploy:
1. Push this repository to GitHub or GitLab.
2. Go to the [Render Dashboard](https://dashboard.render.com).
3. Click **New** > **Blueprint** and connect your repository.
4. Render will automatically read `render.yaml`, provision a Managed PostgreSQL/MongoDB database (or connect via `MONGODB_URI`), build the Docker container, and deploy your full-stack app live!

---

## Features

- **Live Marathi News Feed:** Real-time updates categorized into Local (पेठ वडगाव, छत्रपती शिवाजी महाराज चौक, कोल्हापूर), Politics, Agriculture, Weather, and Sports.
- **Admin Dashboard:** Secure login for editors and reporters to publish breaking news and manage users.
- **Automated Scraper:** Automatically fetches and categorizes regional news updates.
- **Mobile Optimized:** Designed for smooth reading across smartphones, tablets, and desktops.
