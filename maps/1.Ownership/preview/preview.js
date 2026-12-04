'use strict';

const {records, colors, landingPoints, basemap} = marineCables;
const {groups: orbitalGroups, epoch: orbitalEpoch, orbitSource} = satelliteSnapshot;
const get = id => document.getElementById(id);
const satelliteNetwork = get('satellite-network');
const satelliteOrbit = get('satellite-orbit');
const satelliteStatus = get('satellite-status');
const satelliteLaunchYear = get('satellite-launch-year');
const atmosphereButton = get('satellite-atmosphere');
const orbitPlay = get('orbit-play');
const orbitTime = get('orbit-time');
const orbitClock = get('orbit-clock');
const canvas = get('map');
const ctx = canvas.getContext('2d');
const query = get('query');
const owner = get('owner');
const status = get('status');
const cable = get('cable');
const reliefButton = get('relief');
const foldButton = get('fold');
const seabedButton = get('seabed');
const exaggerationControl = get('exaggeration');
const timelineYear = get('timeline-year');
const timelinePlay = get('timeline-play');
const timelineAll = get('timeline-all');
const years = records.flatMap(record => Number.isInteger(record.rfsYear) ? [record.rfsYear] : []);
const firstYear = Math.min(...years);
const lastYear = Math.max(...years);
const kilometerFormat = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1, useGrouping: 'always'});
const measuredCables = records.filter(record =>
  record.status === 'In service' && Number.isInteger(record.rfsYear) && Number.isFinite(record.lengthKm));
let activeYear = null;
let timelineTimer = null;
const networkStatuses = {
  'Capacità commerciale': 'Commercial capacity',
  'Dispiegamento e test': 'Deployment and testing',
  'In dispiegamento': 'Deploying',
  'In servizio': 'In service',
  'Rete commerciale': 'Commercial network',
};
const ownerLabels = {'Telco / consortium': 'Telco / consortium', Unknown: 'Unknown'};
let visible = [];
let selected = null;
let relief = false;
let globeMode = false;
let foldAmount = 0;
let foldFrame = null;
let seabedMode = false;
let satelliteMode = false;
let atmosphereMode = false;
let selectedSatellite = null;
let projectedSatellites = [];
let orbitSeconds = 0;
let orbitData = null;
let orbitRequest = null;
let orbitFrame = null;
const orbitEpochMs = Date.parse(orbitalEpoch);
const orbitSpeed = 120;
const catalogSatellites = Object.values(orbitalGroups).flatMap(group => group.satellites);
const satelliteIndexes = new Map(catalogSatellites.map((satellite, index) => [satellite[1], index]));
const launchYears = catalogSatellites.map(satellite => satellite[5]).filter(Number.isInteger);
const firstLaunchYear = Math.min(...launchYears);
const lastLaunchYear = Math.max(...launchYears);
let activeLaunchYear = lastLaunchYear;
const networkColors = new Map(Object.entries(orbitalGroups).map(([id, group], index) =>
  [id, colors[group.cableOwner] ?? `hsl(${Math.round(index * 137.508) % 360} 92% ${index % 2 ? 72 : 62}%)`]));
let networkLanes = new Map();
const atmosphereLayers = [
  {top: 12, height: .095, name: 'Troposfera', color: '#9ad9ff'},
  {top: 50, height: .19, name: 'Stratosfera', color: '#85b8fe'},
  {top: 80, height: .285, name: 'Mesosfera', color: '#7d9bed'},
  {top: 700, height: .53, name: 'Termosfera', color: '#a6a0ff'},
  {top: 10000, height: .78, name: 'Esosfera', color: '#c29cde'},
  {top: 36500, height: 1, name: 'Oltre gli strati', color: '#d0accb'},
];
let exaggeration = Number(exaggerationControl.value);
const initialGlobe = {longitude: -22, latitude: 16};
let globeLongitude = initialGlobe.longitude;
let globeLatitude = initialGlobe.latitude;
let zoom = 1;
let panX = 0;
let panY = 0;
let drag = null;
let projected = [];
let projectedLandings = [];
let width = 0;
let height = 0;
let pixelRatio = 1;
let basemapView = '';
let coastlinePath;
let bathymetryPath;
const sampledRoutes = new WeakMap();

records.sort((a, b) => a.name.localeCompare(b.name, 'en'));
timelineYear.min = String(firstYear);
timelineYear.max = String(lastYear);
timelineYear.value = String(lastYear);
for (const [group, color] of Object.entries(colors)) {
  const label = ownerLabels[group] ?? group;
  owner.add(new Option(label, group));
  const item = document.createElement('li');
  const swatch = document.createElement('span');
  swatch.style.setProperty('--color', color);
  item.append(swatch, label);
  get('legend').append(item);
}

function atmosphereHeight(altitude) {
  let bottom = {top: 0, height: 0};
  for (const layer of atmosphereLayers) {
    if (altitude <= layer.top) {
      const progress = Math.max(0, (altitude - bottom.top) / (layer.top - bottom.top));
      return bottom.height + (layer.height - bottom.height) * progress;
    }
    bottom = layer;
  }
  return 1;
}

function projectAtmosphere(lon, lat, altitude) {
  const left = 15;
  const right = width - Math.min(162, width * .34);
  const front = (90 - lat) / 180;
  const center = (left + right) / 2;
  const x = center + lon / 180 * (right - left) / 2 * (.78 + .22 * front);
  const y = height * (.70 + front * .22 - atmosphereHeight(altitude) * .62);
  return [x, y, 1, front];
}

function project(lon, lat, depth) {
  if (satelliteMode && atmosphereMode) return projectAtmosphere(lon, lat, depth);
  const scale = Math.min((width - 30) / 360, (height - 24) / 180) * zoom;
  const tilt = relief ? Math.PI / 4 : 0;
  const y = -lat * scale;
  const z = depth * scale;
  const cameraDepth = y * Math.sin(tilt) + z * Math.cos(tilt);
  const perspective = relief ? 1 / (1 - cameraDepth / (height * 1.8 + 90 * scale)) : 1;
  const flatX = panX + lon * scale * perspective;
  const flatY = panY + (y * Math.cos(tilt) - z * Math.sin(tilt)) * perspective;
  if (foldAmount === 0) return [width / 2 + flatX, height / 2 + flatY, 1, cameraDepth];

  const radians = Math.PI / 180;
  const angle = (lon - globeLongitude) * radians;
  const latitude = lat * radians;
  const center = globeLatitude * radians;
  const cosLat = Math.cos(latitude);
  const sinLat = Math.sin(latitude);
  const cosCenter = Math.cos(center);
  const sinCenter = Math.sin(center);
  const radius = globeRadius() * (1 + depth / 270);
  const x = radius * cosLat * Math.sin(angle);
  const globeY = radius * (sinCenter * cosLat * Math.cos(angle) - cosCenter * sinLat);
  const facing = cosCenter * cosLat * Math.cos(angle) + sinCenter * sinLat;
  return [width / 2 + flatX * (1 - foldAmount) + x * foldAmount,
    height / 2 + flatY * (1 - foldAmount) + globeY * foldAmount,
    facing + Math.max(0, (1 - foldAmount) * 5), facing * radius];
}

