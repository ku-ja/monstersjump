import * as THREE from "three";
import { MindARThree } from "./vendor/mindar-image-three.prod.js";
import { music } from "./music.js";
import { createMood } from "./mood.js";

const FULL_SPEED = Math.PI * 1.2; // ラジアン/秒
const SPIN_UP = 1.5; // 大きいほど早く最高速になる
const HINT_SCAN = "ディスクを丸に合わせてね";
const HINT_END = "おしまい！もう一度聴くときは、いったん外してかざしてね";

const startScreen = document.getElementById("start");
const startButton = document.getElementById("startButton");
const errorBox = document.getElementById("error");
const hint = document.getElementById("hint");
const reticle = document.getElementById("reticle");
const nowPlaying = document.getElementById("nowPlaying");
const progress = document.getElementById("progress");

// 小さいディスクを認識しやすいよう、MindARの既定より高い解像度のカメラ映像を使う
function requestHigherResolution() {
  const devices = navigator.mediaDevices;
  if (!devices?.getUserMedia) return;
  const original = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (constraints) => {
    cameraError = null;
    try {
      return await original({
        ...constraints,
        video: { ...constraints.video, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (error) {
      cameraError = error; // MindARは理由を渡してくれないので控えておく
      throw error;
    }
  };
}
let cameraError = null;
requestHigherResolution();

function explain(error) {
  const reason = cameraError ?? error;
  if (!navigator.mediaDevices?.getUserMedia) {
    return "このブラウザではカメラを使えません。SafariかChromeで開いてください。";
  }
  if (reason?.name === "NotAllowedError") {
    return "カメラが許可されていません。ブラウザの設定でカメラを許可して、ページを開き直してください。";
  }
  if (reason?.name === "NotFoundError") return "カメラが見つかりません。";
  if (reason?.name === "NotReadableError") {
    return "ほかのアプリがカメラを使っているようです。閉じてから、もう一度お試しください。";
  }
  return "うまく始められませんでした。ページを開き直してください。";
}

// 回るディスクの上で動かない光の反射
function createShine() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context.createConicGradient) return null;
  const gradient = context.createConicGradient(0.6, size / 2, size / 2);
  const stops = [[0, 0], [0.08, 0.35], [0.16, 0], [0.5, 0], [0.58, 0.28], [0.66, 0], [1, 0]];
  for (const [at, alpha] of stops) gradient.addColorStop(at, `rgba(255,255,255,${alpha})`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.115, 0.494, 96),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
    }),
  );
  mesh.position.z = 0.002;
  return mesh;
}

async function createDisc() {
  const texture = await new THREE.TextureLoader().loadAsync("./assets/disc.png");
  texture.encoding = THREE.sRGBEncoding;
  texture.anisotropy = 8;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1), // 幅1 = 認識画像の幅 = ディスクの直径
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
}

async function start() {
  startButton.disabled = true;
  startButton.textContent = "準備中…";
  errorBox.hidden = true;
  music.unlock();

  let ar;
  try {
    const disc = await createDisc();
    ar = new MindARThree({
      container: document.getElementById("ar"),
      imageTargetSrc: "./assets/disc.mind",
      uiLoading: "no",
      uiScanning: "no",
      uiError: "no",
      filterMinCF: 0.001,
      filterBeta: 0.01,
      warmupTolerance: 3,
      missTolerance: 10,
    });
    const { renderer, scene, camera } = ar;
    const anchor = ar.addAnchor(0);
    anchor.group.add(disc);
    const shine = createShine();
    if (shine) anchor.group.add(shine);
    const mood = createMood(ar, anchor);

    let playing = false;
    let speed = 0;
    let scanning = false; // 表紙が消えて、カメラの画面になったか
    const showStatus = () => {
      const sounding = playing && !music.finished;
      hint.textContent = playing ? HINT_END : HINT_SCAN;
      hint.hidden = !scanning || sounding;
      reticle.classList.toggle("show", scanning && !playing);
      nowPlaying.classList.toggle("show", scanning && sounding);
    };
    anchor.onTargetFound = () => {
      playing = true;
      music.start();
      showStatus();
    };
    anchor.onTargetLost = () => {
      playing = false;
      music.stopSoon();
      speed = 0;
      disc.rotation.z = 0; // 次に見つけたときは実物と同じ向きから回り始める
      showStatus();
    };
    music.onFinished = showStatus;

    await ar.start();

    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), 0.1);
      if (playing) {
        const target = music.finished ? 0 : FULL_SPEED;
        speed += (target - speed) * (1 - Math.exp(-SPIN_UP * dt));
        disc.rotation.z -= speed * dt; // 時計回り
      }
      const { currentTime, duration, paused } = music.audio;
      mood.update(dt, clock.elapsedTime, playing, !paused, currentTime);
      progress.style.transform = `scaleX(${duration ? currentTime / duration : 0})`;
      renderer.render(scene, camera);
    });

    startScreen.classList.add("leaving");
    scanning = true;
    showStatus();
  } catch (error) {
    console.error(error);
    ar?.renderer.setAnimationLoop(null);
    ar?.video?.srcObject?.getTracks().forEach((track) => track.stop());
    document.getElementById("ar").replaceChildren();
    errorBox.textContent = explain(error);
    errorBox.hidden = false;
    startButton.disabled = false;
    startButton.textContent = "もう一度";
  }
}

startButton.addEventListener("click", start);
