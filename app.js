import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { PROJECT_INFO, CAMERA_PRESETS, UNIT_MODELS, AMENITIES, TOUR_360_ROOMS } from "./data/project-data.js";

// =========================================================================
// 1. RENDERER, SCENE, CAMERA & DAMPED ORBIT CONTROLS
// =========================================================================
const stage = document.getElementById("canvas-stage");
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd8e5f2, 0.0028);

function getResponsiveFov() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  return aspect < 0.78 ? 60 : aspect < 1.0 ? 50 : 42;
}

const camera = new THREE.PerspectiveCamera(getResponsiveFov(), window.innerWidth / window.innerHeight, 0.35, 650);
const heroPreset = CAMERA_PRESETS[0];
camera.position.set(...heroPreset.pos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...heroPreset.target);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.enablePan = true;
controls.screenSpacePanning = false;
controls.rotateSpeed = 0.85;
controls.zoomSpeed = 0.95;
controls.panSpeed = 1.15;
controls.minDistance = 6.0;
controls.maxDistance = 165.0;
controls.maxPolarAngle = Math.PI * 0.488; // Prevents dipping below street level
controls.autoRotate = false;
controls.autoRotateSpeed = 0.48;
controls.update();

// =========================================================================
// 2. PROCEDURAL JEDDAH ATMOSPHERIC SKY SHADER (Clouds + Sun + Twilight Stars)
// =========================================================================
const skyUniforms = {
  uTopColor: { value: new THREE.Color(0x4b86c8) },
  uMidColor: { value: new THREE.Color(0xa6cbe8) },
  uHorizonColor: { value: new THREE.Color(0xf4ead8) },
  uSunDir: { value: new THREE.Vector3(-0.55, 0.52, 0.65).normalize() },
  uSunColor: { value: new THREE.Color(0xfff4d6) },
  uTime: { value: 0 },
  uCloudOpacity: { value: 0.34 },
  uStarStrength: { value: 0.0 },
};

