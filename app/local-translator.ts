// Separate workers keep translation downloads from blocking microphone transcription.
export class LanguageWorker {
  private worker?: Worker;
  private requests = new Set<(reason: Error) => void>();

  run(data: Record<string, unknown>, transfer: Transferable[] = []): Promise<string> {
    if (!this.worker) {
      this.worker = new Worker("./language-worker.js", { type: "module" });
      this.worker.onerror = () => this.close();
    }
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const fail = (reason: Error) => { finish(); reject(reason); };
      const finish = () => {
        clearTimeout(timer);
        this.requests.delete(fail);
        port1.close();
      };
      const timer = setTimeout(() => this.close(), 180000);
      this.requests.add(fail);
      port1.onmessage = ({ data }) => {
        finish();
        if (data.error) reject(Error(data.error));
        else resolve(data.text);
      };
      try { worker.postMessage(data, [port2, ...transfer]); }
      catch { fail(Error("Language processing could not start.")); }
    });
  }

  close() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const fail of this.requests) fail(Error("The language model could not load on this device."));
  }
}
