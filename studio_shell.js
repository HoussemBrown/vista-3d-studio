/* Shared Vista Babylon.js 7 Studio Shell — Clean Real-Blender-Baked Product Viewer */
(function (global) {
  'use strict';

  const PRODUCTS_NAV = [
    { key: 'shipping-box',  label: '📦 Shipping Box',  href: 'shipping-box.html' },
    { key: 'roller-banner', label: '🪧 Roller Banner', href: 'roller-banner.html' },
    { key: 'tablecloth',    label: '🧵 Tablecloth',    href: 'tablecloth.html' },
  ];

  const ENV_URLS = {
    studio:     { url: 'https://assets.babylonjs.com/environments/studio.env', type: 'env' },
    neutral:    { url: 'https://assets.babylonjs.com/environments/environmentSpecular.env', type: 'env' },
    photo_loft: { url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr', type: 'hdr' },
    warehouse:  { url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/empty_warehouse_01_1k.hdr', type: 'hdr' },
  };

  function createStudio(config) {
    // config: { key, title, prdId, badge, subtitle, manifestUrl, camDefaults, hasRig, hasDecoZones, onLoaded, onMaterials, onReset }
    const canvas = document.getElementById('renderCanvas');
    const viewportWrap = document.getElementById('viewport-wrap');
    const loadingEl = document.getElementById('loading');

    // Render top product navigation tabs (each opens its own dedicated page)
    const navEl = document.getElementById('product-tabs');
    if (navEl) {
      navEl.innerHTML = PRODUCTS_NAV.map(p =>
        `<a class="prod-tab ${p.key === config.key ? 'active' : ''}" href="${p.href}">${p.label}</a>`
      ).join('');
    }

    // Babylon.js 7 Engine
    const engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: true, stencil: true, antialias: true, powerPreference: 'high-performance'
    });
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));

    const scene = new BABYLON.Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new BABYLON.Color4(0, 0, 0, 0);

    const camera = new BABYLON.ArcRotateCamera(
      'cam',
      config.camDefaults.alpha,
      config.camDefaults.beta,
      1.6,
      new BABYLON.Vector3(0, 0.25, 0),
      scene
    );
    camera.attachControl(canvas, true);
    camera.fov = 2.0 * Math.atan(12.0 / 50.0); // 50mm default
    camera.minZ = 0.01;
    camera.maxZ = 50;
    camera.inertia = 0.86;
    camera.panningInertia = 0.84;
    camera.wheelDeltaPercentage = 0.025;
    camera.pinchDeltaPercentage = 0.015;
    camera.upperBetaLimit = Math.PI * 0.495;
    camera.panningSensibility = 1600;

    // Subtle Studio Bounce Fill
    const hemiLight = new BABYLON.HemisphericLight('studioBounce', new BABYLON.Vector3(0.2, 1.0, 0.3), scene);
    hemiLight.intensity = 0.30;
    hemiLight.diffuse = new BABYLON.Color3(1.0, 0.995, 0.985);
    hemiLight.groundColor = new BABYLON.Color3(0.68, 0.65, 0.62);
    hemiLight.specular = new BABYLON.Color3(0, 0, 0);

    // Directional Sun / Key Light
    const sunLight = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.6, -1.0, -0.5), scene);
    sunLight.position = new BABYLON.Vector3(2.5, 4.5, 2.5);
    sunLight.intensity = 2.60;
    sunLight.diffuse = new BABYLON.Color3(1.0, 0.99, 0.97);
    sunLight.specular = new BABYLON.Color3(0.40, 0.40, 0.40);
    sunLight.autoUpdateExtends = false;
    sunLight.autoCalcShadowZBounds = false;
    sunLight.orthoLeft = -2.2; sunLight.orthoRight = 2.2;
    sunLight.orthoTop = 2.2;   sunLight.orthoBottom = -2.2;
    sunLight.shadowMinZ = 0.2; sunLight.shadowMaxZ = 18.0;

    const shadowGen = new BABYLON.ShadowGenerator(2048, sunLight);
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.filteringQuality = BABYLON.ShadowGenerator.QUALITY_HIGH;
    shadowGen.bias = 0.0003;
    shadowGen.normalBias = 0.005;
    shadowGen.darkness = 0.16;

    // Ground Shadow Catcher
    const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: 16, height: 16 }, scene);
    ground.position.y = -0.0005;
    const shadowMat = new BABYLON.ShadowOnlyMaterial('shadowOnly', scene);
    shadowMat.activeLight = sunLight;
    shadowMat.alpha = 0.35;
    ground.material = shadowMat;
    ground.receiveShadows = true;

    // Soft Radial-Faded Contact AO Shadow
    function createContactShadowTexture() {
      const sz = 512;
      const dt = new BABYLON.DynamicTexture('contactShadowTex', { width: sz, height: sz }, scene, false);
      const ctx = dt.getContext();
      ctx.clearRect(0, 0, sz, sz);
      const layers = [
        { pad: 158, blur: 28, alpha: 0.16 },
        { pad: 168, blur: 16, alpha: 0.26 },
        { pad: 174, blur: 7,  alpha: 0.40 }
      ];
      for (const l of layers) {
        ctx.save();
        ctx.filter = `blur(${l.blur}px)`;
        ctx.fillStyle = `rgba(12, 14, 18, ${l.alpha})`;
        ctx.fillRect(l.pad, l.pad, sz - l.pad * 2, sz - l.pad * 2);
        ctx.restore();
      }
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      const grad = ctx.createRadialGradient(sz / 2, sz / 2, sz * 0.20, sz / 2, sz / 2, sz * 0.48);
      grad.addColorStop(0.0, 'rgba(0,0,0,1)');
      grad.addColorStop(0.75, 'rgba(0,0,0,0.85)');
      grad.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sz, sz);
      ctx.restore();
      dt.hasAlpha = true;
      dt.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
      dt.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
      dt.update();
      return dt;
    }
    const contactPlane = BABYLON.MeshBuilder.CreateGround('contactShadow', { width: 1, height: 1 }, scene);
    contactPlane.position.y = 0.0002;
    contactPlane.isPickable = false;
    const contactMat = new BABYLON.StandardMaterial('contactShadowMat', scene);
    contactMat.diffuseTexture = createContactShadowTexture();
    contactMat.diffuseTexture.hasAlpha = true;
    contactMat.useAlphaFromDiffuseTexture = true;
    contactMat.opacityTexture = contactMat.diffuseTexture;
    contactMat.emissiveColor = new BABYLON.Color3(0, 0, 0);
    contactMat.disableLighting = true;
    contactMat.alpha = 0.72;
    contactPlane.material = contactMat;

    // Post-Processing: 4x MSAA + Sharpen + ACES/Standard Tone Mapping + DoF
    const pipeline = new BABYLON.DefaultRenderingPipeline('studioPipeline', true, scene, [camera]);
    pipeline.samples = 4;
    pipeline.fxaaEnabled = true;
    pipeline.sharpenEnabled = true;
    pipeline.sharpen.edgeAmount = 0.14;
    pipeline.sharpen.colorAmount = 1.0;
    pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.toneMappingEnabled = true;
    pipeline.imageProcessing.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_STANDARD;
    pipeline.imageProcessing.exposure = 1.18;
    pipeline.imageProcessing.contrast = 1.04;

    let ssao = null;
    try {
      if (BABYLON.SSAO2RenderingPipeline.IsSupported) {
        ssao = new BABYLON.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.75, blurRatio: 1.0 }, [camera], false);
        ssao.radius = 0.08;
        ssao.totalStrength = 1.05;
        ssao.base = 0.10;
        ssao.expensiveBlur = true;
        ssao.samples = 16;
        ssao.maxZ = 10.0;
        ssao.minZAspect = 0.5;
      }
    } catch (e) {}

    // SPECTRA UV Shader (supports both SkinnedMesh & static meshes)
    BABYLON.Effect.ShadersStore['spectraUVVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      #include<bonesDeclaration>
      uniform mat4 world;
      uniform mat4 viewProjection;
      varying vec2 vUv;
      void main(void) {
        vUv = uv;
        mat4 finalWorld = world;
        #include<bonesVertex>
        gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      }
    `;
    BABYLON.Effect.ShadersStore['spectraUVFragmentShader'] = `
      precision highp float;
      varying vec2 vUv;
      uniform float uScale;
      uniform float uFlipX;
      void main(void) {
        vec2 u = vUv * uScale;
        if (uFlipX > 0.5) u.x = 1.0 - u.x;
        gl_FragColor = vec4(fract(u.x), fract(u.y), 0.0, 1.0);
      }
    `;
    const spectraUVMat = new BABYLON.ShaderMaterial('spectraUV', scene, { vertex: 'spectraUV', fragment: 'spectraUV' }, {
      attributes: ['position', 'uv', 'matricesIndices', 'matricesWeights'],
      uniforms: ['world', 'viewProjection', 'uScale', 'uFlipX', 'mBones']
    });
    spectraUVMat.backFaceCulling = false;
    spectraUVMat.setFloat('uScale', 1.0);
    spectraUVMat.setFloat('uFlipX', 0.0);

    const holdoutMat = new BABYLON.StandardMaterial('holdoutBlack', scene);
    holdoutMat.diffuseColor = new BABYLON.Color3(0.06, 0.07, 0.09);
    holdoutMat.specularColor = new BABYLON.Color3(0, 0, 0);
    holdoutMat.backFaceCulling = false;

    const wireMat = new BABYLON.StandardMaterial('wireMat', scene);
    wireMat.emissiveColor = new BABYLON.Color3(0.22, 0.52, 0.96);
    wireMat.disableLighting = true;
    wireMat.wireframe = true;

    // Shared Studio State
    const DEG = Math.PI / 180;
    const envCache = {};
    const state = {
      manifest: null,
      container: null,
      meshesByMat: {},
      boneNodes: {},
      restQuats: {},
      blankMatRef: null,
      defaultPrintTex: null,
      customArtworkTex: null,
      viewMode: 'pbr',
      turntable: false,
      currentCamTarget: new BABYLON.Vector3(0, 0.25, 0),
      sunLight, ssao,
      currentCamRadius: 1.6,
      currentSunDist: 4.0,
      contactFade: 1.0,
      loadSeq: 0,
      scene, engine, camera, shadowGen, ground, contactPlane, contactMat,
      spectraUVMat, holdoutMat, wireMat, pipeline,
    };

    function setEnvironment(key) {
      if (envCache[key]) { scene.environmentTexture = envCache[key]; updateLighting(); return; }
      const cfg = ENV_URLS[key];
      if (!cfg) return;
      const tex = cfg.type === 'env'
        ? BABYLON.CubeTexture.CreateFromPrefilteredData(cfg.url, scene)
        : new BABYLON.HDRCubeTexture(cfg.url, scene, 256, false, true, false, true);
      tex.onLoadObservable.addOnce(() => { envCache[key] = tex; scene.environmentTexture = tex; updateLighting(); });
      setTimeout(() => { if (!envCache[key]) { envCache[key] = tex; scene.environmentTexture = tex; updateLighting(); } }, 1800);
    }

    function updateLighting() {
      const envRot = parseFloat(document.getElementById('rng-envrot').value);
      const envInt = parseFloat(document.getElementById('rng-envint').value);
      const keyInt = parseFloat(document.getElementById('rng-keyint').value);
      const keyAng = parseFloat(document.getElementById('rng-keyang').value) * DEG;
      const keyElev = parseFloat(document.getElementById('rng-keyelev').value) * DEG;
      const exp = parseFloat(document.getElementById('rng-exp').value);
      const contrast = parseFloat(document.getElementById('rng-contrast').value);
      const aoOn = document.getElementById('chk-ao').checked;
      const aoStr = parseFloat(document.getElementById('rng-aostr').value);
      const shad = parseFloat(document.getElementById('rng-shad').value);

      scene.environmentIntensity = envInt;
      if (scene.environmentTexture) scene.environmentTexture.rotationY = envRot * DEG;

      const dist = state.currentSunDist;
      const lx = Math.cos(keyElev) * Math.cos(keyAng) * dist;
      const ly = Math.sin(keyElev) * dist;
      const lz = Math.cos(keyElev) * Math.sin(keyAng) * dist;
      sunLight.position.set(lx, ly, lz);
      sunLight.direction = new BABYLON.Vector3(-lx, -ly, -lz).normalize();
      sunLight.intensity = keyInt;

      const sunFactor = Math.min(1.4, keyInt / 2.2);
      pipeline.imageProcessing.exposure = exp;
      pipeline.imageProcessing.contrast = contrast;
      shadowMat.alpha = Math.min(0.75, shad * sunFactor);
      contactMat.alpha = state.contactFade * Math.min(1, shad * 2.2);
      if (ssao) ssao.totalStrength = aoOn ? aoStr : 0.0;
    }

    function updateCameraOptics() {
      const focalMM = parseFloat(document.getElementById('rng-focal').value);
      const dofOn = document.getElementById('chk-dof').checked;
      const fStop = parseFloat(document.getElementById('rng-fstop').value);
      const autoFocus = document.getElementById('chk-autofocus').checked;
      let focusM = parseFloat(document.getElementById('rng-fdist').value);

      camera.fov = 2.0 * Math.atan(12.0 / focalMM);
      if (autoFocus) {
        focusM = Math.max(0.2, BABYLON.Vector3.Distance(camera.position, camera.target));
        document.getElementById('rng-fdist').value = Math.min(8.0, focusM).toFixed(2);
        document.getElementById('val-fdist').textContent = `${focusM.toFixed(2)} m (Auto)`;
      } else {
        document.getElementById('val-fdist').textContent = `${focusM.toFixed(2)} m`;
      }

      pipeline.depthOfFieldEnabled = dofOn;
      if (dofOn) {
        pipeline.depthOfFieldBlurLevel = BABYLON.DepthOfFieldEffectBlurLevel.Medium;
        pipeline.depthOfField.focalLength = focalMM;
        pipeline.depthOfField.fStop = fStop;
        pipeline.depthOfField.focusDistance = focusM * 1000.0;
        pipeline.depthOfField.lensSize = 50;
      }
      updateFrameGuide();
    }

    function getSnapshotSpec() {
      const aspectKey = document.getElementById('snap-aspect').value;
      const longEdge = parseInt(document.getElementById('snap-res').value, 10) || 2048;
      const vw = viewportWrap.clientWidth || 1000;
      const vh = viewportWrap.clientHeight || 800;

      let ratio = vw / vh;
      if (aspectKey === '1:1') ratio = 1.0;
      else if (aspectKey === '4:5') ratio = 4 / 5;
      else if (aspectKey === '3:4') ratio = 3 / 4;
      else if (aspectKey === '16:9') ratio = 16 / 9;

      const marginX = aspectKey === 'viewport' ? 0 : Math.min(96, vw * 0.11);
      const marginTop = aspectKey === 'viewport' ? 0 : 122;
      const marginBot = aspectKey === 'viewport' ? 0 : 66;
      const availW = Math.max(120, vw - marginX * 2);
      const availH = Math.max(120, vh - marginTop - marginBot);

      let fw, fh;
      if (availW / availH > ratio) { fh = availH; fw = fh * ratio; }
      else { fw = availW; fh = fw / ratio; }
      const left = (vw - fw) * 0.5;
      const top = aspectKey === 'viewport' ? 0 : marginTop + (availH - fh) * 0.5;

      let outW, outH;
      if (ratio >= 1.0) { outW = longEdge; outH = Math.round(longEdge / ratio); }
      else { outH = longEdge; outW = Math.round(longEdge * ratio); }
      return { aspectKey, ratio, vw, vh, fw, fh, left, top, outW, outH };
    }

    function updateFrameGuide() {
      const show = document.getElementById('chk-guide').checked;
      const overlay = document.getElementById('frame-overlay');
      overlay.classList.toggle('visible', show);
      document.getElementById('btn-guide').classList.toggle('active', show);
      if (!show) return;

      const s = getSnapshotSpec();
      const box = document.getElementById('frame-box');
      box.style.left = `${s.left}px`; box.style.top = `${s.top}px`;
      box.style.width = `${s.fw}px`; box.style.height = `${s.fh}px`;

      const fmTop = document.getElementById('fm-top');
      fmTop.style.left = '0'; fmTop.style.top = '0'; fmTop.style.width = '100%'; fmTop.style.height = `${s.top}px`;
      const fmBot = document.getElementById('fm-bottom');
      fmBot.style.left = '0'; fmBot.style.top = `${s.top + s.fh}px`; fmBot.style.width = '100%'; fmBot.style.bottom = '0';
      const fmLeft = document.getElementById('fm-left');
      fmLeft.style.left = '0'; fmLeft.style.top = `${s.top}px`; fmLeft.style.width = `${s.left}px`; fmLeft.style.height = `${s.fh}px`;
      const fmRight = document.getElementById('fm-right');
      fmRight.style.left = `${s.left + s.fw}px`; fmRight.style.top = `${s.top}px`; fmRight.style.right = '0'; fmRight.style.height = `${s.fh}px`;

      const focalMM = document.getElementById('rng-focal').value;
      const aspectLabel = s.aspectKey === 'viewport' ? 'FULL' : s.aspectKey;
      document.getElementById('frame-label').textContent = `SNAPSHOT FRAME · ${aspectLabel} · ${s.outW} × ${s.outH} px · ${focalMM}mm`;
    }

    function frameCamera() {
      camera.alpha = config.camDefaults.alpha;
      camera.beta = config.camDefaults.beta;
      camera.radius = state.currentCamRadius;
      camera.target.copyFrom(state.currentCamTarget);
    }

    async function loadPreset(presetId) {
      if (!state.manifest) return;
      const preset = state.manifest.presets.find(p => p.id === presetId);
      if (!preset) return;

      const mySeq = ++state.loadSeq;
      loadingEl.textContent = `Loading ${preset.label}...`;
      loadingEl.classList.add('visible');
      try {
        const container = await BABYLON.SceneLoader.LoadAssetContainerAsync('', preset.file, scene);
        if (mySeq !== state.loadSeq) { container.dispose(); return; }
        if (state.container) {
          state.container.removeAllFromScene();
          state.container.dispose();
          state.container = null;
        }
        shadowGen.getShadowMap().renderList.length = 0;

        container.addAllToScene();
        state.container = container;
        state.boneNodes = {};
        state.restQuats = {};
        state.meshesByMat = {};
        state.blankMatRef = null;
        state.defaultPrintTex = null;

        for (const skel of container.skeletons) {
          for (const bone of skel.bones) {
            const tn = bone.getTransformNode();
            if (tn) {
              if (!tn.rotationQuaternion) tn.rotationQuaternion = BABYLON.Quaternion.FromEulerVector(tn.rotation);
              state.boneNodes[bone.name] = tn;
              state.restQuats[bone.name] = tn.rotationQuaternion.clone();
            }
          }
        }

        let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const mesh of container.meshes) {
          if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
          mesh.receiveShadows = true;
          shadowGen.addShadowCaster(mesh, false);
          mesh.alwaysSelectAsActiveMesh = true;
          mesh.computeWorldMatrix(true);
          const bb = mesh.getBoundingInfo().boundingBox;
          minX = Math.min(minX, bb.minimumWorld.x); maxX = Math.max(maxX, bb.maximumWorld.x);
          minY = Math.min(minY, bb.minimumWorld.y); maxY = Math.max(maxY, bb.maximumWorld.y);
          minZ = Math.min(minZ, bb.minimumWorld.z); maxZ = Math.max(maxZ, bb.maximumWorld.z);

          const mat = mesh.material;
          if (mat) {
            const mname = mat.name || 'Default';
            const isMetal = mname.includes('Aluminium') || mname.includes('SatinCap') || mname.includes('Table_Frame') || mname.includes('Chrome');
            const isABS = mname.includes('Black_ABS');
            const isFabric = mname.startsWith('TC_') && !isMetal;
            const isCardboard = mname.startsWith('Outside_') || mname.startsWith('Kraft_');
            mat.backFaceCulling = false;

            if (mat instanceof BABYLON.PBRMaterial) {
              if (isCardboard) {
                mat.metallicTexture = null;
                mat.metallic = 0.0;
                mat.roughness = mname.includes('Blank') || mname.includes('Kraft') ? 0.98 : 0.92;
                mat.metallicF0Factor = 0.02;
                mat.specularIntensity = 0.02;
              } else if (isFabric) {
                mat.metallicTexture = null;
                mat.metallic = 0.0;
                mat.roughness = 0.92;
                mat.metallicF0Factor = 0.08;
                mat.specularIntensity = 0.10;
                mat.sheen.isEnabled = true;
                mat.sheen.intensity = 0.50;
                mat.sheen.roughness = 0.75;
                mat.sheen.albedoScaling = true;
              } else if (!isMetal && !isABS) {
                mat.metallicTexture = null;
                mat.metallic = 0.0;
                mat.roughness = 0.84;
                mat.metallicF0Factor = 0.12;
                mat.specularIntensity = 0.16;
              }
              mat.directIntensity = 1.55;
              mat.environmentIntensity = isMetal ? 1.25 : 0.95;
              mat.useRadianceOcclusion = true;
              mat.useHorizonOcclusion = true;
              if (mat.bumpTexture) {
                mat.bumpTexture.level = mname === 'Kraft_Inside' ? 0.65 : (mname === 'Kraft_Edge' ? 0.85 : 0.30);
                mat.bumpTexture.anisotropicFilteringLevel = 16;
              }
              if (mat.albedoTexture) mat.albedoTexture.anisotropicFilteringLevel = 16;
            }
            mesh._origMat = mat;
            if (!state.meshesByMat[mname]) state.meshesByMat[mname] = [];
            state.meshesByMat[mname].push(mesh);

            if (mname === 'Outside_Blank' || mname === 'RB_Blank_White' || mname === 'TC_Blank_Fabric') {
              state.blankMatRef = mat;
            }
            if ((mname.includes('Print') || mname.includes('Small') || mname.includes('LargeRing') || mname.includes('AllOverRing')) && mat.albedoTexture && !state.defaultPrintTex) {
              state.defaultPrintTex = mat.albedoTexture;
            }
          }
        }

        // Center on ground plane Y=0 and auto-fit camera, shadow frustum, contact shadow & SSAO
        const rootMesh = container.meshes[0];
        if (rootMesh && isFinite(minY)) {
          rootMesh.position.x -= (minX + maxX) * 0.5;
          rootMesh.position.z -= (minZ + maxZ) * 0.5;
          rootMesh.position.y -= minY;

          const boxW = Math.max(0.15, maxX - minX);
          const boxH = Math.max(0.15, maxY - minY);
          const boxD = Math.max(0.15, maxZ - minZ);
          const maxDim = Math.max(boxW, boxH, boxD);

          contactPlane.scaling.x = boxW * 2.85;
          contactPlane.scaling.z = boxD * 2.85;

          const ortho = Math.max(1.2, maxDim * 2.0);
          sunLight.orthoLeft = -ortho; sunLight.orthoRight = ortho;
          sunLight.orthoTop = ortho;   sunLight.orthoBottom = -ortho;
          sunLight.shadowMaxZ = ortho * 6.0;
          state.currentSunDist = maxDim * 3.4 + 1.5;

          if (ssao) ssao.radius = Math.min(0.20, Math.max(0.05, maxDim * 0.10));

          state.currentCamTarget.set(0, boxH * 0.48, 0);
          const fovScale = 0.47 / Math.max(0.18, camera.fov);
          state.currentCamRadius = maxDim * config.camDefaults.radiusScale * Math.min(2.2, Math.max(0.6, fovScale));
          camera.lowerRadiusLimit = maxDim * 0.35;
          camera.upperRadiusLimit = maxDim * 8.0;
          frameCamera();
        }

        document.getElementById('stat-preset').textContent = preset.label;
        document.getElementById('stat-verts').textContent = preset.verts.toLocaleString();
        document.getElementById('stat-size').textContent = `${preset.sizeKB} KB`;
        document.getElementById('stat-dims').textContent = preset.dimsCm ? `${preset.dimsCm[0]}×${preset.dimsCm[1]}×${preset.dimsCm[2]}cm` : '—';

        if (config.onLoaded) config.onLoaded(state, preset);
        if (config.onMaterials) config.onMaterials(state);
        updateLighting();
      } finally {
        loadingEl.classList.remove('visible');
      }
    }

    // Wire Left Mode Toolbar
    document.querySelectorAll('.mode-btn[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn[data-mode]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.viewMode = btn.dataset.mode;
        ground.isVisible = (state.viewMode === 'pbr');
        contactPlane.isVisible = (state.viewMode === 'pbr');
        if (config.onMaterials) config.onMaterials(state);
      });
    });
    document.getElementById('btn-turntable').addEventListener('click', (e) => {
      state.turntable = !state.turntable;
      e.target.classList.toggle('active', state.turntable);
    });
    document.getElementById('btn-frame').addEventListener('click', frameCamera);
    document.getElementById('btn-guide').addEventListener('click', () => {
      const chk = document.getElementById('chk-guide');
      chk.checked = !chk.checked;
      updateFrameGuide();
    });

    // Wire Bottom-Left Studio & Camera Popover
    const studioPopover = document.getElementById('studio-popover');
    const studioToggle = document.getElementById('btn-studio-dock');
    studioToggle.addEventListener('click', () => {
      const open = studioPopover.classList.toggle('open');
      studioToggle.classList.toggle('open', open);
    });
    document.getElementById('btn-close-studio').addEventListener('click', () => {
      studioPopover.classList.remove('open');
      studioToggle.classList.remove('open');
    });

    document.getElementById('env-select').addEventListener('change', (e) => setEnvironment(e.target.value));
    document.getElementById('hdri-upload').addEventListener('change', (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const url = URL.createObjectURL(f);
      const tex = f.name.toLowerCase().endsWith('.env')
        ? BABYLON.CubeTexture.CreateFromPrefilteredData(url, scene)
        : new BABYLON.HDRCubeTexture(url, scene, 256, false, true, false, true);
      scene.environmentTexture = tex;
      updateLighting();
    });

    function bindLightSlider(id, valId, fmt) {
      const el = document.getElementById(id), vEl = document.getElementById(valId);
      el.addEventListener('input', () => { vEl.textContent = fmt(parseFloat(el.value)); updateLighting(); });
    }
    bindLightSlider('rng-envrot',   'val-envrot',   v => `${Math.round(v)}°`);
    bindLightSlider('rng-envint',   'val-envint',   v => v.toFixed(2));
    bindLightSlider('rng-keyint',   'val-keyint',   v => v.toFixed(2));
    bindLightSlider('rng-keyang',   'val-keyang',   v => `${Math.round(v)}°`);
    bindLightSlider('rng-keyelev',  'val-keyelev',  v => `${Math.round(v)}°`);
    bindLightSlider('rng-exp',      'val-exp',      v => v.toFixed(2));
    bindLightSlider('rng-contrast', 'val-contrast', v => v.toFixed(2));
    bindLightSlider('rng-aostr',    'val-aostr',    v => v.toFixed(2));
    bindLightSlider('rng-shad',     'val-shad',     v => v.toFixed(2));
    document.getElementById('chk-ao').addEventListener('change', updateLighting);

    document.getElementById('bg-select').addEventListener('change', () => {
      const bg = document.getElementById('bg-select').value;
      viewportWrap.classList.remove('bg-dark', 'bg-mid', 'bg-vista');
      if (bg === 'dark') viewportWrap.classList.add('bg-dark');
      else if (bg === 'mid') viewportWrap.classList.add('bg-mid');
      else if (bg === 'vista') viewportWrap.classList.add('bg-vista');
    });

    document.getElementById('rng-focal').addEventListener('input', (e) => {
      document.getElementById('val-focal').textContent = `${Math.round(parseFloat(e.target.value))} mm`;
      updateCameraOptics();
    });
    document.getElementById('chk-dof').addEventListener('change', updateCameraOptics);
    document.getElementById('rng-fstop').addEventListener('input', (e) => {
      document.getElementById('val-fstop').textContent = `f/${parseFloat(e.target.value).toFixed(1)}`;
      updateCameraOptics();
    });
    document.getElementById('chk-autofocus').addEventListener('change', updateCameraOptics);
    document.getElementById('rng-fdist').addEventListener('input', () => {
      document.getElementById('chk-autofocus').checked = false;
      updateCameraOptics();
    });
    document.getElementById('chk-guide').addEventListener('change', updateFrameGuide);
    document.getElementById('snap-aspect').addEventListener('change', updateFrameGuide);
    document.getElementById('snap-res').addEventListener('change', updateFrameGuide);

    // 2K / 4K Native Viewport Snapshot PNG
    document.getElementById('btn-snapshot').addEventListener('click', async () => {
      const transparent = document.getElementById('chk-snap-trans').checked;
      const bgMode = document.getElementById('bg-select').value;
      const focalMM = document.getElementById('rng-focal').value;
      const spec = getSnapshotSpec();

      loadingEl.textContent = `Rendering ${spec.outW} × ${spec.outH} PNG Snapshot...`;
      loadingEl.classList.add('visible');
      await new Promise(r => setTimeout(r, 40));

      try {
        const prevFov = camera.fov;
        const prevScale = engine.getHardwareScalingLevel();
        const prevW = canvas.width, prevH = canvas.height;

        const frameFracH = Math.max(0.15, Math.min(1.0, spec.fh / spec.vh));
        camera.fov = 2.0 * Math.atan(Math.tan(prevFov * 0.5) * frameFracH);

        const maxTex = Math.min(4096, engine.getCaps().maxRenderTextureSize || 4096);
        const capScale = Math.min(1.0, maxTex / Math.max(spec.outW, spec.outH));
        const renderW = Math.round(spec.outW * capScale);
        const renderH = Math.round(spec.outH * capScale);

        engine.setHardwareScalingLevel(1.0);
        engine.setSize(renderW, renderH, true);
        scene.render();
        scene.render();

        const outCanvas = document.createElement('canvas');
        outCanvas.width = renderW; outCanvas.height = renderH;
        const ctx = outCanvas.getContext('2d');

        if (!transparent) {
          const g = ctx.createRadialGradient(renderW * 0.5, renderH * 0.45, 0, renderW * 0.5, renderH * 0.45, Math.max(renderW, renderH) * 0.75);
          if (bgMode === 'dark') { g.addColorStop(0, '#282d3a'); g.addColorStop(1, '#13161f'); }
          else if (bgMode === 'mid') { g.addColorStop(0, '#9ca1ab'); g.addColorStop(1, '#737882'); }
          else if (bgMode === 'vista') { g.addColorStop(0, '#f8f8f8'); g.addColorStop(1, '#f8f8f8'); }
          else { g.addColorStop(0, '#f7f7f9'); g.addColorStop(1, '#e1e3e8'); }
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, renderW, renderH);
        }
        ctx.drawImage(canvas, 0, 0, renderW, renderH);

        const link = document.createElement('a');
        link.download = `Vista_${config.key}_${renderW}x${renderH}_${focalMM}mm.png`;
        link.href = outCanvas.toDataURL('image/png');
        link.click();

        camera.fov = prevFov;
        engine.setHardwareScalingLevel(prevScale);
        engine.setSize(prevW, prevH, true);
        engine.resize();
        scene.render();
      } finally {
        loadingEl.classList.remove('visible');
      }
    });

    // Direct .GLB Export
    document.getElementById('btn-export-glb').addEventListener('click', async () => {
      loadingEl.textContent = 'Exporting .GLB...';
      loadingEl.classList.add('visible');
      try {
        const prevG = ground.isVisible, prevC = contactPlane.isVisible;
        ground.isVisible = false; contactPlane.isVisible = false;
        const glb = await BABYLON.GLTF2Export.GLBAsync(scene, `Vista_${config.key}`, {
          shouldExportNode: (node) => node !== ground && node !== contactPlane
        });
        glb.downloadFiles();
        ground.isVisible = prevG; contactPlane.isVisible = prevC;
      } finally {
        loadingEl.classList.remove('visible');
      }
    });

    // Print / Artwork Upload & Reset
    const artInput = document.getElementById('artwork-upload');
    if (artInput) {
      artInput.addEventListener('change', (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        const tex = new BABYLON.Texture(URL.createObjectURL(f), scene, false, false);
        tex.anisotropicFilteringLevel = 16;
        state.customArtworkTex = tex;
        const chkGrid = document.getElementById('chk-grid');
        if (chkGrid) chkGrid.checked = true;
        if (config.onMaterials) config.onMaterials(state);
      });
    }

    document.getElementById('btn-reset').addEventListener('click', () => {
      state.customArtworkTex = null;
      if (config.onReset) config.onReset(state);
      if (config.onMaterials) config.onMaterials(state);
      updateLighting();
    });

    // Render Loop
    let lastFps = performance.now();
    engine.runRenderLoop(() => {
      const now = performance.now();
      if (config.onFrame) config.onFrame(state, now);
      if (state.turntable) camera.alpha += 0.0045;
      if (pipeline.depthOfFieldEnabled && document.getElementById('chk-autofocus').checked) {
        const d = Math.max(0.2, BABYLON.Vector3.Distance(camera.position, camera.target));
        pipeline.depthOfField.focusDistance = d * 1000.0;
      }
      scene.render();
      if (now - lastFps > 450) {
        document.getElementById('stat-fps').textContent = Math.round(engine.getFps());
        lastFps = now;
      }
    });
    window.addEventListener('resize', () => { engine.resize(); updateFrameGuide(); });

    // Boot
    (async () => {
      setEnvironment('studio');
      updateCameraOptics();
      updateFrameGuide();
      if (config.manifestUrl) {
        const res = await fetch(config.manifestUrl);
        state.manifest = await res.json();
        const presetSelect = document.getElementById('preset-select');
        if (presetSelect) {
          presetSelect.innerHTML = '';
          for (const p of state.manifest.presets) {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = `${p.label} (${p.sizeKB} KB)`;
            presetSelect.appendChild(opt);
          }
          presetSelect.addEventListener('change', () => loadPreset(presetSelect.value));
          await loadPreset(state.manifest.presets[0].id);
        }
      }
    })();

    return { state, loadPreset, updateLighting, updateCameraOptics, frameCamera };
  }

  global.createVistaStudio = createStudio;
})(window);
