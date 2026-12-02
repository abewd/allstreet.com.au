const MASK_WIDTH = 560;
const THICKNESS = 0.05;

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load the carpet drawing'));
    image.src = src;
  });
}

function coverage(inside) {
  let count = 0;
  for (let i = 0; i < inside.length; i++) count += inside[i];
  return count / inside.length;
}

function dilate(src, w, h, radius) {
  if (radius <= 0) return src;
  const dst = new Uint8Array(src.length);
  const r2 = radius * radius;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let yy = y0; yy <= y1; yy++) {
        const dy = yy - y;
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx++) {
          const dx = xx - x;
          if (dx * dx + dy * dy <= r2) dst[row + xx] = 1;
        }
      }
    }
  }
  return dst;
}

function floodOutside(blocked, w, h) {
  const outside = new Uint8Array(w * h);
  const stack = [];
  const seed = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (outside[i] || blocked[i]) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i / w) | 0;
    seed(x + 1, y);
    seed(x - 1, y);
    seed(x, y + 1);
    seed(x, y - 1);
  }
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inside[i] = outside[i] ? 0 : 1;
  return inside;
}

function rasterize(image, radius) {
  const w = MASK_WIDTH;
  const h = Math.max(2, Math.round(w * (image.naturalHeight / image.naturalWidth)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const lines = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const lum = data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722;
    if (lum < 188) lines[i] = 1;
  }
  const blocked = dilate(lines, w, h, radius);
  return { inside: floodOutside(blocked, w, h), w, h };
}

function traceCarpet(image) {
  let closest = null;
  for (const radius of [2, 3, 1, 4, 6, 0]) {
    const mask = rasterize(image, radius);
    const cover = coverage(mask.inside);
    if (cover > 0.42 && cover < 0.9) return mask;
    if (!closest || Math.abs(cover - 0.68) < Math.abs(closest.cover - 0.68)) {
      closest = { mask, cover };
    }
  }
  if (closest && closest.cover > 0.28 && closest.cover < 0.94) return closest.mask;
  throw new Error('Could not trace the carpet outline');
}

function rowProfile(inside, w, y) {
  const spans = [];
  let start = -1;
  const row = y * w;
  for (let x = 0; x < w; x++) {
    if (inside[row + x]) {
      if (start < 0) start = x;
    } else if (start >= 0) {
      spans.push({ start, end: x - 1 });
      start = -1;
    }
  }
  if (start >= 0) spans.push({ start, end: w - 1 });
  if (!spans.length) return null;

  const merged = [];
  for (const span of spans) {
    const prev = merged[merged.length - 1];
    if (prev && span.start - prev.end - 1 < w * 0.045) prev.end = span.end;
    else merged.push({ start: span.start, end: span.end });
  }

  const outerL = merged[0].start;
  const outerR = merged[merged.length - 1].end;
  let notch = null;
  if (merged.length >= 2) {
    let widest = 0;
    let gapL = 0;
    let gapR = 0;
    for (let i = 0; i < merged.length - 1; i++) {
      const gap = merged[i + 1].start - merged[i].end - 1;
      if (gap > widest) {
        widest = gap;
        gapL = merged[i].end + 1;
        gapR = merged[i + 1].start - 1;
      }
    }
    if (widest > w * 0.06) notch = { start: gapL, end: gapR };
  }
  return { outerL, outerR, notch };
}

function symmetryAxis(inside, w, h) {
  let minX = w;
  let maxX = 0;
  let notchSum = 0;
  let notchCount = 0;
  for (let y = 0; y < h; y++) {
    const profile = rowProfile(inside, w, y);
    if (!profile) continue;
    if (profile.outerL < minX) minX = profile.outerL;
    if (profile.outerR > maxX) maxX = profile.outerR;
    if (profile.notch) {
      notchSum += (profile.notch.start + profile.notch.end) / 2;
      notchCount++;
    }
  }
  const mid = (minX + maxX) / 2;
  const axis = notchCount > 6 ? (notchSum / notchCount) * 0.7 + mid * 0.3 : mid;
  return Math.max(0, Math.min(w - 1, Math.round(axis)));
}

// The source drawing is a few pixels wider on one side. Rebuild each row
// around the carpet centreline so the outline, notch and tunnel match.
function symmetrizeMask(mask) {
  const { inside, w, h } = mask;
  const axis = symmetryAxis(inside, w, h);
  const next = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const profile = rowProfile(inside, w, y);
    if (!profile) continue;
    const outer = ((axis - profile.outerL) + (profile.outerR - axis)) / 2;
    let inner = 0;
    if (profile.notch) {
      const innerL = axis - (profile.notch.start - 1);
      const innerR = profile.notch.end + 1 - axis;
      inner = Math.max(0, (innerL + innerR) / 2);
    }
    if (outer < inner) continue;
    const row = y * w;
    const outerI = Math.round(outer);
    const innerI = Math.round(inner);
    for (let d = innerI; d <= outerI; d++) {
      const left = axis - d;
      const right = axis + d;
      if (left >= 0 && left < w) next[row + left] = 1;
      if (right >= 0 && right < w) next[row + right] = 1;
    }
  }
  return { inside: next, w, h, axis };
}

