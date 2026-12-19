/* === HappiU Scroll & Motion Polish (#1 Zoom out, #2 Blur in, #5 Shrink header, #7 Count up, #8 Mask reveal) === */
(function (root) {
  let lastPage = "";
  let scrollBound = false;
  let scrollRaf = null;
  let activeObservers = [];
  let activeRafs = [];
  let activeTimers = [];

  const REDUCED_MQ = typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReduced() {
    return Boolean(REDUCED_MQ && REDUCED_MQ.matches);
  }

  function cleanup() {
    activeObservers.forEach(obs => { try { obs.disconnect(); } catch {} });
    activeObservers = [];
    activeRafs.forEach(id => cancelAnimationFrame(id));
    activeRafs = [];
    activeTimers.forEach(id => clearTimeout(id));
    activeTimers = [];
  }

  // #5 Shrink Header + #1 Zoom Out Hero (continuous scroll-linked, passive + rAF throttled)
  function updateScrollEffects() {
    scrollRaf = null;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const mast = document.querySelector("header.mast");
    if (mast) {
      mast.classList.toggle("is-scrolled", y > 28);
    }

    if (prefersReduced()) return;
    const hero = document.querySelector("#main > header.pagehead, #main .landing-hero");
    if (hero) {
      const p = Math.max(0, Math.min(1, y / 260));
      if (p <= 0.002) {
        hero.style.transform = "";
        hero.style.opacity = "";
      } else {
        const scale = (1 - p * 0.042).toFixed(4);
        const shiftY = (p * 6).toFixed(2);
        const opacity = (1 - p * 0.22).toFixed(4);
        hero.style.transform = `scale(${scale}) translateY(${shiftY}px)`;
        hero.style.opacity = opacity;
      }
    }
  }

  function ensureScrollListener() {
    if (scrollBound || typeof window === "undefined") return;
    scrollBound = true;
    const onScroll = () => {
      if (scrollRaf !== null) return;
      scrollRaf = requestAnimationFrame(updateScrollEffects);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  // #7 Count Up numeric tokens inside KPI text while keeping Thai units intact
  function runCountUp(el) {
    if (!el || el.dataset.saCounted === "1") return;
    const raw = (el.textContent || "").trim();
    if (!raw || !/\d/.test(raw)) return;
    el.dataset.saCounted = "1";

    const tokens = [];
    const regex = /\d[\d,]*(?:\.\d+)?/g;
    let lastIdx = 0;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      if (match.index > lastIdx) tokens.push({ type: "text", val: raw.slice(lastIdx, match.index) });
      const numStr = match[0];
      const hasComma = numStr.includes(",");
      const decPart = numStr.includes(".") ? numStr.split(".")[1] : "";
      const target = Number(numStr.replace(/,/g, ""));
      if (Number.isFinite(target)) {
        tokens.push({ type: "num", target, hasComma, decimals: decPart.length });
      } else {
        tokens.push({ type: "text", val: numStr });
      }
      lastIdx = match.index + numStr.length;
    }
    if (lastIdx < raw.length) tokens.push({ type: "text", val: raw.slice(lastIdx) });
    if (!tokens.some(t => t.type === "num" && t.target > 0)) return;

    const duration = 640;
    const t0 = performance.now();
    const renderFrame = (now) => {
      const progress = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = tokens.map(tok => {
        if (tok.type === "text") return tok.val;
        const current = tok.target * eased;
        const rounded = tok.decimals > 0
          ? current.toFixed(tok.decimals)
          : String(Math.round(current));
        if (!tok.hasComma) return rounded;
        const [intPart, frac] = rounded.split(".");
        return Number(intPart).toLocaleString("en-US") + (frac !== undefined ? "." + frac : "");
      }).join("");
      if (progress < 1) {
        const id = requestAnimationFrame(renderFrame);
        activeRafs.push(id);
      } else {
        el.textContent = raw;
      }
    };
    const id = requestAnimationFrame(renderFrame);
    activeRafs.push(id);
  }

  function mount(mainEl, { page = "", isRouteChange = false } = {}) {
    ensureScrollListener();
    cleanup();
    updateScrollEffects();

    const changedRoute = isRouteChange || page !== lastPage;
    lastPage = page;

    if (!mainEl || !changedRoute || prefersReduced() || typeof IntersectionObserver === "undefined") {
      return;
    }

    // #7 Count Up (KPI stats + banner progress bar scaleX)
    const countTargets = [...mainEl.querySelectorAll(
      ".banner-mini-stat strong, .banner-stat-pct, .income-stats strong, .ed-stat-strip strong, .fb-stat strong"
    )];
    const barWraps = [...mainEl.querySelectorAll(".banner-mini-bar")];
    barWraps.forEach(wrap => {
      const fill = wrap.querySelector("i");
      if (fill) fill.classList.add("sa-bar-grow");
    });

    if (countTargets.length || barWraps.length) {
      const countObs = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          countObs.unobserve(entry.target);
          if (entry.target.classList.contains("banner-mini-bar")) {
            const fill = entry.target.querySelector("i");
            if (fill) {
              requestAnimationFrame(() => fill.classList.add("is-grown"));
            }
          } else {
            runCountUp(entry.target);
          }
        });
      }, { threshold: 0.1 });
      countTargets.forEach(el => countObs.observe(el));
      barWraps.forEach(el => countObs.observe(el));
      activeObservers.push(countObs);
    }

    // #2 Blur In (scroll-reveal list cards, once per route visit)
    const blurTargets = [...mainEl.querySelectorAll(
      ".job-card, .tutor-card, .application-card, .work-job-card, .tt2d-tool-card, .fb-acc"
    )];
    if (blurTargets.length) {
      const blurObs = new IntersectionObserver(entries => {
        let batchIdx = 0;
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          blurObs.unobserve(el);
          const delay = Math.min(batchIdx, 5) * 42;
          batchIdx += 1;
          el.style.transitionDelay = delay + "ms";
          el.classList.add("is-revealed");
          const clearId = setTimeout(() => {
            el.classList.remove("sa-blur-item", "is-revealed");
            el.style.transitionDelay = "";
          }, 520 + delay);
          activeTimers.push(clearId);
        });
      }, { threshold: 0.05, rootMargin: "0px 0px -16px 0px" });

      blurTargets.forEach(el => {
        el.classList.add("sa-blur-item");
        blurObs.observe(el);
      });
      activeObservers.push(blurObs);
    }

    // #8 Mask Reveal (editorial portfolio & featured visual cards)
    const maskTargets = [...mainEl.querySelectorAll(
      ".ed-sidebar, .ed-main, .fb-head-card, .job-detail-photo, .landing-visual-card"
    )];
    if (maskTargets.length) {
      const maskObs = new IntersectionObserver(entries => {
        let idx = 0;
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          maskObs.unobserve(el);
          const delay = Math.min(idx, 3) * 65;
          idx += 1;
          el.style.transitionDelay = delay + "ms";
          el.classList.add("is-revealed");
          const settleId = setTimeout(() => {
            el.classList.remove("sa-mask-item", "is-revealed");
            el.style.transitionDelay = "";
          }, 620 + delay);
          activeTimers.push(settleId);
        });
      }, { threshold: 0.06 });

      maskTargets.forEach(el => {
        el.classList.add("sa-mask-item");
        maskObs.observe(el);
      });
      activeObservers.push(maskObs);
    }

    // Failsafe: never leave any element hidden if observer hasn't fired for visible items
    const failsafeId = setTimeout(() => {
      mainEl.querySelectorAll(".sa-blur-item, .sa-mask-item").forEach(el => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 60) {
          el.classList.add("is-revealed");
        }
      });
      mainEl.querySelectorAll(".sa-bar-grow:not(.is-grown)").forEach(el => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 60) el.classList.add("is-grown");
      });
    }, 900);
    activeTimers.push(failsafeId);
  }

  root.HappiUScrollAnim = { mount };
})(typeof globalThis !== "undefined" ? globalThis : this);
