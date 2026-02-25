/* ============================================================
   HELLDIVE COMPANION — Frontend Application
   ============================================================ */

// ---- State ----
const state = {
  planets: [],
  campaigns: [],
  steamId: localStorage.getItem('hd2_steamid') || '',
  missionLog: JSON.parse(localStorage.getItem('hd2_missions') || '[]'),
  activeFaction: 'all',
  friendFilter: 'all',
};

// ---- Helpers ----
async function api(path) {
  const resp = await fetch(path);
  if (!resp.ok) throw new Error(`API error: ${resp.status}`);
  return resp.json();
}

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }

function fmt(n) {
  if (n == null) return '--';
  return Number(n).toLocaleString();
}

function fmtCompact(n) {
  if (n == null) return '--';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toString();
}

function timeAgo(isoStr) {
  if (!isoStr) return '';
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + 'm ago';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + 'h ago';
  return Math.floor(hrs / 24) + 'd ago';
}

function cleanDispatch(text) {
  if (!text) return '';
  // HD2 dispatch format uses <i=N>text</i> for emphasis
  return text.replace(/<i=\d+>/g, '<strong>').replace(/<\/i>/g, '</strong>');
}

function countdown(isoStr) {
  if (!isoStr) return '';
  const diff = new Date(isoStr).getTime() - Date.now();
  if (diff <= 0) return 'EXPIRED';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `${h}h ${m}m remaining`;
}

function ownerFaction(planet) {
  if (!planet) return 'Humans';
  const owner = planet.currentOwner || planet.owner;
  if (typeof owner === 'string') return owner;
  if (owner && owner.name) return owner.name;
  return 'Humans';
}

function liberation(planet) {
  if (!planet) return 0;
  if (planet.liberation != null) return planet.liberation;
  if (planet.maxHealth > 0) return ((1 - planet.health / planet.maxHealth) * 100);
  return 0;
}

// Map faction names for display/filtering consistency
const FACTION_DISPLAY = {
  'Humans': 'Humans',
  'Terminids': 'Terminids',
  'Automaton': 'Automatons',
  'Automatons': 'Automatons',
  'Illuminate': 'Illuminate',
};
function normFaction(f) { return FACTION_DISPLAY[f] || f; }

// ---- Tab Navigation ----
$$('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('.nav-tab').forEach(t => t.classList.remove('active'));
    $$('.tab-panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    $(`#${tab.dataset.tab}`).classList.add('active');
  });
});

// ---- 1. GALACTIC WAR MAP (Canvas Galaxy Map) ----

const galaxy = {
  canvas: null,
  ctx: null,
  wrap: null,
  // Camera / transform
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  // Interaction
  dragging: false,
  dragStartX: 0,
  dragStartY: 0,
  dragOffsetX: 0,
  dragOffsetY: 0,
  hoveredPlanet: null,
  selectedPlanet: null,
  // Star field (generated once)
  stars: [],
  // Computed planet positions (screen-space cache)
  planetScreenPos: [],
  // Max player count for sizing
  maxPlayers: 1,
};

const FACTION_COLORS = {
  'Humans': '#3498db',
  'Terminids': '#e67e22',
  'Automatons': '#e63946',
  'Illuminate': '#9b59b6',
};
const FACTION_GLOW = {
  'Humans': 'rgba(52, 152, 219, 0.35)',
  'Terminids': 'rgba(230, 126, 34, 0.35)',
  'Automatons': 'rgba(230, 57, 70, 0.35)',
  'Illuminate': 'rgba(155, 89, 182, 0.35)',
};

function lightenColor(hex, amount) {
  const r = Math.min(255, parseInt(hex.slice(1, 3), 16) + amount);
  const g = Math.min(255, parseInt(hex.slice(3, 5), 16) + amount);
  const b = Math.min(255, parseInt(hex.slice(5, 7), 16) + amount);
  return `rgb(${r},${g},${b})`;
}
function darkenColor(hex, amount) {
  const r = Math.max(0, parseInt(hex.slice(1, 3), 16) - amount);
  const g = Math.max(0, parseInt(hex.slice(3, 5), 16) - amount);
  const b = Math.max(0, parseInt(hex.slice(5, 7), 16) - amount);
  return `rgb(${r},${g},${b})`;
}

function initGalaxyMap() {
  galaxy.canvas = $('#galaxyCanvas');
  galaxy.ctx = galaxy.canvas.getContext('2d');
  galaxy.wrap = $('#galaxyMapWrap');

  // Generate nebula blobs
  galaxy.nebulae = [];
  for (let i = 0; i < 8; i++) {
    galaxy.nebulae.push({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 0.15 + 0.08,
      color: ['rgba(52,152,219,', 'rgba(155,89,182,', 'rgba(230,126,34,', 'rgba(230,57,70,'][Math.floor(Math.random() * 4)],
      opacity: Math.random() * 0.03 + 0.01,
    });
  }

  // Generate star field
  galaxy.stars = [];
  for (let i = 0; i < 900; i++) {
    galaxy.stars.push({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.2 + 0.3,
      brightness: Math.random() * 0.5 + 0.2,
      twinkleSpeed: Math.random() * 0.002 + 0.001,
      twinkleOffset: Math.random() * Math.PI * 2,
    });
  }

  // Mouse/touch events
  galaxy.canvas.addEventListener('mousedown', onGalaxyMouseDown);
  galaxy.canvas.addEventListener('mousemove', onGalaxyMouseMove);
  galaxy.canvas.addEventListener('mouseup', onGalaxyMouseUp);
  galaxy.canvas.addEventListener('mouseleave', onGalaxyMouseLeave);
  galaxy.canvas.addEventListener('wheel', onGalaxyWheel, { passive: false });
  galaxy.canvas.addEventListener('click', onGalaxyClick);
  galaxy.canvas.addEventListener('dblclick', onGalaxyDblClick);

  // Touch support
  galaxy.canvas.addEventListener('touchstart', onGalaxyTouchStart, { passive: false });
  galaxy.canvas.addEventListener('touchmove', onGalaxyTouchMove, { passive: false });
  galaxy.canvas.addEventListener('touchend', onGalaxyTouchEnd);

  // Zoom controls
  $('#zoomIn').addEventListener('click', () => { galaxy.zoom = Math.min(galaxy.zoom * 1.3, 15); drawGalaxy(); });
  $('#zoomOut').addEventListener('click', () => { galaxy.zoom = Math.max(galaxy.zoom / 1.3, 0.3); drawGalaxy(); });
  $('#zoomReset').addEventListener('click', () => { galaxy.zoom = 1; galaxy.offsetX = 0; galaxy.offsetY = 0; drawGalaxy(); });

  // Detail panel close
  $('#detailPanelClose').addEventListener('click', () => {
    $('#planetDetailPanel').classList.remove('open');
    galaxy.selectedPlanet = null;
    drawGalaxy();
  });

  // Resize
  window.addEventListener('resize', () => { sizeGalaxyCanvas(); drawGalaxy(); });
  sizeGalaxyCanvas();
}