const skyGeo = new THREE.SphereGeometry(420, 40, 24);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: skyUniforms,
  vertexShader: /* glsl */ `
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uTopColor;
    uniform vec3 uMidColor;
    uniform vec3 uHorizonColor;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uTime;
    uniform float uCloudOpacity;
    uniform float uStarStrength;
    varying vec3 vWorldPos;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.04 + vec2(17.1, 9.2);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 dir = normalize(vWorldPos);
      float h = clamp(dir.y, 0.0, 1.0);
      vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
      col = mix(col, uTopColor, smoothstep(0.22, 0.85, h));

      // Soft Mie Sun Glow + Crisp Disc
      float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
      col += uSunColor * pow(sunAmt, 14.0) * 0.28;
      col += uSunColor * pow(sunAmt, 240.0) * 1.15;

      // Gently Drifting High-Altitude Jeddah Coastal Clouds
      if (dir.y > 0.04) {
        vec2 uv = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.012, uTime * 0.004);
        float c = fbm(uv);
        float mask = smoothstep(0.46, 0.78, c) * smoothstep(0.04, 0.25, dir.y) * uCloudOpacity;
        vec3 cloudCol = mix(uHorizonColor * 1.04, vec3(1.0, 0.99, 0.97), 0.55);
        col = mix(col, cloudCol, mask);
      }

      // Subtle Twilight Stars in Evening Mode
      if (uStarStrength > 0.01 && dir.y > 0.12) {
        vec2 suv = floor(dir.xz / (dir.y + 0.25) * 165.0);
        float st = hash(suv);
        float star = smoothstep(0.9955, 0.9995, st) * smoothstep(0.12, 0.45, dir.y) * uStarStrength;
        col += vec3(0.95, 0.94, 1.0) * star;
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const skyMesh = new THREE.Mesh(skyGeo, skyMat);
scene.add(skyMesh);

// =========================================================================
// 3. LIGHTING RIG & DYNAMIC PMREM ENVIRONMENT REFLECTIONS
// =========================================================================
const hemiLight = new THREE.HemisphereLight(0xd4e8ff, 0x8b7b66, 0.44);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff0d8, 2.40);
sunLight.position.set(-62, 42, 38);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(4096, 4096);
sunLight.shadow.camera.near = 8;
sunLight.shadow.camera.far = 195;
const sc = 48;
sunLight.shadow.camera.left = -sc;
sunLight.shadow.camera.right = sc;
sunLight.shadow.camera.top = sc;
sunLight.shadow.camera.bottom = -sc;
sunLight.shadow.bias = -0.00032;
sunLight.shadow.normalBias = 0.026;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xa8c8eb, 0.24);
fillLight.position.set(42, 22, -36);
scene.add(fillLight);

// Evening Architectural Warm Accent Lights (Matching PDF Page 1 Golden Uplighting!)
const eveningGroup = new THREE.Group();
const addArchPoint = (x, y, z, color, intensity, distance) => {
  const pt = new THREE.PointLight(color, intensity, distance, 1.6);
  pt.position.set(x, y, z);
  eveningGroup.add(pt);
};
// Pediment golden wash, grand entrance lobby glow, left/right undercroft driveway glow, courtyard fountain glow
addArchPoint(0, 16.5, 2.6, 0xffc168, 24, 18);
addArchPoint(0, 3.2, 2.2, 0xffbe63, 22, 16);
addArchPoint(-8.5, 3.4, -2.5, 0xffb858, 18, 15);
addArchPoint(8.5, 3.4, -2.5, 0xffb858, 18, 15);
addArchPoint(-9.5, 9.5, 1.8, 0xffc672, 14, 14);
addArchPoint(9.5, 9.5, 1.8, 0xffc672, 14, 14);
addArchPoint(0, 4.2, -24.0, 0x7ee0f0, 14, 18);
eveningGroup.visible = false;
scene.add(eveningGroup);

// Generate crisp sky IBL reflections for architectural glass & cars
const pmrem = new THREE.PMREMGenerator(renderer);
let currentEnvRT = null;
function refreshEnvironmentIBL() {
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat);
  envScene.add(envSky);
  const nextRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = nextRT.texture;
  if (currentEnvRT) currentEnvRT.dispose();
  currentEnvRT = nextRT;
}
refreshEnvironmentIBL();

// =========================================================================
// 4. GPU VERTEX-SHADER COASTAL WIND SYSTEM (Palms & Boulevard Trees!)
// =========================================================================
const windUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: 1.0 },
};

function attachCoastalWindShader(material, swayAmp = 0.24, freq = 1.65) {
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
      uniform float uWindTime;
      uniform float uWindStrength;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec4 wp_w = modelMatrix * vec4(transformed, 1.0);
      float hFactor = smoothstep(2.2, 11.5, wp_w.y);
      float phase = wp_w.x * 0.27 + wp_w.z * 0.23;
      float gust = sin(uWindTime * ${freq.toFixed(2)} + phase) * 0.65
                 + sin(uWindTime * ${(freq * 2.15).toFixed(2)} + phase * 1.9 + wp_w.y * 0.6) * 0.35;
      float flutter = cos(uWindTime * ${(freq * 3.4).toFixed(2)} + wp_w.x * 1.4 + wp_w.z * 1.1) * 0.045;
      float amp = ${swayAmp.toFixed(3)} * hFactor * uWindStrength;
      transformed.x += (gust * amp + flutter * hFactor * uWindStrength);
      transformed.z += (gust * amp * 0.55);
      transformed.y += sin(uWindTime * ${(freq * 1.8).toFixed(2)} + phase) * amp * 0.22;`
    );
  };
  material.needsUpdate = true;
}

// =========================================================================
// 5. LOAD GLB ARCHITECTURAL MODEL & ENHANCE MATERIALS
// =========================================================================
const loaderOverlay = document.getElementById("loader-overlay");
const loaderBar = document.getElementById("loader-bar-fill");
const loaderPercent = document.getElementById("loader-percent");
const loaderLabel = document.getElementById("loader-label");

const envMeshes = [];
const warmMaterials = [];
const interiorMaterials = [];
let fountainWaterMesh = null;

const gltfLoader = new GLTFLoader();
const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

