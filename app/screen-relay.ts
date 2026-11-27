// Low-frame-rate fallback for screen presentations when direct WebRTC is unavailable.
export function relayScreen(
  track: MediaStreamTrack,
  send: (jpeg: string | null) => Promise<unknown>,
  failed: (message: string) => void,
) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  let stopped = false,
    timer: ReturnType<typeof setTimeout>;
  let pending: Promise<unknown> = Promise.resolve();
  async function update() {
    if (stopped) return;
    try {
      if (video.videoWidth && context && track.readyState === "live") {
        const width = Math.min(1080, video.videoWidth);
        canvas.width = width;
        canvas.height = Math.round(
          (video.videoHeight * width) / video.videoWidth,
        );
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        let jpeg = canvas.toDataURL("image/jpeg", 0.63);
        if (jpeg.length > 220000) jpeg = canvas.toDataURL("image/jpeg", 0.3);
        if (jpeg.length <= 220000) {
          pending = send(jpeg);
          await pending;
        }
      }
    } catch {
      if (!stopped)
        failed(
          "The compatibility view could not update. Check your connection.",
        );
    }
    if (!stopped) timer = setTimeout(update, 1500);
  }
  void video
    .play()
    .then(update)
    .catch(() => failed("Screen capture could not initialize."));
  return () => {
    stopped = true;
    clearTimeout(timer);
    video.pause();
    video.srcObject = null;
    void pending
      .catch(() => {})
      .then(() => send(null))
      .catch(() => {});
  };
}