function sizeGalaxyCanvas() {
  const wrap = galaxy.wrap;
  const dpr = window.devicePixelRatio || 1;
  galaxy.canvas.width = wrap.clientWidth * dpr;
  galaxy.canvas.height = wrap.clientHeight * dpr;
  galaxy.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Convert planet API x,y to screen coordinates
function planetToScreen(px, py) {
  const w = galaxy.wrap.clientWidth;
  const h = galaxy.wrap.clientHeight;
  const cx = w / 2;
  const cy = h / 2;
  // Scale factor: fit all planets with padding
  const scale = galaxy.mapScale * galaxy.zoom;
  const sx = cx + (px * scale) + galaxy.offsetX;
  const sy = cy + (-py * scale) + galaxy.offsetY; // flip y so positive is up
  return [sx, sy];
}

function screenToPlanet(sx, sy) {
  const w = galaxy.wrap.clientWidth;
  const h = galaxy.wrap.clientHeight;
  const cx = w / 2;
  const cy = h / 2;
  const scale = galaxy.mapScale * galaxy.zoom;
  const px = (sx - cx - galaxy.offsetX) / scale;
  const py = -(sy - cy - galaxy.offsetY) / scale;
  return [px, py];
}

function computeMapScale() {
  if (!state.planets.length) return;
  const w = galaxy.wrap.clientWidth;
  const h = galaxy.wrap.clientHeight;
  // Find bounding box of all planet positions
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of state.planets) {
    const pos = p.position;
    if (!pos) continue;
    if (pos.x < minX) minX = pos.x;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.y < minY) minY = pos.y;
    if (pos.y > maxY) maxY = pos.y;
  }
  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;
  // Use 85% of viewport, leave padding
  galaxy.mapScale = Math.min((w * 0.85) / rangeX, (h * 0.85) / rangeY);

  // Compute max player count for dot sizing
  galaxy.maxPlayers = 1;
  for (const p of state.planets) {
    const pc = p.statistics?.playerCount || 0;
    if (pc > galaxy.maxPlayers) galaxy.maxPlayers = pc;
  }
}

function getPlanetRadius(planet) {
  const players = planet.statistics?.playerCount || 0;
  if (players === 0) return 4;
  // Small core, big glow — planets are dots, auras are the show
  return 4 + Math.sqrt(players / galaxy.maxPlayers) * 10;
}

