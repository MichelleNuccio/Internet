export function createExploration({THREE, model, surface, texture, planeTextures=new Map([[2,texture]]), orbitCamera, controls, onCamera, onLevel, barcodePatterns, layerStories, ownershipProjection}) {
  const enter=document.querySelector('#enter-vortex'), levelsUI=document.querySelector('#level-list');
  const rotation=document.querySelector('#rotation'), stretch=document.querySelector('#wall-height');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let inside=false, chosen=2, yaw=0, pitch=-.22, drag=null, wallFactor=1, shouldOrbit=!reduce, transition=null;
  const keys=new Set(), walls=[], originals=[];
  const ownershipWalls = [];
  let entry = null;
  const entryDuration = 1.25;
  model.updateMatrixWorld(true);
  model.traverse(object=>{if(object.material) originals.push({object,opacity:object.material.opacity,transparent:object.material.transparent,materialVisible:object.material.visible,objectVisible:object.visible});});
  const position=surface.geometry.getAttribute('position');
  const heights=[...new Set(Array.from({length:position.count},(_,i)=>position.getY(i).toFixed(7)))].map(Number).sort((a,b)=>b-a);
  const rooms=new THREE.Group();rooms.name='Vertical data rooms';surface.add(rooms);
  const interiorWall = new THREE.MeshBasicMaterial({color:0x101114,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  const interiorFloor = new THREE.MeshBasicMaterial({color:0x171a19,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  const interiorCeiling = new THREE.MeshBasicMaterial({color:0x0a0b0d,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});

  const barcodeGeometry = new THREE.PlaneGeometry(1, 1);
  const barcodeMaterials = barcodePatterns.map(bands => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const {start, end, color} of bands) {
      context.fillStyle = color;
      context.fillRect(12 + start, 0, end - start, canvas.height);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = texture?.anisotropy ?? 1;
    return new THREE.MeshBasicMaterial({map});
  });

  function makeStoryPanel(story, playable) {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 380;
    const context = canvas.getContext('2d');
    context.fillStyle = '#101010';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.font = '300 28px Roboto, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const lines = [];
    let line = '';
    for (const word of story.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && context.measureText(next).width > 1080) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
    const lineHeight = Math.min(42, (canvas.height - (playable ? 160 : 52)) / lines.length);
    lines.forEach((text, index) => {
      context.fillText(text, canvas.width / 2, canvas.height / 2 + (index - (lines.length - 1) / 2) * lineHeight);
    });
    if (playable) {
      context.font = '600 34px monospace';
      context.fillText('OWNERSHIP', canvas.width / 2, 58);
      context.fillStyle = '#00ff00';
      context.font = '500 32px monospace';
      context.fillText('▶', canvas.width / 2, 342);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(barcodeGeometry, new THREE.MeshBasicMaterial({map}));
  }

  function roomCap(corners, center, ceiling){
    const vertices = [];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      for (const point of ceiling ? [center,a,b] : [center,b,a]) {
        vertices.push(point.x, 0, point.z);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    return new THREE.Mesh(geometry,ceiling ? interiorCeiling : interiorFloor);
  }

  function fitWallPanel(panel, width, height, base){
    const {image} = panel.material.map;
    const aspect = image.width / image.height;
    const panelWidth = Math.min(width, height * aspect) * .94;
    panel.scale.set(panelWidth, panelWidth / aspect, 1);
    panel.position.y = base + height / 2;
    panel.visible = height > 0;
  }
  const levels=heights.map((height,index)=>{
    const unique=new Map();
    for(let i=0;i<position.count;i++)if(Math.abs(position.getY(i)-height)<1e-6){const p=new THREE.Vector3().fromBufferAttribute(position,i);unique.set(`${p.x.toFixed(7)},${p.z.toFixed(7)}`,p);}
    const corners=[...unique.values()];
    const center=corners.reduce((a,p)=>a.add(p),new THREE.Vector3()).multiplyScalar(1/corners.length);
    corners.sort((a,b)=>Math.atan2(a.z-center.z,a.x-center.x)-Math.atan2(b.z-center.z,b.x-center.x));
    const wallHeight=index===0?.0105:Math.min(.0115,(heights[index-1]-height)*.92);
    const edgeLength = corners[0].distanceTo(corners[1]);
    const roomWidth = Math.max(edgeLength * 2.2, .062);
    const roomCorners = corners.map(corner => center.clone().lerp(corner, roomWidth / edgeLength));
    const centerWorld = surface.localToWorld(center.clone());
    const direction = new THREE.Vector3();
    let frontEdge = 0;
    let heading = 0;
    let bestAlignment = -Infinity;
    roomCorners.forEach((corner, edge) => {
      direction.copy(corner).lerp(roomCorners[(edge + 1) % roomCorners.length], .5);
      surface.localToWorld(direction).sub(centerWorld);
      direction.y = 0;
      direction.normalize();
      if (-direction.z > bestAlignment) {
        bestAlignment = -direction.z;
        frontEdge = edge;
        heading = Math.atan2(-direction.x, -direction.z);
      }
    });
    const interiorHeight = THREE.MathUtils.clamp(roomWidth * .42, .026, .048);
    const floor = roomCap(roomCorners, center, false);
    const ceiling = roomCap(roomCorners, center, true);
    rooms.add(floor, ceiling);
    const wallTexture=planeTextures.get(index);
    for(let edge=0;edge<roomCorners.length;edge++){
      const a=roomCorners[edge], b=roomCorners[(edge+1)%roomCorners.length];
      const vertices=[a.x,height,a.z,b.x,height,b.z,a.x,height+wallHeight,a.z,b.x,height,b.z,b.x,height+wallHeight,b.z,a.x,height+wallHeight,a.z];
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      const material=new THREE.MeshBasicMaterial({color:0x8585ff,side:THREE.DoubleSide,transparent:true,opacity:.045,depthWrite:false});
      const wall=new THREE.Mesh(geometry,material);wall.renderOrder=4;rooms.add(wall);
      const border=new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({color:0x00ff00,transparent:true,opacity:.25,depthWrite:false}));
      rooms.add(border);
      const width = a.distanceTo(b);
      const wallCenter = a.clone().lerp(b, .5);
      wallCenter.add(new THREE.Vector3().subVectors(center, wallCenter).normalize().multiplyScalar(.00012));
      const wallAngle = Math.atan2(a.z - b.z, b.x - a.x);
      const barcode = new THREE.Mesh(barcodeGeometry, barcodeMaterials[index]);
      barcode.position.copy(wallCenter);
      barcode.rotation.y = wallAngle;
      rooms.add(barcode);
      const storyPanel = edge === frontEdge && layerStories[index] ? makeStoryPanel(layerStories[index], index === 0 && ownershipProjection) : null;
      if (storyPanel) {
        storyPanel.position.copy(wallCenter);
        storyPanel.position.lerp(center, .005);
        storyPanel.rotation.y = wallAngle;
        rooms.add(storyPanel);
      }
      let panel = null;
      if (wallTexture) {
        panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
          map: wallTexture, side: THREE.DoubleSide, transparent: true, opacity: .72, depthWrite: false,
        }));
        panel.position.copy(wallCenter);
        panel.rotation.y = wallAngle;
        panel.renderOrder = 5;
        fitWallPanel(panel, width, wallHeight, height);
        rooms.add(panel);
      }
      let projectionPanel = null;
      if (index === 0 && ownershipProjection) {
        const order = (edge - frontEdge + roomCorners.length) % roomCorners.length;
        const canvas = ownershipProjection.addWall(width, interiorHeight, order, () => { projectionTexture.needsUpdate = true; });
        const projectionTexture = new THREE.CanvasTexture(canvas);
        projectionTexture.colorSpace = THREE.SRGBColorSpace;
        projectionTexture.anisotropy = texture?.anisotropy ?? 1;
        projectionPanel = new THREE.Mesh(barcodeGeometry, new THREE.MeshBasicMaterial({map: projectionTexture}));
        projectionPanel.position.copy(wallCenter).lerp(center, .012);
        projectionPanel.rotation.y = wallAngle;
        projectionPanel.visible = false;
        rooms.add(projectionPanel);
        ownershipWalls[order] = projectionPanel;
      }
      walls.push({wall,border,panel,barcode,storyPanel,projectionPanel,width,height,wallHeight,interiorHeight,material,index});
    }
    const button=document.createElement('button');button.type='button';
    const number=document.createElement('span');number.textContent=String(index+1).padStart(2,'0');
    const name=document.createElement('span');name.textContent=index===0?'Submarine cables':index===2?'IPv4 geographies':'Empty level';
    const state=document.createElement('small');state.textContent=planeTextures.has(index)?'● CONTENT':'○ EMPTY';
    button.append(number,name,state);button.setAttribute('aria-label',`Select level ${index+1}: ${name.textContent}`);button.setAttribute('aria-current',String(index===chosen));
    button.addEventListener('click',()=>selectLevel(index));levelsUI.append(button);
    return {height,center,corners,heading,roomWidth,interiorHeight,floor,ceiling,button};
  });
  const selectionOutline=new THREE.LineLoop(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0x00ff00,depthTest:false,transparent:true,opacity:1}));
  selectionOutline.name='Selected plane outline';selectionOutline.renderOrder=20;rooms.add(selectionOutline);
  const eye=new THREE.PerspectiveCamera(76,1,.001,40);eye.rotation.order='YXZ';
  const framingTarget = new THREE.Vector3();
  const worldCenter=index=>surface.localToWorld(levels[index].center.clone());
  const face=()=>{eye.rotation.set(pitch,yaw,0,'YXZ');};
  function setOriginalMaterials(active){
    for(const {object,opacity,transparent,materialVisible,objectVisible} of originals){
      if(object.userData.contentPlane!==undefined){object.visible=!active;continue;}
      // Material visibility hides each original mesh without hiding its wall children.
      object.material.visible=active?false:materialVisible;
      object.visible=objectVisible;
      object.material.transparent=active||transparent;
      object.material.opacity=active?0:Math.min(opacity,object.isLine?.15:.10);
      object.material.needsUpdate=true;
    }
  }
  function refreshContentVisibility(){
    model.traverse(object=>{
      if(!object.isMesh||object.userData.contentPlane===undefined)return;
      object.visible=!inside;
      const active=object.userData.contentPlane===chosen;
      object.material.transparent=true;object.material.depthWrite=false;
      object.material.opacity=active?1:(inside?.10:.20);
    });
    updateRoomLayout();
    surface.material.visible=!inside;
    selectionOutline.visible=!inside;
  }
  function updateRoomLayout(){
    levels.forEach(({height,interiorHeight,floor,ceiling}, index) => {
      floor.visible = ceiling.visible = inside && index === chosen && wallFactor > 0;
      floor.position.y = height - interiorHeight * wallFactor / 2;
      ceiling.position.y = height + interiorHeight * wallFactor / 2;
    });
    for (const {wall,border,panel,barcode,storyPanel,projectionPanel,width,height,wallHeight,interiorHeight,material,index} of walls) {
      const active = index === chosen;
      const enclosed = inside && active;
      const heightNow = (enclosed ? interiorHeight : wallHeight) * wallFactor;
      const base = enclosed ? height - heightNow / 2 : height;
      const shown = (!inside || active) && heightNow > 0;
      wall.visible = border.visible = shown;
      wall.material = enclosed ? interiorWall : material;
      material.opacity = active ? .09 : .025;
      border.material.opacity = active ? 1 : .28;
      const attr = wall.geometry.getAttribute('position');
      const top = [false,false,true,false,true,true];
      for (let vertex = 0; vertex < attr.count; vertex++) {
        attr.setY(vertex, base + (top[vertex] ? heightNow : 0));
      }
      attr.needsUpdate = true;
      wall.geometry.computeBoundingSphere();
      border.geometry.dispose();
      border.geometry = new THREE.EdgesGeometry(wall.geometry);
      barcode.position.y = base + heightNow / 2;
      barcode.scale.set(width, heightNow, 1);
      const projecting = projectionPanel && ownershipProjection.started;
      barcode.visible = enclosed && shown && !projecting;
      if (storyPanel) {
        const storyWidth = Math.min(width * .78, heightNow * .78 * 1200 / 380);
        storyPanel.position.y = barcode.position.y;
        storyPanel.scale.set(storyWidth, storyWidth * 380 / 1200, 1);
        storyPanel.visible = barcode.visible;
      }
      if (panel) {
        fitWallPanel(panel, width, heightNow, base);
        panel.visible = shown && !inside;
        panel.material.opacity = active ? (inside ? 1 : .80) : .09;
      }
      if (projectionPanel) {
        projectionPanel.position.y = base + heightNow / 2;
        projectionPanel.scale.set(width, heightNow, 1);
        projectionPanel.visible = enclosed && shown && projecting;
      }
    }
  }

  function refreshLevel(){
    onLevel?.(chosen);
    levels.forEach((level,i)=>level.button.setAttribute('aria-current',String(i===chosen)));
    document.querySelector('#selected-level').value=`${String(chosen+1).padStart(2,'0')} / ${String(levels.length).padStart(2,'0')}`;
    document.querySelector('#level-menu-help').textContent=inside?'Choose a level to move between its walls.':'Select to highlight. INHABIT to go inside.';
    selectionOutline.geometry.dispose();
    selectionOutline.geometry=new THREE.BufferGeometry().setFromPoints(levels[chosen].corners.map(p=>p.clone().add(new THREE.Vector3(0,.00005,0))));
    ownershipProjection?.setActive(inside && chosen === 0);
    refreshContentVisibility();
  }
  function selectLevel(index){
    if(inside){enterLevel(index);return;}
    chosen=index;keys.clear();shouldOrbit=false;controls.autoRotate=false;
    const target=worldCenter(index),direction=orbitCamera.position.clone().sub(controls.target).normalize();
    if(!direction.lengthSq())direction.set(3.2,2.1,3.2).normalize();
    transition={target,position:target.clone().add(direction.multiplyScalar(5.2))};
    if(reduce){orbitCamera.position.copy(transition.position);controls.target.copy(transition.target);controls.update(0);transition=null;}
    refreshLevel();
  }
  document.querySelector('#level-prev').addEventListener('click',()=>selectLevel(Math.max(0,chosen-1)));
  document.querySelector('#level-next').addEventListener('click',()=>selectLevel(Math.min(levels.length-1,chosen+1)));
  document.querySelector('#level-overview').addEventListener('click',()=>document.querySelector('#reset-view').click());
  function enterLevel(index, focus = true, animateEntry = false){
    transition=null;chosen=index;inside=true;keys.clear();drag=null;controls.enabled=false;controls.autoRotate=false;
    document.body.classList.add('inside');
    enter.hidden = true;
    eye.position.copy(worldCenter(index));
    entry = animateEntry && !reduce ? {height: eye.position.y, elapsed: 0} : null;
    yaw = levels[index].heading;
    pitch = entry ? -1.05 : 0;
    eye.zoom = entry ? .68 : 1;
    if (entry) eye.position.y += .65;
    face();
    onCamera(eye);
    setOriginalMaterials(true);
    refreshLevel();resize();if(focus)canvasFocus();
  }
  function canvasFocus(){document.querySelector('#field').focus({preventScroll:true});}
  function exit(){
    transition=null;inside=false;keys.clear();drag=null;controls.enabled=true;controls.autoRotate=shouldOrbit;
    entry = null;
    document.body.classList.remove('inside');
    enter.hidden = false;
    onCamera(orbitCamera);
    setOriginalMaterials(false);

    refreshLevel();
  }
  function resize() {
    const field = document.querySelector('#field');
    eye.aspect = field.clientWidth / Math.max(1, field.clientHeight);
    const halfFov = Math.max(Math.tan(THREE.MathUtils.degToRad(38)), .88 / Math.max(.33, eye.aspect));
    eye.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfFov));
    eye.updateProjectionMatrix();
  }
  function move(forward,side,vertical,dt){
    const speed=.32*dt;
    eye.position.x+=(-Math.sin(yaw)*forward+Math.cos(yaw)*side)*speed;
    eye.position.z+=(-Math.cos(yaw)*forward-Math.sin(yaw)*side)*speed;
    eye.position.y+=vertical*speed;
    eye.position.clamp(new THREE.Vector3(-1.25,-1.15,-1.25),new THREE.Vector3(1.25,1.28,1.25));
  }
  const field=document.querySelector('#field');
  field.addEventListener('pointerdown',e=>{if(!inside||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch};field.setPointerCapture(e.pointerId);});
  field.addEventListener('pointermove',e=>{if(!inside||!drag||drag.id!==e.pointerId)return;yaw=drag.yaw-(e.clientX-drag.x)*.005;pitch=THREE.MathUtils.clamp(drag.pitch-(e.clientY-drag.y)*.005,-1.45,1.45);face();});
  const stop=()=>{drag=null;};
  const storyRay = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const ownershipStory = walls.find(wall => wall.index === 0 && wall.storyPanel)?.storyPanel;
  function canStartProjection() {
    return inside && chosen === 0 && ownershipProjection && !ownershipProjection.started && ownershipStory?.visible;
  }
  function hitsStory(event) {
    const bounds = field.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
    eye.updateMatrixWorld();
    ownershipStory.updateWorldMatrix(true, false);
    storyRay.setFromCamera(pointer, eye);
    return storyRay.intersectObject(ownershipStory).length > 0;
  }
  function startProjection() {
    if (ownershipProjection.start()) updateRoomLayout();
    field.style.removeProperty('cursor');
  }
  field.addEventListener('pointermove', event => {
    field.style.cursor = !drag && canStartProjection() && hitsStory(event) ? 'pointer' : '';
  });
  field.addEventListener('pointerup', event => {
    const clicked = drag?.id === event.pointerId && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5;
    stop();
    if (clicked && canStartProjection() && hitsStory(event)) startProjection();
  });
  field.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && canStartProjection()) {
      event.preventDefault();
      startProjection();
    }
  });
  field.addEventListener('pointercancel',stop);
  field.addEventListener('lostpointercapture',stop);
  field.addEventListener('wheel',e=>{if(!inside)return;e.preventDefault();move(0,0,-Math.sign(e.deltaY),.22);},{passive:false});
  window.addEventListener('storyboard-toggle',()=>{keys.clear();stop();});
  window.addEventListener('keydown',e=>{
    if(document.body.classList.contains('investigating'))return;
    if(e.key==='Escape'&&inside&&document.querySelector('#evidence').hidden){exit();return;}
    if(!inside||e.target.matches('input,button,summary')||!document.querySelector('#evidence').hidden)return;
    const k=e.key.toLowerCase();if(['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright'].includes(k)){e.preventDefault();keys.add(k);}
  });
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur',()=>{keys.clear();stop();});document.addEventListener('visibilitychange',()=>{keys.clear();stop();});
  enter.disabled=false;enter.addEventListener('click',()=>enterLevel(chosen));
  controls.autoRotate=shouldOrbit;rotation.setAttribute('aria-pressed',String(shouldOrbit));
  rotation.addEventListener('click',()=>{shouldOrbit=!shouldOrbit;controls.autoRotate=!inside&&shouldOrbit;rotation.setAttribute('aria-pressed',String(shouldOrbit));rotation.textContent=shouldOrbit?'Orbit ↻':'Orbit paused';});
  stretch.addEventListener('input',()=>{
    wallFactor=Number(stretch.value)/100;document.querySelector('#wall-value').value=stretch.value+'%';
    updateRoomLayout();
  });
  const evidence=document.querySelector('#evidence'), info=document.querySelector('#data-info');
  function showEvidence(show){evidence.hidden=!show;info.setAttribute('aria-expanded',String(show));keys.clear();if(show)document.querySelector('#close-evidence').focus();else info.focus();}
  info.addEventListener('click',()=>showEvidence(evidence.hidden));document.querySelector('#close-evidence').addEventListener('click',()=>showEvidence(false));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!evidence.hidden)showEvidence(false);});
  setOriginalMaterials(false);refreshLevel();
  return {exit,resize,roomFov: () => eye.fov,visit(index, focus, animateEntry){
    if (levels[index] && (!inside || chosen !== index)) enterLevel(index, focus, animateEntry);
  },update(dt, elapsed = dt){
    const frameOwnership = inside && chosen === 0 && wallFactor > 0 && ownershipProjection;
    if (frameOwnership) ownershipProjection.update(dt);
    if(!inside&&transition){
      const factor=1-Math.exp(-dt*8);
      orbitCamera.position.lerp(transition.position,factor);controls.target.lerp(transition.target,factor);controls.update(0);
      if(orbitCamera.position.distanceTo(transition.position)<.001&&controls.target.distanceTo(transition.target)<.001)transition=null;
    }
    if (entry) {
      entry.elapsed += elapsed;
      const progress = THREE.MathUtils.smoothstep(entry.elapsed, 0, entryDuration);
      eye.position.y = entry.height + .65 * (1 - progress);
      eye.zoom = THREE.MathUtils.lerp(.68, 1, progress);
      pitch = THREE.MathUtils.lerp(-1.05, -.10, progress);
      face();
      eye.updateProjectionMatrix();
      if (progress === 1) entry = null;
    } else if(inside&&evidence.hidden){
      move(Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown')),Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft')),Number(keys.has('e'))-Number(keys.has('q')),dt);
      let nearest=0;for(let i=1;i<levels.length;i++)if(Math.abs(worldCenter(i).y-eye.position.y)<Math.abs(worldCenter(nearest).y-eye.position.y))nearest=i;
      if(chosen!==nearest){
        chosen=nearest;
        const center = worldCenter(chosen);
        eye.position.x = center.x;
        eye.position.z = center.z;
        refreshLevel();
      }
    }
    const target = frameOwnership && chosen === 0 && ownershipProjection.globeTarget;
    if (target && !entry) {
      framingTarget.set(target.x, target.y, 0);
      ownershipWalls[target.order].localToWorld(framingTarget).sub(eye.position);
      yaw = Math.atan2(-framingTarget.x, -framingTarget.z);
      pitch = Math.atan2(framingTarget.y, Math.hypot(framingTarget.x, framingTarget.z));
      face();
    }
  }};
}