function globeRadius() {
  const fit = !satelliteMode ? 1 : satelliteOrbit.value === 'LEO' ? .82 : .52;
  return Math.max(1, Math.min(width, height) / 2 - 22) * zoom * fit;
}

function projectLines(lines, depth = 0) {
  const segments = [];
  for (const line of lines) {
    let segment = [];
    let previous = null;
    for (const [lon, lat, elevation] of line) {
      const point = project(lon, lat, depth + (elevation ?? 0));
      const inView = point[2] >= 0;
      if (previous && inView !== (previous[2] >= 0)) {
        const fraction = previous[2] / (previous[2] - point[2]);
        segment.push([previous[0] + (point[0] - previous[0]) * fraction,
          previous[1] + (point[1] - previous[1]) * fraction]);
        if (!inView) {
          segments.push(segment);
          segment = [];
        }
      }
      if (inView) segment.push([point[0], point[1]]);
      previous = point;
    }
    if (segment.length > 1) segments.push(segment);
  }
  return segments;
}

function trace(routes) {
  const path = new Path2D();
  for (const line of routes) {
    path.moveTo(...line[0]);
    for (let i = 1; i < line.length; i++) path.lineTo(...line[i]);
  }
  return path;
}

function drawBasemap(withSeabed) {
  if (!basemap) return;
  const view = [width, height, zoom, panX, panY, relief, foldAmount, globeLongitude, globeLatitude,
    withSeabed, exaggeration, globeRadius(), satelliteMode, atmosphereMode].join(',');
  if (view !== basemapView) {
    coastlinePath = trace(projectLines(basemap.coastlines));
    bathymetryPath = trace(withSeabed
      ? basemap.contours.flatMap(contour => projectLines(contour.lines, contour.depth * exaggeration / 1000))
      : projectLines(basemap.contours.flatMap(contour => contour.lines)));
    basemapView = view;
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = .05;
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = .75;
  ctx.stroke(bathymetryPath);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  if (foldAmount === 0) ctx.fill(coastlinePath);
  ctx.lineWidth = .12;
  ctx.globalAlpha = .85;
  ctx.stroke(coastlinePath);
  ctx.globalAlpha = 1;
}

function depthAt(lon, lat) {
  const [west, east, south, north] = basemap.extent;
  const {width: columns, height: rows, values} = basemap.depthGrid;
  if (lon < west || lon > east || lat < south || lat > north) return null;
  const x = (lon - west) / (east - west) * (columns - 1);
  const y = (north - lat) / (north - south) * (rows - 1);
  const column = Math.min(Math.floor(x), columns - 2);
  const row = Math.min(Math.floor(y), rows - 2);
  const index = row * columns + column;
  const corners = [values[index], values[index + 1], values[index + columns], values[index + columns + 1]];
  if (corners.some(value => value === null)) return null;
  const tx = x - column;
  const ty = y - row;
  return (corners[0] * (1 - tx) + corners[1] * tx) * (1 - ty) +
    (corners[2] * (1 - tx) + corners[3] * tx) * ty;
}

function sampleRoute(record) {
  if (sampledRoutes.has(record)) return sampledRoutes.get(record);
  const result = record.routes.map(line => {
    const samples = [];
    for (let i = 1; i < line.length; i++) {
      const [lon, lat] = line[i - 1];
      const deltaLon = ((line[i][0] - lon + 540) % 360) - 180;
      const deltaLat = line[i][1] - lat;
      const steps = Math.max(1, Math.ceil(Math.hypot(deltaLon, deltaLat) / .2));
      for (let step = 0; step < steps; step++) {
        const x = ((lon + deltaLon * step / steps + 540) % 360) - 180;
        const y = lat + deltaLat * step / steps;
        samples.push([x, y, depthAt(x, y)]);
      }
    }
    const [lon, lat] = line.at(-1);
    samples.push([lon, lat, depthAt(lon, lat)]);
    return samples;
  });
  sampledRoutes.set(record, result);
  return result;
}

function projectSeabedRoute(record) {
  const segments = [];
  for (const line of sampleRoute(record)) {
    let segment = [];
    for (const [lon, lat, depth] of line) {
      if (depth === null) {
        if (segment.length > 1) segments.push(segment);
        segment = [];
      } else {
        segment.push([lon, lat, depth * exaggeration / 1000]);
      }
    }
    if (segment.length > 1) segments.push(segment);
  }
  return projectLines(segments);
}

function drawSeabed() {
  const {width: columns, height: rows, values} = basemap.depthGrid;
  const [west, east, south, north] = basemap.extent;
  const step = Math.max(4, Math.round(8 / Math.sqrt(zoom)));
  const mesh = [];
  const sampledColumns = Math.ceil((columns - 1) / step) + 1;
  const sampledRows = Math.ceil((rows - 1) / step) + 1;
  for (let y = 0; y < sampledRows; y++) {
    const row = Math.min(y * step, rows - 1);
    const lat = north - (north - south) * row / (rows - 1);
    for (let x = 0; x < sampledColumns; x++) {
      const col = Math.min(x * step, columns - 1);
      const depth = values[row * columns + col];
      const lon = west + (east - west) * col / (columns - 1);
      mesh.push(depth === null ? null : {depth, point: project(lon, lat, depth * exaggeration / 1000)});
    }
  }
  const faces = [];
  for (let y = 0; y < sampledRows - 1; y++) {
    for (let x = 0; x < sampledColumns - 1; x++) {
      const i = y * sampledColumns + x;
      const corners = [mesh[i], mesh[i + 1], mesh[i + 1 + sampledColumns], mesh[i + sampledColumns]];
      if (corners.some(vertex => vertex === null || vertex.point[2] < 0)) continue;
      if (corners.every(({point}) => point[0] < 0) || corners.every(({point}) => point[0] > width) ||
          corners.every(({point}) => point[1] < 0) || corners.every(({point}) => point[1] > height)) continue;
      const depth = corners.reduce((sum, vertex) => sum + vertex.depth, 0) / 4;
      const distance = corners.reduce((sum, vertex) => sum + vertex.point[3], 0) / 4;
      const facing = corners.reduce((sum, vertex) => sum + vertex.point[2], 0) / 4;
      faces.push({corners, depth, facing, distance});
    }
  }
  faces.sort((a, b) => a.distance - b.distance);
  for (const {corners, depth, facing} of faces) {
    const shade = Math.round(19 + 38 * (1 + depth / 8500) * (.4 + .6 * facing));
    ctx.fillStyle = `rgb(${shade * .45} ${shade * .78} ${shade})`;
    ctx.beginPath();
    ctx.moveTo(corners[0].point[0], corners[0].point[1]);
    for (const {point} of corners.slice(1)) ctx.lineTo(point[0], point[1]);
    ctx.closePath();
    ctx.fill();
  }
}

function cableColors(record) {
  return record.companies.length
    ? record.companies.map(company => colors[company])
    : [colors[record.group]];
}

function paintRoute(record, path, active) {
  const routeColors = cableColors(record);
  const planned = record.status === 'Planned';
  const hybrid = record.group === 'Hybrid';
  ctx.lineWidth = active ? 2.1 : record.rfsYear === activeYear && activeYear !== null ? 1.2 : .8;
  ctx.globalAlpha = active ? 1 : selected ? .24 : record.status === 'Unknown' ? .47 : .86;
  const dash = planned ? 1.3 : 4;
  const gap = planned ? 3.2 : 3;
  const step = dash + gap;
  ctx.setLineDash(planned || hybrid ? [dash, step * routeColors.length - dash] : []);
  routeColors.forEach((color, index) => {
    ctx.strokeStyle = color;
    ctx.lineDashOffset = -index * step;
    ctx.stroke(path);
  });
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

function visibleSatelliteGroups() {
  return Object.entries(orbitalGroups).filter(([id, group]) =>
    (!satelliteNetwork.value || satelliteNetwork.value === id) &&
    (!satelliteOrbit.value || satelliteOrbit.value === group.orbit) &&
    (!satelliteStatus.value || satelliteStatus.value === (group.status.startsWith('Dispiegamento') ||
       group.status.startsWith('In dispiegamento') ? 'deployment' : 'service')));
}

function launchedBySelectedYear(satellite) {
  const year = satellite[5];
  return Number.isInteger(year) ? year <= activeLaunchYear : activeLaunchYear === lastLaunchYear;
}

function projectNetworkLane(lane, longitude, latitude, altitude) {
  const step = 360 / networkLanes.size;
  const center = -180 + (lane + .5) * step;
  const localLongitude = center + longitude / 180 * step / 2 * .88;
  const [x] = projectAtmosphere(localLongitude, -90, altitude);
  const [, y] = projectAtmosphere(0, latitude, altitude);
  return [x, y];
}

function drawAtmosphereSection() {
  const rankedGroups = visibleSatelliteGroups().map(group => ({
    group, count: group[1].satellites.filter(launchedBySelectedYear).length,
  })).sort((a, b) => b.count - a.count);
  // Spread the largest networks across the section while keeping one lane per network.
  const laneCount = rankedGroups.length;
  const laneOrder = [0];
  const centerLane = Math.floor(laneCount / 2);
  for (let stride = 2 ** (Math.ceil(Math.log2(Math.max(2, laneCount))) - 1); stride >= 1; stride /= 2) {
    for (let lane = stride; lane < laneCount; lane += stride * 2) laneOrder.push(lane);
  }
  const groups = [];
  rankedGroups.forEach(({group}, rank) => {
    groups[(laneOrder[rank] + centerLane) % laneCount] = group;
  });
  networkLanes = new Map(groups.map(([id], index) => [id, index]));
  const topAltitude = atmosphereLayers.at(-1).top;
  const ground = [[-180, 90], [180, 90], [180, -90], [-180, -90], [-180, 90]]
    .map(([lon, lat]) => projectAtmosphere(lon, lat, 0).slice(0, 2));
  ctx.fillStyle = '#080b0f';
  ctx.strokeStyle = '#748594';
  ctx.lineWidth = .85;
  const surface = trace([ground]);
  ctx.fill(surface);
  ctx.stroke(surface);

  groups.forEach(([id], index) => {
    const back = (lon, altitude) => projectNetworkLane(index, lon, 90, altitude);
    const front = (lon, altitude) => projectNetworkLane(index, lon, -90, altitude);
    const rightBottom = back(180, 0);
    const rightTop = back(180, topAltitude);
    ctx.fillStyle = ctx.strokeStyle = networkColors.get(id);
    ctx.globalAlpha = .05;
    ctx.fill(trace([[back(-180, 0), rightBottom, rightTop, back(-180, topAltitude), back(-180, 0)]]));
    ctx.globalAlpha = .4;
    ctx.lineWidth = .65;
    ctx.stroke(trace([[rightBottom, rightTop, front(180, topAltitude), front(180, 0), rightBottom],
      [back(-180, topAltitude), rightTop], [front(-180, 0), front(180, 0)]]));
  });

  let bottomY = projectAtmosphere(180, 90, 0)[1];
  for (const layer of atmosphereLayers) {
    const [x, y] = projectAtmosphere(180, 90, layer.top);
    const labelX = width - Math.min(162, width * .34) + 8;
    const labelY = (y + bottomY) / 2;
    ctx.globalAlpha = .65;
    ctx.strokeStyle = layer.color;
    ctx.stroke(trace([[[x, labelY], [labelX - 4, labelY]]]));
    ctx.globalAlpha = 1;
    ctx.fillStyle = layer.color;
    ctx.font = '600 11px Roboto, sans-serif';
    ctx.fillText(layer.name, labelX, labelY - 2);
    ctx.font = '10px Roboto, sans-serif';
    ctx.fillText(layer.top === 36500 ? '> 10,000 km' : `up to ${kilometerFormat.format(layer.top)} km`, labelX, labelY + 10);
    bottomY = y;
  }
  ctx.globalAlpha = 1;
}

function drawNetworkLabels() {
  ctx.font = '600 10px Roboto, sans-serif';
  ctx.textAlign = 'center';
  for (const [id, lane] of networkLanes) {
    const [x, y] = projectNetworkLane(lane, 0, -90, 0);
    ctx.fillStyle = networkColors.get(id);
    ctx.fillText(String(lane + 1), x, y + (lane % 2 ? 23 : 13));
  }
  ctx.textAlign = 'start';
}

function drawSatelliteMarker(x, y, size, strokeWidth) {
  ctx.fillRect(x - size / 2, y - strokeWidth / 2, size, strokeWidth);
  ctx.fillRect(x - strokeWidth / 2, y - size / 2, strokeWidth, size);
}

function drawSatellites() {
  projectedSatellites = [];
  const radius = globeRadius();
  let highlight = null;
  const enabledGroups = visibleSatelliteGroups();
  for (const [id, group] of enabledGroups) {
    ctx.fillStyle = selectedSatellite ? '#9c9c9c' : networkColors.get(id);
    ctx.globalAlpha = selectedSatellite ? .22 : id === 'starlink' ? .53 : .9;
    const markerSize = id === 'starlink' ? 2.6 : group.orbit === 'LEO' ? 3.6 : 5.5;
    const strokeWidth = id === 'starlink' ? .55 : .85;
    for (const satellite of group.satellites) {
      if (!launchedBySelectedYear(satellite)) continue;
      const [longitude, latitude, altitude] = satellitePosition(satellite);
      if (!Number.isFinite(longitude)) continue;
      const scaledHeight = atmosphereMode ? altitude : foldAmount === 0 ? 0 : Math.log1p(altitude / 500) * .22 * 270;
      const lane = networkLanes.get(id);
      const [x, y, facing] = atmosphereMode
        ? projectNetworkLane(lane, longitude, latitude, scaledHeight)
        : project(longitude, latitude, scaledHeight);
      if (x < 0 || x > width || y < 0 || y > height) continue;
      if (foldAmount > .8 && facing < 0 && Math.hypot(x - width / 2, y - height / 2) < radius) continue;
      const hit = {satellite, group, lane, x, y};
      projectedSatellites.push(hit);
      if (satellite === selectedSatellite) {
        highlight = {...hit, color: networkColors.get(id), markerSize, strokeWidth};
      } else {
        drawSatelliteMarker(x, y, markerSize, strokeWidth);
      }
    }
  }
  ctx.globalAlpha = 1;
  if (highlight) {
    if (atmosphereMode) {
      const [longitude, latitude] = satellitePosition(highlight.satellite);
      const [groundX, groundY] = projectNetworkLane(highlight.lane, longitude, latitude, 0);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = .9;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(groundX, groundY);
      ctx.lineTo(highlight.x, highlight.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.fillRect(groundX - 1.5, groundY - 1.5, 3, 3);
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(highlight.x, highlight.y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = highlight.color;
    drawSatelliteMarker(highlight.x, highlight.y, highlight.markerSize + 2, highlight.strokeWidth + .35);
  }
}

function satellitePosition(satellite) {
  if (!orbitData || orbitSeconds === 0) return [satellite[2], satellite[3], satellite[4]];
  const {samples, count, stepSeconds, durationSeconds} = orbitData;
  const frame = orbitSeconds / stepSeconds;
  const first = Math.floor(frame);
  const next = Math.min(first + 1, durationSeconds / stepSeconds);
  const fraction = frame - first;
  const index = satelliteIndexes.get(satellite[1]);
  const a = (first * count + index) * 6;
  const b = (next * count + index) * 6;
  const lonA = samples.getInt16(a, true);
  const lonB = samples.getInt16(b, true);
  if (lonA === -32768 || (fraction > 0 && lonB === -32768)) return [NaN, NaN, NaN];
  const difference = (lonB - lonA + 54000) % 36000 - 18000;
  const longitude = (lonA + fraction * difference + 54000) % 36000 - 18000;
  const interpolate = offset => samples.getInt16(a + offset, true) * (1 - fraction) +
    samples.getInt16(b + offset, true) * fraction;
  return [longitude / 100, interpolate(2) / 100, interpolate(4) * 2];
}

function loadOrbitData() {
  if (!orbitRequest) {
    orbitRequest = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'satellite-orbits.js';
      script.onload = () => {
        try {
          const {coordinates, ...metadata} = satelliteOrbits;
          const binary = atob(coordinates);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          if (metadata.count !== satelliteIndexes.size ||
              bytes.length !== (metadata.durationSeconds / metadata.stepSeconds + 1) * metadata.count * 6) {
            throw new Error('Orbit data do not match the catalog');
          }
          orbitData = {...metadata, samples: new DataView(bytes.buffer)};
          orbitTime.max = String(metadata.durationSeconds);
          orbitTime.disabled = false;
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Orbit data could not be loaded'));
      };
      document.head.append(script);
    }).catch(error => {
      orbitRequest = null;
      throw error;
    });
  }
  return orbitRequest;
}

function showOrbitTime(seconds) {
  orbitSeconds = seconds;
  orbitTime.value = String(Math.floor(seconds));
  orbitClock.textContent = new Date(orbitEpochMs + Math.floor(seconds) * 1000).toISOString().slice(11, 19) + ' UTC';
  if (selectedSatellite) renderSatelliteDetails(selectedSatellite);
  draw();
}

function stopOrbitPlayback() {
  if (orbitFrame !== null) cancelAnimationFrame(orbitFrame);
  orbitFrame = null;
  orbitPlay.textContent = 'Animate orbits';
}

orbitTime.addEventListener('input', () => {
  stopOrbitPlayback();
  showOrbitTime(Number(orbitTime.value));
});
orbitPlay.addEventListener('click', async () => {
  if (orbitFrame !== null) {
    stopOrbitPlayback();
    return;
  }
  orbitPlay.disabled = true;
  const message = get('orbit-message');
  message.textContent = 'Loading orbital tracks…';
  try {
    await loadOrbitData();
  } catch {
    message.textContent = 'Orbital tracks are unavailable. Try again.';
    return;
  } finally {
    orbitPlay.disabled = false;
  }
  message.textContent = '';
  if (!satelliteMode) return;
  if (orbitSeconds >= orbitData.durationSeconds) showOrbitTime(0);
  const began = performance.now();
  const start = orbitSeconds;
  let lastDraw = -Infinity;
  orbitPlay.textContent = 'Pause orbits';
  const animate = now => {
    if (now - lastDraw >= 40) {
      showOrbitTime(Math.min(orbitData.durationSeconds, start + (now - began) * orbitSpeed / 1000));
      lastDraw = now;
    }
    if (orbitSeconds < orbitData.durationSeconds) orbitFrame = requestAnimationFrame(animate);
    else stopOrbitPlayback();
  };
  orbitFrame = requestAnimationFrame(animate);
});

function draw() {
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (satelliteMode && atmosphereMode) {
    drawAtmosphereSection();
  } else if (foldAmount > .8) {
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, globeRadius(), 0, 2 * Math.PI);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = .7;
    ctx.globalAlpha = (foldAmount - .8) * 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (relief && foldAmount === 0) {
    const perimeter = [[-180, 90], [180, 90], [180, -90], [-180, -90], [-180, 90]];
    const plane = trace([perimeter.map(([lon, lat]) => project(lon, lat, 0))]);
    ctx.fillStyle = '#101010';
    ctx.strokeStyle = '#414141';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
    ctx.fill(plane);
    ctx.stroke(plane);
  }
  const withSeabed = !satelliteMode && seabedMode && Boolean(basemap?.depthGrid);
  if (withSeabed) drawSeabed();
  drawBasemap(withSeabed);
  if (satelliteMode) {
    if (atmosphereMode) drawNetworkLabels();
    drawSatellites();
    return;
  }
  projected = visible.map(record => {
    const lines = withSeabed ? projectSeabedRoute(record) : projectLines(record.routes);
    return {record, lines, path: trace(lines)};
  });
  for (const {record, path} of projected) {
    if (record !== selected) paintRoute(record, path, false);
  }
  const active = projected.find(item => item.record === selected);
  if (active) {
    ctx.globalAlpha = .75;
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = '#eeeeee';
    ctx.stroke(active.path);
    paintRoute(selected, active.path, true);
  }
  const visibleIds = new Set(visible.map(record => record.id));
  projectedLandings = [];
  for (const point of landingPoints) {
    if (!point.cables.some(id => visibleIds.has(id))) continue;
    const [x, y, facing] = project(...point.coordinates, 0);
    if (facing < 0) continue;
    const highlighted = selected && point.cables.includes(selected.id);
    const size = highlighted ? 2.8 : 1.25;
    projectedLandings.push({point, x, y});
    ctx.globalAlpha = highlighted ? 1 : selected ? .35 : .78;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = highlighted ? .8 : .45;
    ctx.beginPath();
    ctx.moveTo(x - size, y);
    ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size);
    ctx.lineTo(x, y + size);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function resize() {
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  pixelRatio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  draw();
  drawProfile();
}

function distanceKm(a, b) {
  const radians = Math.PI / 180;
  const sinHalfLat = Math.sin((b[1] - a[1]) * radians / 2);
  const sinHalfLon = Math.sin((b[0] - a[0]) * radians / 2);
  const term = sinHalfLat ** 2 + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * sinHalfLon ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, term)));
}

function drawProfile() {
  const panel = get('profile');
  panel.hidden = satelliteMode || !seabedMode || !selected;
  if (panel.hidden) return;
  const chart = get('profile-chart');
  const chartWidth = chart.clientWidth;
  const chartHeight = chart.clientHeight;
  chart.width = Math.round(chartWidth * pixelRatio);
  chart.height = Math.round(chartHeight * pixelRatio);
  const context = chart.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  let distance = 0;
  let deepest = 0;
  let known = 0;
  let total = 0;
  const profile = sampleRoute(selected).map(line => line.map((point, i) => {
    if (i) distance += distanceKm(line[i - 1], point);
    total++;
    if (point[2] !== null) {
      deepest = Math.min(deepest, point[2]);
      known++;
    }
    return [distance, point[2]];
  }));
  const summary = get('profile-summary');
  if (!known || distance === 0) {
    summary.textContent = 'There are too few depth samples to plot this route.';
    return;
  }
  const number = new Intl.NumberFormat('en-US');
  const extent = Math.max(1000, Math.ceil(-deepest / 1000) * 1000);
  const left = 66;
  const top = 15;
  const bottom = chartHeight - 24;
  const right = chartWidth - 18;
  context.font = '11px Roboto, sans-serif';
  context.fillStyle = '#ccc';
  context.fillText('0 m', 8, top + 4);
  context.fillText(`−${number.format(extent)} m`, 8, bottom);
  context.fillText(`${number.format(Math.round(distance))} km`, Math.max(left, right - 66), bottom + 17);
  context.strokeStyle = '#5a5a5a';
  context.beginPath();
  context.moveTo(left, top);
  context.lineTo(left, bottom);
  context.lineTo(right, bottom);
  context.stroke();
  context.strokeStyle = '#00ff00';
  context.lineWidth = 1.5;
  context.beginPath();
  for (const line of profile) {
    let continuous = false;
    for (const [km, depth] of line) {
      if (depth === null) {
        continuous = false;
        continue;
      }
      const x = left + (right - left) * km / distance;
      const y = top + (bottom - top) * -depth / extent;
      if (continuous) context.lineTo(x, y);
      else context.moveTo(x, y);
      continuous = true;
    }
  }
  context.stroke();
  summary.textContent = `Deepest sampled point: ${number.format(Math.round(-deepest))} m · Coverage: ${known}/${total} samples`;
}

const cableChart = get('cable-chart-plot');
const chartRecords = records.filter(record => Number.isInteger(record.rfsYear) &&
  Number.isFinite(record.lengthKm) && record.lengthKm > 0)
  .sort((a, b) => a.rfsYear - b.rfsYear || b.lengthKm - a.lengthKm);
const chartBars = new Map();

function chartElement(tag, attributes, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

function buildCableChart() {
  const left = 75;
  const right = 1625;
  const top = 15;
  const bottom = 259;
  const maxLength = Math.max(50000, Math.ceil(Math.max(0, ...chartRecords.map(record => record.lengthKm)) / 10000) * 10000);
  const lengthTicks = [0, 10, 50, 100, 500, 1000, 5000, 10000, maxLength];
  const yearWidth = (right - left) / (lastYear - firstYear + 1);
  const yAt = length => bottom - Math.log1p(length / 10) / Math.log1p(maxLength / 10) * (bottom - top);
  for (const length of lengthTicks) {
    const y = yAt(length);
    cableChart.append(chartElement('line', {x1: left, x2: right, y1: y, y2: y}),
      chartElement('text', {x: left - 8, y: y + 4, 'text-anchor': 'end'}, kilometerFormat.format(length)));
  }
  cableChart.append(
    chartElement('text', {x: 15, y: 16}, 'km'),
    chartElement('text', {x: (left + right) / 2, y: 302, 'text-anchor': 'middle'}, 'Activation year'),
  );
  const byYear = Map.groupBy(chartRecords, record => record.rfsYear);
  for (let year = firstYear; year <= lastYear; year++) {
    const center = left + (year - firstYear + .5) * yearWidth;
    if (year === firstYear || year === lastYear || year % 5 === 0) {
      cableChart.append(chartElement('text', {x: center, y: 280, 'text-anchor': 'middle'}, String(year)));
    }
    const group = byYear.get(year) ?? [];
    const step = Math.min(8, (yearWidth - 4) / Math.max(1, group.length));
    group.forEach((record, index) => {
      const x = center + (index - (group.length - 1) / 2) * step;
      const y = yAt(record.lengthKm);
      const height = bottom - y;
      const bar = chartElement('g', {class: 'cable-bar', 'data-cable': record.id});
      bar.classList.toggle('is-planned', record.status === 'Planned');
      const fillColors = cableColors(record);
      const segmentHeight = height / fillColors.length;
      for (const [segment, fill] of fillColors.entries()) {
        bar.append(chartElement('line', {x1: x, x2: x, y1: y + segment * segmentHeight,
          y2: y + (segment + 1) * segmentHeight, class: 'cable-stroke', style: `--cable-color:${fill}`}));
      }
      bar.append(chartElement('line', {x1: x, x2: x, y1: y, y2: bottom,
        class: 'cable-hit', style: `--hit-width:${step}px`}));
      bar.append(chartElement('title', {}, `${record.name} · ${record.rfsYear} · ${kilometerFormat.format(record.lengthKm)} km · ${record.owners.join(', ') || 'Unknown owners'}`));
      cableChart.append(bar);
      chartBars.set(record, bar);
    });
  }
}

function updateCableChart() {
  if (satelliteMode) return;
  const visibleCables = new Set(visible);
  let shown = 0;
  for (const [record, bar] of chartBars) {
    const isVisible = visibleCables.has(record);
    if (isVisible) shown++;
    bar.toggleAttribute('hidden', !isVisible);
    bar.classList.toggle('is-selected', selected === record);
    bar.classList.toggle('is-muted', selected !== null && selected !== record);
  }
  const summary = shown ? `${shown} cables in chart` : 'No cables with a year and length match these filters.';
  get('cable-chart-status').textContent = selected && chartBars.has(selected)
    ? `${selected.name} · ${selected.rfsYear} · ${kilometerFormat.format(selected.lengthKm)} km`
    : summary;
}

cableChart.addEventListener('click', event => {
  const id = event.target.closest('.cable-bar')?.dataset.cable;
  select(visible.find(record => record.id === id) ?? null);
});
cableChart.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const visibleCables = new Set(visible);
  const available = chartRecords.filter(record => visibleCables.has(record));
  if (!available.length) return;
  const current = available.indexOf(selected);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 :
    Math.max(0, Math.min(available.length - 1, current + (event.key === 'ArrowLeft' ? -1 : 1)));
  select(available[index]);
  chartBars.get(available[index]).scrollIntoView({block: 'nearest', inline: 'nearest'});
});
buildCableChart();

function select(record) {
  selected = record;
  cable.value = record ? String(records.indexOf(record)) : '';
  const source = get('source');
  source.hidden = !record?.source;
  if (record?.source) source.href = record.source;
  else source.removeAttribute('href');
  get('name').textContent = record?.name ?? 'Select a route';
  get('info').textContent = record
    ? [`Status · ${record.status}`, `Ready-for-service year · ${record.rfsYear ?? 'Unknown'}`,
       `Length · ${Number.isFinite(record.lengthKm) ? kilometerFormat.format(record.lengthKm) + ' km' : 'Unknown'}`,
       `Owners · ${record.owners.join(', ') || 'Unknown'}`,
       seabedMode ? 'The route follows the estimated seabed.' : 'Enable 3D seabed to see the route profile.'].join('\n')
    : 'Click or tap to select. Drag to move, and scroll or use the buttons to zoom.';
  draw();
  drawProfile();
  updateCableChart();
}

function filter() {
  const search = query.value.trim().toLocaleLowerCase('it');
  visible = records.filter(record =>
    record.name.toLocaleLowerCase('it').includes(search) &&
    (!status.value || record.status === status.value) &&
    (!owner.value || record.companies.includes(owner.value) || record.group === owner.value) &&
    (activeYear === null || (Number.isInteger(record.rfsYear) && record.rfsYear <= activeYear)));
  cable.replaceChildren(new Option('None', ''));
  for (const record of visible) cable.add(new Option(record.name, String(records.indexOf(record))));
  const added = activeYear === null ? '' : ` · +${visible.filter(record => record.rfsYear === activeYear).length} this year`;
  get('count').textContent = `${visible.length} / ${records.length} cables${added}`;
  select(visible.includes(selected) ? selected : null);
}

function showYear(year) {
  activeYear = year;
  timelineYear.value = String(year ?? lastYear);
  timelineYear.setAttribute('aria-valuetext', year === null ? 'Tutti gli anni' : String(year));
  get('timeline-readout').textContent = year ?? 'All';
  const kilometers = measuredCables.reduce((total, record) =>
    total + (record.rfsYear <= (year ?? lastYear) ? record.lengthKm : 0), 0);
  get('timeline-km').textContent = `${kilometerFormat.format(Math.round(kilometers * 10) / 10)} km`;
  timelineAll.setAttribute('aria-pressed', String(year === null));
  filter();
}

function pauseTimeline() {
  clearInterval(timelineTimer);
  timelineTimer = null;
  timelinePlay.textContent = 'Play';
  get('count').setAttribute('aria-live', 'polite');
}

timelinePlay.addEventListener('click', () => {
  if (timelineTimer !== null) {
    pauseTimeline();
    return;
  }
  get('count').setAttribute('aria-live', 'off');
  if (activeYear === null || activeYear >= lastYear) showYear(firstYear);
  timelinePlay.textContent = 'Pause';
  timelineTimer = setInterval(() => {
    showYear(activeYear + 1);
    if (activeYear >= lastYear) pauseTimeline();
  }, 420);
});
timelineYear.addEventListener('input', () => {
  pauseTimeline();
  showYear(Number(timelineYear.value));
});
timelineAll.addEventListener('click', () => {
  pauseTimeline();
  showYear(null);
});

function distanceSquared(x, y, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const squared = dx * dx + dy * dy;
  const t = squared ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / squared)) : 0;
  return (x - a[0] - t * dx) ** 2 + (y - a[1] - t * dy) ** 2;
}

