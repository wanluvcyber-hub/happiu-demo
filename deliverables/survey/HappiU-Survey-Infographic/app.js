(() => {
  const params = new URLSearchParams(window.location.search);
  const isExportMode = params.get("export") === "1";
  const requestedSlide = Number(params.get("slide")) || 1;

  const modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
  const navPills = Array.from(document.querySelectorAll(".slide-nav-pill"));
  const slideViewports = Array.from(document.querySelectorAll(".slide-viewport"));
  const cardToolbars = Array.from(document.querySelectorAll(".slide-card-toolbar"));
  const slideRail = document.getElementById("slideRail");
  const downloadCurrentBtn = document.getElementById("downloadCurrentBtn");
  const downloadCurrentLabel = document.getElementById("downloadCurrentLabel");
  const printPdfBtn = document.getElementById("printPdfBtn");
  const topbar = document.querySelector(".studio-topbar");

  let currentMode = params.get("mode") || "single"; // 'summary' | 'single' | 'all'
  let activeSlide = Math.min(Math.max(requestedSlide, 1), slideViewports.length);

  if (isExportMode) {
    document.body.classList.add("export-mode");
    document.documentElement.style.setProperty("--slide-scale", "1");
    slideViewports.forEach((vp) => {
      const id = Number(vp.dataset.slideId);
      vp.hidden = id !== activeSlide;
    });
    return;
  }

  function computeScale() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (currentMode === "all") {
      const widthScale = (vw - 56) / 1920;
      const scale = Math.max(0.18, Math.min(0.84, widthScale));
      document.documentElement.style.setProperty("--slide-scale", scale.toFixed(4));
      return;
    }

    const topbarH = topbar ? topbar.offsetHeight : 66;
    const railH = slideRail && !slideRail.hidden ? slideRail.offsetHeight : 0;
    const availW = Math.max(300, vw - 48);
    const availH = Math.max(240, vh - topbarH - railH - 56);
    const scale = Math.max(0.18, Math.min(1, availW / 1920, availH / 1080));
    document.documentElement.style.setProperty("--slide-scale", scale.toFixed(4));
  }

  function updateDownloadAction(slideNum) {
    const vp = slideViewports.find((el) => Number(el.dataset.slideId) === slideNum);
    if (!vp || !downloadCurrentBtn) return;
    downloadCurrentBtn.href = vp.dataset.exportFile;
    downloadCurrentBtn.setAttribute("download", vp.dataset.downloadName);
    if (downloadCurrentLabel) {
      downloadCurrentLabel.textContent = `โหลด PNG แผ่นที่ ${slideNum} (ชัดระดับ 4K)`;
    }
  }

  function renderState() {
    modeBtns.forEach((btn) => {
      btn.setAttribute("aria-selected", String(btn.dataset.mode === currentMode));
    });

    if (currentMode === "summary") {
      activeSlide = 1;
      if (slideRail) slideRail.hidden = true;
      slideViewports.forEach((vp) => {
        vp.hidden = Number(vp.dataset.slideId) !== 1;
      });
      cardToolbars.forEach((tb) => {
        tb.hidden = true;
      });
      updateDownloadAction(1);
    } else if (currentMode === "single") {
      if (slideRail) slideRail.hidden = false;
      slideViewports.forEach((vp) => {
        vp.hidden = Number(vp.dataset.slideId) !== activeSlide;
      });
      cardToolbars.forEach((tb) => {
        tb.hidden = true;
      });
      navPills.forEach((pill) => {
        pill.setAttribute("aria-current", String(Number(pill.dataset.slide) === activeSlide));
      });
      updateDownloadAction(activeSlide);
    } else {
      if (slideRail) slideRail.hidden = true;
      slideViewports.forEach((vp) => {
        vp.hidden = false;
      });
      cardToolbars.forEach((tb) => {
        tb.hidden = false;
      });
      updateDownloadAction(activeSlide);
    }

    computeScale();
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentMode = btn.dataset.mode;
      renderState();
    });
  });

  navPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeSlide = Number(pill.dataset.slide);
      currentMode = "single";
      renderState();
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (currentMode === "all") return;

    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      currentMode = "single";
      activeSlide = activeSlide < slideViewports.length ? activeSlide + 1 : 1;
      renderState();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      currentMode = "single";
      activeSlide = activeSlide > 1 ? activeSlide - 1 : slideViewports.length;
      renderState();
    } else if (/^[1-5]$/.test(e.key)) {
      currentMode = "single";
      activeSlide = Number(e.key);
      renderState();
    }
  });

  if (printPdfBtn) {
    printPdfBtn.addEventListener("click", () => {
      window.print();
    });
  }

  window.addEventListener("beforeprint", () => {
    if (currentMode !== "summary") {
      slideViewports.forEach((vp) => {
        vp.hidden = false;
      });
    }
  });

  window.addEventListener("afterprint", () => {
    renderState();
  });

  window.addEventListener("resize", computeScale);
  renderState();
})();
