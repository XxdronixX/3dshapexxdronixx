import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const firebaseConfig = {
  apiKey: "AIzaSyBxRunJJGlafB4a2wr-m_yPpa62TUclmj4",
  authDomain: "flex-city-5b617.firebaseapp.com",
  databaseURL: "https://flex-city-5b617-default-rtdb.firebaseio.com",
  projectId: "flex-city-5b617",
  storageBucket: "flex-city-5b617.firebasestorage.app",
  messagingSenderId: "437931634513",
  appId: "1:437931634513:web:31e155ffaeb309175eed70",
  measurementId: "G-KW4FDEEJ87"
};

// Substitui pelo URL do teu Cloudflare Worker (ex: https://xxdronixx-glb.teu-subdominio.workers.dev)
const IMAGE_TO_3D_ENDPOINT = "";
const PROCESS_SECONDS = 20;

let db = null;
try {
  firebase.initializeApp(firebaseConfig);
  db = firebase.database();
} catch (_) {}

const $ = (id) => document.getElementById(id);
const toast = (msg) => {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2800);
};

let scene, camera, renderer, controls, currentObject = null;
let currentGlbUrl = "";
let autoSpin = true;
const viewerBox = $("viewerBox");

function initViewer() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f0f17);

  camera = new THREE.PerspectiveCamera(45, (viewerBox.clientWidth || 600) / 420, 0.05, 100);
  camera.position.set(0, 0.8, 3.6);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(viewerBox.clientWidth || 600, 420);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  // Iluminação neutra para não estourar a textura do modelo 3D
  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
  keyLight.position.set(3, 5, 4);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xd8dcff, 0.8);
  fillLight.position.set(-4, 1, -2);
  scene.add(fillLight);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 2.0;

  window.addEventListener("resize", () => {
    const w = viewerBox.clientWidth || 600;
    camera.aspect = w / 420;
    camera.updateProjectionMatrix();
    renderer.setSize(w, 420);
  });

  (function animate() {
    requestAnimationFrame(animate);
    if (controls) {
      controls.autoRotate = autoSpin;
      controls.update();
    }
    if (renderer && scene && camera) renderer.render(scene, camera);
  })();
}
initViewer();

function fitObjectToView(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 2.2 / maxDim;
  obj.scale.multiplyScalar(scale);

  const scaledBox = new THREE.Box3().setFromObject(obj);
  scaledBox.getCenter(center);
  obj.position.sub(center);

  controls.target.set(0, 0, 0);
  camera.position.set(0, 0.25, 3.4);
  controls.update();
}

function setViewerObject(obj) {
  if (currentObject) {
    scene.remove(currentObject);
    currentObject = null;
  }
  currentObject = obj;
  scene.add(currentObject);
  fitObjectToView(currentObject);
}

function removeBgToCanvas(img) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, size, size);

  const frame = ctx.getImageData(0, 0, size, size);
  const d = frame.data;
  const bgR = d[0], bgG = d[1], bgB = d[2];
  const threshold = 42;

  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - bgR, d[i + 1] - bgG, d[i + 2] - bgB);
    if (dist < threshold) d[i + 3] = 0;
  }
  ctx.putImageData(frame, 0, 0);
  return canvas;
}

function buildReliefMeshFromCanvas(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const geo = new THREE.BoxGeometry(1.8, 1.8, 0.35, 32, 32, 4);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.15,
    roughness: 0.5,
    metalness: 0.1,
    side: THREE.DoubleSide
  });

  setViewerObject(new THREE.Mesh(geo, mat));
}

async function requestTripoGlb(file) {
  if (!IMAGE_TO_3D_ENDPOINT) return { glbUrl: "", error: "" };
  try {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(IMAGE_TO_3D_ENDPOINT, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { glbUrl: "", error: data?.error || `HTTP ${res.status}` };
    return { glbUrl: data?.glbUrl || "", error: "" };
  } catch (err) {
    return { glbUrl: "", error: String(err) };
  }
}

function loadGlbIntoViewer(url) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        setViewerObject(gltf.scene);
        resolve(true);
      },
      undefined,
      reject
    );
  });
}

function waitSeconds(sec, onTick) {
  return new Promise((resolve) => {
    let left = sec;
    onTick(left);
    const t = setInterval(() => {
      left -= 1;
      onTick(Math.max(left, 0));
      if (left <= 0) {
        clearInterval(t);
        resolve();
      }
    }, 1000);
  });
}

$("btnPickGallery").addEventListener("click", () => $("galleryInput").click());

