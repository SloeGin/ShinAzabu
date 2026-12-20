// Prompt v4 §3 renderer + post-processing: WebGLRenderer({antialias}), pixelRatio min(dpr, 2),
// localClippingEnabled; EffectComposer = RenderPass + UnrealBloomPass(0.7, 0.5, 0.78) (bloom is the last
// pass and renders to screen itself, so no CopyShader pass is added); resize keeps renderer/composer/bloom in sync.
const R = () => globalThis.THREE;

export const RENDER = Object.freeze({ maxDpr: 2, bloom: Object.freeze({ strength: 0.7, radius: 0.5, threshold: 0.78 }), bloomMaxPixels: 3e6 });
/**
 * Bloom's internal resolution scale for a drawing buffer of bw × bh pixels: 1 up to bloomMaxPixels, then
 * sqrt(max / pixels). The scene still renders at full pixel ratio; only the blurred bloom chain is smaller
 * (F3 fix: a 6K window at dpr 2 is 18.5 Mpx, and full-size bloom alone used most of the 16.7 ms budget).
 */
export const bloomScale = (bw, bh, max = RENDER.bloomMaxPixels) => Math.min(1, Math.sqrt(max / Math.max(1, bw * bh)));

export function createCore(host, scene, camera) {
  const T = R();
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  const dpr = () => Math.min(window.devicePixelRatio || 1, RENDER.maxDpr);
  renderer.setPixelRatio(dpr());
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.localClippingEnabled = true;
  const cv = renderer.domElement;
  cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none";
  host.appendChild(cv);

  const composer = new T.EffectComposer(renderer);
  composer.setPixelRatio(dpr());
  composer.setSize(host.clientWidth, host.clientHeight);
  // 24-bit depth: this three.js gives a render target's depth renderbuffer only 16 bits, and the whole scene is drawn
  // through the composer's targets. At 16 bits (near 0.5, far 800·s) depth steps reach ≈ 0.3 m 100 m out, so the city's
  // outline hulls (0.026·s larger than their buildings) z-fought into jagged teeth along every rooftop edge. A depth
  // texture of UnsignedIntType is DEPTH_COMPONENT24 on WebGL2; three resizes it with its target. One per target (a clone
  // would share it).
  const depthTex = [composer.renderTarget1, composer.renderTarget2].map((rt) => (rt.depthTexture = new T.DepthTexture(rt.width, rt.height, T.UnsignedIntType)));
  const renderPass = new T.RenderPass(scene, camera);
  const { strength, radius, threshold } = RENDER.bloom;
  const bloom = new T.UnrealBloomPass(new T.Vector2(host.clientWidth, host.clientHeight), strength, radius, threshold);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  const sizeBloom = (w, h) => { const bw = w * dpr(), bh = h * dpr(), k = bloomScale(bw, bh); bloom.setSize(Math.round(bw * k), Math.round(bh * k)); };
  sizeBloom(host.clientWidth, host.clientHeight);

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(dpr()); composer.setPixelRatio(dpr());
    renderer.setSize(w, h);
    composer.setSize(w, h);            // resizes every pass at w·dpr × h·dpr …
    sizeBloom(w, h);                   // … then caps the bloom chain (bloomScale)
    return w / h;
  }
  return {
    renderer, composer, bloom, canvas: cv, resize,
    setCamera(c) { renderPass.camera = c; },
    render(dt) { composer.render(dt); },
    dispose() { composer.renderTarget1?.dispose(); composer.renderTarget2?.dispose(); depthTex.forEach((d) => d.dispose()); bloom.dispose?.(); renderer.dispose(); cv.remove(); },
  };
}
