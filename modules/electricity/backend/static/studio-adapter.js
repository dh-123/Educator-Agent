(() => {
  // Parent/source checks prevent unrelated frames from controlling this experiment.
  let active = true;
  const raf = window.requestAnimationFrame.bind(window), queued = new Map();
  let next = 0;
  window.requestAnimationFrame = callback => {
    const id = ++next;
    queued.set(id, callback);
    if (active) raf(time => { const fn = queued.get(id); if (active && fn) { queued.delete(id); fn(time); } });
    return id;
  };
  window.cancelAnimationFrame = id => queued.delete(id);
  window.addEventListener("message", event => {
    if (event.origin === location.origin && event.source === parent && event.data?.type === "science:request-state" && !window.QUESTION) parent.postMessage({ type: "science:electricity:notice", text: "请先进入一道电学题目，再保存实验条件。" }, location.origin);
    if (event.origin !== location.origin || event.source !== parent || event.data?.type !== "science:active") return;
    const resume = !active && event.data.active;
    active = !!event.data.active;
    document.getAnimations().forEach(animation => active ? animation.play() : animation.pause());
    if (resume) for (const [id, callback] of queued) raf(time => { if (active && queued.delete(id)) callback(time); });
  });
  window.addEventListener("DOMContentLoaded", () => parent.postMessage({ type: "science:electricity:ready", path: location.pathname + location.search }, location.origin));
})();