function drawGalaxy() {
  const ctx = galaxy.ctx;
  const w = galaxy.wrap.clientWidth;
  const h = galaxy.wrap.clientHeight;
  const now = performance.now();

  ctx.clearRect(0, 0, w, h);

  // Dark space background
  const bgGrad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
  bgGrad.addColorStop(0, '#080e1c');
  bgGrad.addColorStop(0.5, '#050a14');
  bgGrad.addColorStop(1, '#020408');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Nebula clouds
  for (const neb of (galaxy.nebulae || [])) {
    const nx = neb.x * w;
    const ny = neb.y * h;
    const nr = neb.r * Math.max(w, h);
    const nebGrad = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
    nebGrad.addColorStop(0, neb.color + neb.opacity + ')');
    nebGrad.addColorStop(0.5, neb.color + (neb.opacity * 0.4) + ')');
    nebGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = nebGrad;
    ctx.beginPath();
    ctx.arc(nx, ny, nr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Star field
  for (const star of galaxy.stars) {
    const twinkle = 0.5 + 0.5 * Math.sin(now * star.twinkleSpeed + star.twinkleOffset);
    const alpha = star.brightness * twinkle;
    ctx.fillStyle = `rgba(200, 215, 240, ${alpha})`;
    ctx.beginPath();
    ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!state.planets.length) {
    ctx.fillStyle = '#3d4f6f';
    ctx.font = '14px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText('LOADING GALACTIC DATA...', w / 2, h / 2);
    return;
  }

  const campaignPlanetIds = new Set(state.campaigns.map(c => (c.planet && c.planet.index) ?? c.planetIndex));

  // Apply faction filter
  const visiblePlanets = state.activeFaction === 'all'
    ? state.planets
    : state.planets.filter(p => normFaction(ownerFaction(p)) === state.activeFaction);

  const visibleSet = new Set(visiblePlanets.map(p => p.index));

  // Build index map for waypoints
  const planetByIndex = {};
  for (const p of state.planets) planetByIndex[p.index] = p;

  // Draw supply lines (waypoints)
  ctx.lineWidth = 1;
  for (const p of state.planets) {
    if (!p.waypoints || !p.position) continue;
    const [sx, sy] = planetToScreen(p.position.x, p.position.y);
    for (const wpIdx of p.waypoints) {
      const wp = planetByIndex[wpIdx];
      if (!wp || !wp.position) continue;
      // Only draw if at least one endpoint is visible, and avoid drawing same line twice
      if (p.index > wpIdx) continue;
      if (!visibleSet.has(p.index) && !visibleSet.has(wpIdx)) continue;
      const [ex, ey] = planetToScreen(wp.position.x, wp.position.y);
      // Color supply lines by faction of the endpoints
      const pFaction = normFaction(ownerFaction(p));
      const wpFaction = normFaction(ownerFaction(wp));
      let lineColor;
      if (pFaction === wpFaction) {
        const colors = {humans: 'rgba(70,130,230,0.5)', terminids: 'rgba(230,160,50,0.5)', automaton: 'rgba(200,60,60,0.5)', illuminate: 'rgba(150,80,200,0.5)'};
        lineColor = colors[pFaction] || 'rgba(100,120,160,0.4)';
      } else {
        lineColor = 'rgba(200,200,100,0.5)'; // contested — yellow
      }
      // Glow line underneath
      ctx.save();
      ctx.strokeStyle = lineColor.replace('0.5)', '0.15)');
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
      // Bright core line
      ctx.strokeStyle = lineColor;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
  }

  // Cache screen positions & draw planets
  galaxy.planetScreenPos = [];
  for (const p of visiblePlanets) {
    if (!p.position) continue;
    const [sx, sy] = planetToScreen(p.position.x, p.position.y);
    const faction = normFaction(ownerFaction(p));
    const r = getPlanetRadius(p);
    const color = FACTION_COLORS[faction] || '#666';
    const glow = FACTION_GLOW[faction] || 'rgba(100,100,100,0.3)';
    const isCampaign = campaignPlanetIds.has(p.index);
    const isHovered = galaxy.hoveredPlanet === p.index;
    const isSelected = galaxy.selectedPlanet === p.index;

    galaxy.planetScreenPos.push({ planet: p, sx, sy, r, faction });

    const pulse = 0.5 + 0.5 * Math.sin(now * 0.003 + p.index);

    // Massive outer ambient glow for ALL planets
    ctx.beginPath();
    const ambientR = r * 4 + 20 + pulse * 12;
    const ambGrad = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, ambientR);
    ambGrad.addColorStop(0, glow.replace('0.35', '0.4'));
    ambGrad.addColorStop(0.3, glow.replace('0.35', '0.15'));
    ambGrad.addColorStop(0.6, glow.replace('0.35', '0.05'));
    ambGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = ambGrad;
    ctx.arc(sx, sy, ambientR, 0, Math.PI * 2);
    ctx.fill();

    // Second softer bloom layer
    ctx.beginPath();
    const bloomR = r * 2.5 + 10 + pulse * 6;
    const bloomGrad = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, bloomR);
    bloomGrad.addColorStop(0, glow.replace('0.35', '0.5'));
    bloomGrad.addColorStop(0.5, glow.replace('0.35', '0.12'));
    bloomGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = bloomGrad;
    ctx.arc(sx, sy, bloomR, 0, Math.PI * 2);
    ctx.fill();

    // Extra intense glow for campaigns / selected
    if (isCampaign || isSelected) {
      ctx.beginPath();
      const glowR = r * 5 + (isSelected ? 30 : 24) + pulse * 10;
      const grad = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, glowR);
      grad.addColorStop(0, isSelected ? 'rgba(245, 197, 24, 0.6)' : glow.replace('0.35', '0.55'));
      grad.addColorStop(0.3, isSelected ? 'rgba(245, 197, 24, 0.2)' : glow.replace('0.35', '0.18'));
      grad.addColorStop(0.6, isSelected ? 'rgba(245, 197, 24, 0.05)' : glow.replace('0.35', '0.04'));
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing ring for campaigns
      if (isCampaign) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 8 + pulse * 12, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(230, 57, 70, ${0.3 + pulse * 0.4})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Planet dot with gradient for 3D-ish look
    const drawR = isHovered ? r + 3 : r;
    const planetGrad = ctx.createRadialGradient(sx - drawR * 0.3, sy - drawR * 0.3, drawR * 0.1, sx, sy, drawR);
    planetGrad.addColorStop(0, lightenColor(color, 40));
    planetGrad.addColorStop(0.7, color);
    planetGrad.addColorStop(1, darkenColor(color, 30));
    ctx.beginPath();
    ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
    ctx.fillStyle = planetGrad;
    ctx.fill();

    // Bright rim on hovered/selected
    if (isHovered || isSelected) {
      ctx.strokeStyle = isSelected ? 'rgba(245, 197, 24, 0.8)' : 'rgba(255,255,255,0.7)';
      ctx.lineWidth = isHovered ? 2 : 1.5;
      ctx.stroke();
    }
    // Subtle border ring on campaign planets
    if (isCampaign && !isHovered && !isSelected) {
      ctx.strokeStyle = `rgba(230,57,70,${0.4 + pulse * 0.3})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Labels for big planets or hovered/selected, or at high zoom
    const showLabel = isHovered || isSelected || isCampaign || (galaxy.zoom > 1.5 && r > 4) || (galaxy.zoom > 3);
    if (showLabel) {
      const labelSize = isHovered || isSelected ? 12 : (isCampaign ? 10 : 9);
      ctx.save();
      if (isHovered || isSelected) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 8;
      }
      ctx.fillStyle = isHovered || isSelected ? '#fff' : (isCampaign ? 'rgba(230, 220, 200, 0.85)' : 'rgba(200, 214, 229, 0.7)');
      ctx.font = `${isSelected ? 'bold ' : ''}${labelSize}px 'Courier New', monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(p.name || '', sx, sy - drawR - 6);
      ctx.restore();
    }
  }

  // Draw Super Earth marker at center — glowy concentric rings
  const [seX, seY] = planetToScreen(0, 0);
  const sePulse = 0.5 + 0.5 * Math.sin(now * 0.002);
  for (let ring = 3; ring >= 1; ring--) {
    const ringR = (12 + ring * 10) * galaxy.zoom;
    ctx.beginPath();
    ctx.arc(seX, seY, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(245, 197, 24, ${0.06 + sePulse * 0.04})`;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  // Core glow
  const seGlow = ctx.createRadialGradient(seX, seY, 0, seX, seY, 15 * galaxy.zoom);
  seGlow.addColorStop(0, `rgba(245, 197, 24, ${0.15 + sePulse * 0.1})`);
  seGlow.addColorStop(1, 'transparent');
  ctx.beginPath();
  ctx.arc(seX, seY, 15 * galaxy.zoom, 0, Math.PI * 2);
  ctx.fillStyle = seGlow;
  ctx.fill();
  ctx.fillStyle = `rgba(245, 197, 24, ${0.5 + sePulse * 0.2})`;
  ctx.font = `${Math.max(9, 10 * galaxy.zoom)}px 'Courier New', monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('⬡ SUPER EARTH', seX, seY + 20 * galaxy.zoom + 14);

  // Request animation frame for star twinkling
  if (!galaxy._rafPending) {
    galaxy._rafPending = true;
    requestAnimationFrame(() => {
      galaxy._rafPending = false;
      drawGalaxy();
    });
  }
}

function zoomToPlanet(planet) {
  if (!planet.position) return;
  const w = galaxy.wrap.clientWidth;
  const h = galaxy.wrap.clientHeight;
  const cx = w / 2;
  const cy = h / 2;
  const targetZoom = Math.max(galaxy.zoom, 4); // zoom to at least 4x
  const targetScale = galaxy.mapScale * targetZoom;
  // Center the planet
  const targetOffsetX = -(planet.position.x * targetScale);
  const targetOffsetY = -(-planet.position.y * targetScale);

  // Animate over ~400ms
  const startZoom = galaxy.zoom;
  const startOffsetX = galaxy.offsetX;
  const startOffsetY = galaxy.offsetY;
  const startTime = performance.now();
  const duration = 400;

  function animateZoom(now) {
    const t = Math.min((now - startTime) / duration, 1);
    // Ease out cubic
    const ease = 1 - Math.pow(1 - t, 3);
    galaxy.zoom = startZoom + (targetZoom - startZoom) * ease;
    galaxy.offsetX = startOffsetX + (targetOffsetX - startOffsetX) * ease;
    galaxy.offsetY = startOffsetY + (targetOffsetY - startOffsetY) * ease;
    if (t < 1) requestAnimationFrame(animateZoom);
  }
  requestAnimationFrame(animateZoom);
}

function findPlanetAtScreen(mx, my) {
  // Search in reverse (top-rendered = last drawn) for hit detection
  for (let i = galaxy.planetScreenPos.length - 1; i >= 0; i--) {
    const { planet, sx, sy, r } = galaxy.planetScreenPos[i];
    const dx = mx - sx;
    const dy = my - sy;
    const hitR = Math.max(r + 3, 8); // minimum clickable area
    if (dx * dx + dy * dy <= hitR * hitR) return planet;
  }
  return null;
}

function onGalaxyMouseDown(e) {
  galaxy.dragging = true;
  galaxy.dragStartX = e.clientX;
  galaxy.dragStartY = e.clientY;
  galaxy.dragOffsetX = galaxy.offsetX;
  galaxy.dragOffsetY = galaxy.offsetY;
}

function onGalaxyMouseMove(e) {
  const rect = galaxy.canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  if (galaxy.dragging) {
    galaxy.offsetX = galaxy.dragOffsetX + (e.clientX - galaxy.dragStartX);
    galaxy.offsetY = galaxy.dragOffsetY + (e.clientY - galaxy.dragStartY);
    // Hide tooltip while dragging
    $('#galaxyTooltip').classList.remove('visible');
    galaxy.hoveredPlanet = null;
    return; // drawGalaxy runs via rAF
  }

  // Hover detection
  const planet = findPlanetAtScreen(mx, my);
  if (planet) {
    galaxy.hoveredPlanet = planet.index;
    galaxy.canvas.style.cursor = 'pointer';
    showGalaxyTooltip(planet, e.clientX, e.clientY);
  } else {
    galaxy.hoveredPlanet = null;
    galaxy.canvas.style.cursor = galaxy.dragging ? 'grabbing' : 'grab';
    $('#galaxyTooltip').classList.remove('visible');
  }
}

function onGalaxyMouseUp() {
  galaxy.dragging = false;
}

function onGalaxyMouseLeave() {
  galaxy.dragging = false;
  galaxy.hoveredPlanet = null;
  $('#galaxyTooltip').classList.remove('visible');
}

function onGalaxyWheel(e) {
  e.preventDefault();
  const rect = galaxy.canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  const oldZoom = galaxy.zoom;
  const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
  galaxy.zoom = Math.max(0.3, Math.min(15, galaxy.zoom * factor));

  // Zoom towards mouse position
  const zoomRatio = galaxy.zoom / oldZoom;
  const cx = galaxy.wrap.clientWidth / 2;
  const cy = galaxy.wrap.clientHeight / 2;
  galaxy.offsetX = mx - cx - zoomRatio * (mx - cx - galaxy.offsetX);
  galaxy.offsetY = my - cy - zoomRatio * (my - cy - galaxy.offsetY);
}

function onGalaxyClick(e) {
  // Only fire if we didn't drag
  const dx = e.clientX - galaxy.dragStartX;
  const dy = e.clientY - galaxy.dragStartY;
  if (Math.abs(dx) > 5 || Math.abs(dy) > 5) return;

  const rect = galaxy.canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const planet = findPlanetAtScreen(mx, my);

  if (planet) {
    galaxy.selectedPlanet = planet.index;
    showPlanetDetailPanel(planet);
    // Smooth zoom into the clicked planet
    zoomToPlanet(planet);
  } else {
    galaxy.selectedPlanet = null;
    $('#planetDetailPanel').classList.remove('open');
  }
}

function onGalaxyDblClick(e) {
  e.preventDefault();
  const rect = galaxy.canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  // Zoom in towards click
  const oldZoom = galaxy.zoom;
  galaxy.zoom = Math.min(galaxy.zoom * 2, 15);
  const zoomRatio = galaxy.zoom / oldZoom;
  const cx = galaxy.wrap.clientWidth / 2;
  const cy = galaxy.wrap.clientHeight / 2;
  galaxy.offsetX = mx - cx - zoomRatio * (mx - cx - galaxy.offsetX);
  galaxy.offsetY = my - cy - zoomRatio * (my - cy - galaxy.offsetY);
}

// Touch support
let lastTouchDist = 0;
function onGalaxyTouchStart(e) {
  if (e.touches.length === 1) {
    galaxy.dragging = true;
    galaxy.dragStartX = e.touches[0].clientX;
    galaxy.dragStartY = e.touches[0].clientY;
    galaxy.dragOffsetX = galaxy.offsetX;
    galaxy.dragOffsetY = galaxy.offsetY;
  } else if (e.touches.length === 2) {
    e.preventDefault();
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    lastTouchDist = Math.sqrt(dx * dx + dy * dy);
  }
}
function onGalaxyTouchMove(e) {
  e.preventDefault();
  if (e.touches.length === 1 && galaxy.dragging) {
    galaxy.offsetX = galaxy.dragOffsetX + (e.touches[0].clientX - galaxy.dragStartX);
    galaxy.offsetY = galaxy.dragOffsetY + (e.touches[0].clientY - galaxy.dragStartY);
  } else if (e.touches.length === 2) {
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (lastTouchDist > 0) {
      const factor = dist / lastTouchDist;
      galaxy.zoom = Math.max(0.3, Math.min(15, galaxy.zoom * factor));
    }
    lastTouchDist = dist;
  }
}
function onGalaxyTouchEnd() {
  galaxy.dragging = false;
  lastTouchDist = 0;
}

function showGalaxyTooltip(planet, clientX, clientY) {
  const tooltip = $('#galaxyTooltip');
  const faction = normFaction(ownerFaction(planet));
  const lib = liberation(planet);
  const players = planet.statistics?.playerCount || 0;
  const color = FACTION_COLORS[faction] || '#999';

  tooltip.innerHTML = `
    <div class="tt-name" style="color:${color}">${planet.name || 'Unknown'}</div>
    <div class="tt-row">Owner: ${faction}</div>
    <div class="tt-row">Players: ${fmtCompact(players)}</div>
    <div class="tt-row">Liberation: ${lib.toFixed(1)}%</div>
    ${planet.sector ? `<div class="tt-row">Sector: ${planet.sector}</div>` : ''}
  `;

  const rect = galaxy.wrap.getBoundingClientRect();
  let tx = clientX - rect.left + 15;
  let ty = clientY - rect.top - 10;
  // Keep tooltip in bounds
  if (tx + 180 > rect.width) tx = clientX - rect.left - 185;
  if (ty + 100 > rect.height) ty = rect.height - 105;
  if (ty < 5) ty = 5;

  tooltip.style.left = tx + 'px';
  tooltip.style.top = ty + 'px';
  tooltip.classList.add('visible');
}

function showPlanetDetailPanel(planet) {
  const faction = normFaction(ownerFaction(planet));
  const s = planet.statistics || {};
  const lib = liberation(planet);
  const totalKills = (s.terminidKills || 0) + (s.automatonKills || 0) + (s.illuminateKills || 0);
  const color = FACTION_COLORS[faction] || '#999';

  $('#planetDetailContent').innerHTML = `
    <h3 style="color:${color}">${planet.name || 'Unknown'}</h3>
    <div class="detail-row"><span class="detail-label">Sector</span><span class="detail-value">${planet.sector || '--'}</span></div>
    <div class="detail-row"><span class="detail-label">Owner</span><span class="detail-value" style="color:${color}">${faction}</span></div>
    <div class="detail-row"><span class="detail-label">Liberation</span><span class="detail-value">${lib.toFixed(2)}%</span></div>
    <div class="detail-row"><span class="detail-label">Health</span><span class="detail-value">${fmt(planet.health)} / ${fmt(planet.maxHealth)}</span></div>
    <div class="detail-row"><span class="detail-label">Players</span><span class="detail-value" style="color:var(--green)">${fmt(s.playerCount)}</span></div>
    <div class="detail-row"><span class="detail-label">Missions Won</span><span class="detail-value">${fmt(s.missionsWon)}</span></div>
    <div class="detail-row"><span class="detail-label">Missions Lost</span><span class="detail-value">${fmt(s.missionsLost)}</span></div>
    <div class="detail-row"><span class="detail-label">Total Kills</span><span class="detail-value">${fmt(totalKills)}</span></div>
    <div class="detail-row"><span class="detail-label">Deaths</span><span class="detail-value">${fmt(s.deaths)}</span></div>
    <div class="detail-row"><span class="detail-label">Friendly Kills</span><span class="detail-value">${fmt(s.friendlies)}</span></div>
    <div class="detail-row"><span class="detail-label">Bullets Fired</span><span class="detail-value">${fmt(s.bulletsFired)}</span></div>
    <div class="detail-row"><span class="detail-label">Accuracy</span><span class="detail-value">${s.accuracy != null ? s.accuracy + '%' : '--'}</span></div>
    ${planet.biome ? `<div class="detail-row"><span class="detail-label">Biome</span><span class="detail-value">${planet.biome.name || '--'}</span></div>` : ''}
    ${planet.hazards && planet.hazards.length ? `<div class="detail-row"><span class="detail-label">Hazards</span><span class="detail-value">${planet.hazards.map(h => h.name).join(', ')}</span></div>` : ''}
  `;
  $('#planetDetailPanel').classList.add('open');
}

// Keep the modal close for backwards compat
$('#planetModalClose').addEventListener('click', () => $('#planetModal').classList.remove('open'));
$('#planetModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) $('#planetModal').classList.remove('open');
});

async function loadWarMap() {
  try {
    const [planets, campaigns] = await Promise.all([
      api('/api/planets'),
      api('/api/campaigns'),
    ]);

    state.planets = planets;
    state.campaigns = campaigns;

    computeMapScale();
    drawGalaxy();
    renderCampaignSidebar();
  } catch (e) {
    const ctx = galaxy.ctx;
    if (ctx) {
      const w = galaxy.wrap.clientWidth;
      const h = galaxy.wrap.clientHeight;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#e63946';
      ctx.font = '14px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText('FAILED TO LOAD WAR DATA: ' + e.message, w / 2, h / 2);
    }
  }
}

// ---- CAMPAIGN SIDEBAR ----
function renderCampaignSidebar() {
  const list = $('#campaignList');
  const countEl = $('#campaignCount');
  
  if (!state.campaigns.length) {
    list.innerHTML = '<div class="hint" style="padding:1rem;text-align:center">No active campaigns</div>';
    countEl.textContent = '0';
    return;
  }

  // Sort campaigns by player count descending
  const sorted = [...state.campaigns].sort((a, b) => {
    const pa = (a.planet?.statistics?.playerCount) || 0;
    const pb = (b.planet?.statistics?.playerCount) || 0;
    return pb - pa;
  });

  countEl.textContent = sorted.length;

  list.innerHTML = sorted.map(c => {
    const p = c.planet || {};
    const faction = normFaction(ownerFaction(p));
    const color = FACTION_COLORS[faction] || '#666';
    const lib = liberation(p);
    const players = p.statistics?.playerCount || 0;
    const isSelected = galaxy.selectedPlanet === p.index;

    return `
      <div class="campaign-item ${isSelected ? 'active' : ''}" data-planet-index="${p.index}">
        <div class="campaign-item-header">
          <span class="faction-dot" style="background:${color}"></span>
          <span class="campaign-item-name">${p.name || 'Unknown'}</span>
          <span class="campaign-item-players">${fmtCompact(players)}</span>
        </div>
        <div class="campaign-item-bar">
          <div class="lib-bar"><div class="lib-fill" style="width:${lib}%;background:${color}"></div></div>
          <span class="lib-pct">${lib.toFixed(1)}%</span>
        </div>
      </div>`;
  }).join('');

  // Click handler
  list.querySelectorAll('.campaign-item').forEach(item => {
    item.addEventListener('click', () => {
      const idx = parseInt(item.dataset.planetIndex);
      const planet = state.planets.find(p => p.index === idx);
      if (planet) {
        galaxy.selectedPlanet = planet.index;
        showPlanetDetailPanel(planet);
        zoomToPlanet(planet);
        renderCampaignSidebar(); // update active state
      }
    });
  });
}

// ---- PLANET SEARCH ----
const searchInput = $('#planetSearchInput');
const searchResults = $('#searchResults');

searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  if (q.length < 2) {
    searchResults.classList.remove('open');
    return;
  }

  const matches = state.planets
    .filter(p => p.name && p.name.toLowerCase().includes(q))
    .slice(0, 10);

  if (matches.length === 0) {
    searchResults.classList.remove('open');
    return;
  }

  searchResults.innerHTML = matches.map(p => {
    const faction = normFaction(ownerFaction(p));
    const color = FACTION_COLORS[faction] || '#666';
    return `<div class="search-result-item" data-planet-index="${p.index}">
      <span class="faction-dot" style="background:${color}"></span>
      <span>${p.name}</span>
    </div>`;
  }).join('');
  searchResults.classList.add('open');

  searchResults.querySelectorAll('.search-result-item').forEach(item => {
    item.addEventListener('click', () => {
      const idx = parseInt(item.dataset.planetIndex);
      const planet = state.planets.find(p => p.index === idx);
      if (planet) {
        galaxy.selectedPlanet = planet.index;
        showPlanetDetailPanel(planet);
        zoomToPlanet(planet);
        searchInput.value = '';
        searchResults.classList.remove('open');
        renderCampaignSidebar();
      }
    });
  });
});