gltfLoader.load(
  "./models/white_house_alhamra.glb",
  (gltf) => {
    const root = gltf.scene;
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const name = obj.name || "";
      const isEnv = name.startsWith("Env_") || name.startsWith("WindFoliage_");
      if (isEnv) envMeshes.push(obj);

      obj.castShadow = !name.includes("Road") && !name.includes("Sidewalk") && !name.includes("Glass") && !name.includes("Interior") && !name.includes("Atrium");
      obj.receiveShadow = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) return;
        ["map", "normalMap", "roughnessMap"].forEach((k) => {
          if (mat[k]) {
            mat[k].anisotropy = maxAniso;
            mat[k].needsUpdate = true;
          }
        });

        // Glass material physical reflections
        if (mat.name.includes("Architectural_Glass")) {
          mat.transparent = true;
          mat.opacity = 0.46;
          mat.roughness = 0.05;
          mat.metalness = 0.22;
          mat.envMapIntensity = 1.65;
          mat.depthWrite = false;
        }
        // Fountain water shimmer
        if (name === "WH_Fountain_Water" || mat.name.includes("Fountain_Water")) {
          fountainWaterMesh = obj;
          mat.transparent = true;
          mat.opacity = 0.86;
          mat.roughness = 0.05;
          mat.envMapIntensity = 1.8;
        }
        // Track emissive architectural lights & warm interiors for mood switching
        if (mat.name.includes("Warm_Arch_Light")) {
          warmMaterials.push(mat);
          mat.emissiveIntensity = 0.45;
        }
        if (mat.name.includes("Interior_Depth") || mat.name.includes("Atrium_Depth")) {
          interiorMaterials.push(mat);
          mat.emissiveIntensity = 0.35;
        }
        // Attach living coastal wind animation to palms and boulevard canopies!
        if (name.startsWith("WindFoliage_Palm")) {
          attachCoastalWindShader(mat, 0.26, 1.55);
        } else if (name.startsWith("WindFoliage_Tree")) {
          attachCoastalWindShader(mat, 0.16, 2.05);
        }
      });
    });

    scene.add(root);
    loaderBar.style.width = "100%";
    loaderPercent.textContent = "100%";
    loaderLabel.textContent = "اكتمل التحميل — مرحباً بك في البيت الأبيض";
    setTimeout(() => loaderOverlay.classList.add("hidden"), 320);
  },
  (xhr) => {
    if (xhr.total > 0) {
      const pct = Math.min(99, Math.round((xhr.loaded / xhr.total) * 100));
      loaderBar.style.width = `${Math.max(8, pct)}%`;
      loaderPercent.textContent = `${pct}%`;
    }
  },
  (err) => {
    console.error("GLB Load Error:", err);
    loaderLabel.textContent = "تعذر تحميل ملف المجسم ثلاثي الأبعاد";
  }
);

// =========================================================================
// 6. ATMOSPHERIC LIGHTING MOODS (Day / Golden Hour / Evening Illumination)
// =========================================================================
const MOODS = {
  day: {
    top: 0x3b78bd,
    mid: 0x9bc4e6,
    horizon: 0xefe3ce,
    fog: 0xd8e2ec,
    fogDensity: 0.0022,
    sunPos: [-62, 42, 38],
    sunColor: 0xfff0d8,
    sunIntensity: 2.40,
    hemiSky: 0xd4e8ff,
    hemiGround: 0x8b7b66,
    hemiIntensity: 0.44,
    fillIntensity: 0.24,
    exposure: 0.94,
    clouds: 0.34,
    stars: 0.0,
    eveningLights: false,
    warmEmissive: 0.55,
    interiorEmissive: 0.36,
  },
  golden: {
    top: 0x3b588c,
    mid: 0xc98a6b,
    horizon: 0xffc88a,
    fog: 0xe6c4a4,
    fogDensity: 0.0031,
    sunPos: [-68, 22, 42],
    sunColor: 0xffb96b,
    sunIntensity: 3.1,
    hemiSky: 0xffd7b0,
    hemiGround: 0x6e5444,
    hemiIntensity: 0.72,
    fillIntensity: 0.45,
    exposure: 1.02,
    clouds: 0.42,
    stars: 0.08,
    eveningLights: true,
    warmEmissive: 2.2,
    interiorEmissive: 0.85,
  },
  evening: {
    top: 0x0d1629,
    mid: 0x1c2842,
    horizon: 0x443949,
    fog: 0x1f273a,
    fogDensity: 0.0036,
    sunPos: [-40, 18, -50],
    sunColor: 0x95b3e8,
    sunIntensity: 0.55,
    hemiSky: 0x3e5585,
    hemiGround: 0x26201c,
    hemiIntensity: 0.52,
    fillIntensity: 0.25,
    exposure: 1.12,
    clouds: 0.14,
    stars: 0.92,
    eveningLights: true,
    warmEmissive: 5.5,
    interiorEmissive: 1.45,
  },
};

function applyMood(moodKey) {
  const m = MOODS[moodKey] || MOODS.day;
  skyUniforms.uTopColor.value.setHex(m.top);
  skyUniforms.uMidColor.value.setHex(m.mid);
  skyUniforms.uHorizonColor.value.setHex(m.horizon);
  skyUniforms.uSunDir.value.set(...m.sunPos).normalize();
  skyUniforms.uSunColor.value.setHex(m.sunColor);
  skyUniforms.uCloudOpacity.value = m.clouds;
  skyUniforms.uStarStrength.value = m.stars;

  scene.fog.color.setHex(m.fog);
  scene.fog.density = m.fogDensity;

  sunLight.position.set(...m.sunPos);
  sunLight.color.setHex(m.sunColor);
  sunLight.intensity = m.sunIntensity;
  hemiLight.color.setHex(m.hemiSky);
  hemiLight.groundColor.setHex(m.hemiGround);
  hemiLight.intensity = m.hemiIntensity;
  fillLight.intensity = m.fillIntensity;
  renderer.toneMappingExposure = m.exposure;

  eveningGroup.visible = m.eveningLights;
  warmMaterials.forEach((mat) => (mat.emissiveIntensity = m.warmEmissive));
  interiorMaterials.forEach((mat) => (mat.emissiveIntensity = m.interiorEmissive));
  refreshEnvironmentIBL();

  document.querySelectorAll(".light-chip").forEach((el) => {
    el.classList.toggle("active", el.dataset.mood === moodKey);
  });
}

