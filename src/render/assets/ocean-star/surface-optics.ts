// Optical fields use world metres so a surface patch can light a shaft and appear in a receiver's projection.
export const SurfaceSwell = /* glsl */ `
  vec4 oceanSwell(vec2 p, float time) {
    vec2 kA = vec2(0.137, 0.319);
    vec2 kB = vec2(-0.269, 0.289);
    vec2 kC = vec2(0.521, -0.323);
    vec2 bendA = vec2(0.097, -0.046);
    vec2 bendB = vec2(0.044, 0.122);
    float warpA = dot(p, bendA) - time * 0.31;
    float warpB = dot(p, bendB) + time * 0.39;
    vec3 phase = vec3(dot(p, kA) + time * 0.91 + 1.45 * sin(warpA),
                      dot(p, kB) - time * 1.14 + 1.18 * sin(warpB),
                      dot(p, kC) + time * 1.62 + 0.91 * sin(warpA - warpB));
    vec3 height = sin(phase);
    vec3 slope = cos(phase) * vec3(0.96, 0.63, 0.28);
    vec2 gradient = slope.x * (kA + 1.45 * bendA * cos(warpA))
                  + slope.y * (kB + 1.18 * bendB * cos(warpB))
                  + slope.z * (kC + 0.91 * (bendA - bendB) * cos(warpA - warpB));
    float elevation = dot(height, vec3(0.44, 0.30, 0.14));
    // Signed curvature is a proxy for the convergence of nearby refracted rays.
    float focus = clamp(0.48 + dot(height, vec3(-0.17, -0.16, -0.14)), 0.0, 1.0);
    return vec4(gradient, elevation, focus);
  }
`;

export const ProjectedCaustics = /* glsl */ `
  ${SurfaceSwell}

  float projectedCaustic(sampler2D field, vec2 surfaceXZ, float depth, float time, float fineDetail) {
    vec4 wave = oceanSwell(surfaceXZ, time);
    // Refraction stretches the pattern further below the surface. Cross-swell advection keeps
    // neighbouring ridges coherent while moving the seams and convergence points independently.
    vec2 bent = surfaceXZ + wave.xy * (0.72 + min(depth, 24.0) * 0.18);
    vec3 mainLens = texture2D(field, bent * 0.091 + vec2(time * 0.018, time * 0.010)).rgb;
    vec2 cross = mat2(0.81, -0.586, 0.586, 0.81) * (surfaceXZ - wave.xy * 1.27);
    vec3 crossLens = texture2D(field, cross * 0.147 + vec2(0.37 - time * 0.014, 0.68 + time * 0.023)).rgb;
    float opening = smoothstep(0.32, 0.71, wave.w * 0.61 + crossLens.g * 0.39);
    float crossOpening = smoothstep(0.42, 0.76, wave.w * 0.32 + mainLens.g * 0.68);
    float ridges = mainLens.r * mainLens.r * opening * 1.10;
    ridges += crossLens.r * crossLens.r * crossOpening * 0.52;
    float convergence = mainLens.r * crossLens.r * (0.22 + 0.48 * opening);
    float capillary = mainLens.b * mainLens.b * crossOpening * fineDetail * 0.26;
    return ridges + convergence + capillary;
  }
`;