searchInput.addEventListener('blur', () => {
  setTimeout(() => searchResults.classList.remove('open'), 200);
});

searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    searchInput.value = '';
    searchResults.classList.remove('open');
  }
});

// Faction filter buttons
$$('.filter-bar .filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const bar = btn.closest('.filter-bar');
    bar.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeFaction = btn.dataset.faction;
    drawGalaxy();
  });
});

// Initialize galaxy map on DOM ready
initGalaxyMap();

// ---- 2. MAJOR ORDERS & DISPATCHES ----
async function loadOrders() {
  const ordersEl = $('#majorOrders');
  const dispEl = $('#dispatches');
  ordersEl.innerHTML = Array(3).fill('<div class="skeleton skeleton-card"></div>').join('');
  dispEl.innerHTML = Array(3).fill('<div class="skeleton skeleton-card"></div>').join('');

  try {
    const [assignments, dispatches] = await Promise.all([
      api('/api/assignments'),
      api('/api/dispatches'),
    ]);

    if (!assignments || assignments.length === 0) {
      ordersEl.innerHTML = '<div class="hint">No active major orders.</div>';
    } else {
      ordersEl.innerHTML = assignments.map(a => {
        const desc = a.briefing || a.description || a.title || 'Classified';
        const title = a.title || a.briefing?.substring(0, 60) || 'MAJOR ORDER';
        const expiry = a.expiration || a.expiresIn;
        const progress = a.progress || [];
        const tasks = a.tasks || [];

        let progressHtml = '';
        if (tasks.length > 0) {
          progressHtml = tasks.map((t, i) => {
            const current = progress[i] || 0;
            const target = t.values?.[2] || t.valueTypes?.[0] || 1;
            const pct = target > 0 ? Math.min((current / target) * 100, 100) : 0;
            return `
              <div class="order-progress">
                <span class="lib-label">Progress: ${fmtCompact(current)} / ${fmtCompact(target)} (${pct.toFixed(0)}%)</span>
                <div class="lib-bar"><div class="lib-fill" style="width:${pct}%;background:var(--accent)"></div></div>
              </div>`;
          }).join('');
        }

        return `
          <div class="order-card">
            <div class="order-title">${title}</div>
            <div class="order-desc">${desc}</div>
            ${progressHtml}
            ${expiry ? `<div class="order-timer">${countdown(expiry)}</div>` : ''}
          </div>`;
      }).join('');
    }

    if (!dispatches || dispatches.length === 0) {
      dispEl.innerHTML = '<div class="hint">No dispatches available.</div>';
    } else {
      dispEl.innerHTML = dispatches.slice(0, 15).map(d => {
        const msg = cleanDispatch(d.message || d.text || d.content || 'Encrypted transmission');
        const published = d.published || d.created || d.timestamp;
        return `
          <div class="dispatch-card">
            <div class="dispatch-title">DISPATCH #${d.id || '--'}</div>
            <div class="dispatch-desc">${msg}</div>
            ${published ? `<div class="dispatch-time">${timeAgo(published)}</div>` : ''}
          </div>`;
      }).join('');
    }
  } catch (e) {
    ordersEl.innerHTML = `<div class="error-msg">${e.message}</div>`;
    dispEl.innerHTML = '';
  }
}

