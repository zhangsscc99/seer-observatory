// Unwrap the live shader's fuel/temperature field into two horizontal rings.
// The camera and postprocessing never enter the phase measurement.
export async function sampleRings(page, wake = false) {
  return page.evaluate(wake => {
    const { camera, post } = window.__seer;
    const { renderer } = post;
    const fire = post.scene.getObjectByName('fire-volume');
    const original = fire.material;
    const probe = original.clone();
    probe.uniforms = original.uniforms;
    probe.vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
    // Follow the moving wall for the local wake only. Global turn angles
    // below remain on world-space rings. A104 has no spine texture.
    const frame = original.uniforms.uSpine ? `
        vec4 spine = spineAt(0.46, 0.0);
        vec2 center = spine.xy;
        float dilation = spine.z / (0.445 + 0.135 * exp(-4.6));
        angle += spine.w;` : 'vec2 center = vec2(0.0); float dilation = 1.0;';
    // In the co-rotating frame, the thin skin passes outside the bright lip.
    // Keep cool red fragments in this profile even after their heat drops.
    probe.fragmentShader = original.fragmentShader.split('void main()')[0] + (wake ? `
      void main() {
        float angle = gl_FragCoord.x * 6.2831853 / 360.0 + uSpin - 11.6 * 0.46;
        ${frame}
        float signal = 0.0;
        for (int i = 14; i < 25; ++i) {
          float r = 0.30 + 0.015 * float(i);
          vec2 xz = center + r * dilation * vec2(cos(angle), sin(angle));
          vec4 f = combustion(vec3(xz.x, 0.46, xz.y));
          signal += f.x * (0.28 + 0.72 * clamp(f.y, 0.0, 1.0));
        }
        gl_FragColor = vec4(vec3(signal / 11.0), 1.0);
      }` : `
      void main() {
        float angle = gl_FragCoord.x * 6.2831853 / 360.0;
        float h = gl_FragCoord.y < 1.0 ? 0.21 : 0.79;
        float signal = 0.0;
        for (int i = 0; i < 15; ++i) {
          float r = 0.35 + 0.04 * float(i);
          vec4 f = combustion(vec3(r * cos(angle), h, r * sin(angle)));
          signal += f.x * clamp(f.y, 0.0, 1.0);
        }
        gl_FragColor = vec4(vec3(signal / 15.0), 1.0);
      }`);
    const mask = camera.layers.mask;
    const gl = renderer.getContext();
    const pixels = new Uint8Array(360 * 2 * 4);
    try {
      fire.material = probe;
      camera.layers.mask = fire.layers.mask;
      renderer.setViewport(0, 0, 360, 2);
      renderer.render(fire, camera);
      gl.readPixels(0, 0, 360, 2, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      camera.layers.mask = mask;
      fire.material = original;
      probe.dispose();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
    if (wake) return Array.from({ length: 120 }, (_, i) => pixels[((250 + i) % 360) * 4]);
    // Second harmonic locates the two arms, modulo 180 degrees.
    return [0, 1].map(row => {
      let x = 0, y = 0;
      for (let i = 0; i < 360; i++) {
        const v = pixels[(360 * row + i) * 4];
        x += v * Math.cos(i * Math.PI / 90);
        y += v * Math.sin(i * Math.PI / 90);
      }
      if (Math.hypot(x, y) < 1) throw new Error('Missing spiral signal');
      return Math.atan2(y, x) * 90 / Math.PI;
    });
  }, wake);
}