// =========================================================================
// 7. SMOOTH CAMERA FLY-TO ENGINE
// =========================================================================
let camAnim = null;

function flyTo(posArr, targetArr, captionText = null, durationMs = 1150) {
  controls.autoRotate = false;
  document.getElementById("btn-autorotate").classList.remove("active");
  camAnim = {
    startTime: performance.now(),
    duration: durationMs,
    fromPos: camera.position.clone(),
    toPos: new THREE.Vector3(...posArr),
    fromTarget: controls.target.clone(),
    toTarget: new THREE.Vector3(...targetArr),
  };
  if (captionText) {
    document.getElementById("view-badge-text").textContent = captionText;
  }
}

controls.addEventListener("start", () => {
  camAnim = null; // Immediately yield control to user drag/touch!
});

function zoomStep(factor) {
  camAnim = null;
  const dir = camera.position.clone().sub(controls.target);
  const newLen = THREE.MathUtils.clamp(dir.length() * factor, controls.minDistance, controls.maxDistance);
  dir.setLength(newLen);
  camera.position.copy(controls.target).add(dir);
}

// =========================================================================
// 8. UI CONTROLS, PRESETS & AUTHENTIC PROJECT DRAWERS
// =========================================================================
const presetsContainer = document.getElementById("cam-presets");
CAMERA_PRESETS.forEach((preset, idx) => {
  const btn = document.createElement("button");
  btn.className = `cam-chip${idx === 0 ? " active" : ""}`;
  btn.textContent = preset.label;
  btn.dataset.preset = preset.id;
  btn.addEventListener("click", () => {
    document.querySelectorAll(".cam-chip").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    flyTo(preset.pos, preset.target, `${preset.label} — ${preset.subtitle}`);
  });
  presetsContainer.appendChild(btn);
});

document.querySelectorAll(".light-chip").forEach((btn) => {
  btn.addEventListener("click", () => applyMood(btn.dataset.mood));
});

document.getElementById("btn-zoom-in").addEventListener("click", () => zoomStep(0.8));
document.getElementById("btn-zoom-out").addEventListener("click", () => zoomStep(1.25));
document.getElementById("btn-reset").addEventListener("click", () => {
  document.querySelectorAll(".cam-chip").forEach((b, i) => b.classList.toggle("active", i === 0));
  flyTo(heroPreset.pos, heroPreset.target, `${heroPreset.label} — ${heroPreset.subtitle}`);
});

document.getElementById("btn-autorotate").addEventListener("click", (e) => {
  controls.autoRotate = !controls.autoRotate;
  e.currentTarget.classList.toggle("active", controls.autoRotate);
});

let showContext = true;
document.getElementById("btn-context").addEventListener("click", (e) => {
  showContext = !showContext;
  envMeshes.forEach((m) => (m.visible = showContext));
  e.currentTarget.classList.toggle("active", showContext);
});

let windEnabled = true;
document.getElementById("btn-wind").addEventListener("click", (e) => {
  windEnabled = !windEnabled;
  windUniforms.uWindStrength.value = windEnabled ? 1.0 : 0.0;
  e.currentTarget.classList.toggle("active", windEnabled);
});

