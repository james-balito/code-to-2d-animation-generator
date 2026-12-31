import "./style.css";
import { parseStoryCode } from "./story-code.js";
import { buildSceneTimeline, getShotTiming } from "./animation-timing.js";
import { getCanvasWorldBounds, getCoverRect } from "./canvas-layout.js";

const $ = (selector) => document.querySelector(selector);
const canvas = $("#animationCanvas");
const context = canvas.getContext("2d");
const storyInput = $("#storyInput");
const sceneList = $("#sceneList");
const codeOutput = $("#codeOutput");
const previewEmpty = $("#previewEmpty");
const caption = $("#canvasCaption");
const backgroundVideo = $("#backgroundVideo");
const voiceAudio = $("#voiceAudio");
voiceAudio.preload = "metadata";

const sampleStory =
  "Mira found a tiny moon asleep beneath the old willow tree. She carried it up the hill, past the sleepy village and the silver lake. At the very top, the moon woke and filled the whole sky with a gentle golden glow. From that night on, Mira always had a little light to find her way home.";
const sampleStoryCode = `const STORY = {
  part: 1,
  kuwento: 'Ang Maleta ni Yaya Soling',
  cast: {
    yaya_soling: { base: 'tindera', balat: 'kayumanggi', shirt: '#4f8a7b' },
    tonton: { base: 'batang_lalaki', balat: 'mestiza', shirt: '#c0463c' },
  },
  shots: [
    { say: '"Yaya, bakit bukas pa rin ang maleta mo?"', sfx: 'suspense', set: 'kwarto', cam: 'low', move: 'zoom', talk: 'tonton', gamit: [{ id: 'maleta', at: [.6, 0, .6], laki: .8 }], chars: [{ id: 'tonton', at: 'center', face: 'duda', pose: 'point' }] },
    { say: 'Tatlong araw na lang, lilipat na sila sa Maynila.', set: 'bahay', cam: 'wide', move: 'right', gamit: [{ id: 'karton', at: [-1, 0, -.6] }, { id: 'karton', at: [1, 0, -.6] }], chars: [{ id: 'yaya_soling', at: 'left', face: 'pagod', pose: 'hip' }, { id: 'tonton', at: 'right', face: 'neutral', pose: 'walk' }] },
    { say: 'Biglang umupo si Tonton sa maleta, dala ang meryenda niya.', sfx: 'boing', set: 'kwarto', cam: 'medium', move: 'push', gamit: [{ id: 'maleta', at: [0, 0, -.2] }], chars: [{ id: 'tonton', at: 'center', face: 'ngiti', pose: 'upo', hold: 'pagkain', pasok: 'pop' }] },
    { say: '"Isama mo na lang ako, Yaya! Kasya naman ako!"', set: 'kwarto', cam: 'close', move: 'push', talk: 'tonton', gamit: [{ id: 'maleta', at: [0, 0, -.2] }], chars: [{ id: 'tonton', at: 'center', face: 'halakhak', pose: 'cheer' }] },
  ],
};`;
const palettes = {
  night: ["#17243d", "#4b416a", "#edc293", "#df8f79"],
  ocean: ["#173e50", "#39808a", "#cce1c9", "#e5a482"],
  forest: ["#183c3b", "#4c806c", "#cfca9b", "#de9878"],
  warm: ["#542d47", "#b26e65", "#ffe0a8", "#8f678c"],
  sky: ["#3b4670", "#9b7aa0", "#f7d69e", "#d68183"],
};

let scenes = [];
let currentScene = 0;
let isPlaying = false;
let playStartedAt = 0;
let pausedAt = 0;
let animationDuration = 4;
let sceneTimeline = [];
let currentVoiceUrl = "";
let audioEndedAt = null;
let backgroundUrl = "";
let mediaRecorder = null;
let recordingChunks = [];
let toastTimer = 0;
let animationFrame = 0;
let storyCast = Object.create(null);
let storyMetadata = { part: 1, kuwento: "" };

function setToast(message, type = "success") {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", type === "error");
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3000);
}

function formatTime(seconds) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(safeSeconds / 60)).padStart(2, "0")}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

function getSceneDuration() {
  return sceneTimeline[currentScene]?.duration || animationDuration;
}

function getSceneStart(index = currentScene) {
  return sceneTimeline[index]?.start || 0;
}

function getTotalDuration() {
  return sceneTimeline.at(-1)?.end || 0;
}

function updateSceneTimeline() {
  sceneTimeline = buildSceneTimeline(
    scenes,
    Number.isFinite(voiceAudio.duration) ? voiceAudio.duration : 0,
    Boolean(currentVoiceUrl) && $("#syncInput").checked,
  );
}

function splitIntoScenes(story) {
  return story
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/u)
    .map((text) => text.trim())
    .filter(Boolean);
}

function themeFor(text, index) {
  const lower = text.toLowerCase();
  if (/kwarto|kusina|bahay|room|kitchen|house/.test(lower)) return "warm";
  if (/eskwela|school|classroom/.test(lower)) return "sky";
  if (/palengke|market/.test(lower)) return "forest";
  if (/beach|shore|dagat|sea|ocean|wave|fish|boat|water|island/.test(lower)) return "ocean";
  if (/forest|tree|fox|wood|flower|garden|bird|leaf/.test(lower)) return "forest";
  if (/sun|gold|warm|fire|home|heart|love|happy|glow|light/.test(lower)) return "warm";
  if (/sky|cloud|fly|wind|dream|star|moon|night|sleep/.test(lower)) return index % 2 === 0 ? "night" : "sky";
  return ["night", "forest", "sky", "ocean", "warm"][index % 5];
}

function titleFor(text) {
  const words = text.replace(/[.,!?;:]/g, "").split(/\s+/).slice(0, 5);
  return words.join(" ") + (text.split(/\s+/).length > 5 ? "…" : "");
}

function updateWordCount() {
  const count = storyInput.value.trim().split(/\s+/).filter(Boolean).length;
  $("#wordCount").textContent = `${count} ${count === 1 ? "word" : "words"}`;
}

function renderSceneList() {
  $("#sceneCount").textContent = `${scenes.length} ${scenes.length === 1 ? "scene" : "scenes"}`;
  sceneList.replaceChildren();
  if (scenes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-scenes";
    empty.textContent = "Your scenes will appear here after you generate your storyboard.";
    sceneList.append(empty);
    return;
  }
  scenes.forEach((scene, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `scene-item${index === currentScene ? " active" : ""}`;
    button.setAttribute("aria-label", `Scene ${index + 1}: ${scene.title}`);
    const number = document.createElement("span");
    number.className = "scene-index";
    number.textContent = String(index + 1).padStart(2, "0");
    const name = document.createElement("span");
    name.className = "scene-name";
    name.textContent = scene.title;
    button.append(number, name);
    button.addEventListener("click", () => {
      pausePlayback();
      currentScene = index;
      pausedAt = getSceneStart(index);
      renderSceneList();
      updateTransport(pausedAt);
    });
    sceneList.append(button);
  });
}

function renderCode() {
  if (scenes.length === 0) {
    codeOutput.innerHTML = '<span class="code-comment">// Generate a storyboard to see your scene data here.</span>';
    $("#copyCodeButton").disabled = true;
    return;
  }
  const storyCode = {
    part: storyMetadata.part ?? 1,
    kuwento: storyMetadata.kuwento || scenes[0].title,
    cast: storyCast,
    shots: scenes.map((scene) => scene.shot || ({
      say: scene.text,
      set: scene.set || scene.theme,
      cam: "wide",
      move: "slow",
      chars: scene.characters,
    })),
  };
  codeOutput.textContent = `const STORY = ${JSON.stringify(storyCode, null, 2)};`;
  $("#copyCodeButton").disabled = false;
}

function generateStoryboard() {
  const story = storyInput.value.trim();
  if (!story) {
    setToast("Add a story first, then generate your storyboard.", "error");
    storyInput.focus();
    return;
  }
  pausePlayback();
  window.speechSynthesis?.cancel();
  let parsedStory;
  try {
    parsedStory = parseStoryCode(story);
  } catch (error) {
    setToast(`STORY code couldn't be read: ${error.message}`, "error");
    return;
  }
  if (parsedStory) {
    storyCast = parsedStory.cast || Object.create(null);
    storyMetadata = { part: parsedStory.part, kuwento: parsedStory.kuwento || "" };
    scenes = parsedStory.shots.map((shot, index) => ({
      id: `scene-${String(index + 1).padStart(2, "0")}`,
      title: titleFor(shot.say),
      text: shot.say,
      subtitle: shot.cap || shot.say,
      theme: themeFor(`${shot.set || ""} ${shot.say}`, index),
      set: shot.set || "",
      characters: (shot.chars || []).map((character) => ({
        ...character,
        ...(storyCast[character.id] || {}),
      })),
      props: shot.gamit || [],
      shot,
    }));
  } else {
    const pieces = splitIntoScenes(story);
    if (pieces.length === 0) {
      setToast("We couldn't find any story text to turn into scenes.", "error");
      return;
    }
    storyCast = Object.create(null);
    storyMetadata = { part: 1, kuwento: "" };
    scenes = pieces.map((text, index) => ({
      id: `scene-${String(index + 1).padStart(2, "0")}`,
      title: titleFor(text),
      text,
      subtitle: text,
      theme: themeFor(text, index),
      characters: [{ id: "story_character", at: "center", face: "ngiti", pose: "idle", shirt: palettes[themeFor(text, index)][3] }],
      props: [],
    }));
  }
  currentScene = 0;
  pausedAt = 0;
  updateSceneTimeline();
  $("#projectTitle").textContent = storyMetadata.kuwento || scenes[0].title;
  renderSceneList();
  renderCode();
  $("#playButton").disabled = false;
  $("#exportButton").disabled = false;
  $("#voicePreviewButton").disabled = false;
  previewEmpty.hidden = true;
  updateTransport(0);
  setToast(parsedStory
    ? `${scenes.length} coded shots converted into animation.`
    : `${scenes.length} ${scenes.length === 1 ? "scene" : "scenes"} created. Your story is ready to play.`);
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, r);
}