// ---- 3. WAR STATISTICS ----
async function loadStats() {
  const grid = $('#statsGrid');
  grid.innerHTML = Array(12).fill('<div class="skeleton skeleton-stat"></div>').join('');

  try {
    const data = await api('/api/statistics');
    // The API might return a single object or wrapped
    const s = data.galaxy_stats || data.galaxyStats || data;

    const cards = [
      { label: 'HELLDIVERS ONLINE', value: fmtCompact(s.playerCount), cls: 'green' },
      { label: 'MISSIONS WON', value: fmtCompact(s.missionsWon), cls: '' },
      { label: 'MISSIONS LOST', value: fmtCompact(s.missionsLost), cls: 'red' },
      { label: 'TOTAL KILLS', value: fmtCompact(s.kills), cls: '' },
      { label: 'TERMINID KILLS', value: fmtCompact(s.terminidKills), cls: '' },
      { label: 'AUTOMATON KILLS', value: fmtCompact(s.automatonKills), cls: 'red' },
      { label: 'ILLUMINATE KILLS', value: fmtCompact(s.illuminateKills), cls: '' },
      { label: 'BULLETS FIRED', value: fmtCompact(s.bulletsFired), cls: 'blue' },
      { label: 'HELLDIVER DEATHS', value: fmtCompact(s.deaths), cls: 'red' },
      { label: 'FRIENDLY FIRE', value: fmtCompact(s.friendlies), cls: 'red' },
      { label: 'MISSION SUCCESS RATE', value: s.missionSuccessRate != null ? s.missionSuccessRate + '%' : (s.missionsWon && s.missionsLost ? ((s.missionsWon / (s.missionsWon + s.missionsLost)) * 100).toFixed(1) + '%' : '--'), cls: 'green' },
      { label: 'K/D RATIO', value: s.kills && s.deaths ? (s.kills / s.deaths).toFixed(1) : '--', cls: '' },
    ];

    // Also update header online count
    if (s.playerCount) {
      $('#onlineCount').textContent = fmt(s.playerCount) + ' HELLDIVERS ONLINE';
    }

    grid.innerHTML = cards.map(c =>
      `<div class="stat-card ${c.cls}">
        <div class="stat-value">${c.value}</div>
        <div class="stat-label">${c.label}</div>
      </div>`
    ).join('');
  } catch (e) {
    grid.innerHTML = `<div class="error-msg">${e.message}</div>`;
  }
}

