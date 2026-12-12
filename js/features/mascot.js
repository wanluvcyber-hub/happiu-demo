/* HappiU elephant mascot — pose system.
 *
 * Every pose is a seamless 3 s loop rendered from tools/mascot3d (Blender):
 *   img/mascot/elephant-<pose>.webp       still poster (always shown first)
 *   img/mascot/elephant-<pose>.webm       VP9 + alpha loop (Chrome / Firefox / Edge)
 *   img/mascot/elephant-<pose>-anim.webp  animated WebP loop (Safari, which drops VP9 alpha)
 *
 * Usage (string templates, like the rest of app.js):
 *   HappiUMascot.html("confused", { size: 112 })
 *   HappiUMascot.setPose(el, "celebrate")      // crossfade an existing mascot
 *   HappiUMascot.observe(root)                 // after render: lazy-start loops in view
 *
 * The loop only loads when the mascot scrolls into view, pauses off screen, and
 * never loads at all under prefers-reduced-motion (the still poster stays).
 */
(function () {
  "use strict";

  // rest: idle · wave: hello · search: loading/searching · celebrate: success
  // confused: empty / no results · think: processing · stop: warning / schedule clash
  const POSES = ["rest", "wave", "search", "celebrate", "confused", "think", "stop"];
  const BADGE = { confused: "?", stop: "!" };
  const BASE = "/img/mascot/elephant-";

  const reduceMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Safari (macOS + every iOS browser engine) plays VP9 WebM but ignores the alpha plane.
  const isSafari = /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent) ||
    (/iP(hone|ad|od)/.test(navigator.userAgent));

  function poseOf(name) { return POSES.includes(name) ? name : "rest"; }

  function badge(pose) {
    if (pose === "celebrate") {
      return '<span class="mascot-fx mascot-sparkles" aria-hidden="true"><i></i><i></i><i></i></span>';
    }
    if (pose === "think") {
      return '<span class="mascot-fx mascot-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    }
    const ch = BADGE[pose];
    return ch ? '<span class="mascot-fx mascot-badge mascot-badge--' + pose + '" aria-hidden="true">' + ch + '</span>' : "";
  }

  /** Markup for a mascot. Decorative by default (aria-hidden); pass `label` to expose it. */
  function html(pose, opts) {
    pose = poseOf(pose);
    const o = opts || {};
    const size = Math.round(o.size || 120);
    const cls = "mascot" + (o.className ? " " + o.className : "") + (o.still ? " is-still" : "");
    const a11y = o.label ? ' role="img" aria-label="' + String(o.label).replace(/"/g, "&quot;") + '"' : ' aria-hidden="true"';
    return '<span class="' + cls + '" data-pose="' + pose + '" style="--mascot-size:' + size + 'px"' + a11y + '>' +
      '<img class="mascot-layer mascot-poster" src="' + BASE + pose + '.webp" width="' + size + '" height="' + size +
      '" alt="" decoding="async" loading="lazy">' + badge(pose) + '</span>';
  }

  function makeLoop(pose) {
    if (isSafari) {
      const img = new Image();
      img.className = "mascot-layer mascot-loop";
      img.alt = "";
      img.decoding = "async";
      img.src = BASE + pose + "-anim.webp";
      return img;
    }
    const v = document.createElement("video");
    v.className = "mascot-layer mascot-loop";
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("disablepictureinpicture", "");
    v.preload = "auto";
    v.src = BASE + pose + ".webm";
    return v;
  }

  /** Start (or resume) the looping layer once the mascot is on screen. */
  function start(el) {
    if (reduceMotion() || el.classList.contains("is-still")) return;
    let loop = el.querySelector(".mascot-loop");
    if (!loop) {
      loop = makeLoop(el.dataset.pose);
      const ready = () => el.classList.add("is-playing");
      if (loop.tagName === "VIDEO") {
        loop.addEventListener("playing", ready, { once: true });
        loop.addEventListener("error", () => loop.remove(), { once: true });
      } else {
        loop.addEventListener("load", ready, { once: true });
      }
      el.querySelector(".mascot-poster").after(loop);
    }
    if (loop.tagName === "VIDEO") loop.play().catch(() => {});
  }

  function stop(el) {
    const loop = el.querySelector(".mascot-loop");
    if (loop && loop.tagName === "VIDEO") loop.pause();
  }

  let io = null;
  function observe(root) {
    const els = (root || document).querySelectorAll(".mascot:not([data-mascot-bound])");
    if (!els.length) return;
    if (typeof IntersectionObserver !== "function") { els.forEach(start); return; }
    io = io || new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.target.isConnected) { io.unobserve(e.target); continue; }
        e.isIntersecting ? start(e.target) : stop(e.target);
      }
    }, { rootMargin: "80px" });
    els.forEach(el => { el.dataset.mascotBound = "1"; io.observe(el); });
  }

  /** Swap pose in place: the new pose fades in over the old one, then the old layers go. */
  function setPose(el, pose) {
    pose = poseOf(pose);
    if (!el || el.dataset.pose === pose) return;
    const tmp = document.createElement("span");
    tmp.innerHTML = html(pose, { size: parseFloat(el.style.getPropertyValue("--mascot-size")) || 120 });
    const next = tmp.firstChild;
    const oldLayers = [...el.children];
    const poster = next.querySelector(".mascot-poster");
    poster.loading = "eager";
    poster.classList.add("is-entering");
    el.dataset.pose = pose;
    el.classList.remove("is-playing");
    el.append(...next.children);
    const swap = () => {
      requestAnimationFrame(() => poster.classList.remove("is-entering"));
      setTimeout(() => oldLayers.forEach(n => n.remove()), 220);
      if (el.dataset.mascotBound) start(el);
    };
    poster.complete ? swap() : poster.addEventListener("load", swap, { once: true });
  }

  window.HappiUMascot = { html, observe, setPose, poses: POSES.slice() };
})();
