// 音楽の再生
const MUSIC_URL = "./assets/music.m4a";
const STOP_DELAY = 1500; // 一瞬見失っただけでは止めない（ミリ秒）

function createSilence() {
  const samples = 2205; // 22050Hzで0.1秒
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // モノラル
  view.setUint32(24, 22050, true);
  view.setUint32(28, 44100, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  return URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
}

const audio = new Audio();
audio.setAttribute("playsinline", "");
let wanted = false;
let ready = false;
let finished = false;
let stopTimer = 0;

function play() {
  if (!ready || !wanted || finished || document.hidden) return;
  audio.play().catch((error) => {
    // 読み込み中の一時停止などはエラー扱いしない
    if (error.name !== "AbortError") console.warn("音楽を再生できませんでした", error);
  });
}

export const music = {
  audio,
  onFinished: null,

  get finished() {
    return finished;
  },

  // ボタンを押した瞬間に呼ぶ。ここで一度無音を鳴らすと、後から自動で再生できるようになる
  async unlock() {
    if (ready) return;
    audio.src = createSilence();
    try {
      await audio.play();
    } catch (error) {
      console.warn("音の準備ができませんでした", error);
    }
    audio.preload = "auto";
    audio.src = MUSIC_URL;
    ready = true;
    play();
  },

  start() {
    clearTimeout(stopTimer);
    wanted = true;
    play();
  },

  stopSoon() {
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      wanted = false;
      finished = false; // 曲が終わった後なら、次は最初から流れる
      audio.pause();
    }, STOP_DELAY);
  },
};

audio.addEventListener("ended", () => {
  if (!ready || !audio.ended) return; // 準備用の無音は数えない
  finished = true;
  music.onFinished?.();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) audio.pause();
  else play();
});