// ---- 4. STEAM PROFILE ----
$('#steamLookupBtn').addEventListener('click', loadSteamProfile);
$('#steamIdInput').addEventListener('keydown', e => { if (e.key === 'Enter') loadSteamProfile(); });

// Pre-fill from saved
if (state.steamId) $('#steamIdInput').value = state.steamId;

async function loadSteamProfile() {
  const input = $('#steamIdInput').value.trim();
  if (!input) return;
  state.steamId = input;
  localStorage.setItem('hd2_steamid', input);

  const profileEl = $('#steamProfile');
  const achEl = $('#achievementArea');
  profileEl.innerHTML = '<div class="loading">CONTACTING STEAM</div>';
  achEl.innerHTML = '';

  try {
    const [playerData, achData, globalAchData] = await Promise.all([
      api(`/api/steam/player?steamid=${input}`),
      api(`/api/steam/achievements?steamid=${input}`).catch(() => null),
      api('/api/steam/global-achievements').catch(() => null),
    ]);

    const players = playerData.players || [];
    if (players.length === 0) {
      profileEl.innerHTML = '<div class="error-msg">PLAYER NOT FOUND</div>';
      return;
    }
    const p = players[0];

    const statusMap = { 0: 'Offline', 1: 'Online', 2: 'Busy', 3: 'Away', 4: 'Snooze', 5: 'Trading', 6: 'Looking to Play' };
    const statusText = p.gameextrainfo ? `Playing ${p.gameextrainfo}` : (statusMap[p.personastate] || 'Offline');
    const statusClass = p.gameextrainfo ? 'ingame' : (p.personastate > 0 ? 'online' : 'offline');

    profileEl.innerHTML = `
      <div class="profile-card">
        <img src="${p.avatarfull || p.avatar}" class="profile-avatar" alt="avatar">
        <div class="profile-info">
          <h3>${p.personaname}</h3>
          <div class="profile-status ${statusClass}">${statusText}</div>
          ${p.loccountrycode ? `<div style="font-size:0.75rem;color:var(--text-dim);margin-top:0.25rem">Country: ${p.loccountrycode}</div>` : ''}
        </div>
      </div>`;

    // Achievements
    if (achData && achData.achievements) {
      const achievements = achData.achievements;
      const achieved = achievements.filter(a => a.achieved === 1);
      const missing = achievements.filter(a => a.achieved === 0);
      const pct = achievements.length > 0 ? (achieved.length / achievements.length) * 100 : 0;

      // Build global percentages map
      const globalMap = {};
      if (globalAchData && globalAchData.achievements) {
        globalAchData.achievements.forEach(g => { globalMap[g.name] = g.percent; });
      }

      const circumference = 2 * Math.PI * 38;
      const offset = circumference - (pct / 100) * circumference;

      achEl.innerHTML = `
        <h2>ACHIEVEMENTS</h2>
        <div class="achievement-summary">
          <div class="achievement-ring">
            <svg viewBox="0 0 84 84">
              <circle class="ring-bg" cx="42" cy="42" r="38"/>
              <circle class="ring-fill" cx="42" cy="42" r="38"
                stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
            </svg>
            <div class="ring-text">${pct.toFixed(0)}%</div>
          </div>
          <div class="achievement-stats">
            <div><strong>${achieved.length}</strong> / ${achievements.length} unlocked</div>
            <div><strong>${missing.length}</strong> remaining</div>
            <div>Game: Helldivers 2</div>
          </div>
        </div>
        <h3>MISSING ACHIEVEMENTS (rarest first)</h3>
        <div class="achievement-list">
          ${missing
            .sort((a, b) => (globalMap[a.apiname] || 100) - (globalMap[b.apiname] || 100))
            .map(a => `
              <div class="ach-item missing">
                <span class="ach-name">${a.name || a.apiname}</span>
                <span class="ach-global">${globalMap[a.apiname] != null ? globalMap[a.apiname].toFixed(1) + '% global' : ''}</span>
              </div>`).join('')}
        </div>
        ${achieved.length > 0 ? `
          <h3>UNLOCKED</h3>
          <div class="achievement-list">
            ${achieved.map(a => `
              <div class="ach-item achieved">
                <span class="ach-name">${a.name || a.apiname}</span>
                <span class="ach-global">${globalMap[a.apiname] != null ? globalMap[a.apiname].toFixed(1) + '% global' : ''}</span>
              </div>`).join('')}
          </div>` : ''}
      `;
    } else {
      achEl.innerHTML = '<div class="hint">Could not load achievements (profile may be private).</div>';
    }

    // Enable friends tab
    $('#friendsHint').style.display = 'none';
    $('#friendsControls').style.display = 'flex';
    loadFriends();

  } catch (e) {
    profileEl.innerHTML = `<div class="error-msg">${e.message}</div>`;
  }
}