function pick(x, y, radius) {
  let nearest = radius ** 2;
  let result = null;
  for (const {record, lines} of projected) {
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const distance = distanceSquared(x, y, line[i - 1], line[i]);
        if (distance < nearest) {
          nearest = distance;
          result = record;
        }
      }
    }
  }
  return result;
}

function selectSatellite(hit) {
  selectedSatellite = hit?.satellite ?? null;
  const source = get('source');
  source.hidden = !hit;
  get('name').textContent = hit?.satellite[0] ?? 'Select a satellite';
  if (hit) {
    renderSatelliteDetails(hit.satellite, hit.group);
    source.href = hit.group.source;
    source.textContent = 'Network source';
  } else {
    get('info').textContent = 'Select a point to see its network, altitude and NORAD ID. Drag to rotate the globe.';
    source.removeAttribute('href');
  }
  draw();
}

function renderSatelliteDetails(satellite, group = Object.values(orbitalGroups)
  .find(network => network.satellites.includes(satellite))) {
  const [longitude, latitude, altitude] = satellitePosition(satellite);
  const position = Number.isFinite(longitude)
    ? `\nEstimated altitude · ${kilometerFormat.format(Math.round(altitude))} km\nSubsatellite point · ${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`
    : '\nPosition unavailable at this time.';
  get('info').textContent = `Operator · ${group.operator}\nNetwork · ${group.name} (${group.orbit})\nNetwork status · ${networkStatuses[group.status] ?? group.status}\nLaunch year · ${satellite[5] ?? 'Unknown'}\nNORAD · ${satellite[1]}${position}`;
}