function mirrorDrawing(image, axis, maskW) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const src = new Uint8ClampedArray(imageData.data);
  const data = imageData.data;
  const cx = axis * (canvas.width / maskW);
  const maxD = Math.ceil(Math.max(cx, canvas.width - 1 - cx));
  for (let y = 0; y < canvas.height; y++) {
    const row = y * canvas.width;
    for (let d = 0; d <= maxD; d++) {
      const left = Math.round(cx - d);
      const right = Math.round(cx + d);
      if (left < 0 || left >= canvas.width || right < 0 || right >= canvas.width) continue;
      const from = (row + left) * 4;
      const to = (row + right) * 4;
      data[to] = src[from];
      data[to + 1] = src[from + 1];
      data[to + 2] = src[from + 2];
      data[to + 3] = 255;
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function distanceToEdge(inside, w, h) {
  const dist = new Float32Array(w * h);
  for (let i = 0; i < inside.length; i++) dist[i] = inside[i] ? 1e6 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) d = Math.min(d, dist[i - w] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - w - 1] + 1.414);
      if (x + 1 < w && y > 0) d = Math.min(d, dist[i - w + 1] + 1.414);
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = dist[i];
      if (x + 1 < w) d = Math.min(d, dist[i + 1] + 1);
      if (y + 1 < h) d = Math.min(d, dist[i + w] + 1);
      if (x + 1 < w && y + 1 < h) d = Math.min(d, dist[i + w + 1] + 1.414);
      if (x > 0 && y + 1 < h) d = Math.min(d, dist[i + w - 1] + 1.414);
      dist[i] = d;
    }
  }
  return dist;
}

function smoothHeights(heights, inside, w, h, passes) {
  let src = heights;
  for (let pass = 0; pass < passes; pass++) {
    const dst = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!inside[i]) continue;
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (!inside[j]) continue;
            sum += src[j];
            n++;
          }
        }
        dst[i] = sum / n;
      }
    }
    src = dst;
  }
  return src;
}

// v is 0 at the rear of the drawing (top) and 1 at the footwells (bottom).
// ad is the distance from the centreline, so the two sides cannot drift apart.
function mouldHeight(ad, v, edgeDist) {
  const mid = Math.exp(-((v - 0.44) ** 2) / 0.028);
  const sigma = 0.034 + mid * 0.018;
  const tunnel = Math.exp(-(ad * ad) / (2 * sigma * sigma));
  const tunnelFade = 1 - smoothstep(0.6, 0.78, v);

  const foot = Math.exp(-((ad - 0.22) ** 2) / 0.012 - ((v - 0.8) ** 2) / 0.008);
  const pan = Math.exp(-((ad - 0.21) ** 2) / 0.016 - ((v - 0.49) ** 2) / 0.014);
  const flange = Math.exp(-((edgeDist - 6) ** 2) / 90);
  const rear = Math.exp(-((v - 0.16) ** 2) / 0.012) * (1 - tunnel);

  let height = 0.09;
  height += tunnel * tunnelFade * 0.22;
  height += rear * 0.035;
  height += flange * 0.055;
  height -= foot * 0.04;
  height -= pan * 0.018;
  return Math.max(0.075, height);
}

function buildHeights(mask) {
  const { inside, w, h, axis } = mask;
  const dist = distanceToEdge(inside, w, h);
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!inside[i]) continue;
      heights[i] = mouldHeight(Math.abs(x - axis) / (w - 1), y / (h - 1), dist[i]);
    }
  }
  const smoothed = smoothHeights(heights, inside, w, h, 2);
  let minBottom = Infinity;
  for (let i = 0; i < smoothed.length; i++) {
    if (!inside[i]) continue;
    minBottom = Math.min(minBottom, smoothed[i] - THICKNESS);
  }
  for (let i = 0; i < smoothed.length; i++) {
    if (inside[i]) smoothed[i] -= minBottom;
  }
  return smoothed;
}

