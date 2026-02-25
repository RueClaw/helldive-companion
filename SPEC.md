# Helldive Companion — Helldivers 2 Dashboard

## Overview
A real-time companion dashboard for Helldivers 2 players. Combines galactic war data with Steam profile info to give players a personalized war room.

## Architecture
- **Backend:** FastAPI (Python)
- **Frontend:** Single-page app, vanilla HTML/CSS/JS
- **No build step**
- **Data sources:**
  - Helldivers 2 Community API: `https://api.helldivers2.dev`
  - Steam Web API: `https://api.steampowered.com`

## Data Sources

### Helldivers 2 Community API (no auth needed)
- `GET /api/v1/war` — Current war info
- `GET /api/v1/planets` — All planets with status
- `GET /api/v1/campaigns` — Active campaigns
- `GET /api/v1/dispatches` — In-game news/dispatches
- `GET /api/v1/assignments` — Major orders
- `GET /api/v1/statistics` — Global war statistics

### Steam Web API (needs API key)
- `ISteamUser/GetPlayerSummaries` — Player profile, avatar, online status, currently playing
- `ISteamUser/GetFriendList` — Friends list
- `ISteamUserStats/GetPlayerAchievements` — Achievement progress (appid: 553850)
- `ISteamUserStats/GetGlobalAchievementPercentagesForApp` — Global achievement %

## Features

### 1. Galactic War Map (main view)
- Visual representation of the galaxy with planets
- Color-coded by faction (Terminids=orange, Automatons=red, Illuminate=purple, Liberated=blue)
- Planet liberation progress bars
- Active campaign indicators
- Player count per planet
- Click planet for details

### 2. Major Orders & Dispatches
- Current major order with progress
- Recent dispatches (in-game news)
- Countdown timers for active orders

### 3. War Statistics
- Total players online
- Missions completed/failed (global)
- Kills by enemy type
- Bullets fired, deaths, friendly fire stats

### 4. Steam Profile Integration
- Enter your Steam ID or vanity URL
- Shows: avatar, playtime, current status
- Achievement progress — completed vs total, % vs global averages
- Achievement hunter: which ones you're missing + how rare they are

### 5. Friends Tracker
- Shows which friends own HD2
- Who's currently playing
- Who's online (in any game)
- Sort by "last played HD2"

### 6. Screenshot Stats (manual entry)
- Simple form to log post-mission stats manually
- Fields: mission type, difficulty, kills, deaths, samples, success/fail
- Charts over time showing personal trends
- Stored in browser localStorage (no server-side storage needed)

## Design
- **Theme:** Dark military/sci-fi aesthetic matching HD2's vibe
- **Colors:** Deep navy (#0a0e1a), yellow accents (#f5c518), red alerts (#e63946)
- **Font:** Monospace for data, sans-serif for headers
- **Responsive** — works on phone for quick checks while gaming

## Config
- `STEAM_API_KEY` — Steam Web API key (get from https://steamcommunity.com/dev/apikey)
- `HD2_API_BASE` — Helldivers 2 API base URL (default: https://api.helldivers2.dev)
- Port: 8889

## Important Notes
- Cache API responses (HD2 API rate limits aren't strict but be respectful — cache 30s-1min)
- Steam API key should NOT be exposed to frontend — proxy all Steam calls through backend
- The HD2 API data updates every few minutes, not real-time
- App ID for Helldivers 2 on Steam: 553850