function updateSatelliteNetworks() {
  const groups = visibleSatelliteGroups();
  const number = new Intl.NumberFormat('en-US', {useGrouping: 'always'});
  const networkLegend = get('satellite-legend');
  networkLegend.replaceChildren();
  const counts = groups.map(([id, group], index) => {
    const count = group.satellites.filter(launchedBySelectedYear).length;
    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.style.setProperty('--color', networkColors.get(id));
    item.append(swatch, `${index + 1}. ${group.name} · ${number.format(count)}`);
    networkLegend.append(item);
    return count;
  });
  const count = counts.reduce((sum, size) => sum + size, 0);
  get('count').textContent = `${number.format(count)} cataloged satellites · ${counts.filter(Boolean).length} networks`;
  if (!selectedSatellite || !launchedBySelectedYear(selectedSatellite) ||
      !groups.some(([, group]) => group.satellites.includes(selectedSatellite))) selectSatellite(null);
  else draw();
}

function setAtmosphere(enabled) {
  atmosphereMode = enabled;
  atmosphereButton.setAttribute('aria-pressed', String(enabled));
  get('atmosphere-note').hidden = !enabled;
  get('satellite-note').textContent = satelliteNotes + (enabled ? '' : ' Altitude is compressed in this view.');
  canvas.classList.toggle('atmosphere-section', enabled);
}