document.getElementById("btn-fullscreen").addEventListener("click", () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

// Drawer Management
const drawer = document.getElementById("side-drawer");
const backdrop = document.getElementById("drawer-backdrop");
const drawerTitle = document.getElementById("drawer-title");
const drawerSubtitle = document.getElementById("drawer-subtitle");
const drawerBody = document.getElementById("drawer-body");
const mobileTabs = document.getElementById("drawer-mobile-tabs");
let activeDrawer = null;
let modelFilter = "all";

function openLightbox(imgSrc, caption) {
  const lb = document.getElementById("lightbox");
  document.getElementById("lightbox-img").src = imgSrc;
  document.getElementById("lightbox-caption").textContent = caption;
  lb.classList.add("open");
  lb.setAttribute("aria-hidden", "false");
}

function closeLightbox() {
  const lb = document.getElementById("lightbox");
  lb.classList.remove("open");
  lb.setAttribute("aria-hidden", "true");
}

document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
document.getElementById("lightbox").addEventListener("click", (e) => {
  if (e.target.id === "lightbox") closeLightbox();
});

function renderDrawer(tab) {
  activeDrawer = tab;
  document.querySelectorAll("[data-drawer]").forEach((b) => {
    b.classList.toggle("active", b.dataset.drawer === tab);
  });
  mobileTabs.style.display = window.innerWidth <= 900 ? "block" : "none";

  if (tab === "overview") {
    drawerTitle.textContent = "عن مشروع البيت الأبيض";
    drawerSubtitle.textContent = `مشروع رقم ${PROJECT_INFO.projectNumber} · ${PROJECT_INFO.developerAr} · ${PROJECT_INFO.district}`;
    drawerBody.innerHTML = `
      <div class="drawer-brand-strip">
        <img src="./assets/logo_almajd_dark.png" alt="شعار شركة المجد الحديثة" />
        <img src="./assets/logo_whitehouse_dark.png" alt="شعار البيت الأبيض - الحمراء" style="height:36px;" />
      </div>
      <p class="info-lead">${PROJECT_INFO.facadeNote}</p>
      <div class="kpi-grid">
        ${PROJECT_INFO.highlights
          .map(
            (h) => `
          <div class="kpi-card">
            <div class="k-label">${h.label}</div>
            <div class="k-val">${h.value}</div>
            <div class="k-sub">${h.sub}</div>
          </div>`
          )
          .join("")}
      </div>
      <h3 class="section-heading">ضمانات المشروع المعتمدة</h3>
      <div class="warranty-list">
        ${PROJECT_INFO.warranties
          .map(
            (w) => `
          <div class="warranty-item">
            <div class="warranty-dot">✓</div>
            <div>
              <strong>${w.title}</strong>
              <span>${w.desc}</span>
            </div>
          </div>`
          )
          .join("")}
      </div>
      <div class="info-lead" style="font-size:0.8rem; color: var(--taupe);">
        توزيع الأدوار: الدور الأرضي يضم المواقف الخاصة والحديقة الوسطية وصالة الاستقبال والنادي الرياضي والمجالس، وتعلوه 3 أدوار متكررة (16 وحدة في كل دور موزعة على 4 عمائر A–D) ثم الدور الرابع للملاحق (8 ملاحق بروف وسكاي لايت).
      </div>
      <a class="btn-primary" href="${PROJECT_INFO.projectUrl}" target="_blank" rel="noopener noreferrer">
        صفحة المشروع الرسمية — شركة المجد الحديثة (346)
      </a>
    `;
  } else if (tab === "models") {
    drawerTitle.textContent = "نماذج الوحدات السكنية";
    drawerSubtitle.textContent = "المساحات والمخططات الرسمية من الملف التعريفي";
    const filtered = UNIT_MODELS.filter((u) => modelFilter === "all" || u.category === modelFilter);
    drawerBody.innerHTML = `
      <div class="filter-tabs">
        <button class="filter-tab${modelFilter === "all" ? " active" : ""}" data-mfilter="all">الكل (${UNIT_MODELS.length})</button>
        <button class="filter-tab${modelFilter === "typical" ? " active" : ""}" data-mfilter="typical">المتكرر (1–3)</button>
        <button class="filter-tab${modelFilter === "annex" ? " active" : ""}" data-mfilter="annex">الملاحق (الدور 4)</button>
      </div>
      ${filtered
        .map(
          (m) => `
        <article class="model-card">
          <div class="model-card-top">
            <div>
              <h3>${m.nameAr}</h3>
              <span class="en-tag">${m.nameEn} · ${m.floorLabel} · ${m.locationNote}</span>
            </div>
            <span class="area-badge">${m.area}</span>
          </div>
          <div class="model-meta">
            <span class="meta-pill">${m.rooms}</span>
            <span class="meta-pill">${m.baths}</span>
            ${m.extras.slice(0, 4).map((x) => `<span class="meta-pill">${x}</span>`).join("")}
          </div>
          ${m.brochureNote ? `<div class="model-note">${m.brochureNote}</div>` : ""}
          <div class="model-plan-preview" data-plan-src="${m.planImg}" data-plan-cap="${m.nameAr} (${m.area}) — مخطط النموذج الرسمي">
            <img src="${m.planImg}" alt="مخطط ${m.nameAr}" loading="lazy" />
            <span class="zoom-hint">تكبير المخطط</span>
          </div>
          <div class="model-actions">
            <button class="btn-primary" data-enter-tour="${m.tourRoom || "living"}">🌀 جولة 360° بالداخل</button>
            <button class="btn-secondary" data-fly-model="${m.id}">موقعه بالمجسم</button>
            <button class="btn-secondary" data-iso-src="${m.isoImg}" data-iso-cap="${m.nameAr} — التوزيع داخل الكتلة">التوزيع</button>
          </div>
        </article>`
        )
        .join("")}
    `;
    drawerBody.querySelectorAll("[data-mfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modelFilter = btn.dataset.mfilter;
        renderDrawer("models");
      });
    });
    drawerBody.querySelectorAll("[data-plan-src]").forEach((el) => {
      el.addEventListener("click", () => openLightbox(el.dataset.planSrc, el.dataset.planCap));
    });
    drawerBody.querySelectorAll("[data-iso-src]").forEach((el) => {
      el.addEventListener("click", () => openLightbox(el.dataset.isoSrc, el.dataset.isoCap));
    });
    drawerBody.querySelectorAll("[data-fly-model]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const model = UNIT_MODELS.find((u) => u.id === btn.dataset.flyModel);
        if (model) {
          exitTour360();
          flyTo(model.camera.pos, model.camera.target, `${model.nameAr} (${model.area}) — ${model.locationNote}`);
          if (window.innerWidth <= 900) closeDrawer();
        }
      });
    });
    drawerBody.querySelectorAll("[data-enter-tour]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeDrawer();
        enterTour360(btn.dataset.enterTour);
      });
    });
  } else if (tab === "amenities") {
    drawerTitle.textContent = "مرافق المشروع";
    drawerSubtitle.textContent = "خدمات متكاملة لسكان البيت الأبيض — الحمراء";
    drawerBody.innerHTML = AMENITIES.map(
      (a, idx) => `
      <article class="amenity-card">
        <img src="${a.img}" alt="${a.title}" loading="lazy" />
        <div class="amenity-card-body">
          <h3>${a.title}</h3>
          <p>${a.desc}</p>
          <div style="display:flex; gap:8px;">
            ${a.tourRoom ? `<button class="btn-primary" data-enter-tour="${a.tourRoom}">🌀 جولة 360°</button>` : ""}
            <button class="${a.tourRoom ? "btn-secondary" : "btn-primary"}" data-fly-amenity="${idx}">استعراض بالمجسم</button>
          </div>
        </div>
      </article>`
    ).join("");
    drawerBody.querySelectorAll("[data-fly-amenity]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = AMENITIES[Number(btn.dataset.flyAmenity)];
        if (a) {
          exitTour360();
          flyTo(a.camera.pos, a.camera.target, a.title);
          if (window.innerWidth <= 900) closeDrawer();
        }
      });
    });
    drawerBody.querySelectorAll("[data-enter-tour]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeDrawer();
        enterTour360(btn.dataset.enterTour);
      });
    });
  } else if (tab === "location") {
    drawerTitle.textContent = "موقع المشروع — حي الحمراء";
    drawerSubtitle.textContent = "قلب جدة الحيوي بالقرب من الكورنيش والمحاور الرئيسية";
    drawerBody.innerHTML = `
      <div class="map-frame">
        <img src="./assets/site_satellite.jpg" alt="صورة جوية فعلية لموقع مشروع البيت الأبيض بحي الحمراء" style="height:220px;" />
      </div>
      <div class="map-frame">
        <img src="./assets/alhamra_map.jpg" alt="خريطة موقع مشروع البيت الأبيض في حي الحمراء بجدة" />
      </div>
      <a class="btn-primary" href="${PROJECT_INFO.mapUrl}" target="_blank" rel="noopener noreferrer">
        فتح الموقع الفعلي في خرائط Google
      </a>
      <h3 class="section-heading">مميزات الوصول</h3>
      <div class="dist-grid">
        ${PROJECT_INFO.locationAdvantages
          .map((d) => `<div class="dist-card"><strong>${d.time}</strong><span>${d.place}</span></div>`)
          .join("")}
      </div>
      <h3 class="section-heading">معالم بالقرب من المشروع</h3>
      <div class="landmarks-wrap">
        ${PROJECT_INFO.nearbyLandmarks.map((lm) => `<span class="landmark-tag">${lm}</span>`).join("")}
      </div>
      <div class="info-lead" style="font-size:0.78rem; color: var(--taupe);">
        المحيط ثلاثي الأبعاد مستوحى بدقة من الصورة الجوية الفعلية لموقع المشروع في حي الحمراء (الشارع الغربي والفلل المقابلة، الساحة الجنوبية والسور المشجر، الشارع الشرقي ومجمع الفلل الحديث) لتقديم إحساس واقعي بالمكان، مع بقاء بعض التفاصيل التفصيلية للمباني المجاورة تقديرية للعرض.
      </div>
    `;
  }
}

