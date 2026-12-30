import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* 1. Draw calls: merge all static map boxes that share a material */
export function mergeStatic(scene) {
  const groups = new Map();
  for (const m of [...scene.children]) if (m.isMesh && m.userData.static) {
    if (!groups.has(m.material)) groups.set(m.material, []);
    groups.get(m.material).push(m);
  }
  for (const [material, meshes] of groups) {
    const geo = mergeGeometries(meshes.map(m => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); }));
    if (!geo) continue;
    const merged = new THREE.Mesh(geo, material);
    merged.castShadow = merged.receiveShadow = true;
    scene.remove(...meshes); scene.add(merged);
  }
}

/* 8. Procedural PBR textures, made once and shared by every gun */
function canvasTex(paint, srgb = false) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  paint(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const grey = l => `rgb(${l},${l},${l})`, rnd = (a, b) => a + Math.random() * (b - a);
const fill = (g, c) => { g.fillStyle = c; g.fillRect(0, 0, 256, 256); };
let library = null;
function textures() {
  if (library) return library;
  const brushed = canvasTex(g => {                       // long fine scratches
    fill(g, grey(190));
    for (let i = 0; i < 1800; i++) { g.fillStyle = grey(rnd(130, 255) | 0); g.fillRect(rnd(-60, 256), rnd(0, 256), rnd(20, 120), 1); }
  });
  const weave = canvasTex(g => {                         // carbon / stippled polymer
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      g.fillStyle = grey(((x + y) % 4 < 2 ? 235 : 185) + rnd(-20, 20) | 0); g.fillRect(x * 8, y * 8, 7, 7);
    }
  });
  const grain = canvasTex(g => {                         // weathered wood colour
    fill(g, '#b98a58');
    for (let i = 0; i < 160; i++) {
      g.strokeStyle = `rgba(60,32,12,${rnd(0.1, 0.55)})`; g.lineWidth = rnd(0.5, 3);
      const y = rnd(0, 256); g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(80, y + rnd(-9, 9), 170, y + rnd(-9, 9), 256, y); g.stroke();
    }
  }, true);
  return library = { brushed, weave, grain };
}
function boxUV(geo) {                                    // texture coordinates at one scale on every part
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    uv[i * 2] = (ax >= ay && ax >= az ? p.getZ(i) : p.getX(i)) * 8;
    uv[i * 2 + 1] = (ay > ax && ay >= az ? p.getZ(i) : p.getY(i)) * 8;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const dressed = new Map();
function pbr(src) {
  if (!src.isMeshStandardMaterial) return src;           // glass and reticles stay as they are
  if (!dressed.has(src)) {
    const t = textures(), m = src.clone(), hsl = src.color.getHSL({});
    const wood = hsl.h > 0.02 && hsl.h < 0.1 && hsl.s > 0.45, metal = !wood && src.metalness > 0.5;
    const tex = wood ? t.grain : metal ? t.brushed : t.weave;
    if (wood) { m.map = tex; m.color.set(0xb07a4c); m.metalness = 0.05; }
    m.roughnessMap = m.bumpMap = tex;
    m.bumpScale = wood ? 1.5 : 0.6;
    m.roughness = Math.min(1, src.roughness * 1.25);
    dressed.set(src, m);
  }
  return dressed.get(src);
}
export function dressGun(model, spec, att) {
  const meshes = [];
  model.traverse(o => o.isMesh && meshes.push(o));
  const imported = meshes.some(m => !m.geometry.attributes.uv);   // rifle and carbine use imported models
  if (!imported && spec.slot === 'back') {                        // extra parts for the procedural long guns
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.9, roughness: 0.4, envMap: meshes[0]?.material.envMap });
    const parts = [new THREE.TorusGeometry(0.022, 0.003, 6, 16, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, -0.036, 0.005),
      new THREE.CylinderGeometry(0.015, 0.015, 0.014, 16).rotateX(Math.PI / 2).translate(0, spec.underY + 0.035, spec.underZ - 0.085)];
    for (let i = 0; i < 5; i++) for (const x of [-0.021, 0.021])   // handguard vents
      parts.push(new THREE.BoxGeometry(0.004, 0.016, 0.012).translate(x, spec.underY + 0.022, spec.underZ - 0.04 + i * 0.022));
    if (att.optic !== 'none') for (const dz of [-0.022, 0.022])    // optic mount clamps
      parts.push(new THREE.BoxGeometry(0.03, 0.012, 0.01).translate(0, spec.railY + 0.006, spec.railZ + dz));
    const detail = new THREE.Mesh(mergeGeometries(parts.map(g => g.toNonIndexed())), dark);
    model.children[0].add(detail); meshes.push(detail);
  }
  for (const mesh of meshes) {
    if (!mesh.material.isMeshStandardMaterial) continue;
    if (!mesh.userData.uv) { mesh.geometry = mesh.geometry.clone(); boxUV(mesh.geometry); mesh.userData.uv = true; }
    mesh.material = pbr(mesh.material);
    mesh.castShadow = true;
  }
}

