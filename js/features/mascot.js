/* HappiU elephant mascot — pose system.
 *
 * Crisp 3D clay mascot illustrations:
 *   img/mascot/elephant-<pose>.webp
 *
 * Usage (string templates, like the rest of app.js):
 *   HappiUMascot.html("confused", { size: 112 })
 *   HappiUMascot.setPose(el, "celebrate")      // crossfade an existing mascot
 *   HappiUMascot.observe(root)                 // after render: toggle .is-visible in view
 *
 * Subtle CSS micro-animations only run while .is-visible is active (pausing offscreen)
 * and are disabled under prefers-reduced-motion.
 */
(function () {
  "use strict";

  // rest: idle · wave: hello · search: loading/searching · celebrate: success
  // confused: empty / no results · think: processing · stop: warning / schedule clash
  const POSES = ["rest", "wave", "search", "celebrate", "confused", "think", "stop"];
  const BADGE = { confused: "?", stop: "!" };
  const BASE = "/img/mascot/elephant-";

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
      '<img class="mascot-layer mascot-poster" src="' + BASE + pose + '.webp?v=2" width="' + size + '" height="' + size +
      '" alt="" decoding="async" loading="lazy">' + badge(pose) + '</span>';
  }

  let io = null;
  function observe(root) {
    const els = (root || document).querySelectorAll(".mascot:not([data-mascot-bound])");
    if (!els.length) return;
    if (typeof IntersectionObserver !== "function") {
      els.forEach(el => {
        el.dataset.mascotBound = "1";
        el.classList.add("is-visible");
      });
      return;
    }
    io = io || new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.target.isConnected) { io.unobserve(e.target); continue; }
        e.target.classList.toggle("is-visible", e.isIntersecting);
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
    el.append(...next.children);
    const swap = () => {
      requestAnimationFrame(() => poster.classList.remove("is-entering"));
      setTimeout(() => oldLayers.forEach(n => n.remove()), 220);
    };
    poster.complete ? swap() : poster.addEventListener("load", swap, { once: true });
  }

  window.HappiUMascot = { html, observe, setPose, poses: POSES.slice() };
})();
