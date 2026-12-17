# Zenova - Hindi Anime Discovery & Watching Platform

![Zenova Banner](https://via.placeholder.com/1200x400/090909/FF8A00?text=Zenova)

## 🎬 Overview

**Zenova** is a Hindi-dubbed anime discovery and watching platform where users can discover anime, browse seasons and episodes, and watch authorised YouTube videos directly inside the website.

- **Brand**: ZENOVA
- **Status**: Free during initial launch
- **Target**: Hindi-dubbed anime fans
- **Deployment**: Ready for Render.com

## 📺 Features

### Discover Anime
- Browse anime by genre, status, popularity
- Search by anime name
- Filter by language (Hindi only)

### Watch Episodes
- Select season and episode
- Load directly into embedded YouTube player
- Previous/Next episode navigation
- Continue watching from where you left off

### User Features
- **Signup / Login**: JWT-based authentication
- **My List**: Save favourite anime
- **Watch History**: Track watched episodes
- **Profile**: View statistics and account settings

### Admin Dashboard
- Add / edit / delete anime
- Add seasons and episodes
- Approve / reject YouTube videos
- Verify Hindi language permission
- View registered users and statistics
- Configure authorised channels and review automated YouTube discovery

### Design Highlights
- Matte black interface (`#090909`)
- Electric orange accents (`#FF8A00`)
- Golden-yellow highlights (`#FFC400`)
- Rounded cards with subtle borders
- Smooth transitions and hover animations
- Lucide React icons throughout
- Mobile-responsive layout

## 🚀 Quick Start

### Prerequisites
- Node.js (v18+)
- MongoDB Atlas account
- YouTube Data API v3 key

### Installation

Install frontend and backend dependencies separately:

```bash
cd server
npm install

cd ../client
npm install
```

From the project root, `npm start` starts the backend, `npm run dev` starts the
frontend, `npm run build` builds the frontend, and `npm test` runs backend
tests.

Create `server/.env` with the backend settings below, then start the backend
and frontend in separate terminals:

```bash
# Terminal 1
cd server
npm start

# Terminal 2
cd client
npm run dev
```

The backend listens on **http://localhost:5000** and the Vite frontend on
**http://localhost:3000**.

### Environment

Required in `server/.env`:

```dotenv
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=use_a_long_random_secret
```

The only Superadmin email is `hellobidhan3@gmail.com`. At startup, the backend
promotes that existing account (if present) and demotes every other
`SUPERADMIN` account to `USER`; existing `ADMIN` accounts are unchanged. The
backend also checks the email on every authenticated request, so stored or
stale roles cannot grant another email Superadmin access. Public registration
cannot claim the reserved address, and admin role management can assign only
`USER` or `ADMIN`.

If the designated account does not exist, run `npm --prefix server run
setup:superadmin` in an interactive terminal. The command creates it only after
you choose and confirm a password, or verifies the existing account password
before assigning the role. Never place the password in a command argument or
commit it to a file.

YouTube discovery requires `YOUTUBE_API_KEY`. An administrator configures
channel IDs, rights status, territory, permitted content, and optional expiry at
`/admin/discovery`. Only active channels with verified, unexpired permissions
are scanned. Scans read each eligible channel's uploads playlist and retrieve
video details in batches. `YOUTUBE_SCAN_INTERVAL_MINUTES` controls the
scan interval (minimum 30 minutes; default 360), and
`YOUTUBE_SCAN_MAX_VIDEOS_PER_CHANNEL` sets the per-channel batch size (maximum
50; default 50). Discovery creates unpublished candidate records only. Anime titles are
extracted from video, description, playlist, and channel metadata. Explicit
season and episode markers are used when available; uncertain or incomplete
matches remain visible for Superadmin correction in Auto Discovery. New anime
records are drafts, and discovered episodes remain pending and unpublished.
The Admin Dashboard's YouTube search stores results by unique YouTube video ID.
Rights and episode identity must be verified before an episode can be approved
and published.

To reprocess existing video records without deleting data or changing their
approval/publication states, run:

```bash
npm --prefix server run reprocess:video-metadata
```

The command uses the configured `MONGODB_URI`, can be run repeatedly, and
reports matching Classroom of the Elite records and their statuses. It fills
missing metadata and anime relationships and only creates pending,
unpublished anime episode entries when both season and episode numbers are
known. It also marks unreferenced duplicate/noisy pending anime drafts as
rejected without deleting their records or episode data.

An empty `videos` collection is expected until either an administrator runs
YouTube search from `/admin` or an eligible channel is configured and scanned.
Check the Auto Discovery page's latest scan/error details, confirm
`YOUTUBE_API_KEY` is set in the backend environment, and run
`npm --prefix server run diagnose:youtube` to test the YouTube API without
writing to MongoDB.

Set `PORT` to override the backend's default port of `5000`. Set `CLIENT_URL`
to the frontend origin (or comma-separated origins) when deploying; local
development origins on ports `3000` and `5173` are allowed. If the frontend
must use a different backend host, set `VITE_API_URL` in the client environment
(default: `http://localhost:5000`).

## 📁 Project Structure

```
zenova/
├── .gitignore               # Ignores .env, dist/, node_modules/
├── package.json             # Root convenience scripts
├── server/                  # Backend
│   ├── .env                 # Local backend configuration; never commit secrets
│   ├── index.js             # Express server and MongoDB startup
│   ├── models/              # Mongoose schemas
│   ├── routes/              # User, anime, video, and admin APIs
│   ├── services/            # YouTube API and scheduled discovery
│   ├── middleware/          # Authentication and role checks
│   └── package.json
└── client/                  # Frontend
    ├── vite.config.js
    ├── index.html
    ├── public/              # PWA manifest, offline page, service worker, and icons
    ├── src/
    │   ├── App.jsx          # React routes and layout
    │   ├── pages/
    │   ├── components/
    │   └── services/        # Backend API client
    └── package.json
```

The current application uses `server/index.js` and the `server/` package. Older
root-level backend files are legacy copies and are not used by these commands.

## 🎮 Usage

### Browsing
- Visit **/** for homepage with featured anime, trending, popular Hindi dubs
- Use **/anime/:id** to browse seasons and episodes
- Use **/search** to search by anime name
- Use **/genres/:category** to filter by genre

### Watching
- Click "Watch Now" on any anime card
- Select season and episode number
- Episode loads into embedded YouTube player
- Use player controls or prev/next episode buttons

### Managing Your Account
- **Signup**: Register with username, email, password
- **Login**: Access my list, history, profile
- **My List**: Heart icon on anime details to save favourites
- **History**: Track recently watched anime

### Admin (protected)
- Route: **/admin**
- Admins can manage anime/episodes and review YouTube candidates.
- Only Superadmins can manage users, change roles, and view user statistics.
- All administrative API actions require backend authorization.
- Registration creates a regular user. To bootstrap the first trusted
  Superadmin, use the interactive `npm --prefix server run setup:superadmin`
  command described above. Do not assign Superadmin directly in MongoDB.

### Empty catalogue

The catalogue is populated from published anime documents in MongoDB. A scan
can create real anime metadata and pending episodes from videos on configured
channels when season and episode markers are explicit. New records remain
unpublished until administrators verify source rights and episode identity.
No sample anime or video data is seeded automatically.

## 📦 Deployment

### Render.com (Recommended)

1. **Backend Service**:
   - New Web Service → GitHub repo
   - Root Directory: `server`
   - Build: `npm install`
   - Start: `node index.js`
   - Env vars: `MONGODB_URI`, `JWT_SECRET`, `YOUTUBE_API_KEY`, `CLIENT_URL`

2. **Frontend Service**:
   - New Static Site → GitHub repo
   - Root Directory: `client`
   - Build: `npm run build`
   - Publish: `dist`
   - Env var: `VITE_API_URL` = your backend URL
   - Add a rewrite `/*` → `/index.html` so direct React Router URLs and
     standalone app navigation resolve to the frontend shell.

3. **Domain**: Add custom domain, enable HTTPS

### Render Free Tier Notes
- 750 hours/month free
- MongoDB Atlas free tier (512MB)
- Suitable for initial launch
- Upgrade when traffic increases

## 🔐 Security

- `.env` is in `.gitignore` — never commit secrets
- JWT secrets must be strong and random
- YouTube API key restricted to your domains
- Passwords hashed with bcrypt (10 salt rounds)
- CORS configured for production domains
- Input validation on all API endpoints

## 📱 Responsive Design

- **Desktop**: Fixed 250px sidebar, content area to the right
- **Mobile**: Full-width layout, hamburger or auto-hide sidebar
- No horizontal scrolling, no overlapping elements
- All icons and text scale appropriately
- iOS safe areas are respected in standalone mode

## 📲 Install Zenova

The production frontend is an installable Progressive Web App. Deploy the
Render Static Site over HTTPS (as configured above); the service worker is
registered only in production. It caches the application shell and static
build assets, but never API responses, authenticated/private data, or video.
When offline, previously cached app files may open and Zenova explains that
streaming requires an internet connection. Episodes are not available offline.

- **Windows / supported desktop browsers**: Open the HTTPS site in Edge or
  Chrome and select the install icon in the address bar, or use **Install
  Zenova** in the site header when the browser offers installation.
- **Android**: Open the HTTPS site in Chrome and tap **Install Zenova** when
  offered, or use the browser menu and choose **Install app** / **Add to Home
  screen**.
- **iPhone / iPad**: Open the site in Safari, tap **Install** in the header for
  instructions, then use Share → **Add to Home Screen** → **Add**.

## 🆕 Version Roadmap (Future)

- [ ] User comments and reviews
- [ ] Playlist creation
- [ ] Advanced search (release year, multiple genres)
- [ ] Watch party feature
- [ ] Language selection beyond Hindi
- [ ] Mobile apps (iOS/Android)
- [ ] Premium features (optional future)

---

**Zenova** — Discover anime. Watch Hindi dubs. Enjoy the story.

*Free during initial launch. No subscription fees.*