// ---- 5. FRIENDS TRACKER ----
async function loadFriends() {
  if (!state.steamId) return;
  const list = $('#friendsList');
  list.innerHTML = '<div class="loading">LOADING FRIENDS</div>';

  try {
    const friendData = await api(`/api/steam/friends?steamid=${state.steamId}`);
    const friends = friendData.friends || [];

    if (friends.length === 0) {
      list.innerHTML = '<div class="hint">No friends found (profile may be private).</div>';
      return;
    }

    // Get summaries in batches of 100
    const ids = friends.map(f => f.steamid);
    const batches = [];
    for (let i = 0; i < ids.length; i += 100) {
      batches.push(ids.slice(i, i + 100).join(','));
    }

    const allPlayers = [];
    for (const batch of batches) {
      const data = await api(`/api/steam/friends-summaries?steamids=${batch}`);
      if (data.players) allPlayers.push(...data.players);
    }

    // Sort: playing HD2 first, then online, then offline
    allPlayers.sort((a, b) => {
      const aHD2 = (a.gameid === '553850') ? 2 : 0;
      const bHD2 = (b.gameid === '553850') ? 2 : 0;
      if (aHD2 !== bHD2) return bHD2 - aHD2;
      return (b.personastate || 0) - (a.personastate || 0);
    });

    state.friendsData = allPlayers;
    renderFriends();

  } catch (e) {
    list.innerHTML = `<div class="error-msg">${e.message}</div>`;
  }
}