function cellFull(inside, w, h, x, y) {
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return false;
  const i = y * w + x;
  return inside[i] && inside[i + 1] && inside[i + w] && inside[i + w + 1];
}

function buildSurface(THREE, mask, yAt, widthUnits, depthUnits, flip) {
  const { inside, w, h } = mask;
  const vertOf = new Int32Array(w * h).fill(-1);
  let count = 0;
  for (let i = 0; i < inside.length; i++) if (inside[i]) count++;

  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!inside[i]) continue;
      vertOf[i] = n;
      const u = x / (w - 1);
      const v = y / (h - 1);
      const o = n * 3;
      positions[o] = ((x - mask.axis) / (w - 1)) * widthUnits;
      positions[o + 1] = yAt(i);
      positions[o + 2] = (v - 0.5) * depthUnits;
      uvs[n * 2] = u;
      uvs[n * 2 + 1] = 1 - v;
      n++;
    }
  }

  const indices = [];
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = vertOf[y * w + x];
      const b = vertOf[y * w + x + 1];
      const d = vertOf[(y + 1) * w + x];
      const c = vertOf[(y + 1) * w + x + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (flip) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWalls(THREE, mask, heights, widthUnits, depthUnits) {
  const { inside, w, h } = mask;
  const positions = [];

  const point = (x, y, top) => {
    const v = y / (h - 1);
    const sampleX = Math.min(w - 1, Math.max(0, x));
    const sampleY = Math.min(h - 1, Math.max(0, y));
    const i = sampleY * w + sampleX;
    const yPos = top ? heights[i] : heights[i] - THICKNESS;
    return {
      x: ((x - mask.axis) / (w - 1)) * widthUnits,
      y: yPos,
      z: (v - 0.5) * depthUnits
    };
  };

  const push = (a, b, c) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  const addWall = (topA, topB, botA, botB, outward) => {
    const ux = topB.x - topA.x;
    const uy = topB.y - topA.y;
    const uz = topB.z - topA.z;
    const vx = botA.x - topA.x;
    const vy = botA.y - topA.y;
    const vz = botA.z - topA.z;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const facingOut = nx * outward.x + ny * outward.y + nz * outward.z >= 0;
    if (facingOut) {
      push(topA, botA, botB);
      push(topA, botB, topB);
    } else {
      push(topA, botB, botA);
      push(topA, topB, botB);
    }
  };

  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      if (!cellFull(inside, w, h, x, y)) continue;
      if (!cellFull(inside, w, h, x, y - 1)) {
        addWall(point(x, y, true), point(x + 1, y, true), point(x, y, false), point(x + 1, y, false), { x: 0, y: 0, z: -1 });
      }
      if (!cellFull(inside, w, h, x, y + 1)) {
        addWall(point(x + 1, y + 1, true), point(x, y + 1, true), point(x + 1, y + 1, false), point(x, y + 1, false), { x: 0, y: 0, z: 1 });
      }
      if (!cellFull(inside, w, h, x + 1, y)) {
        addWall(point(x + 1, y, true), point(x + 1, y + 1, true), point(x + 1, y, false), point(x + 1, y + 1, false), { x: 1, y: 0, z: 0 });
      }
      if (!cellFull(inside, w, h, x - 1, y)) {
        addWall(point(x, y + 1, true), point(x, y, true), point(x, y + 1, false), point(x, y, false), { x: -1, y: 0, z: 0 });
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function shadowTexture(THREE) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.5);
  fade.addColorStop(0, 'rgba(0,0,0,0.14)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function frameCamera(THREE, camera, box, fill) {
  const center = box.getCenter(new THREE.Vector3());
  const corners = [
    [box.min.x, box.min.y, box.min.z],
    [box.min.x, box.min.y, box.max.z],
    [box.min.x, box.max.y, box.min.z],
    [box.min.x, box.max.y, box.max.z],
    [box.max.x, box.min.y, box.min.z],
    [box.max.x, box.min.y, box.max.z],
    [box.max.x, box.max.y, box.min.z],
    [box.max.x, box.max.y, box.max.z]
  ].map((item) => new THREE.Vector3(item[0], item[1], item[2]));
  const direction = new THREE.Vector3(0.58, 0.74, 1).normalize();
  let dist = box.getSize(new THREE.Vector3()).length();
  camera.near = 0.01;
  camera.far = dist * 20;
  for (let i = 0; i < 10; i++) {
    camera.position.copy(center).add(direction.clone().multiplyScalar(dist));
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    let maxN = 0.001;
    for (const corner of corners) {
      const projected = corner.clone().project(camera);
      maxN = Math.max(maxN, Math.abs(projected.x), Math.abs(projected.y));
    }
    dist *= maxN / fill;
  }
  camera.position.copy(center).add(direction.clone().multiplyScalar(dist));
  camera.near = Math.max(0.01, dist / 50);
  camera.far = dist * 12;
  camera.updateProjectionMatrix();
  camera.lookAt(center);
  return center;
}

async function mount(root, THREE) {
  if (root.dataset.carpetReady === 'ready' || root.dataset.carpetReady === 'pending') return;
  root.dataset.carpetReady = 'pending';

  const stage = root.querySelector('[data-carpet-stage]');
  const image = await loadImage(root.dataset.src);
  const mask = symmetrizeMask(traceCarpet(image));
  const heights = buildHeights(mask);
  const widthUnits = 2.4;
  const depthUnits = widthUnits * (mask.h / mask.w);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);

  const drawing = new THREE.Texture(mirrorDrawing(image, mask.axis, mask.w));
  drawing.colorSpace = THREE.SRGBColorSpace;
  drawing.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  drawing.needsUpdate = true;

  const top = new THREE.Mesh(
    buildSurface(THREE, mask, (i) => heights[i], widthUnits, depthUnits, false),
    new THREE.MeshLambertMaterial({ map: drawing })
  );
  const bottom = new THREE.Mesh(
    buildSurface(THREE, mask, (i) => heights[i] - THICKNESS, widthUnits, depthUnits, true),
    new THREE.MeshBasicMaterial({ color: 0xd5d5d5 })
  );
  const walls = new THREE.Mesh(
    buildWalls(THREE, mask, heights, widthUnits, depthUnits),
    new THREE.MeshBasicMaterial({ color: 0xe4e4e4 })
  );
  top.renderOrder = 1;
  bottom.renderOrder = 1;
  walls.renderOrder = 1;

  const group = new THREE.Group();
  group.add(top, bottom, walls);
  scene.add(group);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xdedede, 0.78));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(-2.4, 3.6, 2.2);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.38);
  fill.position.set(2.2, 1.8, -1.6);
  scene.add(fill);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: shadowTexture(THREE),
      transparent: true,
      depthWrite: false
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.004;
  shadow.renderOrder = -1;
  scene.add(shadow);

  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  stage.appendChild(canvas);
  root.classList.add('is-ready');
  stage.tabIndex = 0;
  stage.removeAttribute('aria-hidden');

  const resize = () => {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  resize();

  const box = new THREE.Box3().setFromObject(group);
  const target = frameCamera(THREE, camera, box, 1.42);
  const footprint = box.getSize(new THREE.Vector3());
  shadow.scale.set(footprint.x * 1.12, footprint.z * 1.12, 1);
  shadow.position.x = target.x;
  shadow.position.z = target.z;

  const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
  const home = spherical.clone();
  const offset = new THREE.Vector3();
  const minRadius = spherical.radius * 0.55;
  const maxRadius = spherical.radius * 1.7;
  let velTheta = 0;
  let velPhi = 0;
  let inertia = 0;
  const pointers = new Map();
  let pinch = 0;

  const apply = () => {
    spherical.radius = Math.min(maxRadius, Math.max(minRadius, spherical.radius));
    spherical.phi = Math.min(Math.PI - 0.08, Math.max(0.1, spherical.phi));
    offset.setFromSpherical(spherical);
    camera.position.copy(target).add(offset);
    camera.near = Math.max(0.01, spherical.radius / 60);
    camera.far = spherical.radius * 12;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  };

  const draw = () => renderer.render(scene, camera);

  const startInertia = () => {
    if (inertia) return;
    const step = () => {
      spherical.theta += velTheta;
      spherical.phi += velPhi;
      velTheta *= 0.9;
      velPhi *= 0.9;
      apply();
      draw();
      if (Math.abs(velTheta) > 0.00004 || Math.abs(velPhi) > 0.00004) {
        inertia = requestAnimationFrame(step);
      } else {
        inertia = 0;
      }
    };
    inertia = requestAnimationFrame(step);
  };

  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stage.setPointerCapture(event.pointerId);
    velTheta = 0;
    velPhi = 0;
    pinch = 0;
    stage.focus({ preventScroll: true });
  };

  const onPointerMove = (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    previous.x = event.clientX;
    previous.y = event.clientY;
    const pts = [...pointers.values()];
    if (pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinch > 0 && dist > 0) spherical.radius *= pinch / dist;
      pinch = dist;
      apply();
      draw();
      return;
    }
    if (!dx && !dy) return;
    const dTheta = -dx * 0.0072;
    const dPhi = -dy * 0.0072;
    spherical.theta += dTheta;
    spherical.phi += dPhi;
    velTheta = dTheta;
    velPhi = dPhi;
    apply();
    draw();
  };

  const onPointerUp = (event) => {
    pointers.delete(event.pointerId);
    pinch = 0;
    if (pointers.size === 0 && (Math.abs(velTheta) > 0.0004 || Math.abs(velPhi) > 0.0004)) startInertia();
  };

  const onWheel = (event) => {
    event.preventDefault();
    spherical.radius *= Math.exp(event.deltaY * 0.0011);
    apply();
    draw();
  };

  const onKey = (event) => {
    const step = event.shiftKey ? 0.16 : 0.08;
    if (event.key === 'ArrowLeft') spherical.theta -= step;
    else if (event.key === 'ArrowRight') spherical.theta += step;
    else if (event.key === 'ArrowUp') spherical.phi -= step;
    else if (event.key === 'ArrowDown') spherical.phi += step;
    else if (event.key === '+' || event.key === '=') spherical.radius *= 0.9;
    else if (event.key === '-' || event.key === '_') spherical.radius *= 1.1;
    else return;
    event.preventDefault();
    velTheta = 0;
    velPhi = 0;
    apply();
    draw();
  };

  const onReset = () => {
    spherical.copy(home);
    velTheta = 0;
    velPhi = 0;
    apply();
    draw();
  };

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('keydown', onKey);
  stage.addEventListener('dblclick', onReset);

  const observer = new ResizeObserver(() => {
    resize();
    draw();
  });
  observer.observe(stage);

  const destroy = () => {
    observer.disconnect();
    if (inertia) cancelAnimationFrame(inertia);
    stage.removeEventListener('pointerdown', onPointerDown);
    stage.removeEventListener('pointermove', onPointerMove);
    stage.removeEventListener('pointerup', onPointerUp);
    stage.removeEventListener('pointercancel', onPointerUp);
    stage.removeEventListener('wheel', onWheel);
    stage.removeEventListener('keydown', onKey);
    stage.removeEventListener('dblclick', onReset);
    drawing.dispose();
    shadow.material.map.dispose();
    top.geometry.dispose();
    bottom.geometry.dispose();
    walls.geometry.dispose();
    top.material.dispose();
    bottom.material.dispose();
    walls.material.dispose();
    shadow.material.dispose();
    renderer.dispose();
    root.dataset.carpetReady = '';
  };
  root.addEventListener('carpet:destroy', destroy, { once: true });

  apply();
  draw();
  root.dataset.carpetReady = 'ready';
}

async function boot() {
  const roots = [...document.querySelectorAll('[data-carpet-viewer]')].filter((root) => {
    return root.dataset.carpetReady !== 'ready' && root.dataset.carpetReady !== 'pending';
  });
  if (!roots.length) return;
  let THREE;
  try {
    THREE = await import(roots[0].dataset.three);
  } catch (error) {
    console.warn('Carpet model could not load', error);
    return;
  }
  await Promise.all(roots.map(async (root) => {
    try {
      await mount(root, THREE);
    } catch (error) {
      console.warn('Carpet model could not be built', error);
      root.dataset.carpetReady = 'failed';
    }
  }));
}

function start() {
  boot();
}

if (!window.__allstreetCarpetViewer) {
  window.__allstreetCarpetViewer = true;
  document.addEventListener('shopify:section:load', () => boot());
  document.addEventListener('shopify:section:unload', (event) => {
    event.target.querySelectorAll('[data-carpet-viewer]').forEach((root) => {
      root.dispatchEvent(new CustomEvent('carpet:destroy'));
    });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
} else {
  boot();
}