function drawLandscape(ctx, scene, elapsed) {
  const width = canvas.width;
  const height = canvas.height;
  const [top, bottom, glow] = palettes[scene.theme];
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const sunX = width * 0.72 + Math.sin(elapsed * 0.42) * width * 0.025;
  const sunY = height * 0.24 + Math.cos(elapsed * 0.33) * height * 0.012;
  const haloRadius = Math.min(width, height) * 0.23;
  const halo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, haloRadius);
  halo.addColorStop(0, `${glow}45`);
  halo.addColorStop(1, `${glow}00`);
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - haloRadius, sunY - haloRadius, haloRadius * 2, haloRadius * 2);
  ctx.beginPath();
  ctx.arc(sunX, sunY, Math.min(width, height) * 0.045, 0, Math.PI * 2);
  ctx.fillStyle = `${glow}dd`;
  ctx.fill();

  if (scene.theme === "night" || scene.theme === "sky") {
    for (let i = 0; i < 48; i += 1) {
      const x = (i * 193 + (i % 7) * 53) % canvas.width;
      const y = (i * 79 + (i % 5) * 31) % (height * 0.48);
      const blink = 0.4 + Math.abs(Math.sin(elapsed * 1.1 + i)) * 0.55;
      ctx.globalAlpha = blink;
      ctx.fillStyle = "#fff5db";
      ctx.beginPath();
      ctx.arc(x, y, i % 6 === 0 ? 2.4 : 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const wave = Math.sin(elapsed * 0.25) * height * 0.012;
  ctx.fillStyle = scene.theme === "ocean" ? "#214c62" : "#21283b";
  ctx.beginPath();
  ctx.moveTo(0, height * 0.68 + wave);
  ctx.quadraticCurveTo(width * 0.2, height * 0.55 - wave, width * 0.48, height * 0.7 + wave);
  ctx.quadraticCurveTo(width * 0.75, height * 0.82 - wave, width, height * 0.65 + wave);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.fill();
  ctx.fillStyle = scene.theme === "forest" ? "#274846" : scene.theme === "ocean" ? "#286675" : "#30334b";
  ctx.beginPath();
  ctx.moveTo(0, height * 0.81 - wave);
  ctx.quadraticCurveTo(width * 0.28, height * 0.68 + wave, width * 0.53, height * 0.82);
  ctx.quadraticCurveTo(width * 0.76, height * 0.92 - wave, width, height * 0.78);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.fill();

  if (scene.theme === "forest") {
    const treeCount = Math.max(6, Math.floor(width / 85));
    for (let i = 0; i < treeCount; i += 1) {
      const x = width * ((i + 0.5) / treeCount);
      const h = height * (0.13 + ((i * 29) % 7) * 0.012);
      const ground = height * 0.83;
      const crownWidth = Math.min(width * 0.13, h * 0.4);
      ctx.fillStyle = i % 2 ? "#193b3b" : "#204540";
      ctx.fillRect(x - width * 0.008, ground - h * 0.35, width * 0.016, h * 0.55);
      ctx.beginPath();
      ctx.moveTo(x, ground - h);
      ctx.lineTo(x - crownWidth, ground - h * 0.2);
      ctx.lineTo(x + crownWidth, ground - h * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, ground - h * 0.72);
      ctx.lineTo(x - crownWidth * 0.72, ground - h * 0.12);
      ctx.lineTo(x + crownWidth * 0.72, ground - h * 0.12);
      ctx.closePath();
      ctx.fillStyle = "#315950";
      ctx.fill();
    }
  }
}

function drawBackgroundVideo(ctx) {
  if (backgroundVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || backgroundVideo.videoWidth === 0) return false;
  const bounds = getCanvasWorldBounds(ctx, canvas.width, canvas.height);
  const cover = getCoverRect(backgroundVideo.videoWidth, backgroundVideo.videoHeight, bounds);
  ctx.drawImage(backgroundVideo, cover.x, cover.y, cover.width, cover.height);
  ctx.fillStyle = "#19172570";
  ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
  return true;
}

function drawSceneBleed(ctx, scene, bounds) {
  if (bounds.x >= 0 && bounds.y >= 0 &&
      bounds.x + bounds.width <= canvas.width && bounds.y + bounds.height <= canvas.height) return;
  const set = String(scene.set || "").toLowerCase();
  if (/kwarto|kusina|bahay|room|kitchen|house/.test(set)) {
    const floorY = canvas.height * 0.61;
    const wall = ctx.createLinearGradient(0, 0, 0, floorY);
    wall.addColorStop(0, "#fff4ca");
    wall.addColorStop(1, "#e6cda3");
    ctx.fillStyle = wall;
    ctx.fillRect(bounds.x, bounds.y, bounds.width, Math.max(0, floorY - bounds.y));
    const floor = ctx.createLinearGradient(0, floorY, 0, canvas.height);
    floor.addColorStop(0, "#bd8247");
    floor.addColorStop(1, "#80502f");
    ctx.fillStyle = floor;
    ctx.fillRect(bounds.x, Math.max(bounds.y, floorY), bounds.width, Math.max(0, bounds.y + bounds.height - Math.max(bounds.y, floorY)));
    return;
  }

  const [top, bottom] = palettes[scene.theme] || palettes.night;
  const backdrop = ctx.createLinearGradient(0, 0, 0, canvas.height);
  backdrop.addColorStop(0, top);
  backdrop.addColorStop(1, bottom);
  ctx.fillStyle = backdrop;
  ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
}

function drawSet(ctx, scene, elapsed) {
  drawLandscape(ctx, scene, elapsed);
  const width = canvas.width;
  const height = canvas.height;
  const set = (scene.set || "").toLowerCase();
  if (/kwarto|kusina|bahay|room|kitchen|house/.test(set)) {
    const floorY = height * 0.61;
    const wall = ctx.createLinearGradient(0, 0, 0, floorY);
    wall.addColorStop(0, "#fff4ca");
    wall.addColorStop(1, "#e6cda3");
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, width, floorY);
    ctx.fillStyle = "#a86f43";
    ctx.fillRect(0, floorY, width, height - floorY);
    const floor = ctx.createLinearGradient(0, floorY, 0, height);
    floor.addColorStop(0, "#bd8247");
    floor.addColorStop(1, "#80502f");
    ctx.fillStyle = floor;
    ctx.fillRect(0, floorY, width, height - floorY);
    ctx.fillStyle = "#7e4c32";
    ctx.fillRect(0, floorY - 12, width, 27);
    ctx.fillStyle = "#d89c5b";
    ctx.fillRect(0, floorY - 12, width, 8);

    ctx.strokeStyle = "#70452f88";
    ctx.lineWidth = 3;
    for (let i = 0; i <= 9; i += 1) {
      const bottomX = width * (i / 9);
      ctx.beginPath();
      ctx.moveTo(width * 0.5 + (bottomX - width * 0.5) * 0.12, floorY);
      ctx.lineTo(bottomX, height);
      ctx.stroke();
    }
    for (let i = 1; i <= 7; i += 1) {
      const y = floorY + ((height - floorY) * i * i) / 64;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(width * 0.5, y - height * 0.008, width, y);
      ctx.stroke();
    }

    const windowX = width * 0.31;
    const windowY = height * 0.045;
    const windowW = width * 0.38;
    const windowH = height * 0.29;
    ctx.fillStyle = "#8f5935";
    roundedRect(ctx, windowX - 11, windowY - 8, windowW + 22, windowH + 18, 10);
    ctx.fill();
    const sky = ctx.createLinearGradient(0, windowY, 0, windowY + windowH);
    sky.addColorStop(0, "#4cb4ee");
    sky.addColorStop(0.72, "#b9edff");
    sky.addColorStop(0.73, "#2384dc");
    sky.addColorStop(1, "#155ebd");
    ctx.fillStyle = sky;
    ctx.fillRect(windowX, windowY, windowW, windowH);
    ctx.fillStyle = "#fff9dc";
    ctx.beginPath();
    ctx.ellipse(windowX + windowW * 0.23, windowY + windowH * 0.25, windowW * 0.13, windowH * 0.07, -0.1, 0, Math.PI * 2);
    ctx.ellipse(windowX + windowW * 0.7, windowY + windowH * 0.42, windowW * 0.16, windowH * 0.08, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff7df";
    ctx.lineWidth = Math.max(6, width * 0.018);
    ctx.beginPath();
    ctx.moveTo(windowX + windowW * 0.5, windowY);
    ctx.lineTo(windowX + windowW * 0.5, windowY + windowH);
    ctx.moveTo(windowX, windowY + windowH * 0.48);
    ctx.lineTo(windowX + windowW, windowY + windowH * 0.48);
    ctx.stroke();

    for (const side of [-1, 1]) {
      const curtainX = side < 0 ? windowX - width * 0.14 : windowX + windowW;
      const curtainW = width * 0.14;
      const curtain = ctx.createLinearGradient(curtainX, 0, curtainX + curtainW, 0);
      curtain.addColorStop(0, "#d96e1e");
      curtain.addColorStop(0.35, "#ffb12e");
      curtain.addColorStop(0.68, "#ed8620");
      curtain.addColorStop(1, "#c95f1d");
      ctx.fillStyle = curtain;
      ctx.beginPath();
      ctx.moveTo(curtainX, 0);
      ctx.lineTo(curtainX + curtainW, 0);
      ctx.lineTo(curtainX + curtainW * 0.92, windowY + windowH * 1.18);
      ctx.quadraticCurveTo(curtainX + curtainW * 0.5, windowY + windowH * 1.28, curtainX + curtainW * 0.08, windowY + windowH * 1.17);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#ffcb624d";
      ctx.lineWidth = 4;
      for (let fold = 1; fold <= 3; fold += 1) {
        const foldX = curtainX + curtainW * fold * 0.24;
        ctx.beginPath();
        ctx.moveTo(foldX, 0);
        ctx.quadraticCurveTo(foldX - 5, windowY * 0.55, foldX, windowY + windowH * 1.14);
        ctx.stroke();
      }
    }

    if (set.includes("kusina")) {
      ctx.fillStyle = "#8e5338";
      ctx.fillRect(width * 0.05, floorY * 0.43, width * 0.89, 18);
      for (let i = 0; i < 5; i += 1) {
        ctx.fillStyle = ["#e0a84d", "#668776", "#b85c42", "#e7d69e", "#7697a8"][i];
        roundedRect(ctx, width * (0.1 + i * 0.17), floorY * 0.31, width * 0.12, floorY * 0.12, 8);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = "#71503a";
      ctx.fillRect(width * 0.015, floorY * 0.45, width * 0.235, floorY * 0.28);
      ctx.fillStyle = "#9a6745";
      ctx.fillRect(width * 0.005, floorY * 0.43, width * 0.255, 18);
      ctx.fillStyle = "#4e392d";
      ctx.fillRect(width * 0.045, floorY * 0.49, width * 0.17, 7);
      ctx.fillStyle = "#f6d778";
      ctx.beginPath();
      ctx.moveTo(width * 0.11, floorY * 0.28);
      ctx.lineTo(width * 0.18, floorY * 0.28);
      ctx.lineTo(width * 0.22, floorY * 0.41);
      ctx.lineTo(width * 0.075, floorY * 0.41);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#e5b44f";
      ctx.fillRect(width * 0.139, floorY * 0.4, width * 0.014, floorY * 0.035);
    }

    const rugX = width * 0.48;
    const rugY = height * 0.78;
    ctx.fillStyle = "#6e344e";
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, width * 0.47, height * 0.105, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#b7655e";
    ctx.beginPath();
    ctx.ellipse(rugX, rugY - 5, width * 0.39, height * 0.078, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#77394d";
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, width * 0.31, height * 0.054, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e5bc76";
    ctx.beginPath();
    ctx.ellipse(rugX, rugY - 4, width * 0.21, height * 0.032, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff0c877";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, width * 0.39, height * 0.078, 0, 0, Math.PI * 2);
    ctx.ellipse(rugX, rugY, width * 0.2, height * 0.032, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (set.includes("kusina")) {
      ctx.fillStyle = "#dbac70";
      ctx.fillRect(width * 0.52, floorY * 0.75, width * 0.43, 20);
      ctx.fillRect(width * 0.56, floorY * 0.78, 14, floorY * 0.2);
      ctx.fillRect(width * 0.88, floorY * 0.78, 14, floorY * 0.2);
      ctx.fillStyle = "#5c4740";
      roundedRect(ctx, width * 0.64, floorY * 0.59, width * 0.18, floorY * 0.17, 9);
      ctx.fill();
      ctx.fillStyle = "#d7b887";
      ctx.fillRect(width * 0.67, floorY * 0.62, width * 0.12, 5);
    } else if (/kwarto|bedroom|silid/.test(set)) {
      ctx.fillStyle = "#714b43";
      roundedRect(ctx, width * 0.56, height * 0.36, width * 0.39, height * 0.11, 12);
      ctx.fill();
      ctx.fillStyle = "#f0d6b2";
      roundedRect(ctx, width * 0.58, height * 0.42, width * 0.35, height * 0.25, 12);
      ctx.fill();
      ctx.fillStyle = "#b85c64";
      roundedRect(ctx, width * 0.58, height * 0.51, width * 0.35, height * 0.15, 10);
      ctx.fill();
      ctx.fillStyle = "#fff1d9";
      roundedRect(ctx, width * 0.6, height * 0.43, width * 0.14, height * 0.08, 8);
      ctx.fill();
      ctx.fillStyle = "#89563f";
      ctx.fillRect(width * 0.57, height * 0.66, 12, height * 0.045);
      ctx.fillRect(width * 0.91, height * 0.66, 12, height * 0.045);
    }
  } else if (/eskwela|school|classroom/.test(set)) {
    ctx.fillStyle = "#b5a28d";
    ctx.fillRect(0, 0, width, height * 0.78);
    ctx.fillStyle = "#4a3941";
    ctx.fillRect(0, height * 0.78, width, height * 0.22);
    ctx.fillStyle = "#375856";
    roundedRect(ctx, width * 0.2, height * 0.1, width * 0.63, height * 0.18, 10);
    ctx.fill();
    ctx.fillStyle = "#e9d2a8";
    ctx.font = `${Math.max(18, width * 0.04)}px sans-serif`;
    ctx.fillText("A B C  •  1 2 3", width * 0.32, height * 0.21);
    for (let i = 0; i < 3; i += 1) {
      const x = width * (0.08 + i * 0.32);
      ctx.fillStyle = "#926c56";
      ctx.fillRect(x, height * 0.64, width * 0.22, 18);
      ctx.fillRect(x + 12, height * 0.66, 12, height * 0.13);
      ctx.fillRect(x + width * 0.19, height * 0.66, 12, height * 0.13);
    }
  } else if (/palengke|market/.test(set)) {
    ctx.fillStyle = "#bf986e";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#635057";
    ctx.fillRect(0, height * 0.78, width, height * 0.22);
    for (let i = 0; i < 3; i += 1) {
      const stallWidth = width * 0.26;
      const x = width * (0.06 + i * 0.34);
      ctx.fillStyle = ["#bb755c", "#668776", "#b49a5d", "#6682a0"][i];
      ctx.beginPath();
      ctx.moveTo(x, height * 0.12);
      ctx.lineTo(x + stallWidth, height * 0.12);
      ctx.lineTo(x + stallWidth * 0.88, height * 0.2);
      ctx.lineTo(x + stallWidth * 0.1, height * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#73524b";
      ctx.fillRect(x + stallWidth * 0.08, height * 0.2, stallWidth * 0.84, height * 0.39);
      ctx.fillStyle = "#dfb17b";
      ctx.fillRect(x + stallWidth * 0.16, height * 0.26, stallWidth * 0.68, 18);
    }
  } else if (/beach|shore|dagat|baybayin/.test(set)) {
    const horizon = height * 0.58;
    ctx.fillStyle = "#f1c87e";
    ctx.fillRect(0, horizon, width, height * 0.42);
    ctx.fillStyle = "#2695a4";
    ctx.beginPath();
    ctx.moveTo(0, horizon + height * 0.02);
    ctx.quadraticCurveTo(width * 0.5, horizon - height * 0.025, width, horizon + height * 0.01);
    ctx.lineTo(width, height * 0.82);
    ctx.quadraticCurveTo(width * 0.62, height * 0.76, width * 0.34, height * 0.84);
    ctx.quadraticCurveTo(width * 0.16, height * 0.9, 0, height * 0.84);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#d9fff0aa";
    ctx.lineWidth = 5;
    for (let i = 0; i < 5; i += 1) {
      const y = horizon + height * (0.08 + i * 0.045);
      ctx.beginPath();
      ctx.moveTo(width * 0.18, y);
      ctx.quadraticCurveTo(width * 0.5, y - height * 0.012, width * 0.82, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#594536";
    ctx.save();
    ctx.translate(width * 0.13, height * 0.58);
    ctx.rotate(-0.16);
    ctx.fillRect(-8, -height * 0.24, 16, height * 0.27);
    ctx.strokeStyle = "#38664a";
    ctx.lineWidth = 12;
    for (let frond = 0; frond < 5; frond += 1) {
      const angle = -2.75 + frond * 0.42;
      ctx.beginPath();
      ctx.moveTo(0, -height * 0.22);
      ctx.quadraticCurveTo(Math.cos(angle) * width * 0.13, -height * 0.38, Math.cos(angle + 0.12) * width * 0.22, -height * 0.26);
      ctx.stroke();
    }
    ctx.restore();
  } else if (/city|lungsod|maynila|village|nayon/.test(set)) {
    const skyline = height * 0.68;
    ctx.fillStyle = "#4a5568";
    ctx.fillRect(0, skyline, width, height * 0.32);
    for (let building = 0; building < 6; building += 1) {
      const x = width * building / 6;
      const buildingWidth = width * (0.13 + (building % 2) * 0.025);
      const buildingHeight = height * (0.16 + ((building * 7) % 4) * 0.045);
      ctx.fillStyle = ["#75677b", "#61758a", "#8a6e69", "#5b687e"][building % 4];
      ctx.fillRect(x, skyline - buildingHeight, buildingWidth, buildingHeight);
      ctx.fillStyle = "#f5d58d";
      for (let row = 0; row < 4; row += 1) {
        for (let column = 0; column < 2; column += 1) {
          const windowX = x + buildingWidth * (0.24 + column * 0.42);
          const windowY = skyline - buildingHeight + height * (0.035 + row * 0.045);
          if (windowY < skyline - 8) ctx.fillRect(windowX, windowY, buildingWidth * 0.12, height * 0.02);
        }
      }
    }
    ctx.fillStyle = "#3f4850";
    ctx.fillRect(0, height * 0.85, width, height * 0.15);
    ctx.strokeStyle = "#f6d98b";
    ctx.lineWidth = 5;
    ctx.setLineDash([24, 25]);
    ctx.beginPath();
    ctx.moveTo(0, height * 0.94);
    ctx.lineTo(width, height * 0.94);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawProps(ctx, scene) {
  for (const prop of scene.props || []) {
    const coordinates = Array.isArray(prop.at) ? prop.at : [0, 0, 0];
    const x = canvas.width / 2 + (Number(coordinates[0]) || 0) * canvas.width * 0.31;
    const y = canvas.height * 0.78 - (Number(coordinates[2]) || 0) * canvas.height * 0.07;
    const scale = Math.max(0.45, Math.min(1.7, Number(prop.laki) || 1));
    const id = String(prop.id || "gamit").toLowerCase();
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    if (/maleta|suitcase|bag/.test(id)) {
      ctx.fillStyle = "#123f5d";
      roundedRect(ctx, -61, -126, 122, 184, 18);
      ctx.fill();
      const caseFace = ctx.createLinearGradient(-60, 0, 61, 0);
      caseFace.addColorStop(0, "#08718e");
      caseFace.addColorStop(0.52, "#149fc0");
      caseFace.addColorStop(1, "#08728e");
      ctx.fillStyle = caseFace;
      roundedRect(ctx, -53, -119, 106, 168, 13);
      ctx.fill();
      ctx.strokeStyle = "#093b55";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = "#16728a";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-25, -172, 50, 43, 8);
      ctx.stroke();
      ctx.fillStyle = "#164761";
      ctx.fillRect(-19, -166, 8, 40);
      ctx.fillRect(11, -166, 8, 40);
      ctx.strokeStyle = "#08708c";
      ctx.lineWidth = 3;
      for (let ridge = -34; ridge <= 34; ridge += 17) {
        ctx.beginPath();
        ctx.moveTo(ridge, -111);
        ctx.lineTo(ridge, 42);
        ctx.stroke();
      }
      ctx.fillStyle = "#f0c66f";
      roundedRect(ctx, -49, -67, 10, 21, 3);
      ctx.fill();
      ctx.fillStyle = "#102f45";
      ctx.fillRect(-31, 52, 18, 8);
      ctx.fillRect(13, 52, 18, 8);
    } else if (/ilaw|lamp/.test(id)) {
      ctx.fillStyle = "#805b37";
      ctx.fillRect(-7, -18, 14, 66);
      ctx.fillStyle = "#c19054";
      ctx.beginPath();
      ctx.moveTo(-38, -18);
      ctx.lineTo(-24, -72);
      ctx.lineTo(24, -72);
      ctx.lineTo(39, -18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#f5d880";
      ctx.beginPath();
      ctx.ellipse(0, -12, 30, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#98704a";
      ctx.beginPath();
      ctx.ellipse(0, 49, 34, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (/karton|box|kahon/.test(id)) {
      ctx.fillStyle = "#bb8959";
      ctx.fillRect(-75, -68, 150, 136);
      ctx.strokeStyle = "#77543e";
      ctx.lineWidth = 5;
      ctx.strokeRect(-75, -68, 150, 136);
      ctx.beginPath();
      ctx.moveTo(0, -65);
      ctx.lineTo(0, 65);
      ctx.stroke();
    } else if (/damit|dress|clothes/.test(id)) {
      ctx.fillStyle = "#d78385";
      ctx.beginPath();
      ctx.moveTo(-28, -65);
      ctx.lineTo(-75, -30);
      ctx.lineTo(-52, -8);
      ctx.lineTo(-40, -22);
      ctx.lineTo(-58, 65);
      ctx.lineTo(58, 65);
      ctx.lineTo(40, -22);
      ctx.lineTo(53, -8);
      ctx.lineTo(75, -30);
      ctx.lineTo(28, -65);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#f3c2a0";
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (/sopa|sofa|upuan|chair/.test(id)) {
      ctx.fillStyle = "#82706e";
      roundedRect(ctx, -90, -48, 180, 100, 18);
      ctx.fill();
      ctx.fillStyle = "#a58b7e";
      roundedRect(ctx, -78, -74, 156, 53, 18);
      ctx.fill();
      ctx.fillStyle = "#5a4348";
      ctx.fillRect(-74, 46, 14, 34);
      ctx.fillRect(60, 46, 14, 34);
    } else {
      ctx.fillStyle = "#e1b87a";
      roundedRect(ctx, -55, -48, 110, 96, 20);
      ctx.fill();
      ctx.fillStyle = "#59484a";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(prop.id || "gamit").replace(/_/g, " "), 0, 7, 100);
    }
    ctx.restore();
  }
}

function drawCharacter(ctx, scene, character, index, total, localTime) {
  const positions = { left: canvas.width * 0.27, center: canvas.width * 0.5, right: canvas.width * 0.73 };
  const requestedX = typeof character.at === "string" ? positions[character.at] : undefined;
  const x = requestedX ?? (total === 1 ? canvas.width * 0.5 : canvas.width * (0.2 + (index * 0.6) / Math.max(1, total - 1)));
  const pose = String(character.pose || "").toLowerCase();
  const face = String(character.face || "").toLowerCase();
  const identity = `${character.id || ""} ${character.base || ""}`.toLowerCase();
  const feminine = /babae|girl|woman|tindera|empleyada|yaya/.test(identity);
  const size = Math.max(0.55, Math.min(1.5, Number(character.laki) || 1)) * (canvas.height > canvas.width ? 2.45 : 1.2);
  const running = /takbo|run|sprint/.test(pose);
  const walking = /walk|lakad|pasok/.test(pose);
  const walk = running || walking;
  const sitting = /upo|sit/.test(pose);
  const jumping = /talon|jump|lukso|pop/.test(pose);
  const waving = /wave|kaway/.test(pose);
  const cheering = /cheer|taas.kamay/.test(pose);
  const pointing = /point|turo/.test(pose);
  const pulling = /hila|pull/.test(pose);
  const hipPose = /hip/.test(pose);
  const crossedArms = /krus|cross.arms|halukipkip/.test(pose);
  const shrugging = /shrug|suk.sim/.test(pose);
  const thinking = /think|isip|kamot/.test(pose);
  const speaking = String(scene.shot?.talk || "").replace(/_/g, "").toLowerCase() === String(character.id || "").replace(/_/g, "").toLowerCase();
  const phase = localTime * (running ? 11 : 7) + index * Math.PI;
  const bounce = jumping
    ? -Math.abs(Math.sin(localTime * 5.5)) * 28
    : Math.sin(localTime * (walk ? (running ? 11 : 7) : 2.1) + index) * (walk ? (running ? 17 : 10) : 5);
  const y = canvas.height * (sitting ? 0.52 : 0.4) + bounce;
  const shirt = /^#[\da-f]{6}$/i.test(character.shirt || "") ? character.shirt : palettes[scene.theme][3];
  const skin = /kayumanggi/i.test(character.balat || "") ? "#b87d60" :
    /mestiza/i.test(character.balat || "") ? "#e2b89f" : "#f0c3a7";
  const laughing = /halakhak|tawa|laugh/.test(face);
  const happy = /ngiti|happy|masaya|smile/.test(face);
  const sad = /sad|iyak|lungkot/.test(face);
  const fearful = /takot|fear|nerbiyos|nervous/.test(face);
  const angry = /galit|angry|inis/.test(face);
  const curious = /duda|usisa|curious|hmm/.test(face);
  const surprised = /gulat|shock|surprise/.test(face);
  const tired = /pagod|tired|antok|sleepy/.test(face);
  const sleeping = /tulog|sleep/.test(face);
  const affectionate = /kilig|love|mahal/.test(face);
  const scaleY = sitting ? 0.9 : 1;
  const sceneProgress = Math.min(1, localTime / Math.max(0.01, getSceneDuration()));
  const entering = Boolean(character.pasok);
  const exiting = Boolean(character.labas);
  const transition = Math.min(1, sceneProgress / 0.2);
  const leaveProgress = Math.max(0, (sceneProgress - 0.72) / 0.28);
  const transitionDirection = /kanan|right/.test(character.pasok || "") ? 1 : -1;
  const transitionOffset = entering ? (1 - transition) * transitionDirection * 330 :
    exiting ? leaveProgress * (transitionDirection * -360) : 0;

  ctx.save();
  ctx.globalAlpha *= entering ? transition : exiting ? 1 - leaveProgress : 1;
  ctx.translate(x + transitionOffset, y);
  ctx.scale(size * (/left|kaliwa/i.test(character.facing || character.direction || "") ? -1 : 1), size * scaleY);
  if (walk || jumping) ctx.rotate(Math.sin(phase) * (running ? 0.075 : 0.035));
  ctx.fillStyle = "#241a1b55";
  ctx.beginPath();
  ctx.ellipse(0, 151, 76, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineCap = "round";
  for (let leg = 0; leg < 2; leg += 1) {
    const startX = leg === 0 ? -19 : 19;
    const stride = walk ? Math.sin(phase + leg * Math.PI) * (running ? 23 : 13) : 0;
    const endX = startX + stride;
    const kneeX = sitting ? startX + (leg === 0 ? 14 : -14) : endX * 0.62;
    const footX = sitting ? startX + (leg === 0 ? 27 : -27) : endX;
    const footY = sitting ? 121 : 143 + (walk ? Math.max(0, stride * 0.35) : 0);
    ctx.strokeStyle = "#392a29";
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(startX, 91);
    if (sitting) {
      ctx.lineTo(kneeX, 108);
      ctx.lineTo(footX, footY - 6);
    } else {
      ctx.lineTo(endX, 137);
    }
    ctx.stroke();
    ctx.strokeStyle = skin;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(startX, 91);
    if (sitting) {
      ctx.lineTo(kneeX, 108);
      ctx.lineTo(footX, footY - 6);
    } else {
      ctx.lineTo(endX, 137);
    }
    ctx.stroke();
    ctx.fillStyle = "#51332d";
    ctx.beginPath();
    ctx.ellipse(footX + (sitting ? 0 : leg === 0 ? -5 : 5), footY, 15, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f4d9b8";
    ctx.beginPath();
    ctx.ellipse(footX + (sitting ? 0 : leg === 0 ? -5 : 5), footY - 3, 7, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#241a1b";
  ctx.strokeStyle = "#140f12";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-36, -18);
  ctx.quadraticCurveTo(-51, -60, -7, -61);
  ctx.quadraticCurveTo(35, -70, 45, -31);
  if (feminine) {
    ctx.quadraticCurveTo(53, -1, 48, 56);
    ctx.quadraticCurveTo(47, 94, 25, 89);
    ctx.lineTo(25, 36);
    ctx.quadraticCurveTo(-7, 50, -29, 28);
    ctx.lineTo(-31, 83);
    ctx.quadraticCurveTo(-51, 83, -49, 45);
  } else {
    ctx.lineTo(39, -4);
    ctx.quadraticCurveTo(42, 19, 25, 28);
    ctx.lineTo(21, 14);
    ctx.quadraticCurveTo(0, 32, -23, 14);
    ctx.lineTo(-28, 28);
    ctx.quadraticCurveTo(-45, 17, -40, -5);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (feminine) {
    ctx.strokeStyle = "#a16b52";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-34, -31);
    ctx.quadraticCurveTo(-41, 1, -38, 47);
    ctx.moveTo(34, -30);
    ctx.quadraticCurveTo(41, 2, 37, 47);
    ctx.stroke();
  }

  const armSwing = walk ? Math.sin(phase + Math.PI) * (running ? 22 : 14) : 0;
  const leftHand = cheering ? [-53, -48]
    : waving ? [-52, -39]
      : shrugging ? [-56, 5]
        : thinking ? [-25, -20]
          : crossedArms ? [31, 52]
            : pointing || hipPose ? [-43, 64]
              : pulling ? [-55, 31]
                : [-51, 64 + armSwing];
  const rightHand = cheering ? [53, -48]
    : waving ? [52, -39]
      : shrugging ? [56, 5]
        : thinking ? [25, -20]
          : crossedArms ? [-31, 52]
            : pointing ? [66, 17]
              : hipPose ? [44, 64]
                : pulling ? [55, 31]
                  : speaking ? [53, 23 + Math.sin(localTime * 8) * 8] : [51, 64 - armSwing];
  for (const [side, hand] of [[-1, leftHand], [1, rightHand]]) {
    const shoulderX = side * 32;
    const elbowX = (shoulderX + hand[0]) / 2;
    const elbowY = crossedArms ? 39 : (30 + hand[1]) / 2;
    ctx.strokeStyle = "#38272a";
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(shoulderX, 31);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(hand[0], hand[1]);
    ctx.stroke();
    ctx.strokeStyle = shirt;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(shoulderX, 31);
    ctx.lineTo(elbowX, elbowY);
    ctx.stroke();
    ctx.strokeStyle = skin;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(elbowX, elbowY);
    ctx.lineTo(hand[0], hand[1]);
    ctx.stroke();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(hand[0], hand[1], 9, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#493332";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const openHand = cheering || (waving && side > 0) || shrugging;
    if (pointing && side > 0) {
      ctx.strokeStyle = "#493332";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(hand[0] + 2, hand[1] - 5);
      ctx.lineTo(hand[0] + 21, hand[1] - 26);
      ctx.stroke();
      ctx.strokeStyle = skin;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(hand[0] + 2, hand[1] - 5);
      ctx.lineTo(hand[0] + 21, hand[1] - 26);
      ctx.moveTo(hand[0] + 2, hand[1] + 2);
      ctx.lineTo(hand[0] + 13, hand[1] + 7);
      ctx.stroke();
    } else if (openHand) {
      ctx.strokeStyle = "#493332";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      for (let finger = 0; finger < 4; finger += 1) {
        const fingerX = hand[0] - 7 + finger * 5;
        const spread = (finger - 1.5) * 3;
        ctx.moveTo(fingerX, hand[1] - 5);
        ctx.lineTo(fingerX + spread, hand[1] - 20 - (finger === 1 || finger === 2 ? 4 : 0));
      }
      ctx.stroke();
    } else if (!crossedArms && !hipPose) {
      ctx.strokeStyle = "#f4d9bd";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hand[0] - 3, hand[1] + 2);
      ctx.lineTo(hand[0] + 3, hand[1] + 2);
      ctx.stroke();
    }
  }

  ctx.fillStyle = "#5d372b";
  ctx.fillRect(-12, 18, 24, 24);
  ctx.fillStyle = shirt;
  ctx.strokeStyle = "#332229";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-25, 21);
  ctx.quadraticCurveTo(-43, 28, -42, 54);
  ctx.lineTo(-36, 91);
  ctx.quadraticCurveTo(0, 105, 36, 91);
  ctx.lineTo(42, 54);
  ctx.quadraticCurveTo(43, 28, 25, 21);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-25, 21);
  ctx.quadraticCurveTo(-43, 28, -42, 54);
  ctx.lineTo(-36, 91);
  ctx.quadraticCurveTo(0, 105, 36, 91);
  ctx.lineTo(42, 54);
  ctx.quadraticCurveTo(43, 28, 25, 21);
  ctx.closePath();
  ctx.clip();
  if (feminine) {
    ctx.fillStyle = "#fff2d8";
    ctx.beginPath();
    ctx.moveTo(-17, 22);
    ctx.lineTo(0, 39);
    ctx.lineTo(17, 22);
    ctx.lineTo(11, 19);
    ctx.lineTo(0, 29);
    ctx.lineTo(-11, 19);
    ctx.closePath();
    ctx.fill();
    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 4; column += 1) {
        const flowerX = -27 + column * 18 + (row % 2) * 8;
        const flowerY = 48 + row * 13;
        ctx.fillStyle = "#fff6e5";
        for (let petal = 0; petal < 5; petal += 1) {
          const angle = (petal * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(flowerX + Math.cos(angle) * 3, flowerY + Math.sin(angle) * 3, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#f4c443";
        ctx.beginPath();
        ctx.arc(flowerX, flowerY, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = "#f3d9ab";
    ctx.fillRect(-3, 22, 6, 70);
    ctx.fillStyle = "#ffffff33";
    ctx.fillRect(-35, 42, 70, 5);
  }
  ctx.restore();

  if (feminine) {
    ctx.fillStyle = "#75457d";
    ctx.strokeStyle = "#332229";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-35, 82);
    ctx.quadraticCurveTo(0, 91, 35, 82);
    ctx.lineTo(48, 137);
    ctx.quadraticCurveTo(0, 149, -48, 137);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-35, 82);
    ctx.quadraticCurveTo(0, 91, 35, 82);
    ctx.lineTo(48, 137);
    ctx.quadraticCurveTo(0, 149, -48, 137);
    ctx.closePath();
    ctx.clip();
    ctx.strokeStyle = "#d7a7df99";
    ctx.lineWidth = 2;
    for (let stripe = -40; stripe <= 40; stripe += 11) {
      ctx.beginPath();
      ctx.moveTo(stripe, 89);
      ctx.lineTo(stripe + 19, 145);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "#f4d394";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-45, 134);
    ctx.quadraticCurveTo(0, 146, 45, 134);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#344b68";
    ctx.strokeStyle = "#332229";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-34, 82);
    ctx.lineTo(34, 82);
    ctx.lineTo(30, 107);
    ctx.lineTo(3, 107);
    ctx.lineTo(0, 98);
    ctx.lineTo(-4, 107);
    ctx.lineTo(-31, 107);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = skin;
  ctx.strokeStyle = "#38272a";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(0, -10, 40, 45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const faceShade = ctx.createLinearGradient(-25, -45, 28, 32);
  faceShade.addColorStop(0, "#ffd6b6");
  faceShade.addColorStop(1, skin);
  ctx.fillStyle = faceShade;
  ctx.beginPath();
  ctx.ellipse(0, -10, 36, 41, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#25191c";
  ctx.beginPath();
  ctx.moveTo(-40, -22);
  ctx.quadraticCurveTo(-44, -58, -7, -59);
  ctx.quadraticCurveTo(32, -63, 41, -29);
  ctx.lineTo(32, -20);
  ctx.quadraticCurveTo(16, -25, 0, -42);
  ctx.quadraticCurveTo(-15, -26, -35, -22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#25191c";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-32, -30);
  ctx.quadraticCurveTo(-16, -25, -8, -30);
  ctx.moveTo(8, -30);
  ctx.quadraticCurveTo(20, -35, 32, -28);
  ctx.stroke();

  if (sleeping) {
    ctx.strokeStyle = "#342b37";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-22, -12);
    ctx.lineTo(-9, -12);
    ctx.moveTo(9, -12);
    ctx.lineTo(22, -12);
    ctx.stroke();
  } else {
    const blinking = Math.sin(localTime * 1.7 + index * 2) > 0.992;
    for (const eyeX of [-16, 16]) {
      ctx.fillStyle = "#fffaf0";
      ctx.beginPath();
      const eyeWidth = curious && eyeX > 0 ? 7 : surprised || fearful ? 11 : 9;
      const eyeHeight = blinking ? 2 : tired ? 7 : surprised || fearful ? 14 : 12;
      ctx.ellipse(eyeX, -11, eyeWidth, eyeHeight, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#36262a";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      if (!blinking && eyeHeight > 3) {
        const lookOffset = curious ? 3 : fearful ? -2 : 1;
        ctx.fillStyle = "#80523d";
        ctx.beginPath();
        ctx.ellipse(eyeX + lookOffset, -10, 5.5, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#17151a";
        ctx.beginPath();
        ctx.arc(eyeX + lookOffset + 1, -10, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(eyeX + lookOffset + 2, -13, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.strokeStyle = "#39252a";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  if (angry) {
    ctx.moveTo(-30, -40);
    ctx.lineTo(-10, -31);
    ctx.moveTo(10, -31);
    ctx.lineTo(30, -40);
  } else if (fearful || surprised) {
    ctx.moveTo(-30, -40);
    ctx.quadraticCurveTo(-18, -47, -9, -38);
    ctx.moveTo(9, -38);
    ctx.quadraticCurveTo(19, -47, 30, -40);
  } else if (curious) {
    ctx.moveTo(-30, -34);
    ctx.quadraticCurveTo(-19, -43, -10, -34);
    ctx.moveTo(10, -35);
    ctx.quadraticCurveTo(20, -35, 30, -34);
  } else if (tired) {
    ctx.moveTo(-30, -29);
    ctx.quadraticCurveTo(-18, -35, -9, -31);
    ctx.moveTo(9, -31);
    ctx.quadraticCurveTo(20, -35, 30, -29);
  } else {
    ctx.moveTo(-29, sad ? -29 : -32);
    ctx.quadraticCurveTo(-19, sad ? -24 : -38, -10, -33);
    ctx.moveTo(10, -33);
    ctx.quadraticCurveTo(20, sad ? -38 : -38, 29, sad ? -29 : -32);
  }
  ctx.stroke();
  ctx.fillStyle = affectionate || happy || laughing ? "#df8c81" : "#d78578";
  ctx.beginPath();
  ctx.ellipse(-26, 6, affectionate || laughing ? 8 : 6, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(26, 6, affectionate || laughing ? 8 : 6, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#a86b55";
  ctx.beginPath();
  ctx.arc(-2, 2, 1.6, 0, Math.PI * 2);
  ctx.arc(3, 2, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#63383b";
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (laughing || (speaking && Math.sin(localTime * 13) > 0.15)) {
    ctx.moveTo(-9, 13);
    ctx.quadraticCurveTo(0, 28, 10, 13);
    ctx.quadraticCurveTo(0, 19, -9, 13);
  } else if (sad) {
    ctx.moveTo(-9, 18);
    ctx.quadraticCurveTo(0, 9, 10, 18);
  } else if (angry) {
    ctx.moveTo(-10, 17);
    ctx.quadraticCurveTo(0, 11, 10, 17);
  } else if (tired) {
    ctx.ellipse(0, 16, 5, 8, 0, 0, Math.PI * 2);
  } else if (surprised) {
    ctx.ellipse(0, 17, 7, 10, 0, 0, Math.PI * 2);
  } else if (curious) {
    ctx.ellipse(0, 17, 4, 5, 0, 0, Math.PI * 2);
  } else {
    ctx.moveTo(-8, 14);
    ctx.quadraticCurveTo(0, affectionate || happy ? 25 : 21, 9, 13);
  }
  ctx.stroke();
  if (sad || fearful) {
    ctx.strokeStyle = "#79c5e8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fearful ? 28 : -28, -3);
    ctx.quadraticCurveTo(fearful ? 33 : -33, 4, fearful ? 29 : -29, 12);
    ctx.stroke();
  }
  if (fearful || tired) {
    ctx.fillStyle = "#9bd7dc";
    ctx.beginPath();
    ctx.ellipse(fearful ? 32 : -31, -22, 3.5, 6, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (feminine) {
    ctx.fillStyle = "#e9b542";
    ctx.beginPath();
    ctx.arc(35, -42, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff1c8";
    ctx.beginPath();
    ctx.arc(35, -42, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (character.hold) {
    const held = String(character.hold).toLowerCase();
    const symbols = { pagkain: "🍱", food: "🍱", bayong: "🧺", gulay: "🥬", walis: "🧹", cellphone: "▣" };
    ctx.font = "30px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(symbols[held] || "✦", 57, 20);
  }

  if (character.emote) {
    ctx.fillStyle = "#fff0c9";
    ctx.font = "bold 34px sans-serif";
    ctx.textAlign = "center";
    const emote = String(character.emote).toLowerCase();
    const symbol = /ideya|idea/.test(emote) ? "💡" : /gulat|shock/.test(emote) ? "!" : "♪";
    ctx.fillText(symbol, 40, -62);
  }
  ctx.restore();
}

function applyShotCamera(ctx, scene, localTime) {
  const camera = String(scene.shot?.cam || "").toLowerCase();
  const move = String(scene.shot?.move || "").toLowerCase();
  const progress = Math.min(1, localTime / Math.max(0.01, getSceneDuration()));
  const focusedCharacter = scene.characters.find((character) => character.id === scene.shot?.on);
  const focusX = focusedCharacter?.at === "left" ? canvas.width * 0.18 : focusedCharacter?.at === "right" ? -canvas.width * 0.18 : 0;
  const baseZoom = /close|mukha|gamit/.test(camera) ? 1.12 : /wide|malayo/.test(camera) ? 0.94 : focusedCharacter ? 1.05 : 1;
  const zoomChange = /zoom|push/.test(move) ? progress * 0.045 : /pull/.test(move) ? -progress * 0.04 : 0;
  const pan = progress * canvas.width * 0.08;
  const shake = /alog|shake/.test(move) ? Math.sin(localTime * 32) * canvas.width * 0.006 : 0;
  const offsetX = focusX + (/right|kanan/.test(move) ? pan : /left|kaliwa/.test(move) ? -pan : 0) + shake;
  const offsetY = /low/.test(camera) ? canvas.height * 0.025 : /mataas|high|baba/.test(camera) ? -canvas.height * 0.025 : 0;
  ctx.translate(canvas.width / 2 + offsetX, canvas.height / 2 + offsetY);
  ctx.scale(baseZoom + zoomChange, baseZoom + zoomChange);
  if (/ikot|rotate/.test(move)) ctx.rotate(Math.sin(progress * Math.PI) * 0.035);
  ctx.translate(-canvas.width / 2, -canvas.height / 2);
}

function drawCaption(ctx, text) {
  if (!$("#captionInput").checked || !text) return;
  const fontSize = Math.max(22, canvas.width * 0.055);
  const lineHeight = fontSize * 1.18;
  const maxWidth = canvas.width * 0.92;
  const paddingY = fontSize * 0.42;
  ctx.font = `900 ${fontSize}px Manrope, sans-serif`;
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  if (lines.length > 4) {
    lines.length = 4;
    let lastLine = lines[3];
    while (lastLine.length > 1 && ctx.measureText(`${lastLine}…`).width > maxWidth) {
      lastLine = lastLine.slice(0, -1);
    }
    lines[3] = `${lastLine.trimEnd()}…`;
  }

  const textHeight = lines.length * lineHeight;
  const panelHeight = textHeight + paddingY * 2;
  const panelWidth = canvas.width * 0.94;
  const panelTop = canvas.height - canvas.height * 0.035 - panelHeight;
  ctx.fillStyle = "#10111bdc";
  roundedRect(ctx, (canvas.width - panelWidth) / 2, panelTop, panelWidth, panelHeight, fontSize * 0.35);
  ctx.fill();
  ctx.strokeStyle = "#fff4dc55";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = fontSize * 0.25;
  ctx.strokeStyle = "#100e11";
  ctx.fillStyle = "#fffdf7";
  ctx.shadowColor = "#000b";
  ctx.shadowBlur = fontSize * 0.12;
  ctx.shadowOffsetY = fontSize * 0.06;
  lines.forEach((captionLine, index) => {
    const y = panelTop + paddingY + lineHeight * (index + 0.5);
    ctx.strokeText(captionLine, canvas.width / 2, y, maxWidth);
    ctx.fillText(captionLine, canvas.width / 2, y, maxWidth);
  });
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.textBaseline = "alphabetic";
}

function drawFrame(timestamp) {
  const seconds = timestamp / 1000;
  const scene = scenes[currentScene];
  const elapsed = isPlaying ? getPlaybackElapsed() : pausedAt;
  const localTime = Math.min(getSceneDuration(), Math.max(0, elapsed - getSceneStart()));
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  if (scene) applyShotCamera(context, scene, localTime);
  if (!drawBackgroundVideo(context)) {
    drawSceneBleed(context, scene || { theme: "night", set: "" }, getCanvasWorldBounds(context, canvas.width, canvas.height));
    drawSet(context, scene || { theme: "night", set: "" }, seconds);
  }
  if (scene) {
    drawProps(context, scene);
    scene.characters.forEach((character, index) => drawCharacter(context, scene, character, index, scene.characters.length, localTime));
  }
  context.restore();

  context.save();
  if (scene) {
    if (storyMetadata.part !== undefined && storyMetadata.part !== null) {
      const label = `PART ${storyMetadata.part}`;
      context.font = "900 27px sans-serif";
      const badgeWidth = context.measureText(label).width + 40;
      context.fillStyle = "#bd2639";
      roundedRect(context, (canvas.width - badgeWidth) / 2, 112, badgeWidth, 54, 27);
      context.fill();
      context.strokeStyle = "#7e1728";
      context.lineWidth = 3;
      context.stroke();
      context.fillStyle = "#fffaf2";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, canvas.width / 2, 139);
      context.textBaseline = "alphabetic";
    }
    if (scene.shot?.talk) {
      const speaker = String(scene.shot.talk).replace(/_/g, " ");
      context.fillStyle = "#17151dcc";
      roundedRect(context, 54, 92, Math.max(145, speaker.length * 13 + 28), 42, 10);
      context.fill();
      context.fillStyle = "#f4d8b7";
      context.font = "600 18px sans-serif";
      context.textAlign = "left";
      context.fillText(speaker.toUpperCase(), 70, 119);
    }
    if (scene.shot?.sfx) {
      const soundId = typeof scene.shot.sfx === "string" ? scene.shot.sfx : scene.shot.sfx.id;
      context.fillStyle = "#fff0ce";
      context.font = "bold 42px sans-serif";
      context.textAlign = "right";
      context.fillText(/boing|pop/i.test(soundId || "") ? "✦" : "♫", canvas.width - 68, 135);
    }
  }

  const fadeTop = canvas.height * 0.65;
  const fade = context.createLinearGradient(0, fadeTop, 0, canvas.height);
  fade.addColorStop(0, "#17152100");
  fade.addColorStop(1, "#1715219a");
  context.fillStyle = fade;
  context.fillRect(0, fadeTop, canvas.width, canvas.height - fadeTop);
  if (scene?.shot?.light === "gabi") {
    context.fillStyle = "#151c3947";
    context.fillRect(0, 0, canvas.width, canvas.height);
  } else if (scene?.shot?.light === "hapon") {
    context.fillStyle = "#e9a95b20";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (scene?.shot?.ilaw) {
    const lightX = canvas.width * 0.8;
    const lightY = canvas.height * 0.2;
    const lightRadius = canvas.width * 0.34;
    const light = context.createRadialGradient(lightX, lightY, 10, lightX, lightY, lightRadius);
    light.addColorStop(0, "#ffdc8e42");
    light.addColorStop(1, "#ffdc8e00");
    context.fillStyle = light;
    context.fillRect(lightX - lightRadius, lightY - lightRadius, lightRadius * 2, lightRadius * 2);
  }
  if (scene?.shot?.alaala) {
    context.fillStyle = "#e5b86724";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawCaption(context, scene?.subtitle || scene?.text);
  context.restore();

  caption.textContent = scene ? (scene.subtitle || scene.text) : "Your story is about to come to life.";
  canvas.setAttribute("aria-label", scene
    ? `${$("#captionInput").checked ? "Caption: " : ""}${scene.subtitle || scene.text}`
    : "2D portrait story animation preview");
  $("#currentSceneLabel").textContent = scene ? `SCENE ${String(currentScene + 1).padStart(2, "0")} / ${String(scenes.length).padStart(2, "0")}` : "READY TO BEGIN";
  $("#previewTime").textContent = formatTime(elapsed);
  if (isPlaying) {
    updateTransport(elapsed);
    if (elapsed >= getTotalDuration() && getTotalDuration() > 0) pausePlayback();
  }
  animationFrame = window.requestAnimationFrame(drawFrame);
}

function getPlaybackElapsed() {
  if (!isPlaying) return pausedAt;
  if ($("#syncInput").checked && currentVoiceUrl && Number.isFinite(voiceAudio.duration) && voiceAudio.duration > 0) {
    const audioTime = audioEndedAt === null
      ? voiceAudio.currentTime
      : voiceAudio.duration + (performance.now() - audioEndedAt) / 1000;
    return Math.min(audioTime, getTotalDuration());
  }
  return Math.min((performance.now() - playStartedAt) / 1000, getTotalDuration());
}

function updateTransport(elapsed) {
  const total = getTotalDuration();
  const time = Math.min(Math.max(0, elapsed), total);
  let nextScene = 0;
  for (let index = 1; index < sceneTimeline.length; index += 1) {
    if (time < sceneTimeline[index].start) break;
    nextScene = index;
  }
  if (scenes.length > 0 && nextScene !== currentScene) {
    currentScene = nextScene;
    renderSceneList();
  }
  $("#elapsedLabel").textContent = formatTime(time);
  $("#durationLabel").textContent = formatTime(total);
  $("#progressFill").style.width = total > 0 ? `${(time / total) * 100}%` : "0%";
}

function startPlayback() {
  if (scenes.length === 0) return;
  if (pausedAt >= getTotalDuration()) pausedAt = 0;
  isPlaying = true;
  playStartedAt = performance.now() - pausedAt * 1000;
  $("#playButton").textContent = "Ⅱ";
  $("#playButton").setAttribute("aria-label", "Pause animation");
  if (currentVoiceUrl) {
    const voiceDuration = Number.isFinite(voiceAudio.duration) ? voiceAudio.duration : 0;
    if ($("#syncInput").checked && voiceDuration > 0 && pausedAt >= voiceDuration) {
      audioEndedAt = performance.now();
    } else {
      audioEndedAt = null;
      voiceAudio.currentTime = Math.min(pausedAt, voiceDuration);
      voiceAudio.play().catch(() => {
        setToast("Your browser couldn't play this audio file.", "error");
        if ($("#syncInput").checked) pausePlayback();
      });
    }
  }
}

function pausePlayback() {
  if (isPlaying) pausedAt = getPlaybackElapsed();
  isPlaying = false;
  voiceAudio.pause();
  audioEndedAt = null;
  $("#playButton").textContent = "▶";
  $("#playButton").setAttribute("aria-label", "Play animation");
  if (scenes.length) updateTransport(pausedAt);
}

function togglePlayback() {
  if (isPlaying) pausePlayback();
  else startPlayback();
}

function chooseMimeType() {
  if (!window.MediaRecorder) return "";
  return ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"]
    .find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

async function exportVideo() {
  if (scenes.length === 0) return;
  if (!canvas.captureStream || !window.MediaRecorder) {
    setToast("Video export isn't supported by this browser. Try Chrome or Edge.", "error");
    return;
  }
  if (currentVoiceUrl && typeof voiceAudio.captureStream !== "function" && typeof voiceAudio.mozCaptureStream !== "function") {
    setToast("This browser can't include the uploaded narration in an export.", "error");
    return;
  }

  pausePlayback();
  currentScene = 0;
  pausedAt = 0;
  renderSceneList();
  updateTransport(0);
  if (backgroundUrl) {
    try {
      await backgroundVideo.play();
    } catch {
      setToast("The background video couldn't be played for export.", "error");
      return;
    }
  }

  let canvasStream;
  let voiceStream;
  let stream;
  const mimeType = chooseMimeType();
  recordingChunks = [];
  try {
    canvasStream = canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (currentVoiceUrl) {
      voiceAudio.currentTime = 0;
      voiceStream = (voiceAudio.captureStream || voiceAudio.mozCaptureStream).call(voiceAudio);
      tracks.push(...voiceStream.getAudioTracks());
    }
    stream = new MediaStream(tracks);
    mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    canvasStream?.getTracks().forEach((track) => track.stop());
    voiceStream?.getTracks().forEach((track) => track.stop());
    setToast(`Couldn't prepare the video recorder: ${error.message}`, "error");
    return;
  }

  const button = $("#exportButton");
  button.disabled = true;
  button.innerHTML = '<span aria-hidden="true">●</span> Recording…';
  $("#playButton").disabled = true;
  const totalDuration = getTotalDuration();
  const stopAfterMs = Math.max(500, totalDuration * 1000);
  let stopTimer = 0;
  let recordingError = "";
  mediaRecorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) recordingChunks.push(event.data);
  });
  mediaRecorder.addEventListener("error", (event) => {
    recordingError = `Video recording failed: ${event.error?.message || "unknown recorder error"}`;
    setToast(recordingError, "error");
    if (mediaRecorder.state === "recording") mediaRecorder.stop();
  });
  mediaRecorder.addEventListener("stop", () => {
    window.clearTimeout(stopTimer);
    stream.getTracks().forEach((track) => track.stop());
    if (recordingError) {
      setToast(recordingError, "error");
    } else {
      const blob = new Blob(recordingChunks, { type: mediaRecorder.mimeType || "video/webm" });
      if (blob.size === 0) {
        setToast("The recording was empty. Please try exporting again.", "error");
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "storymotion-animation.webm";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setToast("Your animation is ready. The WebM download has started.");
      }
    }
    button.disabled = false;
    button.innerHTML = '<span aria-hidden="true">↧</span> Export video';
    $("#playButton").disabled = false;
    $("#generateButton").disabled = false;
    $("#newProjectButton").disabled = false;
    $("#voicePreviewButton").disabled = false;
    $("#syncInput").disabled = false;
    $("#captionInput").disabled = false;
    $("#voiceInput").disabled = false;
    $("#backgroundInput").disabled = false;
    storyInput.disabled = false;
    pausePlayback();
    pausedAt = 0;
    currentScene = 0;
    renderSceneList();
    updateTransport(0);
  }, { once: true });

  try {
    mediaRecorder.start(250);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    setToast(`Couldn't start recording: ${error.message}`, "error");
    button.disabled = false;
    button.innerHTML = '<span aria-hidden="true">↧</span> Export video';
    $("#playButton").disabled = false;
    return;
  }
  $("#generateButton").disabled = true;
  $("#newProjectButton").disabled = true;
  $("#voicePreviewButton").disabled = true;
  $("#syncInput").disabled = true;
  $("#captionInput").disabled = true;
  $("#voiceInput").disabled = true;
  $("#backgroundInput").disabled = true;
  storyInput.disabled = true;
  isPlaying = true;
  pausedAt = 0;
  playStartedAt = performance.now();
  $("#playButton").textContent = "Ⅱ";
  $("#playButton").setAttribute("aria-label", "Pause animation");
  if (currentVoiceUrl) {
    try {
      audioEndedAt = null;
      await voiceAudio.play();
    } catch {
      recordingError = "The narration couldn't be played while exporting.";
      mediaRecorder.stop();
      setToast(recordingError, "error");
      return;
    }
  }
  stopTimer = window.setTimeout(() => {
    if (mediaRecorder?.state === "recording") mediaRecorder.stop();
  }, stopAfterMs);
  setToast(`Recording ${formatTime(totalDuration)} of animation…`);
}

function loadVoice(file) {
  if (!file) return;
  if (currentVoiceUrl) URL.revokeObjectURL(currentVoiceUrl);
  currentVoiceUrl = URL.createObjectURL(file);
  voiceAudio.src = currentVoiceUrl;
  $("#voiceFileName").textContent = file.name;
  $("#voiceStatus").textContent = `Voice track · ${file.name}`;
  voiceAudio.addEventListener("loadedmetadata", () => {
    updateSceneTimeline();
    renderCode();
    updateTransport(pausedAt);
  }, { once: true });
  voiceAudio.addEventListener("error", () => setToast("This voice audio format couldn't be loaded.", "error"), { once: true });
  voiceAudio.load();
  setToast("Voice audio added. Turn on sync to fit scene timing to its duration.");
}

function loadBackground(file) {
  if (!file) return;
  if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
  backgroundUrl = URL.createObjectURL(file);
  backgroundVideo.src = backgroundUrl;
  backgroundVideo.addEventListener("loadeddata", () => {
    backgroundVideo.play().catch(() => setToast("The background video couldn't be played.", "error"));
  }, { once: true });
  backgroundVideo.addEventListener("error", () => setToast("This background video format couldn't be loaded.", "error"), { once: true });
  backgroundVideo.load();
  $("#backgroundFileName").textContent = file.name;
  setToast("Background video added to the preview and export.");
}

function previewNarration() {
  if (currentVoiceUrl) {
    voiceAudio.currentTime = 0;
    voiceAudio.play().catch(() => setToast("Your browser couldn't play this audio file.", "error"));
    return;
  }
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    setToast("Voice preview isn't supported by this browser. Upload a voice track instead.", "error");
    return;
  }
  if (scenes.length === 0) {
    setToast("Generate your storyboard before previewing the narration.", "error");
    return;
  }
  window.speechSynthesis.cancel();
  const narration = new SpeechSynthesisUtterance(scenes.map((scene) => scene.text).join(" "));
  narration.rate = 0.92;
  window.speechSynthesis.speak(narration);
  setToast("Playing browser voice preview. Upload a narration track to include voice in your export.");
}

storyInput.addEventListener("input", updateWordCount);
$("#sampleButton").addEventListener("click", () => {
  storyInput.value = sampleStory;
  updateWordCount();
  storyInput.focus();
});
$("#codeSampleButton").addEventListener("click", () => {
  storyInput.value = sampleStoryCode;
  updateWordCount();
  storyInput.focus();
});
$("#generateButton").addEventListener("click", generateStoryboard);
$("#playButton").addEventListener("click", togglePlayback);
$("#exportButton").addEventListener("click", exportVideo);
$("#voicePreviewButton").addEventListener("click", previewNarration);
$("#voiceInput").addEventListener("change", (event) => loadVoice(event.target.files[0]));
$("#backgroundInput").addEventListener("change", (event) => loadBackground(event.target.files[0]));
$("#syncInput").addEventListener("change", () => {
  updateSceneTimeline();
  renderCode();
  updateTransport(pausedAt);
  renderFrame(performance.now());
});
$("#copyCodeButton").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(codeOutput.textContent);
    setToast("Generated STORY code copied to your clipboard.");
  } catch {
    setToast("Clipboard access was blocked. Select and copy the scene JSON instead.", "error");
  }
});
$("#newProjectButton").addEventListener("click", () => {
  if (!window.confirm("Start a new story? Your current storyboard will be cleared.")) return;
  pausePlayback();
  window.speechSynthesis?.cancel();
  scenes = [];
  updateSceneTimeline();
  storyCast = Object.create(null);
  storyMetadata = { part: 1, kuwento: "" };
  currentScene = 0;
  pausedAt = 0;
  $("#projectTitle").textContent = "Untitled story";
  storyInput.value = "";
  updateWordCount();
  renderSceneList();
  renderCode();
  $("#playButton").disabled = true;
  $("#exportButton").disabled = true;
  $("#voicePreviewButton").disabled = true;
  previewEmpty.hidden = false;
  updateTransport(0);
  if (currentVoiceUrl) URL.revokeObjectURL(currentVoiceUrl);
  currentVoiceUrl = "";
  voiceAudio.pause();
  voiceAudio.removeAttribute("src");
  voiceAudio.load();
  $("#voiceInput").value = "";
  $("#voiceFileName").textContent = "Upload narration · MP3, WAV";
  $("#voiceStatus").textContent = "No voice track";
  if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
  backgroundUrl = "";
  backgroundVideo.pause();
  backgroundVideo.removeAttribute("src");
  backgroundVideo.load();
  $("#backgroundInput").value = "";
  $("#backgroundFileName").textContent = "Add a moving backdrop · MP4, WebM";
});

voiceAudio.addEventListener("ended", () => {
  if (isPlaying && $("#syncInput").checked) {
    audioEndedAt = performance.now();
    if (voiceAudio.duration >= getTotalDuration()) pausePlayback();
  }
});

animationFrame = window.requestAnimationFrame(drawFrame);
updateWordCount();
updateTransport(0);
