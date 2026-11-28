/* gn_studio_bridge.js — Bridges compiled Blender Geometry Nodes ES modules into Vista Studio Shell (Babylon.js 7)
 * Zero Blender server at runtime. Renders 1:1 Blender GN panels/controls from SCHEMA and evaluates buildMesh(params) live.
 */
(function (global) {
  'use strict';

  // Linear <-> sRGB helpers for Blender RGBA sockets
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

  // Compute smooth vertex normals (fast & clean in Babylon RHS)
  function computeSmoothNormals(positions, indices) {
    const normals = new Float32Array(positions.length);
    BABYLON.VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
    return normals;
  }

  // Build physically accurate PBR material matching Blender material name
  function getOrCreateMaterial(scene, matName, matCache, state) {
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

    if (low.includes('tablecloth') || low.includes('cloth') || low.includes('runner')) {
      // Woven matte microfiber cloth with subtle grazing sheen
      m.albedoColor = low.includes('runner')
        ? new BABYLON.Color3(0.08, 0.14, 0.30)
        : new BABYLON.Color3(0.88, 0.90, 0.92);
      m.metallic = 0.0;
      m.roughness = 0.90;
      m.sheen.isEnabled = true;
      m.sheen.intensity = 0.28;
      m.sheen.roughness = 0.65;
      m.sheen.color = new BABYLON.Color3(1, 1, 1);
      m.microSurface = 0.12;
      m._isPrintable = !low.includes('runner');
      m._isRunner = low.includes('runner');
    } else if (low.includes('outside_material') || low.includes('back_print') || low.includes('banner') || low.includes('print')) {
      // Satin printed PVC/Vinyl banner graphic
      m.albedoColor = new BABYLON.Color3(0.95, 0.96, 0.97);
      m.metallic = 0.0;
      m.roughness = 0.42;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.10;
      m.clearCoat.roughness = 0.45;
      m._isPrintable = true;
    } else if (low.includes('greyback') || low.includes('inside') || low.includes('edge') || low.includes('holdout')) {
      // Opaque greyback / holdout matte backing
      m.albedoColor = low.includes('greyback')
        ? new BABYLON.Color3(0.28, 0.29, 0.31)
        : new BABYLON.Color3(0.14, 0.15, 0.17);
      m.metallic = 0.0;
      m.roughness = 0.84;
      m._isHoldout = true;
    } else if (low.includes('chrome')) {
      // Polished chrome steel
      m.albedoColor = new BABYLON.Color3(0.90, 0.91, 0.93);
      m.metallic = 0.96;
      m.roughness = 0.14;
      m._isHoldout = true;
    } else if (low.includes('aluminium') || low.includes('aluminum') || low.includes('satincap') || low.includes('metal_frame')) {
      // Brushed / anodized aluminum
      m.albedoColor = low.includes('frame')
        ? new BABYLON.Color3(0.22, 0.23, 0.25)
        : new BABYLON.Color3(0.78, 0.80, 0.83);
      m.metallic = 0.86;
      m.roughness = low.includes('satincap') ? 0.34 : 0.26;
      m._isHoldout = true;
    } else if (low.includes('abs') || low.includes('plastic')) {
      // Molded black ABS plastic
      m.albedoColor = new BABYLON.Color3(0.08, 0.085, 0.095);
      m.metallic = 0.0;
      m.roughness = 0.44;
      m._isHoldout = true;
    } else {
      m.albedoColor = new BABYLON.Color3(0.82, 0.84, 0.86);
      m.metallic = 0.0;
      m.roughness = 0.65;
    }

    matCache[key] = m;
    return m;
  }

  // Generate crisp studio sample graphic texture (light, clean, high-contrast so folds & lighting read clearly)
  function makeDefaultArtworkTexture(scene, title, subtitle, theme) {
    const dt = new BABYLON.DynamicTexture('defaultArtTex', { width: 1024, height: 1024 }, scene, true);
    const ctx = dt.getContext();
    if (theme === 'linen') {
      // Bright studio ivory/linen cloth with crisp navy Vista emblem centered on the front drop
      ctx.fillStyle = '#f3f2ee';
      ctx.fillRect(0, 0, 1024, 1024);
      // Subtle woven fabric crosshatch micro-pattern
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.04)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 1024; i += 8) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      // Subtle architectural trim frame
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
      ctx.lineWidth = 6;
      ctx.strokeRect(56, 56, 912, 912);
      // Center badge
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
      // Bright high-contrast Roller Banner print poster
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

  // Format slider display value nicely
  function formatVal(p, v) {
    if (p.type === 'NodeSocketInt') return String(Math.round(v));
    if (p.subtype === 'ANGLE') return `${(v * 180 / Math.PI).toFixed(1)}°`;
    if (Math.abs(v) >= 10) return v.toFixed(1);
    if (Math.abs(v) >= 0.1) return v.toFixed(3);
    return v.toFixed(4);
  }

  // Infer sensible UI slider min/max/step when Blender leaves unbounded +-3.4e38
  function sliderBounds(p, defVal) {
    const isInt = p.type === 'NodeSocketInt';
    let mn = (typeof p.min === 'number' && Math.abs(p.min) < 1e8) ? p.min : null;
    let mx = (typeof p.max === 'number' && Math.abs(p.max) < 1e8) ? p.max : null;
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

  /**
   * Mount a compiled GN module into a Vista Studio Shell instance.
   *
   * opts: {
   *   studio,               // return value from VistaStudio.createStudio(...)
   *   gnModule,             // imported compiled JS module ({ SCHEMA, buildMesh, registerPart })
   *   partsUrl,             // optional JSON URL of Blender-exported static parts (registerPart)
   *   artworkTitle,         // default texture title
   *   artworkSubtitle,      // default texture subtitle
   *   colorParamMap,        // optional { socketId: materialMatchSubstring } to live-tint materials
   *   hardwareFinishSocket, // optional socketId for Silver/Black aluminum tinting
   *   onAfterRebuild,       // optional callback(meshData, babylonMeshes, params)
   * }
   */
  async function mountGNModule(opts) {
    const { studio, gnModule, partsUrl } = opts;
    const { scene, shadowGen, camera, contactPlane, spectraUVMat, holdoutMat, wireMat } = studio.state;
    const SCHEMA = gnModule.SCHEMA;
    const loadingEl = document.getElementById('loading');

    // 1. Load static ObjectInfo parts if provided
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

    // 2. Initialize live parameter state from SCHEMA defaults
    const defaultParams = {};
    for (const p of SCHEMA.params) {
      if (p.default !== undefined && p.default !== null) {
        defaultParams[p.identifier] = Array.isArray(p.default) ? p.default.slice() : p.default;
      }
    }
    const params = JSON.parse(JSON.stringify(defaultParams));

    // 3. Build 1:1 Blender Geometry Nodes Sidebar UI directly from SCHEMA.panels + SCHEMA.params
    const sidebarBody = document.getElementById('gn-sidebar-body');
    const controlBindings = [];

    function renderSidebar() {
      if (!sidebarBody) return;
      sidebarBody.innerHTML = '';

      // Group params by panel name (preserving exact Blender order)
      const panelOrder = [];
      const panelMeta = {};
      const byPanel = new Map();

      // Add top-level (unpanelled) bucket first if any
      const rootKey = '__ROOT__';
      for (const p of (SCHEMA.panels || [])) {
        if (!byPanel.has(p.name)) {
          byPanel.set(p.name, []);
          panelOrder.push(p.name);
          panelMeta[p.name] = p;
        }
      }
      for (const s of SCHEMA.params) {
        // Skip Material/Object/Collection pointer sockets (handled by PBR materials)
        if (s.type === 'NodeSocketMaterial' || s.type === 'NodeSocketObject' || s.type === 'NodeSocketCollection') {
          continue;
        }
        const key = s.panel || rootKey;
        if (!byPanel.has(key)) {
          byPanel.set(key, []);
          if (key === rootKey) panelOrder.unshift(key);
          else panelOrder.push(key);
        }
        byPanel.get(key).push(s);
      }

      // Add Artwork Upload section at the top of custom controls or bottom
      let panelIdx = 0;
      for (const pname of panelOrder) {
        const list = byPanel.get(pname) || [];
        if (!list.length) continue;
        const meta = panelMeta[pname];
        const details = document.createElement('details');
        details.className = 'section';
        // Open first 2 panels by default (or if Blender default_closed is false for key panels)
        if (panelIdx < 2 || (meta && !meta.default_closed && panelIdx < 3)) {
          details.open = true;
        }
        panelIdx++;

        const summary = document.createElement('summary');
        summary.textContent = pname === rootKey ? 'Parameters' : pname;
        details.appendChild(summary);

        const content = document.createElement('div');
        content.className = 'section-content';

        for (const s of list) {
          const id = s.identifier;
          const curVal = params[id];

          if (s.type === 'NodeSocketMenu' && s.menu && s.menu.length) {
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            row.innerHTML = `<div class="ctrl-label"><span>${s.name}</span></div>`;
            const sel = document.createElement('select');
            for (const item of s.menu) {
              const opt = document.createElement('option');
              opt.value = item;
              opt.textContent = item;
              if (curVal === item) opt.selected = true;
              sel.appendChild(opt);
            }
            sel.addEventListener('change', () => {
              params[id] = sel.value;
              scheduleRebuild();
            });
            row.appendChild(sel);
            content.appendChild(row);
            controlBindings.push({ id, el: sel, type: 'select', schema: s });
          } else if (s.type === 'NodeSocketBool') {
            const row = document.createElement('div');
            row.className = 'toggle-row';
            const lbl = document.createElement('label');
            lbl.textContent = s.name;
            lbl.htmlFor = `gn_${id}`;
            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.id = `gn_${id}`;
            chk.checked = !!curVal;
            chk.addEventListener('change', () => {
              params[id] = chk.checked;
              scheduleRebuild();
            });
            row.appendChild(lbl);
            row.appendChild(chk);
            content.appendChild(row);
            controlBindings.push({ id, el: chk, type: 'bool', schema: s });
          } else if (s.type === 'NodeSocketColor') {
            const row = document.createElement('div');
            row.className = 'toggle-row';
            const lbl = document.createElement('label');
            lbl.textContent = s.name;
            const inp = document.createElement('input');
            inp.type = 'color';
            inp.value = rgbaToHex(Array.isArray(curVal) ? curVal : [0.85, 0.85, 0.85, 1]);
            inp.style.cssText = 'width:44px;height:24px;border:1px solid rgba(148,163,184,0.3);border-radius:5px;background:transparent;cursor:pointer;';
            inp.addEventListener('input', () => {
              params[id] = hexToRgba(inp.value);
              applyMaterialOverrides();
            });
            row.appendChild(lbl);
            row.appendChild(inp);
            content.appendChild(row);
            controlBindings.push({ id, el: inp, type: 'color', schema: s });
          } else if (s.type === 'NodeSocketString') {
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            row.innerHTML = `<div class="ctrl-label"><span>${s.name}</span><span class="val">${curVal || '—'}</span></div>`;
            content.appendChild(row);
          } else if (s.type === 'NodeSocketFloat' || s.type === 'NodeSocketInt') {
            const { mn, mx, step } = sliderBounds(s, curVal);
            const row = document.createElement('div');
            row.className = 'ctrl-row';
            const top = document.createElement('div');
            top.className = 'ctrl-label';
            const nameSpan = document.createElement('span');
            nameSpan.textContent = s.name;
            const valSpan = document.createElement('span');
            valSpan.className = 'val';
            valSpan.textContent = formatVal(s, Number(curVal) || 0);
            top.appendChild(nameSpan);
            top.appendChild(valSpan);
            row.appendChild(top);

            const rng = document.createElement('input');
            rng.type = 'range';
            rng.min = String(mn);
            rng.max = String(mx);
            rng.step = String(step);
            rng.value = String(curVal ?? mn);
            rng.addEventListener('input', () => {
              const nv = s.type === 'NodeSocketInt' ? parseInt(rng.value, 10) : parseFloat(rng.value);
              params[id] = nv;
              valSpan.textContent = formatVal(s, nv);
              scheduleRebuild();
            });
            row.appendChild(rng);
            content.appendChild(row);
            controlBindings.push({ id, el: rng, valSpan, type: 'range', schema: s });
          }
        }

        details.appendChild(content);
        sidebarBody.appendChild(details);
      }

      // Add Print Artwork Upload panel at the bottom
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
      const artUp = artDet.querySelector('#gn-art-upload');
      const artClr = artDet.querySelector('#gn-art-clear');
      artUp.addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const url = URL.createObjectURL(f);
        if (customArtTex) customArtTex.dispose();
        customArtTex = new BABYLON.Texture(url, scene, false, true);
        applyMaterialOverrides();
      });
      artClr.addEventListener('click', () => {
        if (customArtTex) { customArtTex.dispose(); customArtTex = null; }
        applyMaterialOverrides();
      });
    }

    // 4. Babylon Live Mesh Builder
    const rootNode = new BABYLON.TransformNode('gnRoot', scene);
    let activeMeshes = [];
    const matCache = {};
    const defaultArtTex = makeDefaultArtworkTexture(scene, opts.artworkTitle, opts.artworkSubtitle, opts.artworkTheme);
    let customArtTex = null;
    let firstBuild = true;
    let rafId = null;

    function applyMaterialOverrides() {
      const tex = customArtTex || defaultArtTex;
      for (const [mname, mat] of Object.entries(matCache)) {
        if (mat._isPrintable) {
          mat.albedoTexture = tex;
          mat.albedoColor = new BABYLON.Color3(1, 1, 1);
        }
        // Apply GN color sockets if mapped (respecting optional boolean enable toggle!)
        if (opts.colorParamMap) {
          for (const [sockId, cfg] of Object.entries(opts.colorParamMap)) {
            const sub = typeof cfg === 'string' ? cfg : cfg.mat;
            const toggleSock = typeof cfg === 'object' ? cfg.toggle : null;
            if (mname.toLowerCase().includes(sub.toLowerCase()) && Array.isArray(params[sockId])) {
              if (!toggleSock || params[toggleSock]) {
                const c = params[sockId];
                mat.albedoColor = new BABYLON.Color3(linToSrgb(c[0]), linToSrgb(c[1]), linToSrgb(c[2]));
                if (toggleSock && params[toggleSock]) mat.albedoTexture = null;
              }
            }
          }
        }
        // Apply Roller Banner hardware finish (Silver / Black)
        if (opts.hardwareFinishSocket && mname.toLowerCase().includes('aluminium')) {
          const fin = String(params[opts.hardwareFinishSocket] || 'Silver').toLowerCase();
          if (fin.includes('black')) {
            mat.albedoColor = new BABYLON.Color3(0.08, 0.085, 0.095);
            mat.metallic = 0.72;
            mat.roughness = 0.34;
          } else {
            mat.albedoColor = new BABYLON.Color3(0.80, 0.82, 0.85);
            mat.metallic = 0.88;
            mat.roughness = 0.25;
          }
        }
      }
      applyViewMode();
    }

    function applyViewMode() {
      const mode = studio.state.viewMode || 'pbr';
      for (const mesh of activeMeshes) {
        const orig = mesh._gnOrigMat;
        if (mode === 'wire') {
          mesh.material = wireMat;
        } else if (mode === 'uv') {
          mesh.material = (orig && orig._isPrintable) ? spectraUVMat : holdoutMat;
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

    function rebuildNow() {
      const t0 = performance.now();
      const md = gnModule.buildMesh(params);
      if (!md || !md.positions || !md.positions.length) {
        loadingEl.textContent = 'No geometry produced for current parameters.';
        loadingEl.classList.add('visible');
        return;
      }

      disposeMeshes();
      const posYUp = convertZUpToYUp(md.positions);
      const totalVerts = (posYUp.length / 3) | 0;

      // Resolve UVs: prefer Blender's stored UVMap or mb_svg_uv attribute if present, else mesh.uvs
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

      // Group triangles by material name so each Blender material gets its own Babylon mesh
      const groups = (md.matGroups && md.matGroups.length)
        ? md.matGroups
        : [{ start: 0, count: md.indices.length, mat: md.mat || 'Default' }];

      const byMat = new Map();
      for (const g of groups) {
        const key = g.mat || 'Default';
        if (!byMat.has(key)) byMat.set(key, []);
        const dst = byMat.get(key);
        const end = Math.min(md.indices.length, g.start + g.count);
        for (let k = g.start; k < end; k++) dst.push(md.indices[k]);
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      let totalTris = 0;

      for (const [mname, triIdx] of byMat.entries()) {
        if (!triIdx.length) continue;
        // Compact vertex subset for this material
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

        const pbr = getOrCreateMaterial(scene, mname, matCache, studio.state);
        mesh._gnOrigMat = pbr;
        mesh.material = pbr;
        mesh.receiveShadows = true;
        mesh.alwaysSelectAsActiveMesh = true;
        shadowGen.addShadowCaster(mesh, false);
        activeMeshes.push(mesh);
      }

      // Ground object cleanly at y = 0 and center XZ around origin
      if (Number.isFinite(minY)) {
        rootNode.position.y = -minY;
      }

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
      studio.state.currentCamRadius = maxDim * (opts.radiusScale || 1.45) * Math.min(2.2, Math.max(0.6, fovScale));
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
      if (elSize) elSize.textContent = `${ms} ms live`;
      if (elDims) elDims.textContent = `${(dx * 100).toFixed(1)} × ${(dz * 100).toFixed(1)} × ${(dy * 100).toFixed(1)} cm`;

      loadingEl.classList.remove('visible');
      if (opts.onAfterRebuild) opts.onAfterRebuild(md, activeMeshes, params);
    }

    function scheduleRebuild() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        rebuildNow();
      });
    }

    // Wire studio mode buttons (PBR / SPECTRA UV / WIRE) to our live meshes
    document.querySelectorAll('.mode-btn[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        studio.state.viewMode = btn.dataset.mode;
        document.querySelectorAll('.mode-btn[data-mode]').forEach(b => b.classList.toggle('active', b === btn));
        applyViewMode();
      });
    });

    // Wire Reset button
    const btnReset = document.getElementById('btn-reset');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        for (const k of Object.keys(defaultParams)) {
          params[k] = Array.isArray(defaultParams[k]) ? defaultParams[k].slice() : defaultParams[k];
        }
        for (const b of controlBindings) {
          const v = params[b.id];
          if (b.type === 'select') b.el.value = v;
          else if (b.type === 'bool') b.el.checked = !!v;
          else if (b.type === 'color') b.el.value = rgbaToHex(Array.isArray(v) ? v : [0.85, 0.85, 0.85, 1]);
          else if (b.type === 'range') {
            b.el.value = String(v);
            b.valSpan.textContent = formatVal(b.schema, Number(v) || 0);
          }
        }
        rebuildNow();
      });
    }

    renderSidebar();
    rebuildNow();
    return { params, rebuildNow, applyMaterialOverrides };
  }

  global.VistaGNBridge = { mountGNModule };
})(window);
