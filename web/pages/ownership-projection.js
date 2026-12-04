const MOON_DISTANCE_KM = 384400;
const WIDTH = 1024;
const HEIGHT = 420;
const INTRO_SECONDS = 4;
const BUILD_SECONDS = 50;
const RETURN_SECONDS = 4;
const ARRIVAL_SECONDS = INTRO_SECONDS + BUILD_SECONDS + RETURN_SECONDS;
const END_SECONDS = ARRIVAL_SECONDS + 3;
const GLOBE_CANVAS_SIZE = 390;
const formatter = new Intl.NumberFormat('en', {maximumFractionDigits: 0});

function buildTimeline(cables) {
  let total = 0;
  const runs = cables.map(cable => {
    const start = total;
    total += cable.km;
    return {...cable, start, end: total};
  });
  const first = runs[0].year;
  const last = runs.at(-1).year;
  const years = new Map();
  let index = 0;
  let km = 0;
  for (let year = first; year <= last; year++) {
    const before = km;
    while (index < runs.length && runs[index].year === year) km = runs[index++].end;
    years.set(year, {before, after: km, index});
  }
  return {runs, years, first, last};
}

export async function createOwnershipProjection() {
  const url = new URL('../assets/content/submarine-cables/ownership-projection.json?v=wall-labels', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Ownership projection data returned HTTP ${response.status}`);
  const {coastlines, cables} = await response.json();
  const timeline = buildTimeline(cables);
  const satelliteUrl = new URL('../assets/content/submarine-cables/ownership-satellites.json?v=wall-labels', import.meta.url);
  const {networks} = await fetch(satelliteUrl)
    .then(result => result.ok ? result.json() : {networks: []})
    .catch(() => ({networks: []}));
  const walls = [];
  const globe = document.createElement('canvas');
  globe.width = globe.height = GLOBE_CANVAS_SIZE;
  const globeCtx = globe.getContext('2d');
  const button = document.querySelector('#ownership-play');
  let started = false;
  let active = false;
  let playing = false;
  let time = 0;
  let paintedAt = -Infinity;
  let globeTarget = null;

  function frame() {
    const yearPosition = Math.min(timeline.last - timeline.first + 1,
      Math.max(0, (time - INTRO_SECONDS) / BUILD_SECONDS) * (timeline.last - timeline.first + 1));
    const year = Math.min(timeline.last, timeline.first + Math.floor(yearPosition));
    const {before, after, index} = timeline.years.get(year);
    const fraction = Math.min(1, yearPosition - (year - timeline.first));
    return {year, km: before + (after - before) * fraction, index};
  }

  function drawGlobe(index, distance, year) {
    const ctx = globeCtx;
    const center = GLOBE_CANVAS_SIZE / 2;
    const radius = 144;
    const turn = -0.4 + time * .34;
    const radians = Math.PI / 180;
    const tilt = .28;
    const sinTilt = Math.sin(tilt);
    const cosTilt = Math.cos(tilt);
    function drawLines(lines) {
      for (const line of lines) {
        let previous = null;
        for (const [longitude, latitude] of line) {
          const azimuth = longitude * radians - turn;
          const polar = latitude * radians;
          const cosine = Math.cos(polar);
          const sine = Math.sin(polar);
          const horizon = cosine * Math.cos(azimuth);
          const facing = sinTilt * sine + cosTilt * horizon;
          const x = center + radius * cosine * Math.sin(azimuth);
          const y = center - radius * (cosTilt * sine - sinTilt * horizon);
          if (facing >= 0) {
            if (previous === null) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            previous = true;
          } else {
            previous = null;
          }
        }
      }
    }
    ctx.clearRect(0, 0, GLOBE_CANVAS_SIZE, GLOBE_CANVAS_SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#040b09';
    ctx.fill();
    ctx.strokeStyle = '#8ed5aa';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = '#78988a';
    ctx.lineWidth = .65;
    ctx.beginPath();
    drawLines(coastlines);
    ctx.stroke();
    ctx.lineWidth = 1.05;
    for (let i = 0; i < index; i++) {
      const cable = timeline.runs[i];
      if (cable.start >= distance) break;
      ctx.strokeStyle = cable.colors[0];
      ctx.beginPath();
      drawLines(cable.routes);
      ctx.stroke();
    }
    ctx.restore();
    if (time <= INTRO_SECONDS) return;
    for (const {color, marks} of networks) {
      const front = new Path2D();
      const behindGlobe = new Path2D();
      const size = marks.length > 1000 ? .65 : 1.35;
      for (const [launchYear, longitude, latitude, altitude] of marks) {
        if (launchYear > year) break;
        const azimuth = longitude * radians + time * (.42 / (1 + altitude / 9000)) - turn;
        const polar = latitude * radians;
        const orbitRadius = radius * (1.09 + .21 * Math.log1p(altitude / 500) / Math.log(81));
        const horizon = Math.cos(polar) * Math.cos(azimuth);
        const x = orbitRadius * Math.cos(polar) * Math.sin(azimuth);
        const y = -orbitRadius * (cosTilt * Math.sin(polar) - sinTilt * horizon);
        const facing = sinTilt * Math.sin(polar) + cosTilt * horizon;
        const path = facing < 0 && x * x + y * y < radius * radius ? behindGlobe : front;
        path.moveTo(center + x - size, center + y);
        path.lineTo(center + x + size, center + y);
        path.moveTo(center + x, center + y - size);
        path.lineTo(center + x, center + y + size);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = .85;
      ctx.globalAlpha = .20;
      ctx.stroke(behindGlobe);
      ctx.globalAlpha = .65;
      ctx.stroke(front);
    }
    ctx.globalAlpha = 1;
  }

  function drawTrail(ctx, wallStart, wallWidth, perimeter, distance, lap, labels) {
    const lapStart = lap * MOON_DISTANCE_KM;
    const wallKm = lapStart + wallStart / perimeter * MOON_DISTANCE_KM;
    const wallEnd = wallKm + wallWidth / perimeter * MOON_DISTANCE_KM;
    const beginning = Math.max(lapStart, wallKm);
    const limit = Math.min(distance, wallEnd, lapStart + MOON_DISTANCE_KM);
    if (limit <= beginning) return;
    const y = 245 - lap * 15;
    for (const cable of timeline.runs) {
      if (cable.end <= beginning) continue;
      if (cable.start >= limit) break;
      const x1 = (Math.max(cable.start, beginning) - wallKm) / (wallEnd - wallKm) * WIDTH;
      const x2 = (Math.min(cable.end, limit) - wallKm) / (wallEnd - wallKm) * WIDTH;
      if (cable.start >= beginning) labels.push({x: x1, y, cable});
      for (let x = (Math.floor(x1 / 4) + .5) * 4; x < x2; x += 4) {
        if (x < x1) continue;
        const dot = Math.floor(x / 4);
        ctx.fillStyle = cable.colors[dot % cable.colors.length];
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }

  function drawCableLabels(ctx, labels) {
    ctx.font = '400 11px Roboto, sans-serif';
    const visibleLabels = labels.filter(({x}) => x > WIDTH * .22 && x < WIDTH * .78);
    visibleLabels.sort((a, b) => a.cable.start - b.cable.start).slice(-5).forEach(({x, y, cable}, index) => {
      const {name, colors} = cable;
      const textX = Math.max(WIDTH * .22, Math.min(x + 5, WIDTH * .78 - ctx.measureText(name).width));
      const textY = 273 + index * 18;
      ctx.fillStyle = colors[0];
      ctx.fillRect(x, y - 2, 2, 5);
      ctx.fillStyle = '#d4e1d7';
      ctx.fillText(name, textX, textY);
    });
  }

  function drawWallSatellites(ctx, groups, order) {
    ctx.globalAlpha = .55;
    for (const {color, count, offset} of groups) {
      ctx.fillStyle = color;
      for (let index = (order - offset % walls.length + walls.length) % walls.length; index < count; index += walls.length) {
        const cell = Math.floor((offset + index) / walls.length);
        const x = 28 + (cell % 144) * 6.7;
        const y = 62 + Math.floor(cell / 144) * 5.5;
        ctx.fillRect(x - 1.5, y - .35, 3, .7);
        ctx.fillRect(x - .35, y - 1.5, .7, 3);
      }
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    const {year, km, index} = frame();
    const perimeter = walls.reduce((sum, wall) => sum + wall.width, 0);
    if (!perimeter) return;
    const totalLaps = km / MOON_DISTANCE_KM;
    const lap = Math.floor(totalLaps);
    const lapProgress = totalLaps - lap;
    const returnProgress = Math.max(0, Math.min(1, (time - INTRO_SECONDS - BUILD_SECONDS) / RETURN_SECONDS));
    const easedReturn = returnProgress * (2 - returnProgress);
    const globePosition = lapProgress === 0 ? 0 : (lapProgress + (1 - lapProgress) * easedReturn) % 1 * perimeter;
    drawGlobe(index, km, year);
    let satelliteOffset = 0;
    const satelliteGroups = time > INTRO_SECONDS ? networks.map(group => {
      const next = group.marks.findIndex(([launchYear]) => launchYear > year);
      const offset = satelliteOffset;
      satelliteOffset += group.marks.length;
      return {...group, offset, count: next < 0 ? group.marks.length : next};
    }).filter(group => group.count > 0) : [];
    let offset = -walls[0].width / 2;
    for (const {ctx, width, roomHeight, order, onFrame} of walls) {
      ctx.fillStyle = '#050705';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      if (km > 0) {
        const labels = [];
        for (let line = 0; line <= lap; line++) {
          drawTrail(ctx, offset, width, perimeter, km, line, labels);
          if (offset < 0) drawTrail(ctx, offset + perimeter, width, perimeter, km, line, labels);
        }
        drawCableLabels(ctx, labels);
      }
      const globeHeight = 305;
      const imageHeight = globeHeight * GLOBE_CANVAS_SIZE / 300;
      const pixelsPerUnit = WIDTH / width;
      const globeWidth = globeHeight / HEIGHT * roomHeight * pixelsPerUnit;
      const imageWidth = globeWidth * GLOBE_CANVAS_SIZE / 300;
      const centerY = HEIGHT / 2;
      const label = `${formatter.format(km)} km`;
      for (const position of [globePosition - perimeter, globePosition, globePosition + perimeter]) {
        const x = (position - offset) * pixelsPerUnit;
        if (x >= 0 && x < WIDTH) globeTarget = {order, x: x / WIDTH - .5, y: .5 - centerY / HEIGHT};
        if (x + imageWidth / 2 < 0 || x - imageWidth / 2 > WIDTH) continue;
        ctx.drawImage(globe, x - imageWidth / 2, centerY - imageHeight / 2, imageWidth, imageHeight);
        if (km > 0) {
          ctx.save();
          ctx.translate(x, HEIGHT - 31);
          ctx.scale(globeWidth / globeHeight, 1);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#00ff00';
          ctx.font = '400 19px Roboto, sans-serif';
          ctx.fillText(label, 0, 0);
          ctx.fillStyle = '#d4e1d7';
          ctx.font = '400 11px Roboto, sans-serif';
          ctx.fillText(String(year), 0, 17);
          ctx.restore();
        }
      }
      drawWallSatellites(ctx, satelliteGroups, order);
      onFrame();
      offset += width;
    }
  }

  function refreshButton() {
    button.hidden = !active || !started;
    button.textContent = playing ? 'Pause projection' : time >= END_SECONDS ? 'Replay projection' : 'Play projection';
  }

  button.addEventListener('click', () => {
    if (!active) return;
    if (time >= END_SECONDS) time = 0;
    playing = !playing;
    if (playing) {
      paintedAt = -Infinity;
      draw();
    }
    refreshButton();
  });

  return {
    addWall(width, roomHeight, order, onFrame) {
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      walls.push({ctx: canvas.getContext('2d'), width, roomHeight, order, onFrame});
      walls.sort((a, b) => a.order - b.order);
      return canvas;
    },
    get started() { return started; },
    get globeTarget() { return started ? globeTarget : null; },
    start() {
      if (!active || started) return false;
      started = playing = true;
      draw();
      refreshButton();
      return true;
    },
    setActive(enabled) {
      if (active === enabled) return;
      active = enabled;
      started = playing = false;
      time = 0;
      paintedAt = -Infinity;
      refreshButton();
    },
    update(delta) {
      if (!active || !playing) return;
      time = Math.min(END_SECONDS, time + delta);
      if (time >= END_SECONDS) {
        playing = false;
        refreshButton();
      }
      if (time - paintedAt >= 1 / 20 || !playing) {
        paintedAt = time;
        draw();
      }
    },
  };
}
