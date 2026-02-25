import os
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

load_dotenv()

STEAM_API_KEY = os.getenv("STEAM_API_KEY", "")
HD2_API_BASE = os.getenv("HD2_API_BASE", "https://api.helldivers2.dev")
STEAM_API_BASE = "https://api.steampowered.com"
HD2_APP_ID = "553850"

app = FastAPI(title="Helldive Companion")

# --- Simple in-memory cache ---
_cache: dict[str, tuple[float, any]] = {}


def cache_get(key: str, max_age: float = 30.0):
    if key in _cache:
        ts, data = _cache[key]
        if time.time() - ts < max_age:
            return data
    return None


def cache_set(key: str, data):
    _cache[key] = (time.time(), data)


http = httpx.AsyncClient(timeout=15.0)


# --- HD2 API proxy endpoints ---
async def hd2_proxy(path: str, cache_secs: float = 30.0):
    cached = cache_get(f"hd2:{path}", cache_secs)
    if cached is not None:
        return cached
    url = f"{HD2_API_BASE}{path}"
    try:
        resp = await http.get(url, headers={
            "Accept": "application/json",
            "X-Super-Client": "helldive-companion",
            "X-Super-Contact": "rue@bluesun.net",
        })
        resp.raise_for_status()
        data = resp.json()
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"HD2 API error: {e}")
    cache_set(f"hd2:{path}", data)
    return data


@app.get("/api/war")
async def war():
    return await hd2_proxy("/api/v1/war")


@app.get("/api/planets")
async def planets():
    return await hd2_proxy("/api/v1/planets", 45.0)


@app.get("/api/campaigns")
async def campaigns():
    return await hd2_proxy("/api/v1/campaigns")


@app.get("/api/dispatches")
async def dispatches():
    return await hd2_proxy("/api/v1/dispatches", 60.0)


@app.get("/api/assignments")
async def assignments():
    return await hd2_proxy("/api/v1/assignments", 60.0)


@app.get("/api/statistics")
async def statistics():
    """Aggregate global statistics from all planet data."""
    cached = cache_get("aggregated_stats", 30.0)
    if cached is not None:
        return cached
    planet_data = await hd2_proxy("/api/v1/planets", 45.0)
    totals = {
        "playerCount": 0, "missionsWon": 0, "missionsLost": 0,
        "missionTime": 0, "terminidKills": 0, "automatonKills": 0,
        "illuminateKills": 0, "bulletsFired": 0, "bulletsHit": 0,
        "timePlayed": 0, "deaths": 0, "revives": 0, "friendlies": 0,
    }
    for p in planet_data:
        s = p.get("statistics") or {}
        for key in totals:
            totals[key] += s.get(key, 0)
    totals["kills"] = totals["terminidKills"] + totals["automatonKills"] + totals["illuminateKills"]
    if totals["missionsWon"] + totals["missionsLost"] > 0:
        totals["missionSuccessRate"] = round(
            totals["missionsWon"] / (totals["missionsWon"] + totals["missionsLost"]) * 100, 2
        )
    if totals["bulletsHit"] and totals["bulletsFired"]:
        totals["accuracy"] = round(totals["bulletsHit"] / totals["bulletsFired"] * 100, 2)
    cache_set("aggregated_stats", totals)
    return totals


# --- Steam API proxy endpoints ---
async def steam_api(interface: str, method: str, params: dict, cache_secs: float = 60.0):
    if not STEAM_API_KEY:
        raise HTTPException(status_code=500, detail="Steam API key not configured")
    cache_key = f"steam:{interface}/{method}:{sorted(params.items())}"
    cached = cache_get(cache_key, cache_secs)
    if cached is not None:
        return cached
    params["key"] = STEAM_API_KEY
    url = f"{STEAM_API_BASE}/{interface}/{method}/v0002/"
    try:
        resp = await http.get(url, params=params)
        resp.raise_for_status()
        data = resp.json()
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Steam API error: {e}")
    cache_set(cache_key, data)
    return data


@app.get("/api/steam/player")
async def steam_player(steamid: str = Query(...)):
    data = await steam_api("ISteamUser", "GetPlayerSummaries", {"steamids": steamid})
    return data.get("response", {})


@app.get("/api/steam/friends")
async def steam_friends(steamid: str = Query(...)):
    data = await steam_api("ISteamUser", "GetFriendList", {"steamid": steamid, "relationship": "friend"})
    return data.get("friendslist", {})


@app.get("/api/steam/achievements")
async def steam_achievements(steamid: str = Query(...)):
    data = await steam_api(
        "ISteamUserStats", "GetPlayerAchievements",
        {"steamid": steamid, "appid": HD2_APP_ID},
    )
    return data.get("playerstats", {})


@app.get("/api/steam/global-achievements")
async def steam_global_achievements():
    data = await steam_api(
        "ISteamUserStats", "GetGlobalAchievementPercentagesForApp",
        {"gameid": HD2_APP_ID},
        cache_secs=300.0,
    )
    return data.get("achievementpercentages", {})


@app.get("/api/steam/friends-summaries")
async def steam_friends_summaries(steamids: str = Query(...)):
    """Get player summaries for multiple steam IDs (comma-separated, max 100)."""
    data = await steam_api("ISteamUser", "GetPlayerSummaries", {"steamids": steamids})
    return data.get("response", {})


# --- Static files ---
static_dir = Path(__file__).parent / "static"


@app.get("/")
async def index():
    return FileResponse(static_dir / "index.html")


app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="0.0.0.0", port=8889, reload=True)