function openDrawer(tab) {
  renderDrawer(tab);
  drawer.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
  backdrop.classList.add("open");
}

function closeDrawer() {
  drawer.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
  backdrop.classList.remove("open");
  activeDrawer = null;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
}

document.querySelectorAll("[data-drawer]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.drawer;
    if (activeDrawer === tab && drawer.classList.contains("open")) {
      closeDrawer();
    } else {
      openDrawer(tab);
    }
  });
});

document.getElementById("mobile-menu-btn").addEventListener("click", () => openDrawer("overview"));
document.getElementById("close-drawer").addEventListener("click", closeDrawer);
backdrop.addEventListener("click", closeDrawer);

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeLightbox();
    closeDrawer();
  }
});

// =========================================================================
// 9. INTERACTIVE 360° VIRTUAL TOUR ENGINE (Raytraced Cycles 4K Panoramas!)
// =========================================================================
const tourOverlay = document.getElementById("tour360-overlay");
const tourWrap = document.getElementById("tour360-canvas-wrap");
const tourHotspotsEl = document.getElementById("tour360-hotspots");
const tourFadeEl = document.getElementById("tour360-fade");
const tourRoomTitle = document.getElementById("tour360-room-title");
const tourRoomSub = document.getElementById("tour360-room-sub");
const tourRoomsBar = document.getElementById("tour360-rooms-bar");

