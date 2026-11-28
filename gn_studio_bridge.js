/* gn_studio_bridge.js — Bridges compiled Blender Geometry Nodes ES modules into Vista Studio Shell (Babylon.js 7)
 * Zero Blender server at runtime. Renders 1:1 Blender GN panels/controls from SCHEMA, wires ALL shader-driven
 * attributes (Spectra, Decoration Area, Substrate, Cassette Color, Color Grid, Tint), and evaluates buildMesh(params) live.
 */
(function (global) {
  'use strict';

  function linToSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
  function srgbToLin(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function rgbaToHex(arr) {
    const r = Math.round(linToSrgb(arr[0] ?? 0.8) * 255);
    const g = Math.round(linToSrgb(arr[1] ?? 0.8) * 255);
    const b = Math.round(linToSrgb(arr[2] ?? 0.8) * 255);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function hexToRgba(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#cccccc');
    if (!m) return [0.8, 0.8, 0.8, 1.0];
    return [
      srgbToLin(parseInt(m[1], 16) / 255),
      srgbToLin(parseInt(m[2], 16) / 255),
      srgbToLin(parseInt(m[3], 16) / 255),
      1.0,
    ];
  }

  // Convert Blender Z-up (x, y, z) -> Babylon Right-Handed Y-up (x, z, -y)
  function convertZUpToYUp(posArr) {
    const out = new Float32Array(posArr.length);
    for (let i = 0; i < posArr.length; i += 3) {
      out[i]     =  posArr[i];
      out[i + 1] =  posArr[i + 2];
      out[i + 2] = -posArr[i + 1];
    }
    return out;
  }

  function computeSmoothNormals(positions, indices) {
    const normals = new Float32Array(positions.length);
    BABYLON.VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
    return normals;
  }

  function getOrCreateMaterial(scene, matName, matCache) {
    const key = matName || 'Default';
    if (matCache[key]) return matCache[key];

    const m = new BABYLON.PBRMaterial(key, scene);
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    m.directIntensity = 1.55;
    m.environmentIntensity = 1.05;
    m.useRadianceOcclusion = true;
    m.useHorizonOcclusion = true;
    const low = key.toLowerCase();

    if (low.includes('tablecloth_blank') || low.includes('unprinted')) {
      // Unprinted fabric region (e.g. Limited Printing outside Front Drop)
      m.albedoColor = new BABYLON.Color3(0.92, 0.92, 0.90);
      m.metallic = 0.0;
      m.roughness = 0.92;
      m.sheen.isEnabled = true;
      m.sheen.intensity = 0.30;
      m.sheen.roughness = 0.70;
      m._isTableclothBlank = true;
      m._isHoldout = true;
    } else if (low.includes('tablecloth') || low.includes('cloth') || low.includes('runner')) {
      m.albedoColor = low.includes('runner')
        ? new BABYLON.Color3(0.08, 0.14, 0.30)
        : new BABYLON.Color3(1.0, 1.0, 1.0);
      m.metallic = 0.0;
      m.roughness = 0.90;
      m.sheen.isEnabled = true;
      m.sheen.intensity = 0.32;
      m.sheen.roughness = 0.68;
      m.sheen.color = new BABYLON.Color3(1, 1, 1);
      m._isPrintable = !low.includes('runner');
      m._isRunner = low.includes('runner');
      m._isFrontPrint = !low.includes('runner');
    } else if (low.includes('outside_material') || low.includes('back_print') || low.includes('banner') || low.includes('print')) {
      m.albedoColor = new BABYLON.Color3(1.0, 1.0, 1.0);
      m.metallic = 0.0;
      m.roughness = 0.48;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.08;
      m.clearCoat.roughness = 0.42;
      m._isPrintable = true;
      m._isBackPrint = low.includes('back_print');
      m._isFrontPrint = !m._isBackPrint;
    } else if (low.includes('greyback') || low.includes('inside') || low.includes('edge') || low.includes('holdout')) {
      m.albedoColor = low.includes('greyback')
        ? new BABYLON.Color3(0.28, 0.29, 0.31)
        : new BABYLON.Color3(0.14, 0.15, 0.17);
      m.metallic = 0.0;
      m.roughness = 0.85;
      m._isGreyback = low.includes('greyback');
      m._isHoldout = true;
    } else if (low.includes('chrome')) {
      m.albedoColor = new BABYLON.Color3(0.90, 0.91, 0.93);
      m.metallic = 0.96;
      m.roughness = 0.14;
      m._isHoldout = true;
    } else if (low.includes('aluminium') || low.includes('aluminum') || low.includes('satincap') || low.includes('metal_frame')) {
      m.albedoColor = low.includes('frame')
        ? new BABYLON.Color3(0.22, 0.23, 0.25)
        : new BABYLON.Color3(0.78, 0.80, 0.83);
      m.metallic = 0.86;
      m.roughness = low.includes('satincap') ? 0.34 : 0.26;
      m._isCassetteMetal = low.includes('aluminium') || low.includes('aluminum') || low.includes('satincap');
      m._isHoldout = true;
    } else if (low.includes('abs') || low.includes('plastic')) {
      m.albedoColor = low.includes('grey')
        ? new BABYLON.Color3(0.32, 0.34, 0.37)
        : new BABYLON.Color3(0.08, 0.085, 0.095);
      m.metallic = 0.0;
      m.roughness = 0.44;
      m._isHoldout = true;
    } else {
      m.albedoColor = new BABYLON.Color3(0.84, 0.86, 0.88);
      m.metallic = 0.0;
      m.roughness = 0.65;
    }

    matCache[key] = m;
    return m;
  }

  function makeDefaultArtworkTexture(scene, title, subtitle, theme) {
    const dt = new BABYLON.DynamicTexture('defaultArtTex', { width: 1024, height: 1024 }, scene, true);
    const ctx = dt.getContext();
    if (theme === 'linen') {
      ctx.fillStyle = '#f3f2ee';
      ctx.fillRect(0, 0, 1024, 1024);
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.045)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 1024; i += 8) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.20)';
      ctx.lineWidth = 6;
      ctx.strokeRect(56, 56, 912, 912);
      ctx.fillStyle = '#0f294a';
      ctx.fillRect(422, 410, 180, 10);
      ctx.font = '700 68px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title || 'VISTA STUDIO', 512, 505);
      ctx.fillStyle = '#475569';
      ctx.font = '500 30px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(subtitle || '1:1 Compiled Blender Geometry Nodes', 512, 560);
      ctx.textAlign = 'left';
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, 1024);
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(0.58, '#eef4fb');
      grad.addColorStop(0.581, '#0f294a');
      grad.addColorStop(1, '#1e3a5f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 1024);

      ctx.strokeStyle = 'rgba(15,41,74,0.06)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= 1024; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 594); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, x); ctx.lineTo(1024, x); ctx.stroke();
      }
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(96, 170, 150, 14);
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 92px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(title || 'VISTA BANNER', 96, 300);
      ctx.fillStyle = '#334155';
      ctx.font = '500 38px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(subtitle || 'PRD-VTBJFOPH · Live Geometry Nodes', 96, 370);

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(96, 680, 120, 8);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 54px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('1:1 BLENDER MIRROR', 96, 765);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '400 32px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Zero Server · Real-Time Parametric Controls', 96, 825);
    }
    dt.update();
    return dt;
  }

  function sliderBounds(p, defVal, overrides, params) {
    if (overrides && overrides[p.identifier]) {
      const ov = typeof overrides[p.identifier] === 'function' ? overrides[p.identifier](params) : overrides[p.identifier];
      if (ov) return ov;
    }
    const isInt = p.type === 'NodeSocketInt';
    let mn = (typeof p.min === 'number' && Math.abs(p.min) < 1e4) ? p.min : null;
    let mx = (typeof p.max === 'number' && Math.abs(p.max) < 1e4) ? p.max : null;
    const d = Number(defVal) || 0;
    if (mn === null) mn = isInt ? 0 : (d < 0 ? d * 2 : 0);
    if (mx === null) {
      if (isInt) mx = Math.max(10, Math.round(d * 2) || 20);
      else if (p.subtype === 'FACTOR') mx = 1.0;
      else if (d > 5) mx = Math.ceil(d * 2.5);
      else if (d > 0.01) mx = +(d * 3).toFixed(4);
      else mx = 1.0;
    }
    if (mx <= mn) mx = mn + (isInt ? 10 : 1);
    const span = mx - mn;
    const step = isInt ? 1 : (span <= 0.02 ? 0.0001 : span <= 0.5 ? 0.005 : span <= 5 ? 0.01 : span <= 50 ? 0.1 : 1);
    return { mn, mx, step };
  }

  async function mountGNModule(opts) {
    const { studio, gnModule, partsUrl } = opts;
    const { scene, shadowGen, camera, ground, contactPlane, spectraUVMat, holdoutMat, wireMat } = studio.state;
    const SCHEMA = gnModule.SCHEMA;
    const loadingEl = document.getElementById('loading');

    if (partsUrl) {
      loadingEl.textContent = `Loading Blender CAD parts...`;
      loadingEl.classList.add('visible');
      const resp = await fetch(partsUrl);
      if (!resp.ok) throw new Error(`Failed to fetch parts: ${resp.status}`);
      const parts = await resp.json();
      for (const [name, p] of Object.entries(parts)) {
        gnModule.registerPart(name, {
          positions: p.positions,
          indices: p.indices,
          uvs: p.uvs || [],
          attrs: p.attrs || {},
          location: p.location || [0, 0, 0],
          rotation: p.rotation || [0, 0, 0],
          scale: p.scale || [1, 1, 1],
          mat: p.mat || null,
          normals: null,
        });
      }
    }

    const defaultParams = {};
    for (const p of SCHEMA.params) {
      if (p.default !== undefined && p.default !== null) {
        defaultParams[p.identifier] = Array.isArray(p.default) ? p.default.slice() : p.default;
      }
    }
    const params = JSON.parse(JSON.stringify(defaultParams));

    const sidebarBody = document.getElementById('gn-sidebar-body');
    const controlBindings = [];
    const bindingById = {};

    // Sync UI widgets when params are changed programmatically (e.g. clicking an unlock pill or Reset)
    function syncAllWidgets() {
      for (const b of controlBindings) {
        const v = params[b.id];
        if (b.type === 'select') b.el.value = v;
        else if (b.type === 'bool') b.el.checked = !!v;
        else if (b.type === 'color') b.el.value = rgbaToHex(Array.isArray(v) ? v : [0.85, 0.85, 0.85, 1]);
        else if (b.type === 'range') {
          const { mn, mx, step } = sliderBounds(b.schema, v, opts.sliderOverrides, params);
          b.el.min = String(mn); b.el.max = String(mx); b.el.step = String(step);
          b.el.value = String(v);
          if (b.numInput) {
            b.numInput.step = String(step);
            b.numInput.value = b.schema.type === 'NodeSocketInt' ? String(Math.round(v)) : Number(v).toFixed(step < 0.001 ? 4 : step < 0.1 ? 2 : 1);
          }
        }
      }
      refreshContextStates();
    }

    function refreshContextStates() {
      const rules = opts.controlRules || {};
      for (const b of controlBindings) {
        const rule = rules[b.id];
        if (!rule) continue;
        const active = rule.active(params);
        b.row.classList.toggle('ctrl-locked', !active);
        if (b.badgeEl) {
          b.badgeEl.style.display = active ? 'none' : 'inline-block';
        }
      }
    }

    function renderSidebar() {
      if (!sidebarBody) return;
      sidebarBody.innerHTML = '';

      const panelOrder = [];
      const panelMeta = {};
      const byPanel = new Map();
      const rootKey = '__ROOT__';

      for (const p of (SCHEMA.panels || [])) {
        if (!byPanel.has(p.name)) {
          byPanel.set(p.name, []);
          panelOrder.push(p.name);
          panelMeta[p.name] = p;
        }
      }
      const hiddenSockets = new Set(opts.hiddenSockets || []);
      for (const s of SCHEMA.params) {
        if (s.type === 'NodeSocketMaterial' || s.type === 'NodeSocketObject' || s.type === 'NodeSocketCollection') continue;
        if (hiddenSockets.has(s.identifier)) continue;
        const key = s.panel || rootKey;
        if (!byPanel.has(key)) {
          byPanel.set(key, []);
          if (key === rootKey) panelOrder.unshift(key);
          else panelOrder.push(key);
        }
        byPanel.get(key).push(s);
      }

      const rules = opts.controlRules || {};
      const shaderOnly = new Set(opts.shaderOnlySockets || []);

      let panelIdx = 0;
      for (const pname of panelOrder) {
        const list = byPanel.get(pname) || [];
        if (!list.length) continue;
        const meta = panelMeta[pname];
        const details = document.createElement('details');
        details.className = 'section';
        if (panelIdx < 2 || (meta && !meta.default_closed && panelIdx < 3)) details.open = true;
        panelIdx++;

        const summary = document.createElement('summary');
        summary.textContent = pname === rootKey ? 'Parameters' : pname;
        details.appendChild(summary);

        const content = document.createElement('div');
        content.className = 'section-content';

        for (const s of list) {
          const id = s.identifier;
          const curVal = params[id];
          const rule = rules[id];

          const makeBadge = () => {
            if (!rule) return null;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ctrl-lock-badge';
            b.textContent = rule.hint || 'Inactive';
            b.title = rule.unlock ? `Click to ${rule.hint}` : (rule.hint || '');
            if (rule.unlock) {
              b.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                rule.unlock(params);
                syncAllWidgets();
                rebuildNow(false);
              });
            }
            return b;
          };

          const triggerUpdate = (fast) => {
            refreshContextStates();
            if (opts.onParamChange) opts.onParamChange(id, params, { syncAllWidgets, studio });
            if (shaderOnly.has(id)) {
              applyMaterialOverrides();
            } else {
              scheduleRebuild(fast);
            }
          };

          if (s.type === 'NodeSocketMenu' && s.menu && s.menu.length) {
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            const top = document.createElement('div');
            top.className = 'ctrl-label';
            const sp = document.createElement('span'); sp.textContent = s.name;
            top.appendChild(sp);
            const badge = makeBadge();
            if (badge) top.appendChild(badge);
            row.appendChild(top);

            const sel = document.createElement('select');
            for (const item of s.menu) {
              const opt = document.createElement('option');
              opt.value = item; opt.textContent = item;
              if (curVal === item) opt.selected = true;
              sel.appendChild(opt);
            }
            sel.addEventListener('change', () => {
              params[id] = sel.value;
              triggerUpdate(false);
            });
            row.appendChild(sel);
            content.appendChild(row);
            const rec = { id, el: sel, row, badgeEl: badge, type: 'select', schema: s };
            controlBindings.push(rec); bindingById[id] = rec;

          } else if (s.type === 'NodeSocketBool') {
            const row = document.createElement('div');
            row.className = 'toggle-row';
            const lblWrap = document.createElement('div');
            lblWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:1;min-width:0;';
            const lbl = document.createElement('label');
            lbl.textContent = s.name; lbl.htmlFor = `gn_${id}`;
            lblWrap.appendChild(lbl);
            const badge = makeBadge();
            if (badge) lblWrap.appendChild(badge);
            const chk = document.createElement('input');
            chk.type = 'checkbox'; chk.id = `gn_${id}`; chk.checked = !!curVal;
            chk.addEventListener('change', () => {
              params[id] = chk.checked;
              triggerUpdate(false);
            });
            row.appendChild(lblWrap);
            row.appendChild(chk);
            content.appendChild(row);
            const rec = { id, el: chk, row, badgeEl: badge, type: 'bool', schema: s };
            controlBindings.push(rec); bindingById[id] = rec;

          } else if (s.type === 'NodeSocketColor') {
            const row = document.createElement('div');
            row.className = 'toggle-row';
            const lblWrap = document.createElement('div');
            lblWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:1;min-width:0;';
            const lbl = document.createElement('label'); lbl.textContent = s.name;
            lblWrap.appendChild(lbl);
            const badge = makeBadge();
            if (badge) lblWrap.appendChild(badge);
            const inp = document.createElement('input');
            inp.type = 'color';
            inp.value = rgbaToHex(Array.isArray(curVal) ? curVal : [0.85, 0.85, 0.85, 1]);
            inp.style.cssText = 'width:44px;height:24px;border:1px solid rgba(148,163,184,0.3);border-radius:5px;background:transparent;cursor:pointer;';
            inp.addEventListener('input', () => {
              params[id] = hexToRgba(inp.value);
              applyMaterialOverrides();
            });
            row.appendChild(lblWrap);
            row.appendChild(inp);
            content.appendChild(row);
            const rec = { id, el: inp, row, badgeEl: badge, type: 'color', schema: s };
            controlBindings.push(rec); bindingById[id] = rec;

          } else if (s.type === 'NodeSocketString') {
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            row.innerHTML = `<div class="ctrl-label"><span>${s.name}</span><span class="val">${curVal || '—'}</span></div>`;
            content.appendChild(row);

          } else if (s.type === 'NodeSocketFloat' || s.type === 'NodeSocketInt') {
            const { mn, mx, step } = sliderBounds(s, curVal, opts.sliderOverrides, params);
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            const top = document.createElement('div');
            top.className = 'ctrl-label';
            const leftWrap = document.createElement('span');
            leftWrap.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;';
            const nameSpan = document.createElement('span');
            nameSpan.textContent = s.name;
            leftWrap.appendChild(nameSpan);
            const badge = makeBadge();
            if (badge) leftWrap.appendChild(badge);
            top.appendChild(leftWrap);

            // Direct editable number input (just like Blender!)
            const numInput = document.createElement('input');
            numInput.type = 'number';
            numInput.className = 'ctrl-num';
            numInput.step = String(step);
            const initNum = Number(curVal) || 0;
            numInput.value = s.type === 'NodeSocketInt' ? String(Math.round(initNum)) : initNum.toFixed(step < 0.001 ? 4 : step < 0.1 ? 2 : 1);
            top.appendChild(numInput);
            row.appendChild(top);

            const rng = document.createElement('input');
            rng.type = 'range';
            rng.min = String(mn); rng.max = String(mx); rng.step = String(step);
            rng.value = String(initNum);

            rng.addEventListener('input', () => {
              const nv = s.type === 'NodeSocketInt' ? parseInt(rng.value, 10) : parseFloat(rng.value);
              params[id] = nv;
              numInput.value = s.type === 'NodeSocketInt' ? String(nv) : nv.toFixed(step < 0.001 ? 4 : step < 0.1 ? 2 : 1);
              // Auto-unlock if rule has autoUnlockOnDrag
              if (rule && rule.unlock && !rule.active(params)) {
                rule.unlock(params);
                syncAllWidgets();
              }
              triggerUpdate(true);
            });
            rng.addEventListener('change', () => {
              // Full-res refine on release
              if (!shaderOnly.has(id)) scheduleRebuild(false);
            });
            numInput.addEventListener('change', () => {
              const nv = s.type === 'NodeSocketInt' ? parseInt(numInput.value, 10) : parseFloat(numInput.value);
              if (!Number.isFinite(nv)) return;
              params[id] = nv;
              rng.value = String(Math.max(parseFloat(rng.min), Math.min(parseFloat(rng.max), nv)));
              if (rule && rule.unlock && !rule.active(params)) {
                rule.unlock(params);
                syncAllWidgets();
              }
              triggerUpdate(false);
            });

            row.appendChild(rng);
            content.appendChild(row);
            const rec = { id, el: rng, numInput, row, badgeEl: badge, type: 'range', schema: s };
            controlBindings.push(rec); bindingById[id] = rec;
          }
        }

        details.appendChild(content);
        sidebarBody.appendChild(details);
      }

      // Artwork upload section
      const artDet = document.createElement('details');
      artDet.className = 'section';
      artDet.innerHTML = `
        <summary>Artwork &amp; Print Texture</summary>
        <div class="section-content">
          <label class="file-btn">
            Upload Custom Artwork (PNG / JPG)
            <input type="file" id="gn-art-upload" accept="image/*" style="display:none" />
          </label>
          <button class="reset-btn" id="gn-art-clear" style="width:100%;padding:6px;">Use Studio Sample Print</button>
        </div>
      `;
      sidebarBody.appendChild(artDet);
      artDet.querySelector('#gn-art-upload').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        if (customArtTex) customArtTex.dispose();
        customArtTex = new BABYLON.Texture(URL.createObjectURL(f), scene, false, true);
        applyMaterialOverrides();
      });
      artDet.querySelector('#gn-art-clear').addEventListener('click', () => {
        if (customArtTex) { customArtTex.dispose(); customArtTex = null; }
        applyMaterialOverrides();
      });

      refreshContextStates();
    }

    const rootNode = new BABYLON.TransformNode('gnRoot', scene);
    let activeMeshes = [];
    const matCache = {};
    const defaultArtTex = makeDefaultArtworkTexture(scene, opts.artworkTitle, opts.artworkSubtitle, opts.artworkTheme);
    let customArtTex = null;
    let firstBuild = true;
    let rafId = null;
    let lastFast = false;

    function applyMaterialOverrides() {
      const tex = customArtTex || defaultArtTex;
      // Default base material setup
      for (const [mname, mat] of Object.entries(matCache)) {
        if (mat._isPrintable) {
          mat.albedoTexture = tex;
          mat.albedoColor = new BABYLON.Color3(1, 1, 1);
        }
      }
      // Product-specific Blender shader-attribute hooks (Substrate, Cassette Color, Color Grid, Banner/Cloth Tint, Spectra Mode)
      if (opts.applyShaderParams) {
        opts.applyShaderParams({ params, matCache, activeMeshes, tex, studio, linToSrgb });
      }
      applyViewMode();
    }

    function applyViewMode() {
      const mode = studio.state.viewMode || 'pbr';
      ground.isVisible = (mode === 'pbr');
      contactPlane.isVisible = (mode === 'pbr');
      for (const mesh of activeMeshes) {
        const orig = mesh._gnOrigMat;
        if (mode === 'wire') {
          mesh.material = wireMat;
        } else if (mode === 'uv') {
          const isPrintActive = opts.isPrintableInUV
            ? opts.isPrintableInUV(mesh._gnMatName, orig, params)
            : !!(orig && orig._isPrintable);
          mesh.material = isPrintActive ? spectraUVMat : holdoutMat;
        } else {
          mesh.material = orig;
        }
      }
    }

    function disposeMeshes() {
      for (const m of activeMeshes) {
        try { shadowGen.removeShadowCaster(m, false); } catch (e) {}
        m.dispose(false, false);
      }
      activeMeshes = [];
    }

    function rebuildNow(fastPreview) {
      const t0 = performance.now();
      globalThis.__GN_FAST_PREVIEW = !!fastPreview;
      let md;
      try {
        md = gnModule.buildMesh(params);
      } finally {
        globalThis.__GN_FAST_PREVIEW = false;
      }
      if (!md || !md.positions || !md.positions.length) {
        loadingEl.textContent = 'No geometry produced for current parameters.';
        loadingEl.classList.add('visible');
        return;
      }

      disposeMeshes();
      const posYUp = convertZUpToYUp(md.positions);
      const totalVerts = (posYUp.length / 3) | 0;

      // Prefer Blender's compiled UVMap attribute, fallback to mb_svg_uv or base uvs
      let uvArr = new Float32Array(totalVerts * 2);
      const uvAttr = (md.attrs && (md.attrs['UVMap'] || md.attrs['mb_svg_uv'])) || null;
      if (uvAttr && uvAttr.length >= totalVerts) {
        for (let i = 0; i < totalVerts; i++) {
          const u = uvAttr[i];
          uvArr[i * 2]     = Array.isArray(u) ? (u[0] || 0) : 0;
          uvArr[i * 2 + 1] = Array.isArray(u) ? (u[1] || 0) : 0;
        }
      } else if (md.uvs && md.uvs.length >= totalVerts * 2) {
        for (let i = 0; i < totalVerts * 2; i++) uvArr[i] = md.uvs[i];
      }

      const groups = (md.matGroups && md.matGroups.length)
        ? md.matGroups
        : [{ start: 0, count: md.indices.length, mat: md.mat || 'Default' }];

      // Optional per-triangle decoration split (e.g. Tablecloth Limited Printing Front Drop via `tc_front_drop` attribute!)
      const frontDropAttr = (opts.frontDropSplit && opts.frontDropSplit(params) && md.attrs && md.attrs['tc_front_drop']) || null;

      const byMat = new Map();
      const pushTri = (key, a, b, c) => {
        let dst = byMat.get(key);
        if (!dst) { dst = []; byMat.set(key, dst); }
        dst.push(a, b, c);
      };

      for (const g of groups) {
        const key = g.mat || 'Default';
        const end = Math.min(md.indices.length, g.start + g.count);
        if (frontDropAttr && key.toLowerCase().includes('tablecloth_studio')) {
          for (let k = g.start; k + 2 < end; k += 3) {
            const a = md.indices[k], b = md.indices[k + 1], c = md.indices[k + 2];
            const fdA = Array.isArray(frontDropAttr[a]) ? frontDropAttr[a][0] : Number(frontDropAttr[a] || 0);
            const fdB = Array.isArray(frontDropAttr[b]) ? frontDropAttr[b][0] : Number(frontDropAttr[b] || 0);
            const fdC = Array.isArray(frontDropAttr[c]) ? frontDropAttr[c][0] : Number(frontDropAttr[c] || 0);
            const isFront = (fdA + fdB + fdC) > 1.5;
            pushTri(isFront ? key : 'MAT_Tablecloth_Blank', a, b, c);
          }
        } else {
          let dst = byMat.get(key);
          if (!dst) { dst = []; byMat.set(key, dst); }
          for (let k = g.start; k < end; k++) dst.push(md.indices[k]);
        }
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      let totalTris = 0;

      for (const [mname, triIdx] of byMat.entries()) {
        if (!triIdx.length) continue;
        const remap = new Int32Array(totalVerts).fill(-1);
        const subPos = [];
        const subUv = [];
        const subIdx = new Uint32Array(triIdx.length);
        let w = 0;
        for (let i = 0; i < triIdx.length; i++) {
          const oi = triIdx[i];
          let ni = remap[oi];
          if (ni === -1) {
            ni = w++;
            remap[oi] = ni;
            const px = posYUp[oi * 3], py = posYUp[oi * 3 + 1], pz = posYUp[oi * 3 + 2];
            subPos.push(px, py, pz);
            subUv.push(uvArr[oi * 2], uvArr[oi * 2 + 1]);
            if (px < minX) minX = px; if (px > maxX) maxX = px;
            if (py < minY) minY = py; if (py > maxY) maxY = py;
            if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
          }
          subIdx[i] = ni;
        }
        totalTris += (subIdx.length / 3) | 0;

        const fPos = new Float32Array(subPos);
        const fUv = new Float32Array(subUv);
        const fNrm = computeSmoothNormals(fPos, subIdx);

        const mesh = new BABYLON.Mesh(`gn_${mname}`, scene);
        mesh.parent = rootNode;
        const vd = new BABYLON.VertexData();
        vd.positions = fPos;
        vd.indices = subIdx;
        vd.normals = fNrm;
        vd.uvs = fUv;
        vd.applyToMesh(mesh, true);

        const pbr = getOrCreateMaterial(scene, mname, matCache);
        mesh._gnOrigMat = pbr;
        mesh._gnMatName = mname;
        mesh.material = pbr;
        mesh.receiveShadows = true;
        mesh.alwaysSelectAsActiveMesh = true;
        shadowGen.addShadowCaster(mesh, false);
        activeMeshes.push(mesh);
      }

      if (Number.isFinite(minY)) rootNode.position.y = -minY;

      const dx = Math.max(0.05, maxX - minX);
      const dy = Math.max(0.05, maxY - minY);
      const dz = Math.max(0.05, maxZ - minZ);
      const cx = (minX + maxX) * 0.5;
      const cy = dy * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const maxDim = Math.max(dx, dy, dz);

      contactPlane.scaling.set(Math.max(dx, dz) * 2.1, 1, Math.max(dx, dz) * 2.1);
      contactPlane.position.set(cx, 0.0002, cz);

      const sunLight = studio.state.sunLight;
      if (sunLight) {
        const ortho = Math.max(1.2, maxDim * 2.0);
        sunLight.orthoLeft = -ortho; sunLight.orthoRight = ortho;
        sunLight.orthoTop = ortho;   sunLight.orthoBottom = -ortho;
        sunLight.shadowMaxZ = ortho * 6.0;
      }
      if (studio.state.ssao) {
        studio.state.ssao.radius = Math.min(0.20, Math.max(0.05, maxDim * 0.10));
      }

      studio.state.currentCamTarget.set(cx, cy, cz);
      const fovScale = 0.47 / Math.max(0.18, camera.fov);
      studio.state.currentCamRadius = maxDim * (opts.radiusScale || 2.4) * Math.min(2.2, Math.max(0.6, fovScale));
      studio.state.currentSunDist = maxDim * 3.4 + 1.5;
      camera.lowerRadiusLimit = maxDim * 0.35;
      camera.upperRadiusLimit = maxDim * 8.0;

      if (firstBuild) {
        firstBuild = false;
        studio.frameCamera();
        studio.updateLighting();
        studio.updateCameraOptics();
      }

      applyMaterialOverrides();

      const ms = (performance.now() - t0).toFixed(0);
      const elPreset = document.getElementById('stat-preset');
      const elVerts = document.getElementById('stat-verts');
      const elSize = document.getElementById('stat-size');
      const elDims = document.getElementById('stat-dims');
      if (elPreset) elPreset.textContent = SCHEMA.entryTree;
      if (elVerts) elVerts.textContent = `${totalVerts.toLocaleString()} (${totalTris.toLocaleString()} tris)`;
      if (elSize) elSize.textContent = `${ms} ms${fastPreview ? ' draft' : ' live'}`;
      if (elDims) elDims.textContent = `${(dx * 100).toFixed(1)} × ${(dz * 100).toFixed(1)} × ${(dy * 100).toFixed(1)} cm`;

      loadingEl.classList.remove('visible');
      if (opts.onAfterRebuild) opts.onAfterRebuild(md, activeMeshes, params);
    }

    function scheduleRebuild(fastPreview) {
      lastFast = !!fastPreview;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        rebuildNow(lastFast);
      });
    }

    // Wire studio mode buttons (PBR / SPECTRA UV / WIRE) & sync Spectra menu socket if present
    document.querySelectorAll('.mode-btn[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        studio.state.viewMode = btn.dataset.mode;
        document.querySelectorAll('.mode-btn[data-mode]').forEach(b => b.classList.toggle('active', b === btn));
        if (opts.spectraSocket && (btn.dataset.mode === 'pbr' || btn.dataset.mode === 'uv')) {
          params[opts.spectraSocket] = btn.dataset.mode === 'uv' ? 'UV mode' : 'Shader mode';
          syncAllWidgets();
        }
        applyViewMode();
      });
    });

    const btnReset = document.getElementById('btn-reset');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        for (const k of Object.keys(defaultParams)) {
          params[k] = Array.isArray(defaultParams[k]) ? defaultParams[k].slice() : defaultParams[k];
        }
        studio.state.viewMode = 'pbr';
        document.querySelectorAll('.mode-btn[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === 'pbr'));
        syncAllWidgets();
        rebuildNow(false);
      });
    }

    renderSidebar();
    rebuildNow(false);
    return { params, rebuildNow, applyMaterialOverrides, syncAllWidgets };
  }

  global.VistaGNBridge = { mountGNModule };
})(window);
