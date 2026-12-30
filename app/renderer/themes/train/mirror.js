import { LOW, toSun } from "./sun.js";

// The water as a mirror: the scene is drawn once more, seen from under the water, at half size, and laid over the water; the flatter one
// looks at it the stronger it is. Toward the low sun its light lies on it, sharp in the middle and wide around. `hide`: what lies under the water and must not be in the picture. `points`: their size is in pixels, and the picture has half as many.
export function waterMirror({ size, map, y, hide, points = [] }) {
  const T = globalThis.THREE, target = new T.WebGLRenderTarget(16, 16, { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat });
  const eye = new T.PerspectiveCamera(), matrix = new T.Matrix4(), px = new T.Vector2(), old = new T.Color();
  const uniforms = { map: { value: map }, mirror: { value: target.texture }, matrix: { value: matrix }, time: { value: 0 }, dull: { value: 0 }, level: { value: 0 }, sun: { value: toSun(LOW) }, glow: { value: new T.Color(0xffa45c) }, eye: { value: new T.Vector3() } };
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: "uniform mat4 matrix; varying vec4 vM; varying vec2 vUv; varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vM = matrix * w; vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform sampler2D map, mirror; uniform float time, dull, level; uniform vec3 eye, sun, glow; varying vec4 vM; varying vec2 vUv; varying vec3 vW;
      void main() {
        vec3 d = eye - vW; float far = length(d), up = d.y / far, f = mix(0.34, 0.8, pow(1.0 - up, 2.5)) * (1.0 - 0.45 * dull);
        float w = sin(vW.z * 3.1 + time * 0.5 + sin(vW.x * 0.7) * 1.2) + 0.6 * sin(vW.z * 7.3 - time * 0.35 + vW.x * 0.9);
        vec4 r = texture2D(mirror, vM.xy / vM.w + vec2(0.0011, 0.0004) * w * (1.0 + 1.5 * dull) / (1.0 + far * 0.025));
        vec3 water = texture2D(map, vUv).rgb; float k = clamp(r.a, 0.0, 1.0) * f, a = 0.42;
        // how far the water would have to lean to mirror the sun into the eye: little leaning is common, much is rare
        vec3 h = sun + d / far; vec2 lean = h.xz / h.y + vec2(0.05, 0.035) * w / (1.0 + far * 0.012); float off = dot(lean, lean);
        // painted, not photographed: one narrow band that fades evenly to all sides; the sparkle on it are strokes of light (sea.js)
        float s = level * (1.0 - r.a) * 0.62 * exp(-off / 0.09), b = mix(a, 1.0, k);
        gl_FragColor = vec4(mix(mix(water * a, r.rgb, k) / max(b, 0.001), glow, s), mix(b, 1.0, s));
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material); mesh.name = "water"; mesh.position.y = y; mesh.renderOrder = -2; mesh.frustumCulled = false; mesh.raycast = () => {};
  const from = new T.Vector3(), to = new T.Vector3(), turn = new T.Matrix4(), plane = new T.Plane(), clip = new T.Vector4(), q = new T.Vector4(); let busy = false;
  /** Put `eye` under the water where the camera's mirror image is, and cut off what is below the surface. */
  function aim(camera) {
    turn.extractRotation(camera.matrixWorld); to.set(0, 0, -1).applyMatrix4(turn).add(from);
    eye.position.set(from.x, 2 * y - from.y, from.z); eye.up.set(0, 1, 0).applyMatrix4(turn); eye.up.y *= -1; eye.up.negate(); eye.lookAt(to.x, 2 * y - to.y, to.z);
    eye.near = camera.near; eye.far = camera.far; eye.updateMatrixWorld(); eye.projectionMatrix.copy(camera.projectionMatrix);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    plane.setFromNormalAndCoplanarPoint(to.set(0, 1, 0), from.set(0, y, 0)).applyMatrix4(eye.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
  }
  mesh.onBeforeRender = (r, scene, camera) => {
    if (busy || !camera.isPerspectiveCamera) return;
    from.setFromMatrixPosition(camera.matrixWorld); if (from.y <= y) return;
    uniforms.eye.value.copy(from); r.getDrawingBufferSize(px); const w = Math.max(1, px.x >> 1), h = Math.max(1, px.y >> 1); if (target.width !== w || target.height !== h) target.setSize(w, h);
    aim(camera);
    const was = r.getRenderTarget(), background = scene.background, alpha = r.getClearAlpha(), shadows = r.shadowMap.autoUpdate, seen = hide.map((o) => o.visible); r.getClearColor(old);
    busy = true; mesh.visible = false; for (const o of hide) o.visible = false; for (const o of points) o.material.size /= 2; scene.background = null; r.shadowMap.autoUpdate = false;
    try { r.setClearColor(0x000000, 0); r.setRenderTarget(target); r.state.buffers.depth.setMask(true); r.clear(); r.render(scene, eye); } finally {
      r.setRenderTarget(was); r.setClearColor(old, alpha); r.shadowMap.autoUpdate = shadows; scene.background = background; hide.forEach((o, i) => { o.visible = seen[i]; }); for (const o of points) o.material.size *= 2; mesh.visible = true; busy = false;
    }
  };
  return { mesh, update(t, dull, sun) { uniforms.level.value = sun; uniforms.time.value = t; uniforms.dull.value = dull; }, dispose() { target.dispose(); material.dispose(); mesh.geometry.dispose(); } };
}
