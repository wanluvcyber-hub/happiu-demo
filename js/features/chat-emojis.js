(function () {
  const STICKERS = {
    hi:     { ico: "🐘", label: "สวัสดีครับ/ค่ะ!", sub: "ช้างน้อยมอนอทักทาย", bg: "linear-gradient(135deg,#fff0df,#ffe0be)", ink: "#9a3412" },
    ready:  { ico: "✅", label: "พร้อมเข้ากะ!",    sub: "จัดเต็มไม่สายแน่นอน", bg: "linear-gradient(135deg,#e2faef,#c2f3dc)", ink: "#065f46" },
    thanks: { ico: "🌸", label: "ขอบคุณมากครับ!",  sub: "ดอกเสลา มอนอ",        bg: "linear-gradient(135deg,#f3eaff,#e5d4ff)", ink: "#5b21b6" },
    coffee: { ico: "☕", label: "พักเติมพลังแป๊บ",  sub: "คาเฟ่หน้ามอ",         bg: "linear-gradient(135deg,#fff5d6,#ffe5a3)", ink: "#92400e" },
    omw:    { ico: "🛵", label: "กำลังรีบไปครับ!",  sub: "ถึงหน้ามอใน 5 นาที",   bg: "linear-gradient(135deg,#e6f2ff,#cde4ff)", ink: "#1e40af" },
    fire:   { ico: "🔥", label: "ลุยเต็มที่!",      sub: "ไฟแรงพร้อมทำงาน",     bg: "linear-gradient(135deg,#ffece2,#ffd0ba)", ink: "#b91c1c" },
    study:  { ico: "📚", label: "ติดสอบแป๊บนะ",    sub: "โหมดนิสิต มน.",        bg: "linear-gradient(135deg,#eef2ff,#dbe4ff)", ink: "#3730a3" },
    ok:     { ico: "🎉", label: "รับทราบเรียบร้อย!", sub: "เจอกันตามนัดครับ",    bg: "linear-gradient(135deg,#ecfdf5,#fef3c7)", ink: "#047857" }
  };

  const TABS = [
    { id: "stickers", label: "สติ๊กเกอร์" },
    { id: "faces", label: "หน้ายิ้ม", items: ["😊","😄","😁","😆","🥰","😍","🤩","😎","🥳","🤗","😇","🥹","😅","😂","🤣","😉","😌","🫡","🙌","👏","👍","👌","🤝","🙏"] },
    { id: "work",  label: "ทำงาน",    items: ["💼","💻","📱","📅","⏰","✅","📌","📝","📊","🎓","📚","✏️","☕","🧋","🍔","🛵","🏪","🏛️","💸","💰","🧾","🏆","⭐","🔥"] },
    { id: "cute",  label: "มอนอ",     items: ["🐘","🌸","💜","🧡","✨","🌟","💫","🎉","🎊","🎈","❤️","💛","💚","💙","🤍","🫶","✌️","🤟","🐾","🐱","🐶","🌈","🍀","🎵"] }
  ];

  const QUICK = ["👋","😊","🙏","👍","🔥","🐘","🌸"];
  let activeTab = "stickers";

  function burst(anchorEl, char) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = anchorEl ? anchorEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight - 100, width: 20 };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top;
    const chars = [char || "✨", "✨", "🌸"];
    chars.forEach((c, i) => {
      const el = document.createElement("span");
      el.className = "chat-burst-particle";
      el.setAttribute("aria-hidden", "true");
      el.textContent = c;
      el.style.left = (cx + (i - 1) * 14) + "px";
      el.style.top = cy + "px";
      el.style.setProperty("--bx", ((i - 1) * 28 + (Math.random() * 14 - 7)).toFixed(0) + "px");
      el.style.setProperty("--by", (-58 - Math.random() * 34).toFixed(0) + "px");
      el.style.setProperty("--br", ((i - 1) * 22).toFixed(0) + "deg");
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 900);
    });
  }

  function renderPanelBody(tabId) {
    if (tabId === "stickers") {
      return '<div class="chat-sticker-grid">' + Object.entries(STICKERS).map(([id, st]) =>
        '<button type="button" class="chat-sticker-pick" data-chat-sticker="' + id + '" style="background:' + st.bg + '">' +
          '<span class="st-ico" aria-hidden="true">' + st.ico + '</span>' +
          '<span class="st-lbl" style="color:' + st.ink + '">' + st.label + '<span class="st-sub">' + st.sub + '</span></span>' +
        '</button>'
      ).join("") + '</div>';
    }
    const tab = TABS.find(t => t.id === tabId) || TABS[1];
    return '<div class="chat-emoji-grid">' + tab.items.map(em =>
      '<button type="button" class="chat-emoji-item" data-chat-emoji="' + em + '" aria-label="แทรกอีโมจิ ' + em + '">' + em + '</button>'
    ).join("") + '</div>';
  }

  function isJumboEmoji(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || trimmed.length > 16) return false;
    const stripped = trimmed.replace(/[\s\uFE0F\u200D]/g, "");
    if (!stripped) return false;
    return !/[A-Za-z0-9\u0E00-\u0E7F]/.test(stripped) && [...stripped].length <= 5;
  }

  window.__happiuChatEmoji = {
    renderQuickBar() {
      return '<div class="chat-quick-emojis" role="group" aria-label="สติ๊กเกอร์และอีโมจิส่งด่วน">' +
        '<span class="quick-label">ส่งด่วน:</span>' +
        QUICK.map(em => '<button type="button" class="chat-quick-btn" data-chat-quick-send="' + em + '" aria-label="ส่งอีโมจิ ' + em + ' ทันที" title="กดเพื่อส่ง ' + em + ' ทันที">' + em + '</button>').join("") +
        '<button type="button" class="chat-quick-btn is-sticker-shortcut" data-chat-sticker="hi" aria-label="ส่งสติ๊กเกอร์สวัสดีทันที" title="ส่งสติ๊กเกอร์สวัสดีทันที">🐘 สวัสดี</button>' +
        '<button type="button" class="chat-quick-btn is-sticker-shortcut" data-chat-sticker="ready" aria-label="ส่งสติ๊กเกอร์พร้อมเข้างานทันที" title="ส่งสติ๊กเกอร์พร้อมทำงานทันที">✅ พร้อมเข้างาน</button>' +
        '<button type="button" class="chat-quick-btn is-sticker-shortcut" data-open-stickers>ทั้งหมด</button>' +
      '</div>';
    },
    renderPicker() {
      return '<details class="chat-emoji-menu">' +
        '<summary class="chat-emoji-trigger" aria-expanded="false" aria-controls="chat-emoji-popup" aria-label="เลือกอีโมจิและสติ๊กเกอร์" title="อีโมจิและสติ๊กเกอร์">😊</summary>' +
        '<div id="chat-emoji-popup" class="chat-emoji-popup" role="dialog" aria-label="ชุดอีโมจิและสติ๊กเกอร์ HappiU">' +
          '<div class="chat-emoji-tabs" role="tablist" aria-label="หมวดอีโมจิและสติ๊กเกอร์">' +
            TABS.map(t => {
              const isSel = t.id === activeTab;
              return '<button type="button" id="chat-emoji-tab-' + t.id + '" class="chat-emoji-tab" role="tab" data-emoji-tab="' + t.id + '" aria-selected="' + isSel + '" aria-controls="chat-emoji-tabpanel" tabindex="' + (isSel ? 0 : -1) + '">' + t.label + '</button>';
            }).join("") +
          '</div>' +
          '<div id="chat-emoji-tabpanel" data-emoji-body role="tabpanel" aria-labelledby="chat-emoji-tab-' + activeTab + '">' + renderPanelBody(activeTab) + '</div>' +
        '</div>' +
      '</details>';
    },
    renderBubble(text, fallbackChatText) {
      const m = String(text || "").trim().match(/^\[sticker:([a-z-]+)\]$/);
      if (m && STICKERS[m[1]]) {
        const st = STICKERS[m[1]];
        return '<div class="chat-sticker-bubble" style="background:' + st.bg + ';color:' + st.ink + '">' +
          '<span class="st-art" aria-hidden="true">' + st.ico + '</span>' +
          '<span class="st-text"><strong>' + st.label + '</strong><span>' + st.sub + '</span></span>' +
        '</div>';
      }
      if (isJumboEmoji(text)) {
        return '<p class="chat-message-text is-jumbo-emoji">' + fallbackChatText(text) + '</p>';
      }
      return '<p class="chat-message-text">' + fallbackChatText(text) + '</p>';
    }
  };

  function activateEmojiTab(popup, tabId, focusTab = false) {
    if (!popup || !tabId) return;
    activeTab = tabId;
    popup.querySelectorAll("[data-emoji-tab]").forEach(btn => {
      const isSel = btn.getAttribute("data-emoji-tab") === tabId;
      btn.setAttribute("aria-selected", isSel ? "true" : "false");
      btn.tabIndex = isSel ? 0 : -1;
      if (isSel && focusTab) btn.focus();
    });
    const body = popup.querySelector("[data-emoji-body]");
    if (body) {
      body.setAttribute("aria-labelledby", "chat-emoji-tab-" + tabId);
      body.innerHTML = renderPanelBody(tabId);
    }
  }

  function dispatchQuickSend(targetEl, form, text) {
    if (!text) return;
    const host = form || document;
    host.dispatchEvent(new CustomEvent("happiu:chat-quick-send", {
      bubbles: true,
      detail: { text, form, trigger: targetEl }
    }));
  }

  document.addEventListener("toggle", (e) => {
    const menu = e.target;
    if (!(menu instanceof HTMLElement) || !menu.matches(".chat-emoji-menu")) return;
    const summary = menu.querySelector("summary.chat-emoji-trigger");
    if (summary) summary.setAttribute("aria-expanded", menu.open ? "true" : "false");
    if (menu.open) {
      const popup = menu.querySelector(".chat-emoji-popup");
      if (popup) {
        requestAnimationFrame(() => {
          const target = popup.querySelector('[role="tab"][aria-selected="true"]') || popup.querySelector("button");
          target?.focus();
        });
      }
    } else if (menu.contains(document.activeElement) && document.activeElement !== summary) {
      summary?.focus();
    }
  }, true);

  document.addEventListener("keydown", (e) => {
    const menu = e.target instanceof Element ? e.target.closest(".chat-emoji-menu[open]") : null;
    if (!menu) return;
    const popup = menu.querySelector(".chat-emoji-popup");
    const summary = menu.querySelector("summary.chat-emoji-trigger");

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      menu.open = false;
      summary?.focus();
      return;
    }

    const tabBtn = e.target.closest("[data-emoji-tab]");
    if (tabBtn && popup) {
      const tabs = [...popup.querySelectorAll("[data-emoji-tab]")];
      const curIdx = tabs.indexOf(tabBtn);
      if (curIdx >= 0) {
        let nextIdx = -1;
        if (e.key === "ArrowRight") nextIdx = (curIdx + 1) % tabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = tabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          activateEmojiTab(popup, tabs[nextIdx].getAttribute("data-emoji-tab"), true);
          return;
        }
      }
    }

    if (e.key === "Tab" && popup && popup.contains(e.target)) {
      const focusables = [...popup.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-emoji-tab]");
    if (tabBtn) {
      const popup = tabBtn.closest(".chat-emoji-popup");
      activateEmojiTab(popup, tabBtn.getAttribute("data-emoji-tab"), false);
      return;
    }

    const openSt = e.target.closest("[data-open-stickers]");
    if (openSt) {
      const form = openSt.closest("form.chat-composer");
      const menu = form && form.querySelector(".chat-emoji-menu");
      if (menu) {
        menu.open = !menu.open;
        if (menu.open) {
          const popup = menu.querySelector(".chat-emoji-popup");
          activateEmojiTab(popup, "stickers", false);
        }
      }
      return;
    }

    const quickSendBtn = e.target.closest("[data-chat-quick-send]");
    if (quickSendBtn) {
      const em = quickSendBtn.getAttribute("data-chat-quick-send");
      const form = quickSendBtn.closest("form.chat-composer");
      burst(quickSendBtn, em);
      dispatchQuickSend(quickSendBtn, form, em);
      return;
    }

    const emBtn = e.target.closest("[data-chat-emoji]");
    if (emBtn) {
      const em = emBtn.getAttribute("data-chat-emoji");
      const form = emBtn.closest("form.chat-composer");
      const ta = form && form.querySelector('textarea[name="message"]');
      if (ta) {
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, start) + em + ta.value.slice(end);
        const pos = start + em.length;
        ta.focus();
        if (ta.setSelectionRange) ta.setSelectionRange(pos, pos);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
      burst(emBtn, em);
      return;
    }

    const stBtn = e.target.closest("[data-chat-sticker]");
    if (stBtn) {
      const id = stBtn.getAttribute("data-chat-sticker");
      const st = STICKERS[id];
      const form = stBtn.closest("form.chat-composer");
      const menu = form && form.querySelector(".chat-emoji-menu");
      if (menu) menu.open = false;
      burst(stBtn, st ? st.ico : "🐘");
      if (id && st) {
        dispatchQuickSend(stBtn, form, "[sticker:" + id + "]");
      }
      return;
    }

    const openMenu = document.querySelector(".chat-emoji-menu[open]");
    if (openMenu && !openMenu.contains(e.target) && !e.target.closest("[data-open-stickers]")) {
      openMenu.open = false;
    }
  });
})();
