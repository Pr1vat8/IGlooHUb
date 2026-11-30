(() => {
  const shell = document.querySelector('.editor-shell');
  const workspace = document.querySelector('.canvas-workspace');
  const frame = document.querySelector('.canvas-frame');
  const toolbar = document.querySelector('.canvas-toolbar');
  if (!workspace || !frame) return;

  const MIN_ZOOM = 0.25;
  const MAX_ZOOM = 4.0;
  let zoom = 1;
  let rafId = 0;

  // Inject compact zoom controls into .canvas-toolbar
  let readoutBtn = null;
  if (toolbar) {
    const group = document.createElement('div');
    group.className = 'zoom-controls';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Canvas zoom');

    const outBtn = document.createElement('button');
    outBtn.type = 'button';
    outBtn.className = 'zoom-btn';
    outBtn.textContent = '−';
    outBtn.title = 'Zoom out (Ctrl + Scroll or Ctrl + -)';
    outBtn.addEventListener('click', () => setZoom(zoom / 1.2));

    readoutBtn = document.createElement('button');
    readoutBtn.type = 'button';
    readoutBtn.className = 'zoom-btn zoom-readout';
    readoutBtn.textContent = 'Fit';
    readoutBtn.title = 'Reset zoom to Fit (Ctrl + 0)';
    readoutBtn.addEventListener('click', () => setZoom(1));

    const inBtn = document.createElement('button');
    inBtn.type = 'button';
    inBtn.className = 'zoom-btn';
    inBtn.textContent = '+';
    inBtn.title = 'Zoom in (Ctrl + Scroll or Ctrl + +)';
    inBtn.addEventListener('click', () => setZoom(zoom * 1.2));

    group.append(outBtn, readoutBtn, inBtn);
    const playBtn = toolbar.querySelector('#play');
    if (playBtn) toolbar.insertBefore(group, playBtn);
    else toolbar.appendChild(group);
  }

  function clampZoom(value) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
    return Math.abs(clamped - 1) < 0.03 ? 1 : Math.round(clamped * 100) / 100;
  }

  function getFitSize() {
    const style = getComputedStyle(workspace);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const availW = Math.max(160, workspace.clientWidth - padX);
    const availH = Math.max(90, workspace.clientHeight - padY);
    const fitW = Math.min(availW, availH * (16 / 9));
    return { w: fitW, h: fitW * (9 / 16) };
  }

  function applySize(anchorClientX, anchorClientY) {
    const { w: fitW, h: fitH } = getFitSize();
    const prevW = frame.offsetWidth || fitW;
    const prevH = frame.offsetHeight || fitH;
    const nextW = Math.max(120, Math.round(fitW * zoom));
    const nextH = Math.max(68, Math.round(fitH * zoom));

    let relX = 0.5;
    let relY = 0.5;
    let offsetX = workspace.clientWidth / 2;
    let offsetY = workspace.clientHeight / 2;

    if (typeof anchorClientX === 'number' && typeof anchorClientY === 'number') {
      const wsRect = workspace.getBoundingClientRect();
      const frRect = frame.getBoundingClientRect();
      offsetX = anchorClientX - wsRect.left;
      offsetY = anchorClientY - wsRect.top;
      if (frRect.width > 0 && frRect.height > 0) {
        relX = Math.max(0, Math.min(1, (anchorClientX - frRect.left) / frRect.width));
        relY = Math.max(0, Math.min(1, (anchorClientY - frRect.top) / frRect.height));
      }
    }

    frame.style.width = `${nextW}px`;
    frame.style.height = `${nextH}px`;
    workspace.classList.toggle('is-zoomed', zoom > 1.01);

    if (readoutBtn) {
      readoutBtn.textContent = zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`;
    }

    if (zoom > 1 && prevW > 0 && prevH > 0) {
      const style = getComputedStyle(workspace);
      const padLeft = parseFloat(style.paddingLeft) || 0;
      const padTop = parseFloat(style.paddingTop) || 0;
      const targetLeft = padLeft + relX * nextW - offsetX;
      const targetTop = padTop + relY * nextH - offsetY;
      workspace.scrollLeft = Math.max(0, targetLeft);
      workspace.scrollTop = Math.max(0, targetTop);
    } else if (zoom <= 1) {
      workspace.scrollLeft = 0;
      workspace.scrollTop = 0;
    }
  }

  function setZoom(next, anchorClientX, anchorClientY) {
    zoom = clampZoom(next);
    applySize(anchorClientX, anchorClientY);
  }

  function scheduleResize() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      applySize();
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(scheduleResize).observe(workspace);
  }
  window.addEventListener('resize', scheduleResize);
  scheduleResize();

  // Ctrl + Scrollwheel (or Meta/trackpad pinch) zoom over canvas workspace
  workspace.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom(zoom * factor, event.clientX, event.clientY);
  }, { passive: false });

  // Receive forwarded Ctrl+Scrollwheel / pinch / keyboard zoom from inside canvas iframe
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'vct-canvas-zoom') return;
    if (msg.action === 'in') {
      setZoom(zoom * 1.2);
    } else if (msg.action === 'out') {
      setZoom(zoom / 1.2);
    } else if (msg.action === 'fit') {
      setZoom(1);
    } else if (typeof msg.scaleFactor === 'number') {
      const frRect = frame.getBoundingClientRect();
      const cx = typeof msg.clientX === 'number' ? frRect.left + msg.clientX : undefined;
      const cy = typeof msg.clientY === 'number' ? frRect.top + msg.clientY : undefined;
      setZoom(zoom * msg.scaleFactor, cx, cy);
    } else if (typeof msg.deltaY === 'number') {
      const factor = msg.deltaY < 0 ? 1.12 : 1 / 1.12;
      const frRect = frame.getBoundingClientRect();
      const cx = typeof msg.clientX === 'number' ? frRect.left + msg.clientX : undefined;
      const cy = typeof msg.clientY === 'number' ? frRect.top + msg.clientY : undefined;
      setZoom(zoom * factor, cx, cy);
    }
  });

  // Keyboard shortcuts for canvas zoom (Ctrl/Cmd +, -, 0)
  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      setZoom(zoom * 1.2);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      setZoom(zoom / 1.2);
    } else if (event.key === '0') {
      event.preventDefault();
      setZoom(1);
    }
  });

  // Middle-mouse drag panning when zoomed in
  let panState = null;
  workspace.addEventListener('pointerdown', (event) => {
    if (event.button !== 1 || zoom <= 1) return;
    event.preventDefault();
    panState = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      sl: workspace.scrollLeft,
      st: workspace.scrollTop
    };
    workspace.setPointerCapture(event.pointerId);
    workspace.classList.add('is-panning');
  });
  workspace.addEventListener('pointermove', (event) => {
    if (!panState || event.pointerId !== panState.id) return;
    workspace.scrollLeft = panState.sl - (event.clientX - panState.x);
    workspace.scrollTop = panState.st - (event.clientY - panState.y);
  });
  const endPan = () => {
    if (!panState) return;
    panState = null;
    workspace.classList.remove('is-panning');
  };
  workspace.addEventListener('pointerup', endPan);
  workspace.addEventListener('pointercancel', endPan);

  // Two-finger touch pinch-to-zoom on workspace background
  let pinchDist = 0;
  let pinchStartZoom = 1;
  workspace.addEventListener('touchstart', (event) => {
    if (event.touches.length === 2) {
      const dx = event.touches[0].clientX - event.touches[1].clientX;
      const dy = event.touches[0].clientY - event.touches[1].clientY;
      pinchDist = Math.hypot(dx, dy);
      pinchStartZoom = zoom;
    }
  }, { passive: true });
  workspace.addEventListener('touchmove', (event) => {
    if (event.touches.length === 2 && pinchDist > 0) {
      event.preventDefault();
      const dx = event.touches[0].clientX - event.touches[1].clientX;
      const dy = event.touches[0].clientY - event.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      const midY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
      setZoom(pinchStartZoom * (dist / pinchDist), midX, midY);
    }
  }, { passive: false });
  workspace.addEventListener('touchend', () => {
    pinchDist = 0;
  }, { passive: true });

  // Mobile / compact screen panel switcher (Properties | Layers | Both)
  if (shell) {
    const canvasArea = shell.querySelector('.canvas-area');
    const bar = document.createElement('div');
    bar.className = 'mobile-panel-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Editor panels');

    const modes = [
      { id: 'inspector', label: 'Properties' },
      { id: 'layers', label: 'Layers' },
      { id: 'all', label: 'Show Both' }
    ];
    const buttons = modes.map((mode) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mobile-tab-btn';
      btn.dataset.mode = mode.id;
      btn.textContent = mode.label;
      btn.addEventListener('click', () => setMobileTab(mode.id));
      bar.appendChild(btn);
      return btn;
    });

    function setMobileTab(mode) {
      shell.dataset.mobileTab = mode;
      buttons.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
      scheduleResize();
    }

    if (canvasArea) {
      canvasArea.insertAdjacentElement('afterend', bar);
    }
    setMobileTab(window.innerWidth <= 640 ? 'inspector' : 'all');
  }
})();