let tourActive = false;
let tourInit = false;
let tourRenderer, tourScene, tourCamera, tourSphereMat;
let tourYaw = 0;
let tourPitch = 0;
let tourTargetYaw = 0;
let tourTargetPitch = 0;
let tourFov = 70;
let tourTargetFov = 70;
let tourDragging = false;
let tourLastX = 0;
let tourLastY = 0;
let currentTourRoom = null;
const tourTexCache = new Map();
const tourTexLoader = new THREE.TextureLoader();

function initTour360Engine() {
  if (tourInit) return;
  tourInit = true;
  tourRenderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  tourRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  tourRenderer.setSize(window.innerWidth, window.innerHeight);
  tourRenderer.outputColorSpace = THREE.SRGBColorSpace;
  tourWrap.appendChild(tourRenderer.domElement);

  tourScene = new THREE.Scene();
  tourCamera = new THREE.PerspectiveCamera(tourFov, window.innerWidth / window.innerHeight, 0.1, 300);

  const sphereGeo = new THREE.SphereGeometry(120, 72, 48);
  sphereGeo.scale(-1, 1, 1);
  tourSphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  tourScene.add(new THREE.Mesh(sphereGeo, tourSphereMat));

  tourWrap.addEventListener("pointerdown", (e) => {
    tourDragging = true;
    tourLastX = e.clientX;
    tourLastY = e.clientY;
    tourWrap.setPointerCapture?.(e.pointerId);
  });
  tourWrap.addEventListener("pointermove", (e) => {
    if (!tourDragging) return;
    const dx = e.clientX - tourLastX;
    const dy = e.clientY - tourLastY;
    tourLastX = e.clientX;
    tourLastY = e.clientY;
    tourTargetYaw -= dx * 0.19;
    tourTargetPitch = THREE.MathUtils.clamp(tourTargetPitch + dy * 0.15, -62, 62);
  });
  const endDrag = () => { tourDragging = false; };
  tourWrap.addEventListener("pointerup", endDrag);
  tourWrap.addEventListener("pointercancel", endDrag);

  tourWrap.addEventListener("wheel", (e) => {
    e.preventDefault();
    tourTargetFov = THREE.MathUtils.clamp(tourTargetFov + e.deltaY * 0.04, 42, 86);
  }, { passive: false });

  TOUR_360_ROOMS.forEach((rm) => {
    const b = document.createElement("button");
    b.className = "tour-room-chip";
    b.dataset.roomId = rm.id;
    b.textContent = rm.name;
    b.addEventListener("click", () => loadTourRoom(rm.id));
    tourRoomsBar.appendChild(b);
  });
}

function yawPitchToVec3(yawDeg, pitchDeg, radius = 90) {
  const phi = THREE.MathUtils.degToRad(90 - pitchDeg);
  const theta = THREE.MathUtils.degToRad(yawDeg);
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function buildRoomHotspots(room) {
  tourHotspotsEl.innerHTML = "";
  (room.hotspots || []).forEach((hs) => {
    const btn = document.createElement("button");
    btn.className = "tour-hotspot";
    btn.innerHTML = `<span class="tour-hotspot-pulse"></span><span>${hs.label}</span>`;
    btn._vec = yawPitchToVec3(hs.yaw, hs.pitch, 90);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      loadTourRoom(hs.target);
    });
    tourHotspotsEl.appendChild(btn);
  });
}