atmosphereButton.addEventListener('click', () => {
  const enabled = !atmosphereMode;
  if (enabled && globeMode) foldButton.click();
  if (enabled) {
    if (foldFrame !== null) cancelAnimationFrame(foldFrame);
    foldFrame = null;
    foldAmount = 0;
  }
  setAtmosphere(enabled);
  if (!enabled && !globeMode) foldButton.click();
  draw();
});

function setSatelliteMode(enabled) {
  if (satelliteMode === enabled) return;
  satelliteMode = enabled;
  get('show-cables').setAttribute('aria-pressed', String(!enabled));
  get('show-satellites').setAttribute('aria-pressed', String(enabled));
  get('map-title').textContent = enabled ? 'Internet satellites' : 'Marine Cables';
  get('satellite-tools').hidden = !enabled;
  get('filters').hidden = get('cable-timeline').hidden = enabled;
  get('cable-chart').hidden = enabled;
  get('seabed-controls').hidden = enabled || !seabedMode;
  reliefButton.hidden = seabedButton.hidden = enabled;
  for (const legend of document.querySelectorAll('.cable-key')) legend.hidden = enabled;
  if (enabled) {
    pauseTimeline();
    if (!globeMode) foldButton.click();
    updateSatelliteNetworks();
  } else {
    stopOrbitPlayback();
    setAtmosphere(false);
    relief = !globeMode && seabedMode;
    reliefButton.setAttribute('aria-pressed', String(relief));
    get('source').textContent = 'TeleGeography record';
    filter();
  }
  drawProfile();
}

