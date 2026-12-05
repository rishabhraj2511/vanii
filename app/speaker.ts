// Direct calls, the audio relay and translated voices share the same output choice.
const players = new Set<HTMLAudioElement>();
const blocked = new Set<HTMLAudioElement>();
let sink = "";

export function selectedSpeaker() { return sink; }
export function speakerBlocked() { return blocked.size > 0; }
function markBlocked(player: HTMLAudioElement, value: boolean) {
  if (blocked.has(player) === value) return;
  if (value) blocked.add(player); else blocked.delete(player);
  window.dispatchEvent(new Event("vanii:speaker"));
}

async function checkSelectedOutput() {
  if (!sink) return;
  const previous = sink;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => null);
  if (devices && sink === previous && !devices.some(d => d.kind === "audiooutput" && d.deviceId === previous))
    await selectSpeaker("").catch(() => {});
}

export function createPlayer() {
  const player = document.createElement("audio");
  player.setAttribute("playsinline", "");
  player.setAttribute("aria-hidden", "true");
  player.hidden = true;
  document.body.appendChild(player);
  if (!players.size) navigator.mediaDevices?.addEventListener("devicechange", checkSelectedOutput);
  players.add(player);
  if (sink) void player.setSinkId(sink).catch(() => selectSpeaker("").catch(() => {}));
  return player;
}

export async function playThroughSpeaker(player: HTMLAudioElement) {
  const stream = player.srcObject, url = player.src;
  try {
    await player.play();
    markBlocked(player, false);
  } catch (error) {
    if (players.has(player) && player.srcObject === stream && player.src === url &&
        (error as DOMException).name === "NotAllowedError") markBlocked(player, true);
    throw error;
  }
}

export function releasePlayer(player: HTMLAudioElement) {
  players.delete(player);
  if (!players.size) navigator.mediaDevices?.removeEventListener("devicechange", checkSelectedOutput);
  markBlocked(player, false);
  player.pause();
  player.srcObject = null;
  player.removeAttribute("src");
  player.load();
  player.remove();
}

export async function selectSpeaker(id: string) {
  const changed = [...players].filter(player => typeof player.setSinkId === "function");
  const results = await Promise.allSettled(changed.map(player => player.setSinkId(id)));
  if (results.some(result => result.status === "rejected")) {
    await Promise.allSettled(changed.map(player => player.setSinkId(sink)));
    throw Error("This output is unavailable. Choose another speaker or use the system default.");
  }
  sink = id;
  window.dispatchEvent(new Event("vanii:output-change"));
}

export function retrySpeakerStreams() {
  for (const player of blocked) {
    if (player.srcObject) void playThroughSpeaker(player).catch(() => {});
  }
}