function updateTourHotspotPositions() {
  if (!tourActive || !tourCamera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const camDir = new THREE.Vector3();
  tourCamera.getWorldDirection(camDir);

  for (const btn of tourHotspotsEl.children) {
    const v = btn._vec.clone();
    const dot = camDir.dot(v.clone().normalize());
    if (dot <= 0.15) {
      btn.style.display = "none";
      continue;
    }
    v.project(tourCamera);
    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    if (sx < -60 || sx > w + 60 || sy < 60 || sy > h - 85) {
      btn.style.display = "none";
      continue;
    }
    btn.style.display = "inline-flex";
    btn.style.left = `${sx}px`;
    btn.style.top = `${sy}px`;
  }
}

function loadTourRoom(roomId) {
  initTour360Engine();
  const room = TOUR_360_ROOMS.find((r) => r.id === roomId) || TOUR_360_ROOMS[0];
  currentTourRoom = room;
  tourFadeEl.classList.add("flashing");

  const applyTex = (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tourSphereMat.map = tex;
    tourSphereMat.needsUpdate = true;
    tourYaw = tourTargetYaw = room.initialYaw || 0;
    tourPitch = tourTargetPitch = room.initialPitch || 0;
    tourFov = tourTargetFov = window.innerWidth <= 900 ? 80 : 70;
    tourRoomTitle.textContent = room.name;
    tourRoomSub.textContent = room.subtitle;
    buildRoomHotspots(room);
    document.querySelectorAll(".tour-room-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.roomId === room.id);
    });
    setTimeout(() => tourFadeEl.classList.remove("flashing"), 140);
  };

  if (tourTexCache.has(room.pano)) {
    applyTex(tourTexCache.get(room.pano));
  } else {
    tourTexLoader.load(room.pano, (tex) => {
      tourTexCache.set(room.pano, tex);
      applyTex(tex);
    });
  }
}

function enterTour360(roomId = "reception") {
  initTour360Engine();
  tourActive = true;
  document.body.classList.add("mode-tour360");
  tourOverlay.classList.add("active");
  tourOverlay.setAttribute("aria-hidden", "false");
  document.getElementById("mode-btn-exterior")?.classList.remove("active");
  document.getElementById("mode-btn-tour360")?.classList.add("active");
  loadTourRoom(roomId);
}

function exitTour360() {
  tourActive = false;
  document.body.classList.remove("mode-tour360");
  tourOverlay.classList.remove("active");
  tourOverlay.setAttribute("aria-hidden", "true");
  document.getElementById("mode-btn-exterior")?.classList.add("active");
  document.getElementById("mode-btn-tour360")?.classList.remove("active");
}

document.getElementById("mode-btn-exterior")?.addEventListener("click", exitTour360);
document.getElementById("mode-btn-tour360")?.addEventListener("click", () => enterTour360(currentTourRoom?.id || "reception"));
document.getElementById("mobile-tour-btn")?.addEventListener("click", () => {
  if (tourActive) exitTour360();
  else enterTour360(currentTourRoom?.id || "reception");
});
document.getElementById("btn-back-exterior")?.addEventListener("click", exitTour360);

// =========================================================================
// 10. ANIMATION LOOP (Exterior Wind/Water + Smooth 360° Walkthrough)
// =========================================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  if (tourActive && tourRenderer) {
    tourYaw += (tourTargetYaw - tourYaw) * 0.12;
    tourPitch += (tourTargetPitch - tourPitch) * 0.12;
    tourFov += (tourTargetFov - tourFov) * 0.12;
    if (Math.abs(tourCamera.fov - tourFov) > 0.05) {
      tourCamera.fov = tourFov;
      tourCamera.updateProjectionMatrix();
    }
    const lookTarget = yawPitchToVec3(tourYaw, tourPitch, 10);
    tourCamera.lookAt(lookTarget);
    tourRenderer.render(tourScene, tourCamera);
    updateTourHotspotPositions();
    return;
  }

  skyUniforms.uTime.value = t;
  windUniforms.uTime.value = t;

  if (fountainWaterMesh && fountainWaterMesh.material) {
    fountainWaterMesh.position.y = Math.sin(t * 2.4) * 0.008;
    fountainWaterMesh.material.emissiveIntensity = 0.28 + Math.sin(t * 3.1) * 0.06;
  }

  if (camAnim) {
    const elapsed = performance.now() - camAnim.startTime;
    const p = Math.min(1, elapsed / camAnim.duration);
    const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, ease);
    controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, ease);
    if (p >= 1) camAnim = null;
  }

  controls.update();
  renderer.render(scene, camera);
}
animate();

window.addEventListener("resize", () => {
  camera.fov = getResponsiveFov();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (tourRenderer && tourCamera) {
    tourCamera.aspect = window.innerWidth / window.innerHeight;
    tourCamera.updateProjectionMatrix();
    tourRenderer.setSize(window.innerWidth, window.innerHeight);
  }
});