function changeZoom(factor) {
  zoom = Math.max(.75, Math.min(12, zoom * factor));
  draw();
}

canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY, panX, panY,
    longitude: globeLongitude, latitude: globeLatitude, moved: false};
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  if (atmosphereMode) return;
  if (globeMode) {
    globeLongitude = drag.longitude - dx * 55 / globeRadius();
    globeLatitude = Math.max(-85, Math.min(85, drag.latitude + dy * 55 / globeRadius()));
  } else {
    panX = drag.panX + dx;
    panY = drag.panY + dy;
  }
  draw();
});
canvas.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return;
  if (!drag.moved) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (satelliteMode) {
      let hit = null;
      let nearest = event.pointerType === 'touch' ? 12 : 7;
      for (const item of projectedSatellites) {
        const distance = Math.hypot(x - item.x, y - item.y);
        if (distance < nearest) {
          nearest = distance;
          hit = item;
        }
      }
      selectSatellite(hit);
      drag = null;
      return;
    }
    let landing = null;
    let nearest = event.pointerType === 'touch' ? 10 : 5;
    for (const item of projectedLandings) {
      const distance = Math.hypot(x - item.x, y - item.y);
      if (distance < nearest) {
        nearest = distance;
        landing = item.point;
      }
    }
    if (landing) {
      select(null);
      get('name').textContent = landing.name;
      const connected = visible.filter(record => landing.cables.includes(record.id));
      get('info').textContent = `Landing point\n${connected.map(record => record.name).join(', ')}`;
    } else {
      select(pick(x, y, event.pointerType === 'touch' ? 12 : 7));
    }
  }
  drag = null;
});
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('keydown', event => {
  if (!globeMode || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'ArrowLeft') globeLongitude -= 10;
  if (event.key === 'ArrowRight') globeLongitude += 10;
  if (event.key === 'ArrowUp') globeLatitude = Math.min(85, globeLatitude + 10);
  if (event.key === 'ArrowDown') globeLatitude = Math.max(-85, globeLatitude - 10);
  draw();
});
canvas.addEventListener('wheel', event => {
  if (atmosphereMode || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  changeZoom(Math.exp(-event.deltaY * .001));
}, {passive: false});
get('zoom-in').addEventListener('click', () => changeZoom(1.25));
get('zoom-out').addEventListener('click', () => changeZoom(.8));
get('reset').addEventListener('click', () => {
  zoom = 1;
  panX = panY = 0;
  globeLongitude = initialGlobe.longitude;
  globeLatitude = initialGlobe.latitude;
  draw();
});
foldButton.addEventListener('click', () => {
  globeMode = !globeMode;
  if (atmosphereMode) setAtmosphere(false);
  foldButton.setAttribute('aria-pressed', String(globeMode));
  foldButton.textContent = globeMode ? 'Unfold' : 'Fold';
  reliefButton.disabled = globeMode;
  relief = !satelliteMode && seabedMode;
  reliefButton.setAttribute('aria-pressed', String(relief));
  const target = Number(globeMode);
  if (foldFrame !== null) cancelAnimationFrame(foldFrame);
  const start = foldAmount;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    foldAmount = target;
    foldFrame = null;
    draw();
    return;
  }
  const began = performance.now();
  const animate = now => {
    const progress = Math.min(1, (now - began) / 900);
    const eased = progress * progress * (3 - 2 * progress);
    foldAmount = start + (target - start) * eased;
    draw();
    foldFrame = progress < 1 ? requestAnimationFrame(animate) : null;
  };
  foldFrame = requestAnimationFrame(animate);
});
function setSeabed(enabled) {
  seabedMode = enabled;
  seabedButton.setAttribute('aria-pressed', String(enabled));
  get('seabed-controls').hidden = !enabled;
}
seabedButton.addEventListener('click', () => {
  setSeabed(!seabedMode);
  relief = seabedMode;
  reliefButton.setAttribute('aria-pressed', String(relief && !globeMode));
  select(selected);
});
exaggerationControl.addEventListener('input', () => {
  exaggeration = Number(exaggerationControl.value);
  get('exaggeration-value').textContent = `${exaggeration}×`;
  draw();
});
reliefButton.addEventListener('click', () => {
  relief = !relief;
  reliefButton.setAttribute('aria-pressed', String(relief));
  setSeabed(relief);
  select(selected);
});
cable.addEventListener('change', () => select(cable.value ? records[Number(cable.value)] : null));
query.addEventListener('input', filter);
owner.addEventListener('change', filter);
status.addEventListener('change', filter);
get('show-cables').addEventListener('click', () => setSatelliteMode(false));
get('show-satellites').addEventListener('click', () => setSatelliteMode(true));
const sortedNetworks = Object.entries(orbitalGroups).sort(([, a], [, b]) => a.operator.localeCompare(b.operator, 'it'));
for (const [id, group] of sortedNetworks) {
  satelliteNetwork.add(new Option(`${group.operator} · ${group.name}`, id));
}
for (const filter of [satelliteNetwork, satelliteOrbit, satelliteStatus]) {
  filter.addEventListener('change', updateSatelliteNetworks);
}
satelliteLaunchYear.min = String(firstLaunchYear);
satelliteLaunchYear.max = String(lastLaunchYear);
satelliteLaunchYear.value = String(lastLaunchYear);
const launchReadout = get('satellite-launch-readout');
launchReadout.textContent = activeLaunchYear;
satelliteLaunchYear.addEventListener('input', () => {
  activeLaunchYear = Number(satelliteLaunchYear.value);
  launchReadout.textContent = activeLaunchYear;
  updateSatelliteNetworks();
});
const date = new Intl.DateTimeFormat('en-US', {dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC'});
get('satellite-catalog').href = orbitSource;
orbitClock.textContent = new Date(orbitalEpoch).toISOString().slice(11, 19) + ' UTC';
const satelliteNotes = `Orbit estimated from CelesTrak · ${date.format(new Date(orbitalEpoch))} UTC · Two hours at 120× speed. Colors indicate networks. Amazon Leo uses the same purple as Amazon cables.`;
setAtmosphere(false);
get('filters').addEventListener('submit', event => event.preventDefault());
new ResizeObserver(resize).observe(canvas);
showYear(null);

const embeddedView = new URLSearchParams(location.search).get('embed');
if (['cables', 'chart', 'satellites'].includes(embeddedView)) {
  document.body.dataset.embed = embeddedView;
  const legend = embeddedView === 'satellites' ? get('satellite-legend').closest('details') : document.createElement('details');
  if (embeddedView !== 'satellites') {
    const summary = document.createElement('summary');
    const symbols = document.createElement('p');
    summary.textContent = 'Legend';
    symbols.textContent = embeddedView === 'cables' ? '+ Landing point · Dashed: mixed ownership · Dotted: planned' : 'Color: owner · Faint line: planned cable';
    legend.append(summary, get('legend'), symbols);
  }
  legend.classList.add('embedded-legend');
  if (embeddedView !== 'chart') {
    const toolbar = document.createElement('div');
    toolbar.className = 'embedded-tools';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', 'Map controls');
    toolbar.append(foldButton);
    if (embeddedView === 'cables') {
      toolbar.append(seabedButton, owner.closest('label'));
      setSeabed(true);
      foldButton.click();
    } else {
      atmosphereButton.textContent = '3D section';
      toolbar.append(atmosphereButton);
      setSatelliteMode(true);
    }
    toolbar.append(legend);
    canvas.closest('.map').prepend(toolbar);
  } else {
    get('cable-chart').append(legend);
  }
  resize();
}