$("galleryInput").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  currentGlbUrl = "";
  const reader = new FileReader();
  reader.onload = async () => {
    const img = new Image();
    img.onload = async () => {
      $("viewerEmpty").classList.add("hide");
      if (!renderer.domElement.parentNode) viewerBox.appendChild(renderer.domElement);

      const cutCanvas = removeBgToCanvas(img);
      buildReliefMeshFromCanvas(cutCanvas);

      $("btnDownloadGlb").disabled = true;
      $("progressWrap").classList.remove("hide");
      $("progressFill").style.width = "0%";

      const apiPromise = requestTripoGlb(file);
      const start = Date.now();
      const barTimer = setInterval(() => {
        const pct = Math.min(100, ((Date.now() - start) / (PROCESS_SECONDS * 1000)) * 100);
        $("progressFill").style.width = `${pct}%`;
      }, 100);

      await waitSeconds(PROCESS_SECONDS, (left) => {
        $("processStatus").textContent = IMAGE_TO_3D_ENDPOINT
          ? `A gerar modelo 3D via Tripo API... ${left}s`
          : `A montar pré-visualização 3D 360°... ${left}s`;
      });

      clearInterval(barTimer);
      $("progressFill").style.width = "100%";

      const apiResult = await apiPromise;
      if (apiResult.glbUrl) {
        try {
          await loadGlbIntoViewer(apiResult.glbUrl);
          currentGlbUrl = apiResult.glbUrl;
          $("processStatus").textContent = "Modelo 3D .GLB carregado! Arrasta para 360° ou baixa.";
        } catch (_) {
          $("processStatus").textContent = "GLB gerado, mas o navegador bloqueou o carregamento; usa o botão Baixar .GLB.";
          currentGlbUrl = apiResult.glbUrl;
        }
      } else if (apiResult.error) {
        $("processStatus").textContent = `API avisou (${apiResult.error}) — a mostrar pré-visualização local.`;
      } else {
        $("processStatus").textContent = "Pré-visualização 3D pronta! Liga o Worker para gerar .GLB completo.";
      }

      $("btnDownloadGlb").disabled = false;
      toast("Modelo 3D pronto.");

      if (db) {
        const id = "glb_" + Date.now();
        db.ref("glb_items/" + id).set({
          name: file.name || "modelo.glb",
          hasApiGlb: Boolean(currentGlbUrl),
          createdAt: Date.now()
        }).catch(() => {});
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

$("btnToggleSpin").addEventListener("click", () => {
  autoSpin = !autoSpin;
  $("btnToggleSpin").textContent = `360° Auto: ${autoSpin ? "ON" : "OFF"}`;
});

$("btnDownloadGlb").addEventListener("click", () => {
  if (currentGlbUrl) {
    const a = document.createElement("a");
    a.href = currentGlbUrl;
    a.download = "XxdronixX-Client-GLB.glb";
    a.target = "_blank";
    a.rel = "noopener";
    a.click();
    toast("A transferir .GLB...");
    return;
  }
  if (!currentObject) return;
  const exporter = new GLTFExporter();
  exporter.parse(
    currentObject,
    (result) => {
      const blob = new Blob([result], { type: "model/gltf-binary" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "XxdronixX-Client-GLB.glb";
      a.click();
      URL.revokeObjectURL(url);
      toast("A transferir .GLB...");
    },
    () => toast("Erro ao exportar .GLB"),
    { binary: true }
  );
});

if (db) {
  db.ref(".info/connected").on("value", (s) => {
    const ok = Boolean(s.val());
    $("connDot").classList.toggle("dot-warn", !ok);
    $("connStatus").textContent = ok ? "Online" : "Offline";
  });
  db.ref("settings/logo").on("value", (s) => {
    const url = s.val();
    if (url && /^https?:|^data:image\//.test(url)) {
      $("siteLogoBox").innerHTML = `<img src="${url.replace(/"/g, "&quot;")}" alt="Logo">`;
    }
  });
  db.ref("glb_items").on("value", (s) => {
    const val = s.val() || {};
    const keys = Object.keys(val).reverse();
    $("historyCount").textContent = `${keys.length} itens`;
    if (!keys.length) {
      $("historyGrid").innerHTML = `<div class="empty-state">Nenhum modelo guardado ainda.</div>`;
      return;
    }
    $("historyGrid").innerHTML = keys.slice(0, 12).map((k) => {
      const name = String(val[k].name || "modelo.glb").replace(/[<>&"]/g, "");
      const mode = val[k].hasApiGlb ? "Tripo 3D" : "Preview 3D";
      return `<article class="card"><div class="card-body"><div class="card-title">${name}</div><div class="card-meta">${mode}</div></div></article>`;
    }).join("");
  });
}