export function createUpgrades({ renderer, scene, camera, holder, controllers, solids, rayWorld, loose, sun, sunDir }) {
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();

  /* 2. Haptics */
  const pulse = (hand, strength, ms) =>
    controllers.find(c => c.source?.handedness === hand)?.source.gamepad?.hapticActuators?.[0]?.pulse(strength, ms);

  /* 3. Weapon weight: rotation trails the hand, measured relative to the player rig so turning adds no lag */
  const smooth = new THREE.Quaternion();
  let touching = false, push = 0, pushSpeed = 0;
  function weapon(dt, gun, twoHands) {
    const parent = holder.parent;
    if (!gun || !parent) return;
    const target = q.copy(parent.quaternion).multiply(holder.quaternion);
    const rate = gun.spec.slot !== 'back' ? 30 : twoHands ? 24 : 11;
    if (smooth.angleTo(target) > 1.2) smooth.copy(target);
    else smooth.slerp(target, 1 - Math.exp(-rate * dt));
    holder.quaternion.copy(parent.quaternion).invert().multiply(smooth);

    // barrel collision: a wall pushes the gun back instead of letting it pass through
    holder.updateWorldMatrix(true, false);
    const from = holder.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(holder.getWorldQuaternion(q));
    const length = Math.abs(gun.muzzle);
    let hit = rayWorld(from, dir, length)?.t;
    const tipY = from.y + dir.y * length;
    if (tipY < 0.03 && dir.y < 0) hit = Math.min(hit ?? length, (0.03 - from.y) / dir.y);   // the ground
    const want = hit === undefined ? 0 : Math.min(length - hit, 0.35), step = Math.min(dt, 1 / 60);
    pushSpeed += ((want - push) * 600 - pushSpeed * 45) * step;                             // spring and damper
    push = Math.max(0, push + pushSpeed * step);
    holder.position.add(v.set(0, 0, push).applyQuaternion(holder.quaternion));
    if (hit !== undefined && !touching) pulse('right', 0.5, 30);
    touching = hit !== undefined;
  }

  /* 4. Free hand collision: a sphere pushed out of the nearest face of any solid box */
  const rest = new THREE.Vector3(0, -0.01, 0.05), R = 0.045, big = new THREE.Box3();
  let pressing = false;
  function hand(mesh, dt) {
    const c = mesh?.parent;
    if (!c) return;
    c.updateWorldMatrix(true, false);
    const p = c.localToWorld(rest.clone());
    let hit = false;
    for (const box of solids) {
      if (!big.copy(box).expandByScalar(R).containsPoint(p)) continue;
      let axis = 'x', move = Infinity;
      for (const a of ['x', 'y', 'z'])
        for (const d of [big.min[a] - p[a], big.max[a] - p[a]]) if (Math.abs(d) < Math.abs(move)) { move = d; axis = a; }
      p[axis] += move; hit = true;
    }
    if (p.y < R) { p.y = R; hit = true; }
    mesh.position.lerp(c.worldToLocal(p), 1 - Math.exp(-35 * dt));
    if (hit && !pressing) pulse('left', 0.4, 25);
    pressing = hit;
  }

  /* 5. Shells and sparks: two instanced pools, two draw calls */
  function pool(count, geo, mat, gravity) {
    const mesh = new THREE.InstancedMesh(geo, mat, count), items = [];
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      items.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, spin: 0 });
      mesh.setMatrixAt(i, m4.makeScale(0, 0, 0));
    }
    scene.add(mesh);
    let next = 0;
    return {
      spawn(p, vel, life) { const it = items[next++ % count]; it.p.copy(p); it.v.copy(vel); it.life = life; },
      update(dt) {
        items.forEach((it, i) => {
          if (it.life <= 0) return;
          it.life -= dt; it.v.y -= gravity * dt; it.p.addScaledVector(it.v, dt); it.spin += dt * 12;
          if (it.p.y < 0.01) { it.p.y = 0.01; it.v.multiplyScalar(0.4); it.v.y *= -1; }
          m4.makeRotationX(it.spin).setPosition(it.p);
          if (it.life <= 0) m4.makeScale(0, 0, 0);
          mesh.setMatrixAt(i, m4);
          mesh.instanceMatrix.needsUpdate = true;
        });
      }
    };
  }
  const shells = pool(40, new THREE.CylinderGeometry(0.006, 0.006, 0.028, 8),
    new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 0.9, roughness: 0.3 }), 9.8);
  const sparks = pool(90, new THREE.BoxGeometry(0.012, 0.012, 0.012),
    new THREE.MeshBasicMaterial({ color: 0xffc257, toneMapped: false }), 7);

  function shot(gun) {
    pulse('right', gun.spec.slot === 'back' ? 0.9 : 0.6, 45);
    gun.model.updateWorldMatrix(true, false);
    gun.model.getWorldQuaternion(q);
    shells.spawn(gun.model.localToWorld(v.set(0.03, gun.spec.sightY - 0.02, -0.04)),
      new THREE.Vector3(1.4 + Math.random(), 1.6, 0.3).applyQuaternion(q), 1.5);
  }
  function impact(point, normal) {
    for (let i = 0; i < 6; i++)
      sparks.spawn(point, v.randomDirection().multiplyScalar(1.5).addScaledVector(normal, 2), 0.15 + Math.random() * 0.2);
  }

  /* 6. Blowing sand around the player (one draw call) */
  const DUST = 350, dustPos = new Float32Array(DUST * 3).map((_, i) => (Math.random() - 0.5) * (i % 3 === 1 ? 6 : 24));
  const dustGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xe2c48c, size: 0.025, transparent: true, opacity: 0.6, depthWrite: false }));
  dust.frustumCulled = false; scene.add(dust);

  /* 7. Picture-in-picture scope */
  const target = new THREE.WebGLRenderTarget(384, 384);
  const scopeCam = new THREE.PerspectiveCamera(8, 1, 0.5, 300);
  const lensMat = new THREE.ShaderMaterial({
    uniforms: { view: { value: target.texture } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D view; varying vec2 vUv;
      void main() {
        vec2 c = vUv - 0.5; float r = length(c);
        vec3 col = texture2D(view, vUv).rgb * smoothstep(0.5, 0.42, r);
        float thin = step(min(abs(c.x), abs(c.y)), 0.0025) * step(0.03, r);
        float post = step(min(abs(c.x), abs(c.y)), 0.009) * step(0.28, r);
        col = mix(col, vec3(0.0), max(thin, post));
        col = mix(col, vec3(1.0, 0.05, 0.02), step(r, 0.006));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const lensGeo = new THREE.CircleGeometry(0.019, 32);
  let frame = 0;
  function scope(gun) {
    if (!gun?.scope) return;
    if (!gun.lens) {
      gun.lens = new THREE.Mesh(lensGeo, lensMat);
      gun.lens.position.set(0, gun.spec.sightY + 0.022, gun.spec.railZ + 0.002);
      gun.model.add(gun.lens);
    }
    if (frame++ % 2) return;                                    // half rate saves GPU time
    gun.model.updateWorldMatrix(true, true);
    const eye = gun.model.worldToLocal(camera.getWorldPosition(v)).sub(gun.lens.position);
    if (eye.length() > 0.55 || eye.z <= 0) return;              // only render while looking into it
    gun.lens.getWorldPosition(scopeCam.position);
    gun.model.getWorldQuaternion(scopeCam.quaternion);
    scopeCam.updateMatrixWorld();
    const xr = renderer.xr.enabled, shadows = renderer.shadowMap.autoUpdate, old = renderer.getRenderTarget();
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false; gun.lens.visible = false;
    renderer.setRenderTarget(target); renderer.render(scene, scopeCam); renderer.setRenderTarget(old);
    renderer.xr.enabled = xr; renderer.shadowMap.autoUpdate = shadows; gun.lens.visible = true;
  }

  /* 9. Hand velocity, and picking up / throwing loose magazines */
  const motion = { left: { p: new THREE.Vector3(), v: new THREE.Vector3() }, right: { p: new THREE.Vector3(), v: new THREE.Vector3() } };
  function track(dt) {
    for (const c of controllers) {
      const m = motion[c.source?.handedness];
      if (!m || dt <= 0) continue;
      c.controller.getWorldPosition(v);
      const now = v.clone().sub(m.p).divideScalar(dt);
      if (now.length() < 15) m.v.lerp(now, 0.4);          // ignore teleports and respawns
      m.p.copy(v);
    }
  }
  const velocity = hand => motion[hand].v.clone();
  let held = null, squeezed = false;
  function grab(mesh) {
    const c = controllers.find(c => c.source?.handedness === 'left'), grip = !!c?.source.gamepad?.buttons[1]?.pressed;
    if (grip && !squeezed && !held) {
      const at = mesh.getWorldPosition(new THREE.Vector3());
      const i = loose.findIndex(o => o.obj.getWorldPosition(v).distanceTo(at) < 0.18);
      if (i >= 0) { held = loose.splice(i, 1)[0]; c.controller.attach(held.obj); pulse('left', 0.6, 40); }
    }
    if (!grip && held) {
      scene.attach(held.obj);
      loose.push({ ...held, v: velocity('left'), spin: true, age: 0, clinked: false });
      held = null;
    }
    squeezed = grip;
  }

  /* 10. A small shadow box that follows the player, snapped to whole texels so it does not shimmer */
  const HALF = 18, texel = HALF * 2 / 2048;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: 1, far: 90 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.map?.dispose(); sun.shadow.map = null;
  scene.add(sun.target);
  const right = new THREE.Vector3(0, 1, 0).cross(sunDir).normalize(), up = sunDir.clone().cross(right);
  function followShadow() {
    camera.getWorldPosition(v);
    const x = Math.round(v.dot(right) / texel) * texel, y = Math.round(v.dot(up) / texel) * texel, z = v.dot(sunDir);
    sun.target.position.copy(right).multiplyScalar(x).addScaledVector(up, y).addScaledVector(sunDir, z);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 45);
  }

  function update(dt, gun, freeHand, inVR) {
    followShadow();
    shells.update(dt); sparks.update(dt);
    if (inVR) { track(dt); hand(freeHand, dt); grab(freeHand); }
    camera.getWorldPosition(dust.position);
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] += dt * (1.6 + (i % 5) * 0.3);
      if (dustPos[i * 3] > 12) dustPos[i * 3] -= 24;
    }
    dustGeo.attributes.position.needsUpdate = true;
    scope(gun);
  }
  return { pulse, weapon, shot, impact, update, velocity };
}
