const canvas = document.querySelector('#field');
const viewer = document.querySelector('#viewer');
const positionInput = document.querySelector('#construction-position');
const modem = document.querySelector('#dial-up');
const status = document.querySelector('#status');
const layerList = document.querySelector('#layer-list');
const resetButton = document.querySelector('#reset-view');
const viewSelector = document.querySelector('#view-selector');
const viewPosition = document.querySelector('#view-position');
const viewStops = [...document.querySelectorAll('#view-stops button')];
const planeSelector = document.querySelector('#plane-selector');
const planePosition = document.querySelector('#plane-position');
const planeStops = [...document.querySelectorAll('#plane-stops button')];
const termSelector = document.querySelector('#term-selector');
const termPosition = document.querySelector('#term-position');
const termName = document.querySelector('#term-name');
const unfoldStrips = document.querySelector('#unfold-strips');

async function startViewer() {
  if (location.protocol === 'file:') {
    throw new Error('Open this page through a local HTTP server to load the 3D model.');
  }
  const loadWarnings = [];
  const THREE = await import('three');
  const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x050505);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 100);
  const isometricCamera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 100);
  isometricCamera.position.set(5, 5, 5);
  isometricCamera.lookAt(0, 0, 0);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const siteOrbit = new OrbitControls(isometricCamera, canvas);
  siteOrbit.enabled = false;
  siteOrbit.autoRotate = !reducedMotion.matches;
  siteOrbit.autoRotateSpeed = .7;
  siteOrbit.enablePan = false;
  siteOrbit.minZoom = .4;
  siteOrbit.maxZoom = 4;
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.2;
  controls.maxZoom = 12;
  controls.listenToKeyEvents(canvas);
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.7;
  let atlasTexture = null, cableTexture = null, atlasController = null, exploration = null, activeCamera = camera, storyOpen = false;
  let arrivalTime = null;
  let constructionHeld = false;
  let formation, showView;
  let viewAnimation = null;
  let outgoingFrame = null;
  let roomApproach = null;
  let roomDeparture = null;
  let unfoldMotion = null;
  const crossfadeDuration = 850;
  const morphDuration = 950;
  const overheadDuration = 1.5;
  const overheadSpeed = -.12;
  let conceptAngle = 0;
  let sectionAngle = 0;
  const sectionSpeed = .08;
  let overheadTravel = null;
  let briefProgress = null;
  let audioStart = null;
  let lastProgress = -1;
  const arrivalDuration = 2500;
  const constructionEnd = 26;
  const overviewZoom = () => Math.min(camera.right, camera.top) / 1.52;
  function beginConstruction() {
    cancelAnimationFrame(viewAnimation);
    viewAnimation = null;
    outgoingFrame?.remove();
    outgoingFrame = null;
    overheadTravel = null;
    roomApproach = null;
    roomDeparture = null;
    resetUnfoldMotion();
    exploration?.exit();
    siteOrbit.enabled = false;
    controls.enabled = false;
    viewer.classList.add('is-forming');
    isometricCamera.position.set(5, 5, 5);
    isometricCamera.zoom = 1;
    isometricCamera.updateProjectionMatrix();
    isometricCamera.lookAt(0, 0, 0);
    formation.begin();
  }
  function activateSite() {
    arrivalTime = null;
    constructionHeld = false;
    viewer.classList.remove('is-forming');
    positionInput.value = '100';
    viewPosition.value = String(Math.round(Number(viewPosition.value)));
    showView();
  }
  viewer.addEventListener('cube-arrival', event => {
    beginConstruction();
    if (event.detail?.instant) {
      formation.draw(1);
      activateSite();
      return;
    }
    constructionHeld = false;
    lastProgress = -1;
    arrivalTime = performance.now();
    audioStart = Number.isFinite(modem.duration) && modem.currentTime < modem.duration
      ? modem.currentTime : null;
  });
  positionInput.addEventListener('input', () => {
    arrivalTime = null;
    if (positionInput.value === positionInput.max) {
      activateSite();
      return;
    }
    constructionHeld = true;
    beginConstruction();
    formation.draw(Number(positionInput.value) / 100);
    render();
  });
  const render = () => {
    const view = roomDeparture?.camera ?? unfoldMotion?.camera ??
      (viewer.classList.contains('is-forming') || viewer.dataset.view !== 'explore' ? isometricCamera : activeCamera);
    renderer.render(scene, view);
    formation?.renderLabels(view);
  };
  controls.addEventListener('change', render);
  siteOrbit.addEventListener('change', render);
  let previousTime = null;
  renderer.setAnimationLoop((time) => {
    const elapsed = previousTime === null ? 0 : (time - previousTime) / 1000;
    const delta = Math.min(elapsed, 0.1);
    previousTime = time;
    if (constructionHeld) return;
    if (arrivalTime !== null) {
      const showSite = lastProgress === 1 && (audioStart === null || modem.ended);
      if (showSite) {
        activateSite();
        return;
      }
      const progress = THREE.MathUtils.clamp(audioStart === null
        ? (time - arrivalTime) / arrivalDuration
        : modem.ended ? 1
        : (modem.currentTime - audioStart) / Math.max(.01, constructionEnd - audioStart), 0, 1);
      if (progress === lastProgress) return;
      lastProgress = progress;
      formation.draw(progress);
      positionInput.value = String(Math.round(progress * 100));
      render();
      return;
    }
    const scrollingQuestions = viewer.dataset.view === 'vortex' && !reducedMotion.matches;
    if (scrollingQuestions) advanceQuestionBanners(delta);
    if (roomDeparture) {
      advanceRoomDeparture(time);
      return;
    }
    if (unfoldMotion) {
      advanceUnfoldMotion(time);
      return;
    }
    if (roomApproach) {
      advanceRoomApproach(time);
      return;
    }
    if ((overheadTravel || viewer.dataset.view === 'concept' || viewer.dataset.view === 'section') && !reducedMotion.matches) {
      updateSectionCamera(overheadTravel ? elapsed : delta);
      return;
    }
    if (viewer.dataset.view === 'brief' && briefProgress === null && faceAngle !== faceTarget) {
      updateCubeFace(delta);
      return;
    }
    if (siteOrbit.enabled) {
      if (!siteOrbit.update(delta) && scrollingQuestions) render();
      return;
    }
    if (viewer.dataset.view !== 'explore') return;
    if (controls.enabled && !storyOpen) controls.update(delta);
    if (!storyOpen) exploration?.update(delta, elapsed);
    if (storyOpen) return;
    if (atlasTexture) atlasTexture.needsUpdate = true;
    if (cableTexture) cableTexture.needsUpdate = true;
    render();
  });
  const resetView = () => {
    exploration?.exit();
    camera.position.set(3.2, 2.1, 3.2);
    camera.zoom = overviewZoom();
    camera.updateProjectionMatrix();
    controls.target.set(0, 0, 0);
    controls.update();
    render();
  };
  function resize() {
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    const aspect = width / height;
    const wasOverview = camera.zoom === overviewZoom();
    // Leave room below the object for the layer panel on narrow screens.
    const halfHeight = aspect < 1 ? 2.3 / aspect : 1.8;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    if (wasOverview) camera.zoom = overviewZoom();
    camera.updateProjectionMatrix();
    const isometricHeight = 1.75 / Math.min(1, aspect);
    isometricCamera.left = -isometricHeight * aspect;
    isometricCamera.right = isometricHeight * aspect;
    isometricCamera.top = isometricHeight;
    isometricCamera.bottom = -isometricHeight;
    isometricCamera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    exploration?.resize();
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resetView();
  resize();
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    status.textContent = '3D view interrupted. Reload the page to restore it.';
    status.hidden = false;
  });

  const { scene: model } = await new GLTFLoader().loadAsync(new URL('../assets/models/hypernet-vortex.glb', import.meta.url).href);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const longestSide = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(longestSide) || longestSide <= 0) throw new Error('The model contains no displayable geometry.');
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 2 / longestSide;
  model.scale.setScalar(scale);
  model.position.copy(center).multiplyScalar(-scale);
  model.traverse((object) => {
    if (object.isLine) {
      object.material = new THREE.LineBasicMaterial({ color: 0xffa3ff, transparent: true, opacity: 0.85, depthWrite: false });
      object.renderOrder = 2;
    } else if (object.isMesh) {
      object.material.color.setHex(0xffa3ff);
      object.material.depthWrite = false;
      object.material.side = THREE.DoubleSide;
      object.material.polygonOffset = true;
      object.material.polygonOffsetFactor = 1;
      object.material.polygonOffsetUnits = 1;
      object.renderOrder = 1;
    }
  });
  scene.add(model);

  const planes = model.children.find(child => (child.userData.name || child.name) === '05_Planes');
  let surface = null;
  planes?.traverse(object => {
    object.material?.color.setHex(0xffffff);
    if (object.isMesh && !surface) surface = object;
  });
  if (!surface) throw new Error('The model has no plane surfaces.');

  model.updateMatrixWorld(true);
  const {index} = surface.geometry;
  const positions = surface.geometry.getAttribute('position');
  const triangles = [];
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    triangles.push([0, 1, 2].map(offset => new THREE.Vector3()
      .fromBufferAttribute(positions, index ? index.getX(i + offset) : i + offset)
      .applyMatrix4(surface.matrixWorld)));
  }

  const floorHeights = [...new Set(triangles.map(([a]) => a.y.toFixed(6)))]
    .sort((a, b) => Number(b) - Number(a));
  const keywords = new Map();
  const layerNames = new Map();
  try {
    const response = await fetch(new URL('../data/hypernet/layer-keywords.csv', import.meta.url), {cache: 'no-cache'});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    for (const row of (await response.text()).trim().split(/\r?\n/).slice(1)) {
      const [floor, layer, keyword] = row.split(',');
      if (!keyword?.trim()) continue;
      const floorNumber = Number(floor);
      if (!keywords.has(floorNumber)) keywords.set(floorNumber, []);
      layerNames.set(floorNumber, layer.trim());
      keywords.get(floorNumber).push(keyword.trim());
    }
  } catch (error) {
    console.warn('Plane keywords could not be loaded:', error);
  }
  const labelLayer = document.createElement('div');
  labelLayer.className = 'plane-keywords';
  labelLayer.hidden = true;
  viewer.append(labelLayer);
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const connectionLayer = document.createElementNS(svgNamespace, 'svg');
  connectionLayer.classList.add('cut-connections');
  connectionLayer.setAttribute('aria-hidden', 'true');
  const allConnectionsPath = document.createElementNS(svgNamespace, 'path');
  const selectedConnectionsPath = document.createElementNS(svgNamespace, 'path');
  selectedConnectionsPath.classList.add('selected-connections');
  connectionLayer.append(allConnectionsPath, selectedConnectionsPath);
  labelLayer.prepend(connectionLayer);
  const labels = [];
  const axisCoordinates = [];
  const markers = [];
  const connections = [];
  const floors = floorHeights.map((height, index) => ({
    triangles: triangles.filter(([a]) => a.y.toFixed(6) === height),
    name: layerNames.get(index + 1) ?? `Plane ${index + 1}`,
    keywords: keywords.get(index + 1) ?? [],
  }));
  const floorCenters = new Map(floors.map(floor => [
    floor,
    floor.triangles.flat().reduce((sum, vertex) => sum.add(vertex), new THREE.Vector3())
      .divideScalar(floor.triangles.length * 3),
  ]));
  const samples = [];
  const maxKeywords = Math.max(0, ...floors.map(floor => floor.keywords.length));
  for (let index = 0; index < maxKeywords; index++) {
    for (const floor of floors) {
      const keyword = floor.keywords[index];
      if (keyword) samples.push({keyword, floor, triangle: floor.triangles[index % floor.triangles.length]});
    }
  }
  const sampleCount = samples.length;
  const seed = (i, offset) => {
    const value = Math.sin(i * 78.233 + offset * 37.719) * 43758.5453;
    return value - Math.floor(value);
  };
  const point = new THREE.Vector3();
  for (let i = 0; i < sampleCount; i++) {
    const {keyword, floor, triangle: [a, b, c]} = samples[i];
    // Barycentric weights keep the center of each cross on its source triangle.
    const radius = Math.sqrt(seed(i, 1));
    const blend = seed(i, 2);
    point.copy(a).multiplyScalar(1 - radius)
      .addScaledVector(b, radius * (1 - blend))
      .addScaledVector(c, radius * blend);
    const location = point.toArray();
    connections.push(...location, ...floorCenters.get(floor).toArray());
    const element = document.createElement('span');
    element.textContent = keyword;
    element.hidden = true;
    labelLayer.append(element);
    labels.push({sample: i, anchor: point.clone(), element, floor});
    const markerSize = .008 + seed(i, 4) * .008;
    for (let axis = 0; axis < 3; axis++) {
      const start = location.slice();
      const end = location.slice();
      start[axis] -= 7;
      end[axis] += 7;
      axisCoordinates.push(...start, ...end);
      start[axis] = location[axis] - markerSize;
      end[axis] = location[axis] + markerSize;
      markers.push(...start, ...end);
    }
  }

  function makeField(coordinates, opacity, color) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
    return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color, transparent: true, opacity, depthWrite: false,
    }));
  }
  const alphabeticalOrder = new Intl.Collator('en', {sensitivity: 'base'});
  const orderedTerms = floors
    .flatMap(floor => labels.filter(label => label.floor === floor))
    .sort((a, b) => alphabeticalOrder.compare(a.element.textContent, b.element.textContent));
  const termKey = (floor, keyword) => `${floor}:${keyword.trim().toLowerCase()}`;
  const termsByKey = new Map(orderedTerms.map(term => [
    termKey(floors.indexOf(term.floor) + 1, term.element.textContent), term,
  ]));
  const keywordRelations = [];
  const relationsByTerm = new Map(orderedTerms.map(term => [term, []]));
  try {
    const response = await fetch(new URL('../data/hypernet/keyword-connections.csv', import.meta.url), {cache: 'no-cache'});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    for (const row of (await response.text()).trim().split(/\r?\n/).slice(1)) {
      const [floorA, , keywordA, relationship, floorB, , keywordB] = row.split(',');
      if (!keywordA || !keywordB || !relationship) continue;
      const sourceKey = termKey(Number(floorA), keywordA);
      const targetKey = termKey(Number(floorB), keywordB);
      const source = termsByKey.get(sourceKey);
      const target = termsByKey.get(targetKey);
      if (!source || !target) continue;
      const relation = {source, target};
      keywordRelations.push(relation);
      relationsByTerm.get(source).push(relation);
      if (source !== target) relationsByTerm.get(target).push(relation);
    }
  } catch (error) {
    console.warn('Keyword connections could not be loaded:', error);
  }

  let selectedTerm = null;
  const relatedTerms = new Set();
  if (orderedTerms.length) {
    termPosition.max = String(orderedTerms.length);
    const selectTerm = () => {
      selectedTerm?.element.classList.remove('selected-term');
      for (const term of relatedTerms) term.element.classList.remove('related-term');
      relatedTerms.clear();
      selectedTerm = orderedTerms[Number(termPosition.value) - 1];
      selectedTerm.element.classList.add('selected-term');
      termName.textContent = selectedTerm.element.textContent;
      termPosition.setAttribute('aria-valuetext', termName.textContent);
      for (const {source, target} of relationsByTerm.get(selectedTerm)) {
        const related = source === selectedTerm ? target : source;
        relatedTerms.add(related);
        related.element.classList.add('related-term');
      }
      render();
    };
    termPosition.addEventListener('input', selectTerm);
    orderedTerms.forEach(({element}, index) => {
      element.addEventListener('click', () => {
        if (viewer.dataset.view !== 'section') return;
        termPosition.value = String(index + 1);
        selectTerm();
      });
    });
    selectTerm();
  }

  const axes = makeField(axisCoordinates, .12, 0xffa3ff);
  const crosses = makeField(markers, 1, 0x00ff00);
  crosses.renderOrder = 5;
  const constructionModel = model.clone();
  const constructionLayers = [];
  const phaseByLayer = {
    '03_Cube-Hole': [0, .30],
    '02_Cube-Vortex': [.12, .40],
    '04_Vortex': [.28, .44],
    '05_Planes': [.44, .70],
  };
  for (const layer of constructionModel.children) {
    const [start, end] = phaseByLayer[layer.userData.name || layer.name] ?? [0, .40];
    layer.traverse(object => {
      if (!object.material) return;
      object.geometry = object.geometry.clone();
      const geometry = object.geometry;
      const count = geometry.index?.count ?? geometry.getAttribute('position').count;
      const unit = object.isLine ? 2 : 3;
      object.material = object.material.clone();
      object.material.transparent = true;
      object.material.opacity = object.isLine ? .22 : object.material.opacity * .22;
      constructionLayers.push({geometry, count, unit, start, end});
    });
  }
  const construction = new THREE.Group();
  construction.add(constructionModel, axes, crosses);
  construction.visible = false;
  scene.add(construction);
  const previews = new THREE.Group();
  const questioningPlanes = new THREE.Group();
  questioningPlanes.position.copy(model.position);
  questioningPlanes.quaternion.copy(model.quaternion);
  questioningPlanes.scale.copy(model.scale);
  questioningPlanes.add(planes.clone());
  questioningPlanes.traverse(object => {
    if (!object.material) return;
    object.material = object.material.clone();
    object.material.color.setHex(object.isLine ? 0x00ff00 : 0x00c900);
    object.material.transparent = false;
    object.material.opacity = 1;
    object.material.depthWrite = true;
  });
  function makeCoverTexture(background, paint, width = 1024, height = 1024) {
    const face = document.createElement('canvas');
    face.width = width;
    face.height = height;
    const context = face.getContext('2d');
    context.fillStyle = background;
    context.fillRect(0, 0, face.width, face.height);
    context.fillStyle = '#000';
    paint(context);
    const texture = new THREE.CanvasTexture(face);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  const planeQuestions = [
    'Who owns the physical infrastructure of the Internet?',
    'Do we all have the same right to be connected?',
    'How does the Internet become a territory of geopolitical conflict?',
    'What are we willing to sacrifice to inhabit the digital realm?',
    'How does language determine what can be found, known and represented online?',
    'When human expression becomes training data, what remains authentic online?',
    'What can be preserved in an Internet increasingly inhabited by AI agents?',
  ];
  const questionSelector = document.querySelector('#question-selector');
  const questionPosition = document.querySelector('#question-position');
  const questionLayer = document.querySelector('#question-layer');
  const questionText = document.querySelector('#question-text');
  function readQuestion() {
    const index = Number(questionPosition.value) - 1;
    const layer = planeStops[index].textContent;
    const question = planeQuestions[index];
    questionLayer.textContent = layer;
    questionText.textContent = question;
    questionPosition.setAttribute('aria-valuetext', `${layer} — ${question}`);
  }
  questionPosition.addEventListener('input', readQuestion);
  readQuestion();
  const subtitleFont = '300 44px Roboto, sans-serif';
  await Promise.all([subtitleFont, '400 256px Roboto'].map(font => document.fonts.load(font).catch(() => {})));
  const questionBanners = new THREE.Group();
  const foldableWalls = [];
  const unfoldedWallMaterial = new THREE.MeshBasicMaterial({
    color: 0x101010, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const unfoldOutlineMaterial = new THREE.LineBasicMaterial({color: 0x00ff00});
  const unfoldOutlines = new THREE.Group();
  unfoldOutlines.visible = false;
  const bannerHeight = .19;
  const bannerTextureHeight = 256;
  const marqueeTracks = [];
  function advanceQuestionBanners(delta) {
    for (const {texture, speed} of marqueeTracks) {
      texture.offset.x = (texture.offset.x + speed * delta) % 1;
    }
  }
  floors.forEach((floor, index) => {
    const question = planeQuestions[index];
    if (!question) return;
    const center = floorCenters.get(floor);
    const corners = [...new Map(floor.triangles.flat().map(point => [
      `${point.x.toFixed(6)},${point.z.toFixed(6)}`, point,
    ])).values()];
    corners.sort((a, b) => Math.atan2(b.z - center.z, b.x - center.x) -
      Math.atan2(a.z - center.z, a.x - center.x));
    const text = question.toUpperCase();
    const metricsContext = document.createElement('canvas').getContext('2d');
    metricsContext.font = '400 256px Roboto, sans-serif';
    const sample = metricsContext.measureText(text);
    const fontSize = 256 * 51 / (sample.actualBoundingBoxAscent + sample.actualBoundingBoxDescent);
    const font = `400 ${fontSize}px Roboto, sans-serif`;
    metricsContext.font = font;
    const metrics = metricsContext.measureText(text);
    const pixelsPerUnit = bannerTextureHeight / bannerHeight;
    const padding = 110;
    const trackWidth = metrics.width + 2 * padding;
    const canvasWidth = Math.min(Math.ceil(trackWidth), renderer.capabilities.maxTextureSize);
    const texture = makeCoverTexture('#00ff00', context => {
      context.scale(canvasWidth / trackWidth, 1);
      context.font = font;
      const baseline = (bannerTextureHeight + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
      context.fillText(text, padding, baseline);
    }, canvasWidth, bannerTextureHeight);
    texture.wrapS = THREE.RepeatWrapping;
    marqueeTracks.push({texture, speed: .24 * pixelsPerUnit / trackWidth});
    const material = new THREE.MeshBasicMaterial({map: texture});
    const direction = new THREE.Vector3();
    let distanceAlongPerimeter = 0;
    const strip = {start: corners[0], walls: [], length: 0};
    foldableWalls.push(strip);
    corners.forEach((start, edge) => {
      const end = corners[(edge + 1) % corners.length];
      direction.subVectors(end, start);
      const length = direction.length();
      const geometry = new THREE.PlaneGeometry(length, bannerHeight);
      const uv = geometry.getAttribute('uv');
      for (let vertex = 0; vertex < uv.count; vertex++) {
        const distance = distanceAlongPerimeter + uv.getX(vertex) * length;
        uv.setX(vertex, distance * pixelsPerUnit / trackWidth);
      }
      distanceAlongPerimeter += length;
      const banner = new THREE.Mesh(geometry, material);
      banner.position.copy(start).lerp(end, .5);
      banner.position.y -= bannerHeight / 2;
      banner.rotation.y = Math.atan2(-direction.z, direction.x);
      questionBanners.add(banner);
      strip.walls.push({mesh: banner, material, length, center: banner.position.clone(), angle: banner.rotation.y});
      strip.length += length;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((2 * (strip.walls.length + 1) + 1) * 3), 3));
    strip.outline = new THREE.Line(geometry, unfoldOutlineMaterial);
    strip.outline.frustumCulled = false;
    unfoldOutlines.add(strip.outline);
  });

  const briefParagraphs = [
    'The Internet is in continuous expansion and I feel we can only grasp a crystallization of its present condition.',
    'This project conceptualize it as a three-dimensional space that can be explored and sectioned in countless directions. The vertical slice investigated here uses “Control” as critical lens and “Scale” as narrative lines.',
    'Using a critical approach I want to investigates who holds power over the internet and how each of us is entangled within it.',
    'To do that I will allow myself to be lost in this infinite collection of data, remembering that data never represents the objective truth, but that the way in which they are represented build only one subjective narrative among many.',
    'In this sense, here, Seven different stories share one underlying plot: control has taken over the space created for connection. Who owns the power? What room remains for the people entangled in these systems? And if the internet is dead, what can still be saved?',
    'The internet is its field of investigation and the interface is the medium through which it is represented.',
  ];
  function layoutBrief(context, fontSize) {
    const font = `400 ${fontSize}px Arial, sans-serif`;
    context.font = font;
    const paragraphs = briefParagraphs.map(paragraph => {
      const lines = [];
      let line = '';
      for (const word of paragraph.split(' ')) {
        const candidate = line ? `${line} ${word}` : word;
        if (context.measureText(candidate).width > 936) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      lines.push(line);
      return lines;
    });
    const lineHeight = fontSize * 1.23;
    const paragraphGap = fontSize * .52;
    const height = paragraphs.reduce((total, lines) => total + lines.length * lineHeight + paragraphGap, 0);
    return {font, paragraphs, lineHeight, paragraphGap, height};
  }

  const cubeMaterials = ['#00ad00', '#008d00', '#fff', '#008d00', '#fff', '#009a00']
    .map(color => new THREE.MeshBasicMaterial({color, transparent: true}));
  // BoxGeometry assigns index 2 to +Y (top) and index 4 to +Z (front).
  const edgeGap = 40;
  cubeMaterials[2].map = makeCoverTexture('#00ff00', context => {
    const subtitle = 'The fragile Internet.';
    context.font = '600 76px Arial, sans-serif';
    const subtitleMetrics = context.measureText(subtitle);
    const subtitleBaseline = context.canvas.height - edgeGap - subtitleMetrics.actualBoundingBoxDescent;
    context.fillText(subtitle, 44, subtitleBaseline, 936);
    const title = 'CONNECT:';
    context.font = '900 184px Arial, sans-serif';
    const descent = context.measureText(title).actualBoundingBoxDescent;
    context.fillText(title, 44, subtitleBaseline - subtitleMetrics.actualBoundingBoxAscent - 24 - descent, 936);
  });
  cubeMaterials[4].map = makeCoverTexture('#00d800', context => {
    const subtitle = 'Maps of the Internet Across Scales of Control.';
    context.font = subtitleFont;
    const ascent = context.measureText(subtitle).actualBoundingBoxAscent;
    context.fillText(subtitle, 44, edgeGap + ascent, 936);
    let fontSize = 30;
    let layout = layoutBrief(context, fontSize);
    while (layout.height > 830) layout = layoutBrief(context, --fontSize);
    context.font = layout.font;
    let y = 145;
    for (const lines of layout.paragraphs) {
      for (const line of lines) {
        context.fillText(line, 44, y);
        y += layout.lineHeight;
      }
      y += layout.paragraphGap;
    }
  });
  function paintParagraph(context, text, x, y, width, leading) {
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && context.measureText(next).width > width) {
        context.fillText(line, x, y);
        y += leading;
        line = word;
      } else {
        line = next;
      }
    }
    context.fillText(line, x, y);
    return y + leading;
  }
  // The three remaining walls, for Hypernet, Diagram, and Seven layers (-Z, +X, -X).
  cubeMaterials[5].color.set(0xffffff);
  cubeMaterials[5].map = makeCoverTexture('#00d800', context => {
    context.font = '700 86px Arial, sans-serif';
    context.fillText('WHY HYPERNET?', 52, 154, 920);
    context.font = '400 40px Roboto, sans-serif';
    const nextY = paintParagraph(context,
      'Hypernet begins with the hyperlink. A link breaks the linear order of a text and lets us follow several paths through it. The project treats the Internet in the same way, as a space we can enter, navigate and cut along different planes.',
      52, 285, 920, 55);
    paintParagraph(context,
      'The title also invokes the hyperobject. The Internet is too vast and dispersed to grasp in its entirety. Each section offers a partial view, through which we can see the relationships and forms of control that shape the network.',
      52, nextY + 65, 920, 55);
  });
  cubeMaterials[0].color.set(0xffffff);
  cubeMaterials[0].map = makeCoverTexture('#00d800', context => {
    const center = 512;
    const top = 88;
    const bottom = 936;
    const span = bottom - top;
    const halfWidth = 236;

    context.strokeStyle = '#000';
    context.lineWidth = 2.8;
    context.lineCap = 'round';
    context.setLineDash([0.8, 7]);
    for (const offset of [-halfWidth, -158, -70, 70, 158, halfWidth]) {
      context.beginPath();
      context.moveTo(center + offset, top);
      context.bezierCurveTo(center - offset / 3, top, center - offset / 3, bottom, center + offset, bottom);
      context.stroke();
    }
    for (const t of [0, 0.25, 0.375, 0.625, 0.75, 1]) {
      const y = top + span * (3 * t ** 2 - 2 * t ** 3);
      const extent = halfWidth * (1 - 2 * t) ** 2;
      context.beginPath();
      context.moveTo(center - extent, y);
      context.lineTo(center + extent, y);
      context.stroke();
    }

    context.font = '700 30px "Times New Roman", serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (const [label, y] of [['PHYSICAL', top], ['HUMAN', center], ['DIGITAL', bottom]]) {
      const width = context.measureText(label).width;
      context.fillStyle = '#00d800';
      context.fillRect(center - width / 2 - 6, y - 15, width + 12, 30);
      context.fillStyle = '#000';
      context.fillText(label, center, y);
    }
  });
  cubeMaterials[1].color.set(0xffffff);
  cubeMaterials[1].map = makeCoverTexture('#00d800', context => {
    context.font = '700 76px Arial, sans-serif';
    context.fillText('SEVEN LAYERS', 52, 106);
    planeStops.forEach((stop, index) => {
      const y = 198 + index * 116;
      context.font = '700 37px Roboto, sans-serif';
      context.fillText(`${String(index + 1).padStart(2, '0')}   ${stop.textContent}`, 52, y);
      context.font = '400 28px Roboto, sans-serif';
      paintParagraph(context, planeQuestions[index], 130, y + 38, 840, 34);
    });
  });
  const opaqueCube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), cubeMaterials);
  opaqueCube.renderOrder = 6;
  const constructionMaterials = new Map();
  construction.traverse(object => {
    if (object.material) constructionMaterials.set(object.material, object.material.opacity);
  });
  const cubeOutline = new THREE.LineSegments(
    new THREE.EdgesGeometry(opaqueCube.geometry),
    new THREE.LineBasicMaterial({color: 0xffa3ff, transparent: true, opacity: .48}),
  );
  const planeOutlines = new THREE.Group();
  const outlineByFloor = floors.map(floor => {
    const geometry = new THREE.BufferGeometry().setFromPoints(floor.triangles.flat());
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({color: 0xffa3ff, transparent: true, opacity: .9, depthWrite: false}),
    );
    geometry.dispose();
    planeOutlines.add(outline);
    return outline;
  });
  let focusedFloor = null;
  let roomIndex = 0;
  let roomEntryFromQuestioning = false;
  let pendingRoom = 0;
  let foldingRoom = null;
  let libraryLayer = 0;
  function syncPlaneSelector(index) {
    if (index >= 0) planePosition.value = String(index + 1);
    planePosition.setAttribute('aria-valuetext', planeStops[index]?.textContent ?? 'All planes');
    planeStops.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  }
  function focusPlane(index) {
    focusedFloor = floors[index] ?? null;
    syncPlaneSelector(index);
    outlineByFloor.forEach(({material}, i) => {
      const selected = i === index;
      material.color.setHex(selected ? 0x00ff00 : 0xffa3ff);
      material.opacity = selected || !focusedFloor ? .9 : .24;
    });
    render();
  }
  function selectPlane(index, focus) {
    if (viewer.dataset.view === 'explore') {
      if (roomDeparture) {
        roomDeparture = null;
        viewPosition.value = String(currentViewIndex());
      }
      exploration?.visit(index, focus);
    } else if (viewer.dataset.view === 'library') {
      if (!planeStops[index]) return;
      libraryLayer = index;
      syncPlaneSelector(index);
      if (focus) openLayerWindow(index);
    } else {
      focusPlane(index);
    }
  }
  syncPlaneSelector(-1);
  planeStops.forEach((button, i) => {
    button.addEventListener('click', () => {
      const index = viewer.dataset.view === 'concept' && focusedFloor === floors[i] ? -1 : i;
      selectPlane(index, true);
    });
  });
  const selectPlaneFromRange = () => selectPlane(Number(planePosition.value) - 1, false);
  planePosition.addEventListener('input', selectPlaneFromRange);
  planePosition.addEventListener('click', selectPlaneFromRange);
  planePosition.addEventListener('change', () => {
    if (viewer.dataset.view === 'library') selectPlane(Number(planePosition.value) - 1, true);
  });
  const conceptLinks = makeField(connections, .38, 0xffa3ff);
  const termMarkers = makeField(markers, .85, 0x00ff00);
  const gridCoordinates = [];
  const gridDivisions = 12;
  for (let i = 0; i <= gridDivisions; i++) {
    const coordinate = -1 + 2 * i / gridDivisions;
    gridCoordinates.push(coordinate, -1, 0, coordinate, 1, 0);
    gridCoordinates.push(-1, coordinate, 0, 1, coordinate, 0);
  }
  const sectionGrid = makeField(gridCoordinates, .42, 0xffa3ff);
  const sectionContent = new THREE.Group();
  sectionContent.add(sectionGrid, termMarkers.clone());
  sectionContent.visible = false;
  scene.add(sectionContent);
  previews.add(opaqueCube, questioningPlanes, questionBanners, unfoldOutlines, cubeOutline, planeOutlines, conceptLinks, termMarkers);
  previews.visible = false;
  scene.add(previews);
  const layerStories = [
    'The Internet runs through cables on the ocean floor and satellites in orbit. Following who owns and operates them reveals how much of this infrastructure is privately controlled, and how much of that control is concentrated among Big Tech companies. The ability of billions to communicate can depend on decisions made by very few actors.',
    'Where we live shapes both the quality of our connection and the parts of the Internet we can reach. The early allocation of IPv4 addresses favored countries already well positioned to claim them. Today, those scarce addresses help keep data centers reachable. In China, state filtering further shapes which parts of the web people can access.',
    'In hybrid warfare, actions carried out through networks have consequences on the ground. A digital disruption can cancel flights or stop a refrigeration system. A widespread outage in the Microsoft ecosystem also exposes how much daily life depends on a few shared systems. Those dependencies give whoever can disrupt them power far beyond the screen.',
    'To take part in a new public space, we leave behind fragments of ourselves. A profile, a search or a conversation turns part of our identity into data. Being online gives us a place to speak and participate in public life. The same acts also produce the currency of this world, and we pay with what we reveal about ourselves.',
    'Through the Internet Archive, this layer asks what the web contains, which languages it speaks and what kinds of content it preserves. Language shapes what we can find, who can take part and whose knowledge becomes visible. What the archive preserves helps determine what this digital world will remember of itself.',
    'As humans and bots share the Internet, who are we really talking to? Our likes and interactions feed a mirror that shows us what we already want, then tries to sell it back to us. Polished, instant answers make that reflection more convincing. As time online accelerates, waiting, doubting and getting things wrong become harder to tolerate.',
    'What is left in the long tail of the Internet? Personal sites, forgotten pages and fragments of digital memory persist at the margins of a web increasingly inhabited by bots and AI agents. Some survive because they attract little attention and offer little to monetize. They can simply remain online, without having to become anything more.',
  ];
  const barcodePatterns = floors.map((_, index) => {
    const bands = [];
    for (let i = 0, start = 0; start < 1000; i++) {
      const end = Math.min(1000, start + 1 + ((i * 17 + index * 13 + i * i) % 7));
      bands.push({start, end, color: i % 2 ? '#fff' : '#050505'});
      start = end;
    }
    return bands;
  });
  const atlasFrames = new Map();
  const storyByLayer = [];
  const storyDialog = document.querySelector('#unfold-story');
  const storyTitle = document.querySelector('#unfold-story-title');
  const storyContent = document.querySelector('#unfold-story-content');
  const filmTracks = floors.map((floor, index) => {
    const strip = document.createElement('li');
    strip.className = 'film-strip';
    strip.style.setProperty('--strip-index', index);
    const caption = document.createElement('button');
    caption.type = 'button';
    caption.setAttribute('aria-haspopup', 'dialog');
    caption.className = 'barcode-question';
    caption.textContent = planeQuestions[index];
    const barcode = document.createElement('button');
    barcode.type = 'button';
    barcode.className = 'film-barcode';
    barcode.setAttribute('aria-label', `Enter ${planeStops[index].textContent}`);
    const bars = barcodePatterns[index].map(({start, end, color}) =>
      `${color} ${start / 10}% ${end / 10}%`);
    barcode.style.backgroundImage = `linear-gradient(90deg, ${bars.join(',')})`;
    strip.append(caption, barcode);
    const content = document.createElement('section');
    storyByLayer[index] = content;
    barcode.addEventListener('click', () => foldIntoRoom(barcode, index));
    caption.addEventListener('click', () => openLayerStory(index));

    const cover = document.createElement('div');
    cover.className = 'film-frame film-cover';
    const question = document.createElement('p');
    question.textContent = planeQuestions[index];
    const story = document.createElement('p');
    story.className = 'film-story';
    story.textContent = layerStories[index];
    cover.append(question, story);
    content.append(cover);

    const atlasFrame = document.createElement('canvas');
    atlasFrame.className = 'film-frame film-atlas';
    atlasFrame.setAttribute('role', 'img');
    atlasFrame.hidden = true;
    atlasFrames.set(index, atlasFrame);
    content.append(atlasFrame);

    for (let start = 0; start < floor.keywords.length; start += 5) {
      const frame = document.createElement('div');
      frame.className = 'film-frame film-terms';
      frame.textContent = floor.keywords.slice(start, start + 5).join(' · ');
      content.append(frame);
    }
    return strip;
  });
  function openLayerStory(index) {
    if (storyDialog.open) return;
    storyTitle.textContent = planeStops[index].textContent;
    storyContent.replaceChildren(storyByLayer[index]);
    storyDialog.showModal();
  }

  const layerWindows = new Map();
  let layerWindowDepth = 0;
  new ResizeObserver(() => {
    for (const panel of layerWindows.values()) {
      if (panel.classList.contains('is-maximized')) continue;
      panel.style.left = `${Math.min(panel.offsetLeft, Math.max(0, viewer.clientWidth - panel.offsetWidth))}px`;
      panel.style.top = `${Math.min(panel.offsetTop, Math.max(0, viewer.clientHeight - panel.offsetHeight))}px`;
    }
  }).observe(viewer);

  function openLayerWindow(index) {
    if (index === 0) {
      for (const [mode, title] of [
        ['cables', 'Submarine cables & bathymetry'],
        ['satellites', 'Internet satellites'],
        ['chart', 'Cable length by activation year'],
      ]) showLayerWindow(index, mode, title);
      return;
    }
    showLayerWindow(index, index, planeStops[index].textContent);
  }

  function showLayerWindow(index, key, title) {
    const existing = layerWindows.get(key);
    if (existing) {
      existing.style.zIndex = String(++layerWindowDepth);
      existing.querySelector('header').focus({preventScroll:true});
      return;
    }
    const panel = document.createElement('section');
    panel.className = 'layer-window';
    const header = document.createElement('header');
    header.tabIndex = 0;
    const heading = document.createElement('h2');
    heading.id = `explore-window-title-${key}`;
    heading.textContent = title;
    panel.setAttribute('aria-labelledby', heading.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', `Close ${heading.textContent}`);
    close.addEventListener('click', () => {
      layerWindows.delete(key);
      panel.remove();
      planeStops[index].focus({preventScroll:true});
    });
    const actions = document.createElement('div');
    actions.className = 'layer-window-actions';
    const maximize = document.createElement('button');
    maximize.type = 'button';
    maximize.textContent = '□';
    maximize.setAttribute('aria-label', `Maximize ${title}`);
    maximize.setAttribute('aria-pressed', 'false');
    maximize.addEventListener('click', () => {
      const expanded = panel.classList.toggle('is-maximized');
      maximize.textContent = expanded ? '❐' : '□';
      maximize.setAttribute('aria-label', `${expanded ? 'Restore' : 'Maximize'} ${title}`);
      maximize.setAttribute('aria-pressed', String(expanded));
    });
    if (key !== 'chart') actions.append(maximize);
    actions.append(close);
    header.append(heading, actions);
    const body = document.createElement('div');
    body.className = 'layer-window-content';
    if (index === 0) {
      panel.dataset.visualization = key;
      body.classList.add('layer-window-embed');
      const frame = document.createElement('iframe');
      frame.title = title;
      frame.src = `../../maps/1.Ownership/preview/index.html?v=window-edges&embed=${key}`;
      body.append(frame);
    } else {
      body.append(storyByLayer[index]);
      exposeAtlasFrame(index);
    }
    panel.append(header, body);
    document.querySelector('#explore-windows').append(panel);
    layerWindows.set(key, panel);
    const front = () => { panel.style.zIndex = String(++layerWindowDepth); };
    const place = (left, top) => {
      panel.style.left = `${THREE.MathUtils.clamp(left, 0, Math.max(0, viewer.clientWidth - panel.offsetWidth))}px`;
      panel.style.top = `${THREE.MathUtils.clamp(top, 0, Math.max(0, viewer.clientHeight - panel.offsetHeight))}px`;
    };
    const step = (layerWindows.size - 1) * 20;
    const available = viewer.clientWidth - panel.offsetWidth;
    if (index === 0 && viewer.clientWidth >= 720) {
      const gap = 25;
      const left = key === 'chart' ? available * .38 :
        viewer.clientWidth / 2 + (key === 'cables' ? -panel.offsetWidth - gap : gap * .40);
      const top = key === 'cables' ? .07 : key === 'satellites' ? .13 : .59;
      place(left, viewer.clientHeight * top);
    } else {
      place(available / 2 + step, viewer.clientHeight * .14 + step);
    }
    front();
    panel.addEventListener('pointerdown', front);
    panel.addEventListener('focusin', front);
    const frame = body.querySelector('iframe');
    frame?.addEventListener('load', () => frame.contentDocument?.addEventListener('pointerdown', front));
    const clamp = THREE.MathUtils.clamp;
    function trackPointer(handle, apply) {
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.target.closest('button') || panel.classList.contains('is-maximized')) return;
        event.preventDefault();
        if (handle === header) header.focus({preventScroll:true});
        const {offsetLeft, offsetTop, offsetWidth, offsetHeight} = panel;
        const startX = event.clientX;
        const startY = event.clientY;
        viewer.classList.add('moving-layer-window');
        handle.setPointerCapture(event.pointerId);
        const move = pointer => {
          if (pointer.pointerId === event.pointerId) {
            apply(pointer.clientX - startX, pointer.clientY - startY, offsetLeft, offsetTop, offsetWidth, offsetHeight);
          }
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('lostpointercapture', () => {
          handle.removeEventListener('pointermove', move);
          viewer.classList.remove('moving-layer-window');
        }, {once:true});
      });
    }
    trackPointer(header, (x, y, left, top) => place(left + x, top + y));
    for (const edge of key === 'chart' ? [] : ['top', 'right', 'bottom', 'left']) {
      const handle = document.createElement('div');
      handle.className = `layer-window-edge edge-${edge}`;
      panel.append(handle);
      trackPointer(handle, (dx, dy, left, top, width, height) => {
        const right = left + width;
        const bottom = top + height;
        const minWidth = Math.min(240, viewer.clientWidth * .9);
        const minHeight = Math.min(140, viewer.clientHeight);
        if (edge === 'left') left = clamp(left + dx, 0, Math.max(0, right - minWidth));
        if (edge === 'top') top = clamp(top + dy, 0, Math.max(0, bottom - minHeight));
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
        panel.style.width = `${edge === 'right' ? clamp(width + dx, minWidth, viewer.clientWidth - left) : right - left}px`;
        panel.style.height = `${edge === 'bottom' ? clamp(height + dy, minHeight, viewer.clientHeight - top) : bottom - top}px`;
      });
    }
    header.focus({preventScroll:true});
  }
  unfoldStrips.append(...filmTracks);

  const filmSources = new Map();
  function exposeAtlasFrame(index) {
    const source = filmSources.get(index);
    const frame = atlasFrames.get(index);
    if (!source || !frame) return;
    frame.width = source.width;
    frame.height = source.height;
    frame.getContext('2d').drawImage(source, 0, 0);
    frame.hidden = false;
  }
  function registerAtlasFrame(index, source, description) {
    filmSources.set(index, source);
    atlasFrames.get(index)?.setAttribute('aria-label', description);
    if (viewer.dataset.view === 'unfold') exposeAtlasFrame(index);
  }

  const projected = new THREE.Vector3();
  let visibleSamples = 0;
  formation = {
    begin() {
      setBriefProgress(null);
      sectionContent.visible = false;
      model.visible = false;
      previews.visible = false;
      construction.visible = true;
      labelLayer.hidden = false;
    },
    draw(progress) {
      const wordProgress = THREE.MathUtils.clamp((progress - .70) / .30, 0, 1);
      visibleSamples = progress === 1 ? sampleCount : Math.floor(sampleCount * wordProgress);
      const visibleVertices = 6 * visibleSamples;
      axes.geometry.setDrawRange(0, visibleVertices);
      crosses.geometry.setDrawRange(0, visibleVertices);
      for (const {geometry, count, unit, start, end} of constructionLayers) {
        const portion = THREE.MathUtils.clamp((progress - start) / (end - start), 0, 1);
        geometry.setDrawRange(0, Math.floor(count / unit * portion) * unit);
      }
    },
    renderLabels(view) {
      if (labelLayer.hidden) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const selectorRect = viewSelector.getBoundingClientRect();
      const concept = viewer.dataset.view === 'concept' && !construction.visible;
      const section = viewer.dataset.view === 'section' && !viewer.classList.contains('is-forming');
      const occupied = construction.visible && !section ? [] : [selectorRect];
      if (concept) occupied.push(planeSelector.getBoundingClientRect());
      if (section && !termSelector.hidden) occupied.push(termSelector.getBoundingClientRect());
      const count = construction.visible ? visibleSamples : concept || section ? sampleCount : 0;
      for (const {sample, element, floor} of labels) {
        element.hidden = sample >= count || Boolean(concept && focusedFloor && floor !== focusedFloor);
      }
      const connectionPoints = new Map();
      const visible = labels.filter(label => !label.element.hidden);
      if (section) {
        const priority = label => label === selectedTerm ? 0 : relatedTerms.has(label) ? 1 : 2;
        visible.sort((a, b) => priority(a) - priority(b));
      }
      const measured = visible.map(label => ({...label, width: label.element.offsetWidth}));
      for (const {anchor, element, width: textWidth} of measured) {
        projected.copy(anchor);
        if (section) projected.applyMatrix4(sectionContent.matrixWorld);
        projected.project(view);
        const x = (projected.x + 1) * width / 2;
        const y = (1 - projected.y) * height / 2;
        if (section) connectionPoints.set(element, [x, y]);
        const candidates = [0, -12, 12, -24, 24].flatMap(offset => [
          {left: x + 6, top: y - 6 + offset},
          {left: x - textWidth - 6, top: y - 6 + offset},
        ]);
        const inside = candidates.filter(({left, top}) =>
          left >= 0 && top >= 0 && left + textWidth <= width && top + 12 <= height);
        const free = inside.find(({left, top}) => occupied.every(box =>
          left >= box.right || left + textWidth <= box.left || top >= box.bottom || top + 12 <= box.top));
        if (!free && (!construction.visible || section)) {
          element.hidden = true;
          continue;
        }
        const {left, top} = free ?? inside[0] ?? candidates[0];
        occupied.push({left, top, right: left + textWidth, bottom: top + 12});
        element.style.transform = `translate(${left}px, ${top}px)`;
        if (section) connectionPoints.set(element, [left + textWidth / 2, top + 6]);
      }
      if (section) {
        const background = [];
        const highlighted = [];
        for (const {source, target} of keywordRelations) {
          const start = connectionPoints.get(source.element);
          const end = connectionPoints.get(target.element);
          if (!start || !end || source === target) continue;
          const paths = source === selectedTerm || target === selectedTerm ? highlighted : background;
          paths.push(`M${start[0].toFixed(1)},${start[1].toFixed(1)} L${end[0].toFixed(1)},${end[1].toFixed(1)}`);
        }
        allConnectionsPath.setAttribute('d', background.join(' '));
        selectedConnectionsPath.setAttribute('d', highlighted.join(' '));
      }
    },
  };
  function setBriefProgress(progress) {
    briefProgress = progress;
    const opacity = progress ?? 0;
    for (const [material, originalOpacity] of constructionMaterials) {
      material.opacity = originalOpacity * (1 - opacity);
    }
    for (const material of opaqueCube.material) material.opacity = progress ?? 1;
    labelLayer.style.opacity = String(1 - opacity);
  }

  showView = (index = Math.round(Number(viewPosition.value)), preserveCamera = false, room = 0) => {
    cancelRoomFold();
    resetUnfoldMotion();
    setBriefProgress(null);
    const selected = viewStops[index];
    const view = selected.dataset.view;
    const exploring = view === 'explore';
    const library = view === 'library';
    if (!library && layerWindows.size) {
      for (const panel of layerWindows.values()) panel.remove();
      layerWindows.clear();
      layerWindowDepth = 0;
      viewer.classList.remove('moving-layer-window');
    }
    const system = view === 'system';
    const section = view === 'section';
    const previous = viewer.dataset.view;
    const questioning = view === 'vortex';
    const travel = (view === 'concept' && previous === 'brief') ||
      (section && previous === 'concept') || (questioning && previous === 'section');
    overheadTravel = travel && !reducedMotion.matches ? {
      start: new THREE.Spherical().setFromVector3(isometricCamera.position),
      angle: previous === 'concept' ? conceptAngle : new THREE.Spherical().setFromVector3(isometricCamera.position).theta,
      zoom: isometricCamera.zoom,
      elapsed: 0,
    } : null;
    viewer.dataset.view = view;
    renderer.setClearColor(library ? 0x000000 : 0x050505);
    viewer.classList.remove('is-forming');
    viewPosition.setAttribute('aria-valuetext', selected.textContent);
    for (const stop of viewStops) stop.setAttribute('aria-current', String(stop === selected));
    viewSelector.hidden = false;
    planeSelector.hidden = view !== 'concept' && !exploring && !library;
    planeSelector.setAttribute('aria-label', library ? 'Explore layers' : exploring ? 'Inhabit rooms' : 'Map planes');
    planePosition.setAttribute('aria-label', library ? 'Layer' : exploring ? 'Room' : 'Map plane');
    if (!planeSelector.hidden) {
      syncPlaneSelector(library ? libraryLayer : exploring ? roomIndex : floors.indexOf(focusedFloor));
    }
    const unfolding = view === 'unfold';
    termSelector.hidden = !section || !orderedTerms.length;
    questionSelector.hidden = !questioning;
    faceSelector.hidden = view !== 'brief';
    if (view === 'brief' && !(preserveCamera && previous === 'brief')) {
      facePosition.value = '0';
      faceAngle = faceTarget = briefCamera.theta;
      syncFaceSelector(0);
    }
    sectionContent.visible = section;
    unfoldStrips.hidden = !unfolding;
    if (unfolding && previous !== 'unfold') {
      unfoldStrips.scrollTop = 0;
      unfoldStrips.scrollLeft = 0;
      for (const index of filmSources.keys()) exposeAtlasFrame(index);
    }
    construction.visible = system;
    if (construction.visible) formation.draw(1);
    previews.visible = !exploring && !library && !construction.visible && !unfolding;
    model.visible = exploring;
    labelLayer.hidden = !system && view !== 'concept' && view !== 'section';
    opaqueCube.visible = view === 'brief';
    questioningPlanes.visible = questioning;
    questionBanners.visible = questioning;
    cubeOutline.visible = view === 'concept';
    planeOutlines.visible = view === 'concept';
    conceptLinks.visible = view === 'concept';
    termMarkers.visible = view === 'concept';
    if (!exploring) exploration?.exit();
    controls.enabled = exploring;
    siteOrbit.enabled = system || (questioning && !overheadTravel);
    // Keep the question banners upright and readable when dragging toward a pole.
    siteOrbit.minPolarAngle = questioning ? THREE.MathUtils.degToRad(25) : 0;
    siteOrbit.maxPolarAngle = questioning ? THREE.MathUtils.degToRad(85) : Math.PI;
    pendingRoom = room;
    roomEntryFromQuestioning = exploring && previous === 'vortex';
    if (exploring) exploration?.visit(pendingRoom, false, roomEntryFromQuestioning);
    isometricCamera.zoom = view === 'brief' ? briefZoom : view === 'concept' ? 1.25 : 1;
    isometricCamera.up.set(0, 1, 0);
    if (!preserveCamera) switch (view) {
      case 'concept':
        conceptAngle = overheadTravel?.start.theta ?? 0;
        updateSectionCamera(0);
        return;
      case 'section':
        sectionAngle = 0;
        updateSectionCamera(0);
        return;
      case 'vortex':
        if (overheadTravel) {
          updateSectionCamera(0);
          return;
        }
        isometricCamera.position.setFromSpherical(questioningCamera);
        break;
      case 'brief':
        isometricCamera.position.setFromSpherical(briefCamera);
        break;
      default:
        isometricCamera.position.set(5, 5, 5);
    }
    isometricCamera.lookAt(0, 0, 0);
    isometricCamera.updateProjectionMatrix();
    if (siteOrbit.enabled) siteOrbit.update(0);
    render();
  };
  const questioningCamera = new THREE.Spherical().setFromCartesianCoords(3.6, 1.9, 6);
  function updateSectionCamera(delta) {
    const concept = viewer.dataset.view === 'concept';
    const questioning = viewer.dataset.view === 'vortex';
    if (concept) conceptAngle = (conceptAngle + overheadSpeed * delta) % (2 * Math.PI);
    if (!concept && !questioning && !overheadTravel) sectionAngle = (sectionAngle + sectionSpeed * delta) % (2 * Math.PI);
    let angle = concept ? conceptAngle : questioning ? questioningCamera.theta : 0;
    let polar = concept ? 0 : questioning ? questioningCamera.phi : Math.PI / 2;
    let distance = questioning ? questioningCamera.radius : 6;
    let zoom = concept ? 1.25 : questioning ? 1 : 1.36;
    if (overheadTravel) {
      const {start, angle: startAngle} = overheadTravel;
      overheadTravel.elapsed += delta;
      const progress = THREE.MathUtils.smoothstep(overheadTravel.elapsed, 0, overheadDuration);
      if (!concept) {
        const difference = angle - startAngle;
        const turn = Math.atan2(Math.sin(difference), Math.cos(difference));
        angle = startAngle + turn * progress;
      }
      polar = THREE.MathUtils.lerp(start.phi, polar, progress);
      distance = THREE.MathUtils.lerp(start.radius, distance, progress);
      zoom = THREE.MathUtils.lerp(overheadTravel.zoom, zoom, progress);
      if (progress === 1) {
        overheadTravel = null;
        if (questioning) siteOrbit.enabled = true;
      }
    }
    if (!concept && !questioning) sectionContent.rotation.y = -sectionAngle;
    isometricCamera.position.setFromSphericalCoords(distance, polar, angle);
    if (questioning) {
      isometricCamera.up.set(0, 1, 0);
    } else {
      isometricCamera.up.set(
        -Math.cos(polar) * Math.sin(angle),
        Math.sin(polar),
        -Math.cos(polar) * Math.cos(angle),
      );
    }
    isometricCamera.lookAt(0, 0, 0);
    isometricCamera.zoom = zoom;
    isometricCamera.updateProjectionMatrix();
    if (questioning && siteOrbit.enabled) siteOrbit.update(0);
    render();
  }

  const briefCamera = new THREE.Spherical().setFromCartesianCoords(2.5, 3.8, 7.4);
  const briefZoom = 1.12;
  const faceSelector = document.querySelector('#face-selector');
  const facePosition = document.querySelector('#face-position');
  const faceStops = [...faceSelector.querySelectorAll('button')];
  let faceAngle = briefCamera.theta;
  let faceTarget = faceAngle;

  function syncFaceSelector(index) {
    facePosition.setAttribute('aria-valuetext', faceStops[index].textContent);
    faceStops.forEach((button, i) => button.setAttribute('aria-current', String(i === index)));
  }
  function selectCubeFace(index) {
    facePosition.value = String(index);
    syncFaceSelector(index);
    faceTarget = briefCamera.theta + index * Math.PI / 2;
    if (reducedMotion.matches) updateCubeFace(1);
  }
  function updateCubeFace(elapsed) {
    const weight = reducedMotion.matches ? 1 : 1 - Math.exp(-elapsed * 7);
    faceAngle = THREE.MathUtils.lerp(faceAngle, faceTarget, weight);
    if (Math.abs(faceAngle - faceTarget) < .001) faceAngle = faceTarget;
    isometricCamera.position.setFromSphericalCoords(briefCamera.radius, briefCamera.phi, faceAngle);
    isometricCamera.lookAt(0, 0, 0);
    render();
  }
  facePosition.addEventListener('input', () => selectCubeFace(Number(facePosition.value)));
  faceStops.forEach((button, index) => button.addEventListener('click', () => selectCubeFace(index)));

  const transitionCamera = new THREE.Spherical();
  let briefTransitionAngle = briefCamera.theta;
  function displayBriefTransition(progress) {
    if (briefProgress === null) {
      transitionCamera.setFromVector3(isometricCamera.position);
      briefTransitionAngle = viewer.dataset.view === 'brief' ? faceAngle : briefCamera.theta;
    }
    setBriefProgress(progress);
    const angle = briefTransitionAngle - transitionCamera.theta;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    isometricCamera.position.setFromSphericalCoords(
      THREE.MathUtils.lerp(transitionCamera.radius, briefCamera.radius, progress),
      THREE.MathUtils.lerp(transitionCamera.phi, briefCamera.phi, progress),
      transitionCamera.theta + turn * progress,
    );
    isometricCamera.lookAt(0, 0, 0);
    siteOrbit.enabled = false;
    construction.visible = progress < 1;
    previews.visible = true;
    questioningPlanes.visible = false;
    questionBanners.visible = false;
    cubeOutline.visible = false;
    planeOutlines.visible = false;
    conceptLinks.visible = false;
    termMarkers.visible = false;
    opaqueCube.visible = progress > 0;
    labelLayer.hidden = progress === 1;
    isometricCamera.zoom = THREE.MathUtils.lerp(1, briefZoom, progress);
    isometricCamera.updateProjectionMatrix();
    render();
  }

  const currentViewIndex = () => viewStops.findIndex(stop => stop.dataset.view === viewer.dataset.view);

  function approachFirstRoom(index) {
    if (roomApproach) return;
    overheadTravel = null;
    siteOrbit.enabled = false;
    const target = floorCenters.get(floors[0]);
    const start = isometricCamera.position.clone();
    const horizontal = new THREE.Vector3(start.x, 0, start.z).normalize();
    const end = target.clone().addScaledVector(horizontal, 1.2);
    end.y += 4.1;
    roomApproach = {
      index, start, end, target, zoom: isometricCamera.zoom, time: performance.now(),
    };
  }

  function advanceRoomApproach(time) {
    const {index, start, end, target, zoom, time: startTime} = roomApproach;
    const fraction = THREE.MathUtils.clamp((time - startTime) / 1150, 0, 1);
    const progress = fraction * fraction * (3 - 2 * fraction);
    isometricCamera.position.copy(start).lerp(end, progress);
    isometricCamera.lookAt(target.clone().multiplyScalar(progress));
    isometricCamera.zoom = THREE.MathUtils.lerp(zoom, 2.65, progress);
    isometricCamera.updateProjectionMatrix();
    if (fraction === 1) {
      roomApproach = null;
      crossfadeTo(index, true);
      return;
    }
    render();
  }

  function resetUnfoldMotion(keepRevealed = false) {
    if (!keepRevealed) unfoldStrips.classList.remove('from-rooms');
    if (!unfoldMotion) return;
    unfoldStrips.classList.remove('is-unfolding');
    unfoldStrips.style.removeProperty('--film-content-opacity');
    for (const row of filmTracks) row.style.transform = '';
    unfoldOutlines.visible = false;
    unfoldMotion = null;
    for (const {walls} of foldableWalls) {
      for (const {mesh, material, center, angle} of walls) {
        mesh.material = material;
        mesh.position.copy(center);
        mesh.rotation.y = angle;
        mesh.scale.x = 1;
      }
    }
  }

  function startUnfoldMotion(motion) {
    unfoldMotion = motion;
    unfoldStrips.hidden = true;
    unfoldStrips.classList.add('from-rooms', 'is-unfolding');
    previews.visible = questionBanners.visible = unfoldOutlines.visible = true;
    for (const {walls} of foldableWalls) {
      for (const {mesh} of walls) mesh.material = unfoldedWallMaterial;
    }
    advanceUnfoldMotion(performance.now());
  }

  function advanceUnfoldMotion(time) {
    const elapsed = time - unfoldMotion.start;
    const cameraDuration = unfoldMotion.cameraDuration ?? 3300;
    const foldStart = unfoldMotion.foldStart ?? 1700;
    const zoomProgress = THREE.MathUtils.smoothstep(elapsed, cameraDuration, cameraDuration + 700);
    const width = 3.15;
    const framingCamera = unfoldMotion.keepLayersInView ? unfoldMotion.camera : null;
    const projectedCorner = framingCamera && new THREE.Vector3();
    let requiredFrame = 1;
    positionUnfoldCamera(unfoldMotion, elapsed);
    framingCamera?.updateMatrixWorld();
    for (const [index, strip] of foldableWalls.entries()) {
      const progress = THREE.MathUtils.smoothstep(elapsed, foldStart + index * 55, cameraDuration - (6 - index) * 55);
      let x = THREE.MathUtils.lerp(strip.start.x, -width / 2, progress);
      let z = THREE.MathUtils.lerp(strip.start.z, 0, progress);
      const y = strip.start.y - bannerHeight / 2;
      const points = [[x, z]];
      for (const {mesh, length, angle} of strip.walls) {
        const bearing = THREE.MathUtils.lerp(angle, 0, progress);
        const size = THREE.MathUtils.lerp(length, width * length / strip.length, progress);
        const dx = Math.cos(bearing) * size;
        const dz = -Math.sin(bearing) * size;
        mesh.position.set(x + dx / 2, y, z + dz / 2);
        mesh.rotation.y = bearing;
        mesh.scale.x = size / length;
        x += dx;
        z += dz;
        points.push([x, z]);
      }
      const outline = strip.outline.geometry.getAttribute('position');
      points.forEach(([px, pz], i) => {
        if (framingCamera) {
          for (const edgeY of [y - bannerHeight / 2, y + bannerHeight / 2]) {
            projectedCorner.set(px, edgeY, pz).project(framingCamera);
            requiredFrame = Math.max(requiredFrame, Math.abs(projectedCorner.x) / .94, Math.abs(projectedCorner.y) / .94);
          }
        }
        outline.setXYZ(i, px, y + bannerHeight / 2, pz);
        outline.setXYZ(2 * points.length - 1 - i, px, y - bannerHeight / 2, pz);
      });
      outline.setXYZ(2 * points.length, points[0][0], y + bannerHeight / 2, points[0][1]);
      outline.needsUpdate = true;
    }
    if (framingCamera) {
      framingCamera.zoom /= requiredFrame;
      framingCamera.updateProjectionMatrix();
    }
    if (elapsed >= cameraDuration) {
      if (!unfoldMotion.frames) {
        const {camera: travelingCamera} = unfoldMotion;
        travelingCamera.updateMatrixWorld();
        const viewport = canvas.getBoundingClientRect();
        unfoldStrips.hidden = false;
        unfoldMotion.frames = filmTracks.map((row, index) => {
          const target = row.getBoundingClientRect();
          const y = foldableWalls[index].start.y;
          const top = new THREE.Vector3(-width / 2, y, 0).project(travelingCamera);
          const bottom = new THREE.Vector3(width / 2, y - bannerHeight, 0).project(travelingCamera);
          return {
            x: viewport.left + (top.x + 1) * viewport.width / 2 - target.left,
            y: viewport.top + (1 - top.y) * viewport.height / 2 - target.top,
            scaleX: (bottom.x - top.x) * viewport.width / (2 * target.width),
            scaleY: (top.y - bottom.y) * viewport.height / (2 * target.height),
          };
        });
        previews.visible = false;
      }
      filmTracks.forEach((row, index) => {
        const {x, y, scaleX, scaleY} = unfoldMotion.frames[index];
        row.style.transform = `translate(${x * (1 - zoomProgress)}px,${y * (1 - zoomProgress)}px) scale(${THREE.MathUtils.lerp(scaleX, 1, zoomProgress)},${THREE.MathUtils.lerp(scaleY, 1, zoomProgress)})`;
      });
      unfoldStrips.style.setProperty('--film-content-opacity', String(THREE.MathUtils.smoothstep(zoomProgress, .22, 1)));
      if (zoomProgress === 1) resetUnfoldMotion(true);
    }
    render();
  }

  function cancelRoomFold() {
    if (!foldingRoom) return;
    cancelAnimationFrame(foldingRoom.frame);
    foldingRoom.barcode.style.visibility = '';
    foldingRoom.overlay.remove();
    unfoldStrips.classList.remove('is-folding');
    foldingRoom = null;
  }

  function foldIntoRoom(barcode, room) {
    if (viewer.dataset.view !== 'unfold' || foldingRoom || unfoldMotion) return;
    const inhabit = viewStops.findIndex(stop => stop.dataset.view === 'explore');
    const enterRoom = () => {
      viewPosition.value = String(inhabit);
      showView(inhabit, false, room);
      canvas.focus({preventScroll:true});
    };
    if (reducedMotion.matches) {
      enterRoom();
      return;
    }
    const bounds = barcode.getBoundingClientRect();
    const viewport = viewer.getBoundingClientRect();
    const overlay = document.createElement('div');
    overlay.className = 'room-fold';
    overlay.setAttribute('aria-hidden', 'true');
    const panels = Array.from({length:4}, (_, index) => {
      const panel = document.createElement('div');
      panel.style.backgroundImage = barcode.style.backgroundImage;
      panel.style.backgroundPosition = `${index / 3 * 100}% center`;
      overlay.append(panel);
      return panel;
    });
    viewer.append(overlay);
    unfoldStrips.classList.add('is-folding');
    barcode.style.visibility = 'hidden';
    const start = performance.now();
    const perspective = viewport.height / (2 * Math.tan(THREE.MathUtils.degToRad((exploration?.roomFov() ?? 76) / 2)));
    overlay.style.perspective = `${perspective}px`;
    const faceWidth = Math.min(viewport.width * .65, viewport.height * .85);
    const faceHeight = faceWidth * .42;
    foldingRoom = {overlay, barcode, frame:null};
    const animate = time => {
      const elapsed = time - start;
      const gather = THREE.MathUtils.smoothstep(elapsed, 0, 950);
      const fold = THREE.MathUtils.smoothstep(elapsed, 180, 1350);
      const width = THREE.MathUtils.lerp(bounds.width / 4, faceWidth, gather);
      const height = THREE.MathUtils.lerp(bounds.height, faceHeight, gather);
      const originX = THREE.MathUtils.lerp(bounds.left + bounds.width / 2 - viewport.left, viewport.width / 2, gather);
      const originY = THREE.MathUtils.lerp(bounds.top + bounds.height / 2 - viewport.top, viewport.height / 2, gather);
      const world = THREE.MathUtils.smoothstep(elapsed, 550, 1450);
      const leftAngle = Math.PI / 2 * fold;
      const frontLeft = THREE.MathUtils.lerp(-width, -width / 2, fold);
      const frontDepth = (perspective - width / 2) * world;
      let x = frontLeft - width * Math.cos(leftAngle);
      let z = frontDepth + width * Math.sin(leftAngle);
      panels.forEach((panel, index) => {
        const angle = (1 - index) * Math.PI / 2 * fold;
        const dx = width * Math.cos(angle);
        const dz = -width * Math.sin(angle);
        panel.style.width = `${width}px`;
        panel.style.height = `${height}px`;
        panel.style.backgroundSize = `${THREE.MathUtils.lerp(400, 100, fold)}% 100%`;
        // The fourth wall closes behind the eye and leaves the forward view.
        panel.style.opacity = index === 3 ? String(1 - THREE.MathUtils.smoothstep(fold, .35, .75)) : '1';
        panel.style.transform = `translate3d(${originX + x + dx / 2 - width / 2}px,${originY - height / 2}px,${z + dz / 2}px) rotateY(${angle}rad)`;
        x += dx;
        z += dz;
      });
      if (elapsed < 1450) {
        foldingRoom.frame = requestAnimationFrame(animate);
        return;
      }
      foldingRoom = null;
      unfoldStrips.classList.remove('is-folding');
      barcode.style.visibility = '';
      enterRoom();
      overlay.animate([{opacity:1},{opacity:0}], {duration:260, easing:'ease-out'}).onfinish = () => overlay.remove();
    };
    foldingRoom.frame = requestAnimationFrame(animate);
  }

  function startRoomDeparture(index) {
    if (roomDeparture) return;
    const travelingCamera = activeCamera.clone();
    const origin = travelingCamera.position.clone();
    const halfFov = Math.tan(THREE.MathUtils.degToRad(travelingCamera.fov / 2));
    const finalDistance = Math.max(1.33, 1.77 / travelingCamera.aspect) / halfFov;
    const path = new THREE.CatmullRomCurve3([
      origin,
      origin.clone().add(new THREE.Vector3(.36, 1.48, .46)),
      new THREE.Vector3(2.2, 1.7, Math.max(2.6, finalDistance)),
      new THREE.Vector3(0, -.09, finalDistance),
    ]);
    roomDeparture = {
      index, camera: travelingCamera, path, origin, rotation: travelingCamera.quaternion.clone(),
      zoom: travelingCamera.zoom, start: performance.now(),
    };
    outgoingFrame?.remove();
    outgoingFrame = null;
  }

  function positionUnfoldCamera(motion, elapsed) {
    const {camera: travelingCamera, path, origin, rotation, zoom} = motion;
    const time = THREE.MathUtils.clamp(elapsed / (motion.cameraDuration ?? 3300), 0, 1);
    // Ease the endpoints while keeping one continuous path through the room and the opening walls.
    const progress = THREE.MathUtils.smoothstep(time, 0, 1);
    path.getPoint(progress, travelingCamera.position);
    const center = new THREE.Vector3(0, -.09, 0);
    const aim = THREE.MathUtils.smoothstep(elapsed, motion.foldStart ?? 850, (motion.cameraDuration ?? 3300) * .78);
    const target = origin.clone().lerp(center, aim);
    travelingCamera.lookAt(target);
    const turn = THREE.MathUtils.smoothstep(elapsed, 120, 1300);
    if (!motion.keepLayersInView) {
      travelingCamera.quaternion.slerpQuaternions(rotation, travelingCamera.quaternion, turn);
    }
    travelingCamera.zoom = THREE.MathUtils.lerp(zoom, 1, turn);
    travelingCamera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    travelingCamera.updateProjectionMatrix();
  }

  function advanceRoomDeparture(time) {
    const motion = roomDeparture;
    const elapsed = time - motion.start;
    positionUnfoldCamera(motion, elapsed);
    if (elapsed >= 1300) {
      roomDeparture = null;
      showView(motion.index);
      startUnfoldMotion(motion);
      return;
    }
    render();
  }

  function unfoldFromQuestioning(index) {
    const start = isometricCamera.position.clone();
    const lens = isometricCamera.top / isometricCamera.zoom / start.length();
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(lens)), aspect, .01, 100);
    const distance = Math.max(1.33, 1.77 / aspect) / lens;
    const path = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x * .78, start.y * .8, THREE.MathUtils.lerp(start.z, distance, .38)),
      new THREE.Vector3(start.x * .35, start.y * .4, distance),
      new THREE.Vector3(0, -.09, distance),
    ]);
    const motion = {
      camera, path, origin: new THREE.Vector3(), rotation: isometricCamera.quaternion.clone(),
      zoom: 1, start: performance.now(), cameraDuration: 1950, foldStart: 190, keepLayersInView: true,
    };
    outgoingFrame?.remove();
    outgoingFrame = null;
    showView(index);
    startUnfoldMotion(motion);
  }

  let blackout = null;

  function crossfadeTo(index, traveled = false) {
    if (viewer.dataset.view === 'explore' && viewStops[index].dataset.view === 'library' && !reducedMotion.matches) {
      if (blackout) return;
      const shade = document.createElement('div');
      shade.className = 'room-blackout';
      shade.setAttribute('aria-hidden', 'true');
      document.body.append(shade);
      blackout = shade;
      shade.animate([{opacity: 0}, {opacity: 1}], {
        duration: 230, easing: 'ease-in', fill: 'forwards',
      }).onfinish = () => {
        if (blackout !== shade) return;
        showView(index);
        shade.animate([{opacity: 1}, {opacity: 1}], {duration: 180}).onfinish = () => {
          shade.remove();
          if (blackout === shade) blackout = null;
        };
      };
      return;
    }
    if (reducedMotion.matches) {
      showView(index);
      return;
    }
    const enteringRoom = viewer.dataset.view === 'vortex' && viewStops[index].dataset.view === 'explore';
    const openingStories = viewStops[index].dataset.view === 'unfold';
    const leavingRoom = viewer.dataset.view === 'explore' && openingStories;
    if (viewer.dataset.view === 'vortex' && openingStories) {
      unfoldFromQuestioning(index);
      return;
    }
    if (enteringRoom && !traveled) {
      approachFirstRoom(index);
      return;
    }
    if (leavingRoom && activeCamera.isPerspectiveCamera) {
      startRoomDeparture(index);
      return;
    }
    const frame = document.createElement('canvas');
    frame.width = canvas.width;
    frame.height = canvas.height;
    frame.className = 'view-crossfade';
    frame.setAttribute('aria-hidden', 'true');
    const context = frame.getContext('2d');
    render();
    context.drawImage(canvas, 0, 0);
    if (outgoingFrame) {
      context.globalAlpha = Number(getComputedStyle(outgoingFrame).opacity);
      context.drawImage(outgoingFrame, 0, 0, frame.width, frame.height);
      outgoingFrame.remove();
    }
    outgoingFrame = frame;
    canvas.after(frame);
    roomDeparture = null;
    showView(index);
    const fade = frame.animate([{opacity: 1}, {opacity: 0}], {
      duration: enteringRoom ? 360 : crossfadeDuration,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    fade.onfinish = () => {
      frame.remove();
      if (outgoingFrame === frame) outgoingFrame = null;
    };
  }

  function followBriefPosition(target, current) {
    if (reducedMotion.matches) {
      displayBriefTransition(target);
      return;
    }
    let previousTime = performance.now();
    const tick = time => {
      const start = briefProgress ?? current;
      const weight = 1 - Math.exp(-Math.max(0, time - previousTime) / 145);
      const position = THREE.MathUtils.lerp(start, target, weight);
      previousTime = time;
      if (Math.abs(position - target) < .002) {
        viewAnimation = null;
        displayBriefTransition(target);
        return;
      }
      displayBriefTransition(position);
      viewAnimation = requestAnimationFrame(tick);
    };
    viewAnimation = requestAnimationFrame(tick);
  }

  function previewPosition(dragging = false) {
    const position = Number(viewPosition.value);
    const current = currentViewIndex();
    const next = Math.round(position);
    if (blackout && viewStops[next].dataset.view !== 'library') {
      blackout.remove();
      blackout = null;
    }
    if (foldingRoom && next !== current) cancelRoomFold();
    if (roomDeparture && next !== roomDeparture.index) roomDeparture = null;
    if (roomApproach && next !== roomApproach.index) {
      roomApproach = null;
      showView(current);
    }
    if (position <= 1 && current <= 1) {
      if (dragging) followBriefPosition(position, current);
      else displayBriefTransition(position);
    } else if (next !== current || briefProgress !== null) {
      crossfadeTo(next);
    }
  }

  function selectView(index) {
    cancelAnimationFrame(viewAnimation);
    viewAnimation = null;
    const current = currentViewIndex();
    const start = briefProgress ?? current;
    if (index <= 1 && current <= 1 && start !== index && !reducedMotion.matches) {
      const startTime = performance.now();
      const tick = time => {
        const fraction = THREE.MathUtils.clamp((time - startTime) / morphDuration, 0, 1);
        const position = THREE.MathUtils.lerp(start, index, THREE.MathUtils.smoothstep(fraction, 0, 1));
        viewPosition.value = String(position);
        displayBriefTransition(position);
        if (fraction < 1) viewAnimation = requestAnimationFrame(tick);
        else {
          viewAnimation = null;
          showView(index, true);
        }
      };
      viewAnimation = requestAnimationFrame(tick);
      return;
    }
    viewPosition.value = String(index);
    previewPosition();
    if (briefProgress !== null) showView(index, true);
  }

  viewPosition.addEventListener('input', () => {
    cancelAnimationFrame(viewAnimation);
    viewAnimation = null;
    previewPosition(true);
  });
  viewPosition.addEventListener('change', () => selectView(Math.round(Number(viewPosition.value))));
  viewPosition.addEventListener('keydown', event => {
    const current = Math.round(Number(viewPosition.value));
    const targets = {
      ArrowUp: current - 1, ArrowLeft: current - 1, ArrowDown: current + 1, ArrowRight: current + 1,
      Home: 0, End: viewStops.length - 1, PageUp: current - 1, PageDown: current + 1,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    selectView(THREE.MathUtils.clamp(targets[event.key], 0, viewStops.length - 1));
  });
  viewStops.forEach((stop, index) => stop.addEventListener('click', () => {
    selectView(index);
    if (stop.dataset.view !== 'explore' || viewer.dataset.view !== 'explore' || !exploration) return;
    if (!document.body.classList.contains('inside')) exploration.visit(0, true);
    else canvas.focus({preventScroll:true});
  }));
  viewer.dataset.ready = 'true';
  if (viewer.dataset.pendingArrival) {
    viewer.dispatchEvent(new CustomEvent('cube-arrival', {
      detail: {instant: viewer.dataset.pendingArrival === 'instant'},
    }));
    delete viewer.dataset.pendingArrival;
  }

  // Select the third distinct Y elevation for the spatial atlas.
  if (surface) {
    const position = surface.geometry.getAttribute('position');
    const heights = [...new Set(Array.from({length: position.count}, (_, i) => position.getY(i).toFixed(7)))].map(Number).sort((a,b) => b-a);
    const targetY = heights[2];
    const vertices = [], indices = surface.geometry.index;
    const count = indices ? indices.count : position.count;
    for (let i=0; i<count; i+=3) {
      const triangle = [0,1,2].map(offset => indices ? indices.getX(i+offset) : i+offset);
      if (triangle.every(index => Math.abs(position.getY(index)-targetY)<1e-6)) {
        triangle.forEach(index => vertices.push(position.getX(index),position.getY(index),position.getZ(index)));
      }
    }
    if (vertices.length !== 18) throw new Error('Third plane not found in the model.');
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.computeBoundingBox();
    const box=geometry.boundingBox;
    const uv=[];
    for(let i=0;i<vertices.length;i+=3) uv.push((vertices[i]-box.min.x)/(box.max.x-box.min.x),1-(vertices[i+2]-box.min.z)/(box.max.z-box.min.z));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    const atlasCanvas=document.createElement('canvas');atlasCanvas.width=1200;atlasCanvas.height=600;
    atlasTexture=new THREE.CanvasTexture(atlasCanvas);
    atlasTexture.colorSpace=THREE.SRGBColorSpace;
    atlasTexture.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const material=new THREE.MeshBasicMaterial({map:atlasTexture,side:THREE.DoubleSide,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    const atlas=new THREE.Mesh(geometry,material);
    atlas.name='Spatial Relatedness / third plane';
    atlas.userData.contentPlane=2;
    atlas.renderOrder=3;
    // Match source coordinates, inheriting any transforms on the source mesh.
    surface.add(atlas);
    const {createSpatialAtlas}=await import('./ipv4-atlas.js?v=runtime-2');
    atlasController = await createSpatialAtlas(atlasCanvas,document.querySelector('#spatial-play'),document.querySelector('#spatial-status'),new URL('../assets/content/ipv4-atlas/',import.meta.url));
    registerAtlasFrame(2, atlasCanvas, 'IPv4 geographies atlas');
    // Plane 01 is the highest exported elevation, separate from the IPv4 floor.
    const firstVertices=[];
    for(let i=0;i<count;i+=3){
      const triangle=[0,1,2].map(offset=>indices?indices.getX(i+offset):i+offset);
      if(triangle.every(index=>Math.abs(position.getY(index)-heights[0])<1e-6))triangle.forEach(index=>firstVertices.push(position.getX(index),position.getY(index),position.getZ(index)));
    }
    if(firstVertices.length!==18)throw new Error('First plane not found in the model.');
    const firstGeometry=new THREE.BufferGeometry();firstGeometry.setAttribute('position',new THREE.Float32BufferAttribute(firstVertices,3));firstGeometry.computeBoundingBox();
    const firstBox=firstGeometry.boundingBox,firstUV=[];
    for(let i=0;i<firstVertices.length;i+=3)firstUV.push((firstVertices[i]-firstBox.min.x)/(firstBox.max.x-firstBox.min.x),1-(firstVertices[i+2]-firstBox.min.z)/(firstBox.max.z-firstBox.min.z));
    firstGeometry.setAttribute('uv',new THREE.Float32BufferAttribute(firstUV,2));
    const firstCanvas=document.createElement('canvas');firstCanvas.width=1200;firstCanvas.height=600;
    const firstTexture=new THREE.CanvasTexture(firstCanvas);firstTexture.colorSpace=THREE.SRGBColorSpace;firstTexture.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const firstMaterial=material.clone();firstMaterial.map=firstTexture;
    const firstAtlas=new THREE.Mesh(firstGeometry,firstMaterial);firstAtlas.name='Submarine cables / first plane';firstAtlas.userData.contentPlane=0;firstAtlas.renderOrder=3;surface.add(firstAtlas);
    const {createCableAtlas}=await import('./submarine-cable-atlas.js?v=wall-only');
    try {
      await createCableAtlas(firstCanvas);
      cableTexture = firstTexture;
      registerAtlasFrame(0, firstCanvas, 'Submarine cable routes atlas');
    } catch (error) {
      console.error('Submarine cable layer unavailable:', error);
      const context=firstCanvas.getContext('2d');
      context.fillStyle='#0000ff';context.fillRect(0,0,firstCanvas.width,firstCanvas.height);
      context.fillStyle='#f3f1dd';context.font='24px monospace';context.fillText('CABLE DATA UNAVAILABLE',25,85);
      loadWarnings.push('3D viewer ready; some map data is unavailable.');
    }
    let ownershipProjection;
    try {
      const {createOwnershipProjection} = await import('./ownership-projection.js?v=wall-layout');
      ownershipProjection = await createOwnershipProjection();
    } catch (error) {
      console.warn('Ownership projection unavailable:', error);
    }
    const {createExploration}=await import('./room-navigation.js?v=wall-satellites');
    exploration=createExploration({THREE,model,surface,texture:atlasTexture,barcodePatterns,layerStories,ownershipProjection,planeTextures:new Map([[0,firstTexture],[2,atlasTexture]]),orbitCamera:camera,controls,onCamera:next=>{activeCamera=next;},onLevel:index=>{
      roomIndex = index;
      if (viewer.dataset.view === 'explore') syncPlaneSelector(index);
    }});
    controls.enabled = viewer.dataset.view === 'explore' && !viewer.classList.contains('is-forming');
    if (controls.enabled) exploration.visit(pendingRoom, false, roomEntryFromQuestioning);
    let wasEnabled = true;
    window.addEventListener('storyboard-toggle', event => {
      storyOpen=event.detail.open;
      if(storyOpen){wasEnabled=controls.enabled;controls.enabled=false;}
      else controls.enabled=wasEnabled;
    });
    // A click on an animated floor or wall opens the same evidence room.
    const raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
    let press=null;
    canvas.addEventListener('pointerdown',event=>{if(event.button===0)press={x:event.clientX,y:event.clientY};});
    canvas.addEventListener('pointercancel',()=>{press=null;});
    canvas.addEventListener('pointerup',event=>{
      if(!press)return;
      const distance=Math.hypot(event.clientX-press.x,event.clientY-press.y);press=null;
      if(distance>5||storyOpen||viewer.dataset.view!=='explore'||construction.visible)return;
      const rect=canvas.getBoundingClientRect();
      pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
      raycaster.setFromCamera(pointer,activeCamera);
      const targets=[];model.traverse(object=>{if(object.isMesh&&object.material.map===atlasTexture&&object.material.opacity>=.3&&object.visible){let parent=object.parent,visible=true;while(parent){visible=visible&&parent.visible;parent=parent.parent;}if(visible)targets.push(object);}});
      const hit=raycaster.intersectObjects(targets,false)[0];
      if(hit?.uv)atlasController?.inspectAt(hit.uv.x,hit.uv.y);
    });
  }


  const names = ['01_Full-Cube', '02_Cube-Vortex', '03_Cube-Hole', '04_Vortex', '05_Planes'];
  for (const name of names) {
    const object = model.children.find((child) => (child.userData.name || child.name) === name);
    const label = document.createElement('label');
    label.className = 'layer';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(object);
    checkbox.disabled = !object;
    const text = document.createElement('span');
    const labels = { '01_Full-Cube':'Boundary / full cube', '02_Cube-Vortex':'Network / mesh', '03_Cube-Hole':'Territory / shell', '04_Vortex':'Vortex / membrane', '05_Planes':'Strata / data rooms' };
    text.textContent = labels[name] + (object ? '' : ' (empty)');
    label.append(checkbox, text);
    layerList.append(label);
    checkbox.addEventListener('change', () => {
      object.visible = checkbox.checked;
      render();
    });
  }
  document.querySelector('#layers').disabled = false;
  resetButton.disabled = false;
  resetButton.addEventListener('click', resetView);
  canvas.addEventListener('keydown', (event) => {
    if (viewer.dataset.view !== 'explore' || construction.visible) return;
    if (event.key.toLowerCase() === 'r') resetView();
    if (document.body.classList.contains('inside')) return;
    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault();
      camera.zoom = THREE.MathUtils.clamp(camera.zoom * (event.key === '-' ? 0.9 : 1.1), controls.minZoom, controls.maxZoom);
      camera.updateProjectionMatrix();
      render();
    }
  });
  status.textContent = loadWarnings.join(' ');
  status.hidden = loadWarnings.length === 0;
  render();
}

startViewer().catch((error) => {
  console.error('Vortex viewer:', error);
  status.hidden = false;
  status.textContent = location.protocol === 'file:' ? error.message : 'Unable to load the 3D view. Check WebGL availability and reload.';
});