function renderFriends() {
  const list = $('#friendsList');
  let data = state.friendsData || [];

  if (state.friendFilter === 'playing') {
    data = data.filter(p => p.gameid === '553850');
  } else if (state.friendFilter === 'online') {
    data = data.filter(p => p.personastate > 0);
  }

  if (data.length === 0) {
    list.innerHTML = '<div class="hint">No friends match this filter.</div>';
    return;
  }

  list.innerHTML = data.map(p => {
    const isHD2 = p.gameid === '553850';
    const isOnline = p.personastate > 0;
    const statusText = p.gameextrainfo ? `Playing ${p.gameextrainfo}` : (isOnline ? 'Online' : 'Offline');
    const statusClass = isHD2 ? 'playing' : (isOnline ? 'online' : '');
    const cardClass = isHD2 ? 'playing-hd2' : (isOnline ? 'is-online' : '');

    return `
      <div class="friend-card ${cardClass}">
        <img src="${p.avatar}" class="friend-avatar" alt="">
        <div>
          <div class="friend-name">${p.personaname}</div>
          <div class="friend-status ${statusClass}">${statusText}</div>
        </div>
      </div>`;
  }).join('');
}

// Friends filter buttons
$('#friendsControls').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  $('#friendsControls').querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  state.friendFilter = btn.dataset.ffilter;
  renderFriends();
});

// ---- 6. MISSION LOG ----
$('#missionForm').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const entry = {
    id: Date.now(),
    date: new Date().toISOString(),
    type: form.type.value,
    difficulty: form.difficulty.value,
    kills: Number(form.kills.value) || 0,
    deaths: Number(form.deaths.value) || 0,
    samples: Number(form.samples.value) || 0,
    result: form.result.value,
  };
  state.missionLog.unshift(entry);
  localStorage.setItem('hd2_missions', JSON.stringify(state.missionLog));
  form.reset();
  renderMissionLog();
  renderMissionChart();
});

function renderMissionLog() {
  const el = $('#missionHistory');
  if (state.missionLog.length === 0) {
    el.innerHTML = '<div class="hint">No missions logged yet.</div>';
    return;
  }
  el.innerHTML = state.missionLog.slice(0, 50).map(m => {
    const resultClass = m.result.toLowerCase();
    const dateStr = new Date(m.date).toLocaleDateString();
    return `
      <div class="mission-entry ${resultClass}">
        <div>
          <strong>${m.type}</strong> — ${m.difficulty}
          <span style="margin-left:0.5rem;font-size:0.7rem;color:var(--text-dim)">${dateStr}</span>
        </div>
        <div class="mission-entry-info">
          <span class="mission-entry-stat">K:${m.kills}</span>
          <span class="mission-entry-stat">D:${m.deaths}</span>
          <span class="mission-entry-stat">S:${m.samples}</span>
          <span class="mission-entry-stat" style="color:${m.result === 'Success' ? 'var(--green)' : m.result === 'Failure' ? 'var(--red)' : 'var(--accent)'}">${m.result.toUpperCase()}</span>
        </div>
      </div>`;
  }).join('');
}

function renderMissionChart() {
  const canvas = $('#missionChart');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const missions = [...state.missionLog].reverse().slice(-20);
  if (missions.length < 2) {
    ctx.fillStyle = '#3d4f6f';
    ctx.font = '14px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText('Log at least 2 missions to see trends', W / 2, H / 2);
    return;
  }

  const pad = { top: 30, right: 20, bottom: 40, left: 50 };
  const cw = W - pad.left - pad.right;
  const ch = H - pad.top - pad.bottom;

  const kills = missions.map(m => m.kills);
  const deaths = missions.map(m => m.deaths);
  const maxVal = Math.max(...kills, ...deaths, 1);

  // Grid
  ctx.strokeStyle = '#1a2540';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (ch / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillStyle = '#3d4f6f';
    ctx.font = '10px Courier New';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxVal - (maxVal / 4) * i), pad.left - 8, y + 4);
  }

  function drawLine(data, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    data.forEach((v, i) => {
      const x = pad.left + (cw / (data.length - 1)) * i;
      const y = pad.top + ch - (v / maxVal) * ch;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Dots
    data.forEach((v, i) => {
      const x = pad.left + (cw / (data.length - 1)) * i;
      const y = pad.top + ch - (v / maxVal) * ch;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  drawLine(kills, '#f5c518');
  drawLine(deaths, '#e63946');

  // Legend
  ctx.font = '11px Courier New';
  ctx.fillStyle = '#f5c518';
  ctx.textAlign = 'left';
  ctx.fillText('● KILLS', pad.left, H - 8);
  ctx.fillStyle = '#e63946';
  ctx.fillText('● DEATHS', pad.left + 90, H - 8);

  // X labels
  ctx.fillStyle = '#3d4f6f';
  ctx.font = '9px Courier New';
  ctx.textAlign = 'center';
  missions.forEach((m, i) => {
    if (missions.length > 10 && i % 2 !== 0) return;
    const x = pad.left + (cw / (missions.length - 1)) * i;
    ctx.fillText(new Date(m.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), x, pad.top + ch + 20);
  });
}

// ---- WAR CLOCK ----
function updateWarClock() {
  const now = new Date();
  const utc = now.toISOString().substring(11, 19);
  $('#warClock').textContent = `UTC ${utc}`;
}
setInterval(updateWarClock, 1000);
updateWarClock();

// ---- INITIAL LOAD ----
async function init() {
  loadWarMap();
  loadOrders();
  loadStats();
  renderMissionLog();
  renderMissionChart();

  // Auto-refresh every 60s
  setInterval(() => {
    loadWarMap();
    loadStats();
  }, 60000);

  // If steamId is saved, auto-load
  if (state.steamId) {
    loadSteamProfile();
  }
}

init();
