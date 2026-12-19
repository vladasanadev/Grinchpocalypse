/* GRINCH.exe: The Grinchpocalypse
   A realistic winter-night horde shooter. Plain script, Three.js r128 (UMD) from cdnjs.
   Sections: utils · renderer/post · materials · geometry · instanced systems · player · world builders ·
             enemies · weapons · perks · machines · boss · pickups · levels · HUD · input · audio · loop */
{
const boot = () => {
const T = THREE;
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const pick = a => a[(Math.random() * a.length) | 0];
const TAU = Math.PI * 2;
const angLerp = (a, b, t) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * t; };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchDev = matchMedia('(pointer: coarse)').matches;
if (touchDev) document.body.classList.add('touch');
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------------- storage ---------------- */
const store = {
  get() { try { return JSON.parse(localStorage.getItem('grinchexe') || '{}'); } catch (e) { return {}; } },
  set(o) { try { localStorage.setItem('grinchexe', JSON.stringify(o)); } catch (e) { /* storage may be blocked */ } }
};
const prog = Object.assign({ unlocked: 1, best: 0, bestCombo: 0, wins: 0 }, store.get());

/* ---------------- renderer + HDR post ----------------
   The scene renders in linear light into a half-float target (with a depth texture for SSAO and
   depth of field). One composite pass adds bloom, AO, FXAA, ACES tone mapping, gamma and the grade. */
const canvas = $('game');
const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(46, 1, 0.3, 720);
const bayerV = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayerA = new Uint8Array(64);
bayerV.forEach((v, i) => { bayerA[i * 4] = bayerA[i * 4 + 1] = bayerA[i * 4 + 2] = v * 16; bayerA[i * 4 + 3] = 255; });
const bayerTex = new T.DataTexture(bayerA, 4, 4, T.RGBAFormat);
bayerTex.magFilter = bayerTex.minFilter = T.NearestFilter; bayerTex.wrapS = bayerTex.wrapT = T.RepeatWrapping; bayerTex.needsUpdate = true;
const postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postU = { tB: { value: bayerTex }, time: { value: 0 }, ab: { value: 0 }, gl: { value: 0 }, dmg: { value: 0 }, fade: { value: 1 }, tint: { value: new T.Vector3(1, 1, 1) } };

/* ---------------- quality presets ----------------
   HIGH: full resolution, 2048 soft moon shadows, SSAO. FAST: lower internal resolution, 1024 shadows, no SSAO.
   The game drops to FAST by itself if the first seconds run slowly. */
const glowU = { lamp: { value: 1 }, fx: { value: 1 }, blood: { value: 1 }, pick: { value: 1 }, snow: { value: 1 } };
const ptMaxU = { value: 1e4 };
const glctx = renderer.getContext(), isGL2 = renderer.capabilities.isWebGL2;
const canHalf = isGL2 && !!(glctx.getExtension('EXT_color_buffer_float') || glctx.getExtension('EXT_color_buffer_half_float'));
const POST0 = { pixel: 0, barrel: 0, scan: 0, mask: 0, dither: 0, vig: 0.8, grain: 0.03, fxaa: 1, expo: 1, tone: 1, sat: 1, con: 1, lo: [1, 1, 1], hi: [1, 1, 1], abK: 1, abR: 0, idleGl: 1, ao: 0, aoR: 1.2, ink: 0, bands: 0, half: 0, paper: 0, dof: 0, dofMode: 0, tiltC: 0.5, tiltW: 0.12, letter: 0, globe: 0 };
const POST_REAL = { vig: 0.62, grain: 0.02, expo: 1.0, sat: 1.04, con: 1.03, lo: [0.95, 1.0, 1.06], hi: [1.01, 1.0, 0.975], abK: 0.4, abR: 0.0006, idleGl: 0, ao: 0.85, aoR: 0.85, dof: 1, dofMode: 2 };
const LOOKS = [
  { key: 'real', name: 'HIGH', res: { max: 2.6e6 }, hdr: true, shadow: { size: 2048 }, moonDir: [-34, 46, -40],
    bloom: { th: 1.0, knee: 0.8, a: 0.38, b: 0.62, sa: 1.25, sb: 1.8 }, post: POST_REAL },
  { key: 'lite', name: 'FAST', res: { max: 1.05e6 }, hdr: true, shadow: { size: 1024 }, moonDir: [-34, 46, -40],
    bloom: { th: 1.0, knee: 0.8, a: 0.38, b: 0.62, sa: 1.25, sb: 1.8 }, post: Object.assign({}, POST_REAL, { ao: 0 }) }
];
let LK = LOOKS[0], lookI = 0, shadowOn = true, dofFocus = 30, qScale = 1;
const lookBox = null;

const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const brightU = { tD: { value: null }, tx: { value: new T.Vector2(1, 1) }, th: { value: 1 }, knee: { value: 0.5 } };
const brightMat = new T.ShaderMaterial({
  uniforms: brightU, depthTest: false, depthWrite: false, vertexShader: quadVS,
  fragmentShader: `uniform sampler2D tD; uniform vec2 tx; uniform float th; uniform float knee; varying vec2 vUv;
void main(){
  vec3 c = (texture2D(tD, vUv + tx * vec2(-1.0, -1.0)).rgb + texture2D(tD, vUv + tx * vec2(1.0, -1.0)).rgb + texture2D(tD, vUv + tx * vec2(-1.0, 1.0)).rgb + texture2D(tD, vUv + tx * vec2(1.0, 1.0)).rgb) * 0.25;
  if (th >= 0.0) {
    float br = max(c.r, max(c.g, c.b));
    float s = clamp(br - th + knee, 0.0, 2.0 * knee); s = s * s / (4.0 * knee + 1e-4);
    c *= max(s, br - th) / max(br, 1e-4);
  }
  gl_FragColor = vec4(min(c, vec3(40.0)), 1.0);
}`
});
const blurU = { tD: { value: null }, dir: { value: new T.Vector2(1, 0) } };
const blurMat = new T.ShaderMaterial({
  uniforms: blurU, depthTest: false, depthWrite: false, vertexShader: quadVS,
  fragmentShader: `uniform sampler2D tD; uniform vec2 dir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tD, vUv).rgb * 0.2270270270;
  c += (texture2D(tD, vUv + dir * 1.3846153846).rgb + texture2D(tD, vUv - dir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(tD, vUv + dir * 3.2307692308).rgb + texture2D(tD, vUv - dir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`
});
const fxU = {
  tD: { value: null }, tZ: { value: bayerTex }, tBA: { value: null }, tBB: { value: null }, tDF: { value: null }, tB: postU.tB,
  res: { value: new T.Vector2(1, 1) }, sres: { value: new T.Vector2(1, 1) }, time: postU.time, ab: postU.ab, gl: postU.gl, dmg: postU.dmg, fade: postU.fade, tint: postU.tint,
  uPixel: { value: 0 }, uBarrel: { value: 0 }, uScan: { value: 0 }, uScanRes: { value: 300 }, uMask: { value: 0 }, uDither: { value: 0 }, uVig: { value: 1 }, uGrain: { value: 0 }, uFxaa: { value: 1 },
  uExpo: { value: 1 }, uTone: { value: 1 }, uSat: { value: 1 }, uCon: { value: 1 }, uLo: { value: new T.Vector3(1, 1, 1) }, uHi: { value: new T.Vector3(1, 1, 1) },
  uBloom: { value: new T.Vector2(0, 0) }, uAbK: { value: 1 }, uAbR: { value: 0 }, uIdleGl: { value: 1 },
  uDepth: { value: 0 }, uNear: { value: camera.near }, uFar: { value: camera.far }, uTanH: { value: new T.Vector2(1, 1) },
  uAO: { value: 0 }, uAOR: { value: 1 }, uInk: { value: 0 }, uBands: { value: 0 }, uHalf: { value: 0 }, uPaper: { value: 0 },
  uDof: { value: 0 }, uDofMode: { value: 0 }, uFocus: { value: 30 }, uTiltC: { value: 0.5 }, uTiltW: { value: 0.12 }, uLetter: { value: 0 }, uGlobe: { value: 0 }
};
const fxMat = new T.ShaderMaterial({
  uniforms: fxU, depthTest: false, depthWrite: false, vertexShader: quadVS, extensions: { derivatives: true },
  fragmentShader: `
uniform sampler2D tD; uniform sampler2D tZ; uniform sampler2D tBA; uniform sampler2D tBB; uniform sampler2D tDF; uniform sampler2D tB;
uniform vec2 res; uniform vec2 sres; uniform float time; uniform float ab; uniform float gl; uniform float dmg; uniform float fade; uniform vec3 tint;
uniform float uPixel; uniform float uBarrel; uniform float uScan; uniform float uScanRes; uniform float uMask; uniform float uDither; uniform float uVig; uniform float uGrain; uniform float uFxaa;
uniform float uExpo; uniform float uTone; uniform float uSat; uniform float uCon; uniform vec3 uLo; uniform vec3 uHi;
uniform vec2 uBloom; uniform float uAbK; uniform float uAbR; uniform float uIdleGl;
uniform float uDepth; uniform float uNear; uniform float uFar; uniform vec2 uTanH;
uniform float uAO; uniform float uAOR; uniform float uInk; uniform float uBands; uniform float uHalf; uniform float uPaper;
uniform float uDof; uniform float uDofMode; uniform float uFocus; uniform float uTiltC; uniform float uTiltW; uniform float uLetter; uniform float uGlobe;
varying vec2 vUv;
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float vz(vec2 p){ float d = texture2D(tZ, p).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 vpos(vec2 p, float z){ return vec3((p * 2.0 - 1.0) * uTanH * z, -z); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 fxaa(vec2 p, vec2 r){
  vec3 nw = texture2D(tD, p + vec2(-1.0, -1.0) * r).rgb, ne = texture2D(tD, p + vec2(1.0, -1.0) * r).rgb;
  vec3 sw = texture2D(tD, p + vec2(-1.0, 1.0) * r).rgb, se = texture2D(tD, p + vec2(1.0, 1.0) * r).rgb, m = texture2D(tD, p).rgb;
  float lnw = lum(nw), lne = lum(ne), lsw = lum(sw), lse = lum(se), lm = lum(m);
  float lmin = min(lm, min(min(lnw, lne), min(lsw, lse))), lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float rd = max((lnw + lne + lsw + lse) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + rd), -8.0, 8.0) * r;
  vec3 a = 0.5 * (texture2D(tD, p + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tD, p + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tD, p - dir * 0.5).rgb + texture2D(tD, p + dir * 0.5).rgb);
  float lb = lum(b);
  return (lb < lmin || lb > lmax) ? a : b;
}
void main(){
  vec2 c = vUv * 2.0 - 1.0;
  c *= 1.0 + dot(c, c) * uBarrel;
  vec2 uv = c * 0.5 + 0.5;
  float rr = length(c);
  if (uGlobe > 0.0) uv -= c * 0.05 * uGlobe * smoothstep(0.55, 1.4, rr) * rr;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  const float g = 0.0;
  vec2 pix = floor(uv * res);
  vec2 px = uPixel > 0.5 ? (pix + 0.5) / res : uv;
  vec2 rp = 1.0 / res;
  vec3 col = uFxaa > 0.5 ? fxaa(px, rp) : texture2D(tD, px).rgb;
  vec2 off = vec2((ab + g * 0.01) * uAbK, 0.0) + c * (uAbR * dot(c, c));
  if (abs(off.x) + abs(off.y) > 0.0003) { col.r = texture2D(tD, px + off).r; col.b = texture2D(tD, px - off).b; }
  float z = 30.0, ink = 0.0;
  if (uDepth > 0.5) {
    z = vz(px);
    vec3 P = vpos(px, z);
    vec2 ox = vec2(rp.x, 0.0), oy = vec2(0.0, rp.y);
    vec3 Pr = vpos(px + ox, vz(px + ox)), Pl = vpos(px - ox, vz(px - ox)), Pu = vpos(px + oy, vz(px + oy)), Pd = vpos(px - oy, vz(px - oy));
    vec3 ddx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl, ddy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
    vec3 N = normalize(cross(ddx, ddy));
    if (uAO > 0.0 && z < uFar * 0.9) {
      vec2 radv = uAOR / (2.0 * z * uTanH);
      float a0 = h1(gl_FragCoord.xy) * 6.2831853, occ = 0.0;
      for (int i = 0; i < 12; i++) {
        float fi = float(i), an = a0 + fi * 2.3999632, rs = (fi + 0.5) / 12.0;
        vec2 su = px + vec2(cos(an), sin(an)) * radv * rs;
        vec3 v = vpos(su, vz(su)) - P;
        float d = length(v);
        occ += max(0.0, dot(N, v) / max(d, 1e-4) - 0.3) * (1.0 - smoothstep(uAOR * 0.7, uAOR * 1.8, d)) * step(0.004 * z, d);
      }
      col *= 1.0 - clamp(occ / 12.0 * uAO * 2.6 * smoothstep(0.06, 0.28, abs(dot(N, normalize(P)))), 0.0, 0.85);
    }
    if (uInk > 0.0) {
      vec2 o = rp * max(1.25, res.y / 620.0);
      float zl = vz(px - vec2(o.x, 0.0)), zr = vz(px + vec2(o.x, 0.0)), zu = vz(px + vec2(0.0, o.y)), zd = vz(px - vec2(0.0, o.y));
      float lap = (abs(1.0 / zl + 1.0 / zr - 2.0 / z) + abs(1.0 / zu + 1.0 / zd - 2.0 / z)) * z;
      ink = smoothstep(0.004, 0.016, lap) * (1.0 - smoothstep(uFar * 0.22, uFar * 0.32, z));
    }
  }
  if (uInk > 0.0) {
    vec2 o = rp * max(1.25, res.y / 620.0);
    float el = abs(lum(texture2D(tD, px - vec2(o.x, 0.0)).rgb) - lum(texture2D(tD, px + vec2(o.x, 0.0)).rgb)) + abs(lum(texture2D(tD, px + vec2(0.0, o.y)).rgb) - lum(texture2D(tD, px - vec2(0.0, o.y)).rgb));
    ink = max(ink, smoothstep(0.3, 0.65, el) * 0.75) * uInk;
  }
  if (uDof > 0.0) {
    float coc = uDofMode < 1.5 ? smoothstep(uTiltW, uTiltW + 0.28, abs(vUv.y - uTiltC)) : smoothstep(uFocus * 1.12, uFocus * 1.8, z);
    col = mix(col, texture2D(tDF, uv).rgb, clamp(coc, 0.0, 1.0) * uDof);
  }
  vec2 bu = uPixel > 0.5 ? px : uv;
  col += texture2D(tBA, bu).rgb * uBloom.x + texture2D(tBB, bu).rgb * uBloom.y;
  col *= uExpo;
  if (uTone > 0.5) col = aces(col);
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  float l = lum(col);
  col = mix(vec3(l), col, uSat);
  col = max((col - 0.5) * uCon + 0.5, 0.0);
  col *= mix(uLo, uHi, smoothstep(0.05, 0.75, l));
  col *= tint;
  if (uBands > 0.0) {
    float L0 = max(lum(col), 0.001);
    float Lq = max((floor(L0 * uBands) + smoothstep(0.42, 0.58, fract(L0 * uBands))) / uBands, 0.22);
    col *= mix(1.0, Lq / L0, 0.8);
    if (uHalf > 0.0) {
      vec2 fc = gl_FragCoord.xy / (4.5 * max(1.0, sres.y / 900.0));
      vec2 q = vec2(fc.x + fc.y, fc.y - fc.x) * 0.7071;
      float dk = 1.0 - clamp(L0 * 1.6, 0.0, 1.0);
      float dm = 1.0 - smoothstep(-0.06, 0.06, length(fract(q) - 0.5) - sqrt(dk) * 0.55);
      col *= 1.0 - dm * uHalf * 0.6 * smoothstep(0.15, 0.55, dk);
    }
  }
  col = mix(col, vec3(0.035, 0.02, 0.05), clamp(ink, 0.0, 1.0));
  if (uPaper > 0.0) col *= mix(vec3(1.0), vec3(1.03, 0.99, 0.9) * (0.94 + 0.08 * h1(floor(gl_FragCoord.xy * 0.5))), uPaper);
  if (uDither > 0.0) { float b = texture2D(tB, (pix + 0.5) / 4.0).r; col = floor(col * uDither + b) / uDither; }
  float vig = smoothstep(1.45, 0.45, rr);
  col *= mix(1.0 - 0.58 * uVig, 1.0, vig);
  col = mix(col, vec3(0.5, 0.0, 0.03), clamp(dmg * (1.25 - vig), 0.0, 1.0) * 0.6);
  if (uScan > 0.0) col *= mix(1.0, 0.72 + 0.28 * sin(3.14159 * fract(uv.y * uScanRes)), uScan);
  if (uMask > 0.0) { float m = mod(gl_FragCoord.x, 3.0); col *= mix(vec3(1.0), m < 1.0 ? vec3(1.06, 0.96, 0.96) : (m < 2.0 ? vec3(0.96, 1.06, 0.96) : vec3(0.96, 0.96, 1.06)), uMask); }
  if (uGlobe > 0.0) {
    col *= mix(1.0, 0.3, smoothstep(0.95, 1.4, rr) * uGlobe);
    col += vec3(0.5, 0.65, 1.0) * smoothstep(1.02, 1.18, rr) * (1.0 - smoothstep(1.18, 1.36, rr)) * 0.16 * uGlobe;
    float an = atan(c.y, c.x);
    col += vec3(1.0) * smoothstep(0.045, 0.0, abs(rr - 0.9)) * smoothstep(1.75, 2.15, an) * (1.0 - smoothstep(2.55, 2.85, an)) * 0.3 * uGlobe;
    col += vec3(1.0, 0.97, 0.9) * smoothstep(0.1, 0.0, length((c - vec2(0.66, -0.6)) * vec2(1.0, 2.4))) * 0.16 * uGlobe;
    float asp = sres.x / sres.y;
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      vec2 fp = vec2(fract(h1(vec2(fi, 1.3)) + sin(time * 0.31 + fi * 1.7) * 0.04), fract(h1(vec2(fi, 7.1)) - time * (0.015 + 0.025 * h1(vec2(fi, 3.7)))));
      float rs = 0.025 + 0.045 * h1(vec2(fi, 9.2));
      float dd = length((vUv - fp) * vec2(asp, 1.0));
      col += vec3(0.85, 0.92, 1.0) * (smoothstep(rs, rs * 0.7, dd) * 0.05 + smoothstep(0.012, 0.0, abs(dd - rs * 0.85)) * 0.04) * uGlobe;
    }
  }
  if (abs(vUv.y - 0.5) > 0.5 - uLetter) col = vec3(0.0);
  col += (h1(gl_FragCoord.xy + fract(time) * 100.0) - 0.5) * uGrain;
  gl_FragColor = vec4(col * fade, 1.0);
}`
});
const quadScene = new T.Scene(), quad = new T.Mesh(new T.PlaneGeometry(2, 2), fxMat);
quad.frustumCulled = false; quadScene.add(quad);
function pass(mat, target) { quad.material = mat; mat.uniformsNeedUpdate = true; renderer.setRenderTarget(target); renderer.render(quadScene, postCam); }
function blurPass(src, dst, dx, dy) { blurU.tD.value = src.texture; blurU.dir.value.set(dx / src.width, dy / src.height); pass(blurMat, dst); }
function downPass(src, dst, th, knee) { brightU.tD.value = src.texture; brightU.tx.value.set(1 / src.width, 1 / src.height); brightU.th.value = th; brightU.knee.value = knee || 0.5; pass(brightMat, dst); }
const FT = {};
function freeTargets() { for (const k in FT) { if (FT[k].depthTexture) FT[k].depthTexture.dispose(); FT[k].dispose(); delete FT[k]; } }
function mkRT(w, h, hdr, near, depth) {
  const t = new T.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
    minFilter: T.LinearFilter, magFilter: near ? T.NearestFilter : T.LinearFilter, type: hdr ? T.HalfFloatType : T.UnsignedByteType,
    format: T.RGBAFormat, depthBuffer: !!depth, stencilBuffer: false
  });
  t.texture.generateMipmaps = false;
  if (depth === 2) { t.depthTexture = new T.DepthTexture(t.width, t.height); t.depthTexture.type = T.FloatType; }
  return t;
}
function lookPost() { return Object.assign({}, POST0, LK.post || {}); }
function makeTargets() {
  freeTargets();
  const hdr = !!LK.hdr && canHalf, p = lookPost();
  const needZ = isGL2 && (p.ao > 0 || p.ink > 0 || p.dofMode === 2);
  FT.s = mkRT(RW, RH, hdr, LK.nearest, needZ ? 2 : 1);
  const qw = Math.ceil(RW / 4), qh = Math.ceil(RH / 4), ew = Math.ceil(RW / 8), eh = Math.ceil(RH / 8);
  FT.a1 = mkRT(qw, qh, hdr); FT.a2 = mkRT(qw, qh, hdr); FT.b1 = mkRT(ew, eh, hdr); FT.b2 = mkRT(ew, eh, hdr);
  if (p.dof > 0) { FT.d1 = mkRT(qw, qh, hdr); FT.d2 = mkRT(qw, qh, hdr); }
  fxU.tD.value = FT.s.texture; fxU.tZ.value = needZ ? FT.s.depthTexture : bayerTex; fxU.uDepth.value = needZ ? 1 : 0;
  fxU.tDF.value = (FT.d1 || FT.a1).texture;
  fxU.res.value.set(FT.s.width, FT.s.height);
}
function applyPost() {
  const p = lookPost(), B = LK.bloom;
  const set = { uPixel: p.pixel, uBarrel: p.barrel, uScan: p.scan, uMask: p.mask, uDither: p.dither, uVig: p.vig, uGrain: p.grain, uFxaa: p.fxaa, uExpo: p.expo, uTone: p.tone, uSat: p.sat, uCon: p.con,
    uAbK: p.abK, uAbR: p.abR, uIdleGl: p.idleGl, uAO: p.ao, uAOR: p.aoR, uInk: p.ink, uBands: p.bands, uHalf: p.half, uPaper: p.paper, uDof: p.dof, uDofMode: p.dofMode, uTiltC: p.tiltC, uTiltW: p.tiltW, uLetter: p.letter, uGlobe: p.globe };
  for (const k in set) fxU[k].value = set[k];
  fxU.uLo.value.set(p.lo[0], p.lo[1], p.lo[2]); fxU.uHi.value.set(p.hi[0], p.hi[1], p.hi[2]);
  fxU.uBloom.value.set(B.a, B.b);
}

let W = 1, H = 1, RW = 1, RH = 1, zoomAspect = 1;
function resize() {
  W = Math.max(1, innerWidth); H = Math.max(1, innerHeight);
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(W, H, false);
  const k = Math.min(pr, Math.sqrt(LK.res.max * qScale / (W * H))); RW = Math.round(W * k); RH = Math.round(H * k);
  makeTargets();
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const ty = Math.tan(camera.fov * Math.PI / 360); fxU.uTanH.value.set(ty * W / H, ty);
  const asp = W / H;
  zoomAspect = asp < 1.25 ? Math.pow(1.25 / asp, 0.6) : 1;
}
addEventListener('resize', resize);
resize();

/* ---------------- materials: linear-light PBR ----------------
   Colours are written as sRGB hex and converted to linear. The scene renders into an HDR target in
   linear light; the composite pass tone maps (ACES) and gamma encodes for the screen. */
const lin = h => new T.Color(h).convertSRGBToLinear();
const setL = (c, h) => c.setHex(h).convertSRGBToLinear();
const sq = v => v * v; // quick sRGB -> linear for runtime float colours
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// glow gain only for bright colours, so smoke and dark parts never bloom
const glowChunk = 'gl_FragColor.rgb *= mix(1.0, uGlow, smoothstep(0.5, 0.95, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b))));\n#include <tonemapping_fragment>';
const ptChunk = 'gl_PointSize = min(gl_PointSize, uPtMax);\n#include <logdepthbuf_vertex>';
// psx (kept name): unlit materials get an HDR glow gain, points get a size clamp
function psx(m, gU) {
  const basic = !!m.isMeshBasicMaterial, pts = !!m.isPointsMaterial, U = gU || glowU.lamp;
  m.onBeforeCompile = sh => {
    if (pts) { sh.uniforms.uPtMax = ptMaxU; sh.vertexShader = 'uniform float uPtMax;\n' + sh.vertexShader.replace('#include <logdepthbuf_vertex>', ptChunk); }
    if (basic) { sh.uniforms.uGlow = U; sh.fragmentShader = 'uniform float uGlow;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', glowChunk); }
  };
  return m;
}
function glowify(m, U) {
  const pts = !!m.isPointsMaterial;
  m.onBeforeCompile = sh => {
    sh.uniforms.uGlow = U; sh.fragmentShader = 'uniform float uGlow;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', glowChunk);
    if (pts) { sh.uniforms.uPtMax = ptMaxU; sh.vertexShader = 'uniform float uPtMax;\n' + sh.vertexShader.replace('#include <logdepthbuf_vertex>', ptChunk); }
  };
  return m;
}
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
function linOpts(o) { o = Object.assign({}, o); for (const k of ['color', 'emissive']) if (o[k] !== undefined && !(o[k] && o[k].isColor)) o[k] = lin(o[k]); return o; }

const GLSL_N = `float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vno(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const WP_CHUNK = `vec4 wp4 = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wp4 = instanceMatrix * wp4;
#endif
vWP = (modelMatrix * wp4).xyz;
#include <project_vertex>`;
// walk cycle for instanced Grinches: legs (limb 1, 2) swing from the hips, arms (3, 4) reach forward
const LIMB_CORE = `float lang = 0.0; vec3 lpiv = vec3(0.0);
if (aLimb > 0.5 && aLimb < 4.5) {
  float lsw = sin(iAnim.x);
  if (aLimb < 2.5) { lang = (aLimb < 1.5 ? lsw : -lsw) * 0.8 * iAnim.y; lpiv = vec3(0.0, 0.64, 0.0); }
  else { lang = -1.2 + (aLimb < 3.5 ? -lsw : lsw) * 0.45 * iAnim.y + sin(iAnim.x * 0.5 + aLimb) * 0.1; lpiv = vec3(0.0, 1.24, 0.04); }
}
float lca = cos(lang), lsa = sin(lang);
mat3 lrot = mat3(1.0, 0.0, 0.0, 0.0, lca, lsa, 0.0, -lsa, lca);`;
const furRimU = { value: new T.Color(0.35, 0.42, 0.6) }, sparkU = { value: 1 };
// pbr(): MeshStandard/Physical material with optional procedural texture set (albedo+roughness, normal+tint mask),
// automatic snow on upward faces, fur rim light, vertex-colour glow and the Grinch walk cycle
function pbr(o) {
  o = o || {};
  const f = { tint: !!o.tint, snow: !!(o.snow || o.snowU), fur: !!o.fur, limb: !!o.limb, ev: !!o.emisV, rm: !!o.tex };
  const p = linOpts(o);
  for (const k of ['tex', 'tint', 'snow', 'snowT', 'snowU', 'fur', 'limb', 'emisV', 'phys', 'nScale']) delete p[k];
  if (o.tex) { p.map = o.tex.map; p.normalMap = o.tex.nrm; const ns = o.nScale || 1; p.normalScale = new T.Vector2(ns, ns); }
  if (p.roughness === undefined) p.roughness = o.tex ? 1 : 0.8;
  if (p.metalness === undefined) p.metalness = 0;
  const m = o.phys ? new T.MeshPhysicalMaterial(p) : new T.MeshStandardMaterial(p);
  const snU = o.snowU || { value: o.snow || 0 }, snT = { value: o.snowT === undefined ? 0.5 : o.snowT }, evU = { value: o.emisV || 0 };
  m.userData.snowU = snU;
  const key = 'pbr' + JSON.stringify(f);
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = sh => {
    sh.uniforms.uSnA = snU; sh.uniforms.uSnT = snT; sh.uniforms.uFurRim = furRimU; sh.uniforms.uSpark = sparkU; sh.uniforms.uEmisV = evU;
    let vs = 'varying vec3 vWP;\n' + (f.limb ? 'attribute float aLimb;\nattribute vec2 iAnim;\n' : '') + sh.vertexShader;
    if (f.limb) vs = vs.replace('#include <color_vertex>', '#include <color_vertex>\n#if defined(USE_COLOR) && defined(USE_INSTANCING_COLOR)\nif (aLimb > 4.5) vColor = color * max(max(instanceColor.r, instanceColor.g), instanceColor.b);\n#endif');
    if (f.limb) vs = vs.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + LIMB_CORE + '\nobjectNormal = lrot * objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = lrot * (transformed - lpiv) + lpiv;');
    sh.vertexShader = vs.replace('#include <project_vertex>', WP_CHUNK);
    let fs = 'varying vec3 vWP;\nuniform float uSnA;\nuniform float uSnT;\nuniform vec3 uFurRim;\nuniform float uSpark;\nuniform float uEmisV;\n' + GLSL_N + sh.fragmentShader;
    if (f.tint) fs = fs.replace('#include <color_fragment>', '#if defined(USE_COLOR) && defined(USE_NORMALMAP)\ndiffuseColor.rgb *= mix(vec3(1.0), vColor, texture2D(normalMap, vUv).a);\n#elif defined(USE_COLOR)\ndiffuseColor.rgb *= vColor;\n#endif');
    if (f.rm) fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n#ifdef USE_MAP\nroughnessFactor *= texelColor.a;\ndiffuseColor.a = opacity;\n#endif');
    if (f.snow) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
float snz = vno(vWP.xz * 1.1 + vWP.y * 0.7) * 0.55 + vno(vWP.xz * 4.3 + 7.0) * 0.3 + vno(vWP.xz * 17.0 + vWP.y * 9.0) * 0.15;
float sn = smoothstep(uSnT, uSnT + 0.14, wN.y + (snz - 0.5) * 0.6) * uSnA;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.93), sn);
roughnessFactor = mix(roughnessFactor, 0.7, sn);
metalnessFactor = mix(metalnessFactor, 0.0, sn);
normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), sn * 0.55));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.9, 0.95, 1.0) * sn * uSpark * step(0.9965, hsh(floor(vWP.xz * 55.0) + floor(vWP.y * 55.0) + floor(dot(normalize(vViewPosition), vec3(9.1, 4.7, 6.3)) * 3.0)));`);
    if (f.ev) fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += vColor * uEmisV;\n#endif');
    if (f.fur) fs = fs.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb += diffuseColor.rgb * uFurRim * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);\n#include <tonemapping_fragment>');
    sh.fragmentShader = fs;
  };
  return m;
}
// depth material for shadows of the animated Grinches (same walk cycle)
function limbDepth() {
  const m = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  m.customProgramCacheKey = () => 'limbdepth';
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float aLimb;\nattribute vec2 iAnim;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + LIMB_CORE + '\ntransformed = lrot * (transformed - lpiv) + lpiv;');
  };
  return m;
}
const lam = (c, o) => pbr(Object.assign({ color: c, roughness: 0.8 }, o || {}));
const bas = (c, o, g) => psx(new T.MeshBasicMaterial(linOpts(Object.assign({ color: c }, o || {}))), g);
const addMat = (c, o, g) => glowify(new T.MeshBasicMaterial(linOpts(Object.assign({ color: c, transparent: true, blending: T.AdditiveBlending, depthWrite: false }, o || {}))), g || glowU.fx);
const gnd = m => { m.userData.ground = true; return m; };

function ctex(w, h, fn, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.encoding = T.sRGBEncoding; t.anisotropy = ANISO;
  if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); }
  return t;
}

/* ---------------- procedural texture synthesis ----------------
   Every surface texture is generated here at load: tileable value noise, fbm and Voronoi cells.
   A texture set is { map: albedo (sRGB) + roughness in alpha, nrm: normal map + tint mask in alpha }. */
const NG = 256, NGA = new Float32Array(NG * NG);
{ const r = mulberry(1337); for (let i = 0; i < NGA.length; i++) NGA[i] = r(); }
const hcN = (i, j) => NGA[(((j % NG) + NG) % NG) * NG + (((i % NG) + NG) % NG)];
function vn(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y); let xf = x - xi, yf = y - yi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p, x1 = x0 + 1 === p ? 0 : x0 + 1, y1 = y0 + 1 === p ? 0 : y0 + 1;
  const sx = ((s | 0) * 37) & 255, sy = ((s | 0) * 91) & 255;
  const X0 = (x0 + sx) & 255, X1 = (x1 + sx) & 255, Y0 = ((y0 + sy) & 255) * NG, Y1 = ((y1 + sy) & 255) * NG;
  const a = NGA[Y0 + X0], b = NGA[Y0 + X1], c = NGA[Y1 + X0], d = NGA[Y1 + X1];
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}
function fbm(u, v, f, oct, s) { let t = 0, a = 0.5, n = 0; for (let k = 0; k < oct; k++) { t += a * vn(u * f, v * f, f, s + k * 7); n += a; a *= 0.5; f *= 2; } return t / n; }
const VOR = [0, 0, 0];
function vor(u, v, c, s) {
  const x = u * c, y = v * c, xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, wx = ((cx % c) + c) % c, wy = ((cy % c) + c) % c;
    const px = cx + 0.12 + 0.76 * hcN(wx + s * 31, wy), py = cy + 0.12 + 0.76 * hcN(wx, wy + s * 17 + 100);
    const d = Math.hypot(x - px, y - py);
    if (d < f1) { f2 = f1; f1 = d; id = hcN(wx + 50, wy + 70 + s); } else if (d < f2) f2 = d;
  }
  VOR[0] = f1; VOR[1] = f2; VOR[2] = id; return VOR;
}
function dtex(data, N, srgb) {
  const t = new T.DataTexture(data, N, N, T.RGBAFormat);
  t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter;
  t.anisotropy = ANISO; if (srgb) t.encoding = T.sRGBEncoding; t.needsUpdate = true; return t;
}
const _so = new Float32Array(6);
// fn(u, v, out, i, j): out = [r, g, b (sRGB 0-1), roughness, height, tint mask]
function synth(N, fn, nStr) {
  const A = new Uint8Array(N * N * 4), Hh = new Float32Array(N * N), Mk = new Float32Array(N * N), Nm = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    _so[3] = 0.8; _so[4] = 0.5; _so[5] = 0;
    fn((i + 0.5) / N, (j + 0.5) / N, _so, i, j);
    const k = (j * N + i) * 4;
    A[k] = clamp(_so[0], 0, 1) * 255; A[k + 1] = clamp(_so[1], 0, 1) * 255; A[k + 2] = clamp(_so[2], 0, 1) * 255; A[k + 3] = clamp(_so[3], 0.03, 1) * 255;
    Hh[j * N + i] = _so[4]; Mk[j * N + i] = _so[5];
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const l = Hh[j * N + (i + N - 1) % N], r = Hh[j * N + (i + 1) % N], d = Hh[((j + N - 1) % N) * N + i], u = Hh[((j + 1) % N) * N + i];
    const nx = (l - r) * nStr, ny = (d - u) * nStr, il = 1 / Math.hypot(nx, ny, 1), k = (j * N + i) * 4;
    Nm[k] = (nx * il * 0.5 + 0.5) * 255; Nm[k + 1] = (ny * il * 0.5 + 0.5) * 255; Nm[k + 2] = (il * 0.5 + 0.5) * 255; Nm[k + 3] = clamp(Mk[j * N + i], 0, 1) * 255;
  }
  return { map: dtex(A, N, true), nrm: dtex(Nm, N, false) };
}
const out3 = (o, r, g, b) => { o[0] = r; o[1] = g; o[2] = b; };
const TX = {};
TX.snow = synth(512, (u, v, o) => {
  const lo = fbm(u, v, 2, 4, 1), mid = fbm(u, v, 16, 3, 5), fi = vn(u * 256, v * 256, 256, 9);
  const h = lo * 0.5 + mid * 0.32 + fi * 0.18, b = 0.9 + (h - 0.5) * 0.12;
  const blue = sst(0.48, 0.3, h) * 0.06;
  out3(o, b * (0.94 - blue), b * (0.965 - blue * 0.5), b); o[3] = 0.6 + 0.25 * (1 - fi); o[4] = h;
}, 5);
TX.asphalt = synth(512, (u, v, o) => {
  const lo = fbm(u, v, 2, 3, 11), grain = vn(u * 256, v * 256, 256, 3), agg = vn(u * 128, v * 128, 128, 4);
  const cr = fbm(u, v, 4, 5, 21), crack = 1 - sst(0, 0.014, Math.abs(cr - 0.5)) * 1;
  const wet = sst(0.55, 0.63, fbm(u, v, 2, 4, 31));
  let a = 0.2 + 0.06 * (agg - 0.5) + 0.04 * (grain - 0.5) + 0.04 * (lo - 0.5);
  a *= 1 - 0.45 * crack; a *= 1 - 0.4 * wet;
  out3(o, a, a, a * 1.04); o[3] = Math.max(0.14, lerp(0.74 + 0.16 * grain, 0.12, wet)); o[4] = lerp(0.5 + 0.3 * agg + 0.2 * grain - 0.5 * crack, 0.45, wet * 0.8);
}, 4);
TX.cobble = synth(512, (u, v, o) => {
  const V = vor(u, v, 8, 3), e = V[1] - V[0], id = V[2], n = fbm(u, v, 8, 3, 41), fi = vn(u * 128, v * 128, 128, 5);
  const st = sst(0.05, 0.17, e), dome = st * (0.55 + 0.45 * Math.sqrt(Math.min(1, e * 2.6)));
  const gsn = sst(0.35, 0.55, vn(u * 32, v * 32, 32, 7)), snowG = (1 - st) * gsn;
  let r = lerp(0.38, 0.47, id), g = lerp(0.39, 0.41, id), b = lerp(0.43, 0.36, id);
  const k = 0.82 + 0.3 * (n - 0.5) + 0.1 * (fi - 0.5); r *= k; g *= k; b *= k;
  const grout = 0.14 + 0.05 * fi;
  r = lerp(lerp(grout, 0.86, gsn), r, st); g = lerp(lerp(grout, 0.89, gsn), g, st); b = lerp(lerp(grout, 0.95, gsn), b, st);
  out3(o, r, g, b); o[3] = lerp(lerp(0.9, 0.72, snowG), 0.42 + 0.25 * n, st); o[4] = dome * 0.8 + snowG * 0.35 + fi * 0.05;
}, 6);
TX.brick = synth(512, (u, v, o) => {
  const y = v * 24, row = Math.floor(y), fy = y - row, x = u * 8 + (row % 2) * 0.5, col = Math.floor(x), fx = x - col;
  const ex = Math.min(fx, 1 - fx) / 0.06, ey = Math.min(fy, 1 - fy) / 0.16, bm = sst(0.55, 1.0, Math.min(ex, ey));
  const id = hcN(((col % 8) + 8) % 8 + 11, row + 40), id2 = hcN(((col % 8) + 8) % 8 + 90, row + 7);
  const n = fbm(u, v, 16, 3, 51), fi = vn(u * 256, v * 256, 256, 6);
  let bv = 0.6 + 0.3 * (id - 0.5) + 0.12 * (n - 0.5) + 0.06 * (fi - 0.5); if (id2 < 0.09) bv *= 0.62;
  const mv = 0.66 + 0.08 * (fi - 0.5);
  out3(o, lerp(mv, bv, bm), lerp(mv * 0.98, bv, bm), lerp(mv * 0.94, bv, bm));
  o[3] = lerp(0.95, 0.8 + 0.1 * fi, bm); o[4] = bm * (0.8 + 0.2 * n) - (1 - bm) * 0.1 + fi * 0.06; o[5] = bm;
}, 5);
TX.stone = synth(256, (u, v, o) => {
  const n = fbm(u, v, 4, 5, 61), pit = vn(u * 128, v * 128, 128, 8), b = 0.74 * (0.86 + 0.22 * (n - 0.5)) - sst(0.75, 0.9, pit) * 0.12;
  out3(o, b, b * 0.965, b * 0.9); o[3] = 0.82 + 0.1 * pit; o[4] = n * 0.6 + pit * 0.4; o[5] = 1;
}, 3);
TX.roof = synth(512, (u, v, o) => {
  const y = v * 16, row = Math.floor(y), fy = y - row, x = u * 10 + (row % 2) * 0.5, col = Math.floor(x), fx = x - col;
  const id = hcN(((col % 10) + 10) % 10 + 3, row + 60), edge = sst(0, 0.05, Math.min(fx, 1 - fx)), n = vn(u * 128, v * 128, 128, 12);
  const b = (0.21 + 0.1 * (id - 0.5)) * (0.7 + 0.3 * edge) * (0.92 + 0.12 * n);
  out3(o, b, b * 1.04, b * 1.16); o[3] = 0.5 + 0.2 * n; o[4] = (0.25 + 0.75 * fy) * edge + n * 0.05;
}, 6);
TX.wood = synth(256, (u, v, o) => {
  const x = u * 6, col = Math.floor(x), fx = x - col, edge = sst(0, 0.07, Math.min(fx, 1 - fx));
  const gr = vn(u * 192, v * 8 + hcN(col, 3) * 8, 192, 14) * 0.7 + vn(u * 256, v * 32, 256, 15) * 0.3;
  const b = 0.82 * (0.88 + 0.16 * gr) * (0.65 + 0.35 * edge);
  out3(o, b, b, b); o[3] = 0.5 + 0.2 * gr; o[4] = edge * 0.8 + gr * 0.2; o[5] = 1;
}, 4);
TX.iron = synth(256, (u, v, o) => {
  const n = fbm(u, v, 8, 4, 71), rust = sst(0.62, 0.75, fbm(u, v, 4, 4, 77)), fi = vn(u * 256, v * 256, 256, 16);
  out3(o, lerp(0.64, 0.42, rust) + fi * 0.04, lerp(0.64, 0.26, rust) + fi * 0.04, lerp(0.66, 0.16, rust) + fi * 0.04);
  o[3] = lerp(0.38 + 0.2 * n, 0.9, rust); o[4] = n * 0.4 + rust * 0.4 + fi * 0.2;
}, 2);
TX.fur = synth(256, (u, v, o) => {
  const st = vn(u * 128, v * 8, 128, 17), fi = vn(u * 256, v * 32, 256, 18), cl = fbm(u, v, 4, 3, 19);
  const h = st * 0.55 + fi * 0.35 + cl * 0.1, b = 0.72 + 0.3 * (h - 0.5);
  out3(o, b, b, b); o[3] = 0.88; o[4] = h; o[5] = 1;
}, 6);
TX.bark = synth(256, (u, v, o) => {
  const r = vn(u * 32, v * 4, 32, 20) * 0.6 + vn(u * 96, v * 12, 96, 21) * 0.4, n = fbm(u, v, 8, 3, 22);
  const b = 0.55 + 0.4 * (r - 0.5);
  out3(o, 0.3 * b + 0.02 * n, 0.22 * b, 0.16 * b); o[3] = 0.92; o[4] = r;
}, 6);
TX.needle = synth(256, (u, v, o) => {
  const a = vn(u * 64 + v * 22, v * 64 - u * 22, 64, 23), b2 = vn(u * 64 - v * 30, v * 48 + u * 30, 64, 24), c = vn(u * 128, v * 128, 128, 25);
  const h = Math.max(a, b2) * 0.75 + c * 0.25, k = 0.55 + 0.6 * (h - 0.5);
  out3(o, 0.13 * k, 0.27 * k, 0.15 * k); o[3] = 0.82; o[4] = h; o[5] = 1;
}, 5);
TX.fabric = synth(256, (u, v, o) => {
  const w = 0.5 + 0.5 * Math.sin(u * TAU * 64) * Math.sin(v * TAU * 64), n = vn(u * 64, v * 64, 64, 26);
  const b = 0.8 + 0.08 * (w - 0.5) + 0.08 * (n - 0.5);
  out3(o, b, b, b); o[3] = 0.85; o[4] = w * 0.6 + n * 0.4; o[5] = 1;
}, 2);
TX.velvet = synth(256, (u, v, o) => {
  const n = fbm(u, v, 8, 4, 27), b = 0.78 + 0.14 * (n - 0.5);
  out3(o, b, b, b); o[3] = 0.7; o[4] = n; o[5] = 1;
}, 2);
// canvas atlases: wrapping paper, window interiors, distant facades, soft sprites
function canvasSet(N, draw, srgb) { const c = document.createElement('canvas'); c.width = c.height = N; draw(c.getContext('2d'), N); const t = new T.CanvasTexture(c); if (srgb !== false) t.encoding = T.sRGBEncoding; t.anisotropy = ANISO; t.wrapS = t.wrapT = T.RepeatWrapping; return t; }
TX.paper = canvasSet(512, (x, N) => {
  const S = N / 2, cells = [['#b3121f', '#f4f0e8', 0], ['#14592f', '#e0b84a', 1], ['#173c8a', '#f2f2f2', 2], ['#c9962a', '#9e1220', 3]];
  cells.forEach((c, i) => {
    const ox = (i % 2) * S, oy = (i >> 1) * S; x.fillStyle = c[0]; x.fillRect(ox, oy, S, S);
    x.save(); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = c[1]; x.strokeStyle = c[1];
    if (c[2] === 1) { x.lineWidth = 9; for (let k = -S; k < S * 2; k += 30) { x.beginPath(); x.moveTo(ox + k, oy); x.lineTo(ox + k + S, oy + S); x.stroke(); } }
    else for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
      const cx = ox + (a + 0.5 + (b % 2) * 0.5) * S / 6, cy = oy + (b + 0.5) * S / 6;
      if (c[2] === 0) { x.lineWidth = 2.2; for (let q = 0; q < 3; q++) { const an = q * Math.PI / 3; x.beginPath(); x.moveTo(cx - Math.cos(an) * 9, cy - Math.sin(an) * 9); x.lineTo(cx + Math.cos(an) * 9, cy + Math.sin(an) * 9); x.stroke(); } }
      else if (c[2] === 2) { x.beginPath(); x.arc(cx, cy, 7, 0, TAU); x.fill(); }
      else { x.beginPath(); for (let q = 0; q < 10; q++) { const r = q % 2 ? 4 : 10, an = q / 10 * TAU - Math.PI / 2; x.lineTo(cx + Math.cos(an) * r, cy + Math.sin(an) * r); } x.fill(); }
    }
    x.restore();
  });
});
// window interiors: 4x4 cells, warm rooms, curtains, little trees, a TV glow, dark panes
const WIN_T = [0, 0, 1, 2, 0, 4, 0, 3, 1, 0, 4, 0, 2, 0, 1, 4];
TX.win = canvasSet(512, (x, N) => {
  const S = N / 4, r = mulberry(5);
  for (let i = 0; i < 16; i++) {
    const ox = (i % 4) * S, oy = (i >> 2) * S, t = WIN_T[i];
    if (t === 4) { const g = x.createLinearGradient(ox, oy, ox + S, oy + S); g.addColorStop(0, '#0d1118'); g.addColorStop(1, '#030406'); x.fillStyle = g; x.fillRect(ox, oy, S, S); continue; }
    const g = x.createRadialGradient(ox + S * (0.35 + r() * 0.3), oy + S * 0.25, 4, ox + S / 2, oy + S * 0.4, S * 0.9);
    if (t === 3) { g.addColorStop(0, '#9ab8ff'); g.addColorStop(1, '#1a2a52'); }
    else { g.addColorStop(0, '#fff0c8'); g.addColorStop(0.35, '#ffb766'); g.addColorStop(1, '#5a2a10'); }
    x.fillStyle = g; x.fillRect(ox, oy, S, S);
    x.fillStyle = 'rgba(30,12,4,0.85)';
    x.fillRect(ox + S * 0.1, oy + S * (0.72 + r() * 0.08), S * (0.3 + r() * 0.3), S * 0.3);
    if (r() < 0.6) { x.beginPath(); x.arc(ox + S * (0.6 + r() * 0.2), oy + S * 0.78, S * 0.12, 0, TAU); x.fill(); }
    if (t === 1) { x.fillStyle = 'rgba(140,22,22,0.9)'; x.fillRect(ox, oy, S * 0.22, S); x.fillRect(ox + S * 0.78, oy, S * 0.22, S); x.fillStyle = 'rgba(255,180,120,0.25)'; x.fillRect(ox + S * 0.05, oy, S * 0.06, S); }
    if (t === 2) {
      x.fillStyle = 'rgba(20,50,25,0.95)'; x.beginPath(); x.moveTo(ox + S * 0.62, oy + S * 0.3); x.lineTo(ox + S * 0.85, oy + S * 0.92); x.lineTo(ox + S * 0.39, oy + S * 0.92); x.fill();
      const cs = ['#ff4040', '#ffd040', '#40a0ff', '#ff70ff'];
      for (let k = 0; k < 9; k++) { x.fillStyle = cs[k % 4]; x.beginPath(); x.arc(ox + S * (0.48 + r() * 0.28), oy + S * (0.45 + r() * 0.42), 2.2, 0, TAU); x.fill(); }
    }
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(ox, oy, S, S * 0.04);
  }
});
TX.facade = canvasSet(256, (x, N) => {
  x.fillStyle = '#2a2624'; x.fillRect(0, 0, N, N); const r = mulberry(8), c = N / 8;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const k = r(), col = k < 0.22 ? '#e89a50' : k < 0.3 ? '#f0c890' : k < 0.34 ? '#7f98d0' : '#121418';
    x.fillStyle = col; x.fillRect(i * c + c * 0.25, j * c + c * 0.2, c * 0.5, c * 0.6);
  }
});
TX.splat = canvasSet(256, (x, N) => {
  const r = mulberry(21), img = x.createImageData(N, N), d = img.data;
  const blobs = [[0.5, 0.5, 0.26]]; for (let k = 0; k < 14; k++) { const a = r() * TAU, dd = 0.2 + r() * 0.24; blobs.push([0.5 + Math.cos(a) * dd, 0.5 + Math.sin(a) * dd, 0.02 + r() * 0.06]); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, an = Math.atan2(v - 0.5, u - 0.5);
    let a = 0;
    for (const b of blobs) { const rr = b[2] * (b === blobs[0] ? (0.8 + 0.35 * fbm((an / TAU + 0.5), 0.3, 6, 3, 5)) : 1); a = Math.max(a, sst(rr, rr * 0.82, Math.hypot(u - b[0], v - b[1]))); }
    const k = (j * N + i) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
}, false);
TX.puff = canvasSet(128, (x, N) => {
  const img = x.createImageData(N, N), d = img.data;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, rr = Math.hypot(u - 0.5, v - 0.5) * 2, n = fbm(u, v, 4, 4, 33);
    const a = sst(1.0, 0.25, rr + (n - 0.5) * 0.5) * (0.55 + 0.45 * n);
    const k = (j * N + i) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
}, false);
TX.glow = canvasSet(64, (x, N) => {
  const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.65)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, N, N);
}, false);
TX.blob = canvasSet(64, (x, N) => {
  const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, N, N);
}, false);
for (const k of ['splat', 'puff', 'glow', 'blob']) { TX[k].wrapS = TX[k].wrapT = T.ClampToEdgeWrapping; }
// lab textures are generated the first time the lab is built
function labTex() {
  if (TX.concrete) return;
  TX.concrete = synth(512, (u, v, o) => {
    const n = fbm(u, v, 2, 5, 81), sp = vn(u * 256, v * 256, 256, 82), st = sst(0.6, 0.74, fbm(u, v, 2, 4, 83));
    const jd = Math.min(Math.abs(u - 0.5), Math.min(u, 1 - u), Math.abs(v - 0.5), Math.min(v, 1 - v)), joint = 1 - sst(0.002, 0.006, jd);
    let b = 0.44 * (0.86 + 0.28 * (n - 0.5)) + 0.04 * (sp - 0.5); b *= 1 - 0.55 * joint;
    out3(o, b * (1 - st * 0.25), b * (1 + st * 0.12), b * (1 - st * 0.3)); o[3] = lerp(lerp(0.32 + 0.3 * n, 0.9, joint), 0.07, st); o[4] = 0.5 - joint * 0.6 + sp * 0.06;
  }, 4);
  TX.panel = synth(512, (u, v, o) => {
    const x = u * 2, y = v * 4, fx = x - Math.floor(x), fy = y - Math.floor(y), seam = sst(0, 0.012, Math.min(fx, 1 - fx)) * sst(0, 0.025, Math.min(fy, 1 - fy));
    let riv = 0; for (const cx of [0.04, 0.96]) for (const cy of [0.08, 0.92]) riv = Math.max(riv, sst(0.018, 0.008, Math.hypot((fx - cx) * 0.5, (fy - cy) * 0.25)));
    const br = vn(u * 256, v * 4, 256, 84), gr = fbm(u, v, 4, 4, 85);
    const b = (0.36 + 0.05 * (br - 0.5)) * (0.85 + 0.2 * (gr - 0.5)) * (0.4 + 0.6 * seam);
    out3(o, b, b * 1.03, b * 1.08); o[3] = 0.38 + 0.25 * br * gr; o[4] = seam * 0.7 + riv * 0.4 + br * 0.05;
  }, 6);
}

/* ---------------- geometry helpers ---------------- */
const GB = new T.BoxGeometry(1, 1, 1), GI = new T.IcosahedronGeometry(1, 0), GI1 = new T.IcosahedronGeometry(1, 1), GD = new T.DodecahedronGeometry(1, 0);
const GC5 = new T.ConeGeometry(1, 1, 5), GC7 = new T.ConeGeometry(1, 1, 7), GY6 = new T.CylinderGeometry(1, 1, 1, 6), GY8 = new T.CylinderGeometry(1, 1, 1, 8), GY12 = new T.CylinderGeometry(1, 1, 1, 12);
const GT = new T.TorusGeometry(1, 0.32, 4, 8), GTH = new T.TorusGeometry(1, 0.38, 4, 7, Math.PI), GO = new T.OctahedronGeometry(1, 0);
const GPR = (() => { const s = new T.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.lineTo(-0.5, 0); const g = new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); return g; })();
const GSTAR = (() => { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1, a = i / 10 * TAU + Math.PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) s.lineTo(x, y); else s.moveTo(x, y); } const g = new T.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false }); g.translate(0, 0, -0.15); return g; })();
const _m4 = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _c = new T.Color();

function part(geo, color, p, r, s, flat) {
  p = p || [0, 0, 0]; r = r || [0, 0, 0]; s = s || [1, 1, 1];
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  _m4.compose(_v.set(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2], 'YXZ')), _s.set(s[0], s[1], s[2]));
  g.applyMatrix4(_m4);
  if (flat !== false) g.computeVertexNormals();
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  _c.set(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    o += c; g.dispose();
  }
  const m = new T.BufferGeometry();
  m.setAttribute('position', new T.BufferAttribute(pos, 3)); m.setAttribute('normal', new T.BufferAttribute(nor, 3));
  m.setAttribute('color', new T.BufferAttribute(col, 3)); m.setAttribute('uv', new T.BufferAttribute(uv, 2));
  m.computeBoundingSphere();
  return m;
}
// column-major matrix: translate * rotY * scale
function setM(a, i, x, y, z, rot, sx, sy, sz) {
  const o = i * 16, c = Math.cos(rot), s = Math.sin(rot);
  a[o] = c * sx; a[o + 1] = 0; a[o + 2] = -s * sx; a[o + 3] = 0;
  a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
  a[o + 8] = s * sz; a[o + 9] = 0; a[o + 10] = c * sz; a[o + 11] = 0;
  a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}

/* ---------------- detailed geometry: indexed pieces, box-projected UVs, material batches ---------------- */
const GS = new T.SphereGeometry(1, 20, 14), GS2 = new T.SphereGeometry(1, 10, 7), GCY = new T.CylinderGeometry(1, 1, 1, 16), GCY8 = new T.CylinderGeometry(1, 1, 1, 8);
const GCO = new T.ConeGeometry(1, 1, 16), GBX = new T.BoxGeometry(1, 1, 1), GTO = new T.TorusGeometry(1, 0.3, 8, 24), GPL = new T.PlaneGeometry(1, 1);
const GHEMI = new T.SphereGeometry(1, 18, 8, 0, TAU, 0, Math.PI / 2);
function boxUV(g, s, ox, oy) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv || new T.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let a, b;
    if (ax >= ay && ax >= az) { a = p.getZ(i); b = p.getY(i); } else if (ay >= az) { a = p.getX(i); b = p.getZ(i); } else { a = p.getX(i); b = p.getY(i); }
    uv.setXY(i, a / s + (ox || 0), b / s + (oy || 0));
  }
  g.setAttribute('uv', uv); uv.needsUpdate = true;
}
// pc(): one indexed piece in a local frame. r: [x, y, z] Euler (YXZ) or a number (yaw); s: [x, y, z] or a number.
// o: { uv: metres per texture repeat (box projection), cell: [u0, v0, u1, v1] remap, limb: walk-cycle id, flat: faceted }
function pc(geo, p, r, s, col, o) {
  o = o || {};
  if (typeof r === 'number') r = [0, r, 0]; else if (!r) r = [0, 0, 0];
  if (typeof s === 'number') s = [s, s, s]; else if (!s) s = [1, 1, 1];
  let g = geo.clone();
  _m4.compose(_v.set(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2], 'YXZ')), _s.set(s[0], s[1], s[2]));
  g.applyMatrix4(_m4);
  if (o.flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
  const n = g.attributes.position.count;
  if (!g.index) { const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new T.BufferAttribute(idx, 1)); }
  if (o.uv) boxUV(g, o.uv, o.uo, o.vo);
  if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2));
  if (o.cell) { const uv = g.attributes.uv, c = o.cell; for (let i = 0; i < uv.count; i++) uv.setXY(i, c[0] + uv.getX(i) * (c[2] - c[0]), c[1] + uv.getY(i) * (c[3] - c[1])); }
  if (!o.keepCol || !g.attributes.color) {
    const ca = new Float32Array(n * 3);
    if (col && col.isColor) _c.copy(col); else _c.set(col === undefined ? 0xffffff : col).convertSRGBToLinear();
    for (let i = 0; i < n; i++) { ca[i * 3] = _c.r; ca[i * 3 + 1] = _c.g; ca[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new T.BufferAttribute(ca, 3));
  }
  if (o.limb !== undefined) g.setAttribute('aLimb', new T.BufferAttribute(new Float32Array(n).fill(o.limb), 1));
  return g;
}
function mergeI(list) {
  let nv = 0, ni = 0; for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const limb = list.every(g => g.attributes.aLimb);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), lb = limb ? new Float32Array(nv) : null;
  const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    const c = g.attributes.position.count, A = g.attributes;
    pos.set(A.position.array.subarray ? A.position.array.subarray(0, c * 3) : A.position.array, ov * 3);
    nor.set(A.normal.array.subarray(0, c * 3), ov * 3); uv.set(A.uv.array.subarray(0, c * 2), ov * 2); col.set(A.color.array.subarray(0, c * 3), ov * 3);
    if (lb) lb.set(A.aLimb.array, ov);
    const ia = g.index.array; for (let k = 0; k < ia.length; k++) idx[oi + k] = ia[k] + ov;
    ov += c; oi += ia.length; g.dispose();
  }
  const m = new T.BufferGeometry();
  m.setAttribute('position', new T.BufferAttribute(pos, 3)); m.setAttribute('normal', new T.BufferAttribute(nor, 3));
  m.setAttribute('uv', new T.BufferAttribute(uv, 2)); m.setAttribute('color', new T.BufferAttribute(col, 3));
  if (lb) m.setAttribute('aLimb', new T.BufferAttribute(lb, 1));
  m.setIndex(new T.BufferAttribute(idx, 1)); m.computeBoundingSphere();
  return m;
}
// rounded box: soft bevelled edges catch light like real objects
function rbox(w, h, d, r, seg) {
  seg = seg || 3;
  const g = new T.BoxGeometry(w, h, d, seg, seg, seg), p = g.attributes.position, n = g.attributes.normal;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), cx = clamp(x, -hw, hw), cy = clamp(y, -hh, hh), cz = clamp(z, -hd, hd);
    const dx = x - cx, dy = y - cy, dz = z - cz, l = Math.hypot(dx, dy, dz) || 1;
    p.setXYZ(i, cx + dx / l * r, cy + dy / l * r, cz + dz / l * r); n.setXYZ(i, dx / l, dy / l, dz / l);
  }
  return g;
}
const GRB = rbox(1, 1, 1, 0.12, 3), GRB2 = rbox(1, 1, 1, 0.3, 4);
// drooping pine branch layer with ragged tips
function skirt(r, h, seed) {
  const pts = [[0.04, h], [0.3 * r, 0.74 * h], [0.62 * r, 0.4 * h], [0.9 * r, 0.1 * h], [r, 0], [0.86 * r, -0.04 * h], [0.5 * r, 0.16 * h], [0.08, 0.36 * h]].map(q => new T.Vector2(q[0], q[1]));
  const g = new T.LatheGeometry(pts, 18), p = g.attributes.position, rr = mulberry(seed);
  const ph = rr() * 10, ph2 = rr() * 10;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), rad = Math.hypot(x, z);
    if (rad < 0.45 * r) continue;
    const a = Math.atan2(z, x), k = (rad / r - 0.45) / 0.55;
    const j = 1 + k * (0.16 * Math.sin(a * 7 + ph) + 0.1 * Math.sin(a * 13 + ph2) + 0.06 * (rr() - 0.5));
    p.setXYZ(i, x * j, y - k * k * 0.12 * h * (1 + Math.sin(a * 5 + ph)), z * j);
  }
  g.computeVertexNormals();
  return g;
}
const PINE_SK = [0, 1, 2, 3].map(k => skirt(1, 0.55, 7 + k * 13));
let BAT = null;
const badd = (k, g) => { (BAT[k] || (BAT[k] = [])).push(g); };
const placeM = new T.Matrix4();
function frame(x, y, z, rot) { return placeM.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, rot, 0)), _s.set(1, 1, 1)); }
function bput(k, g, M) { if (M) g.applyMatrix4(M); badd(k, g); return g; }
function bflush() {
  for (const k in BAT) {
    if (!BAT[k].length) continue;
    const m = own(new T.Mesh(mergeI(BAT[k]), MAT[k]));
    m.castShadow = !MAT[k].userData.noCast; m.receiveShadow = !MAT[k].userData.noRecv; m.userData.sh = 1;
  }
  BAT = null;
}
// shared town / lab materials (kept across levels; only geometry is rebuilt)
const SNOWU = { value: 1 }, SNOWLOW = { value: 0.35 };
const MAT = {
  brick: pbr({ tex: TX.brick, tint: true, vertexColors: true, snowU: SNOWU, snowT: 0.62, nScale: 1.3 }),
  stone: pbr({ tex: TX.stone, tint: true, vertexColors: true, snowU: SNOWU, snowT: 0.5 }),
  roof: pbr({ tex: TX.roof, vertexColors: true, snowU: SNOWU, snowT: 0.2, nScale: 1.2 }),
  wood: pbr({ tex: TX.wood, tint: true, vertexColors: true, snowU: SNOWU, snowT: 0.55 }),
  iron: pbr({ tex: TX.iron, vertexColors: true, metalness: 0.7, snowU: SNOWU, snowT: 0.55 }),
  fabric: pbr({ tex: TX.fabric, tint: true, vertexColors: true, snowU: SNOWU, snowT: 0.4 }),
  needle: pbr({ tex: TX.needle, tint: true, vertexColors: true, snowU: SNOWU, snowT: 0.28, nScale: 1.6 }),
  needleLow: pbr({ tex: TX.needle, tint: true, vertexColors: true, snowU: SNOWLOW, snowT: 0.6, nScale: 1.6 }),
  bark: pbr({ tex: TX.bark, vertexColors: true, snowU: SNOWU, snowT: 0.6 }),
  snow: pbr({ tex: TX.snow, vertexColors: true, snow: 0.6, snowT: -0.2 }),
  paper: pbr({ map: TX.paper, vertexColors: true, roughness: 0.4, snowU: SNOWU, snowT: 0.7 }),
  satin: pbr({ vertexColors: true, roughness: 0.3, metalness: 0.35, snowU: SNOWU, snowT: 0.75 }),
  gold: pbr({ vertexColors: true, roughness: 0.28, metalness: 1 }),
  orn: pbr({ phys: true, vertexColors: true, roughness: 0.14, metalness: 0.8, clearcoat: 1, clearcoatRoughness: 0.06 }),
  plastic: pbr({ vertexColors: true, roughness: 0.4, snowU: SNOWU, snowT: 0.6 }),
  paint: pbr({ phys: true, vertexColors: true, roughness: 0.32, metalness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.12, snowU: SNOWU, snowT: 0.3 }),
  rubber: pbr({ vertexColors: true, roughness: 0.75 }),
  glass: pbr({ color: 0x08090c, roughness: 0.05, metalness: 0.2, emissive: 0xffffff, emissiveMap: TX.win, emissiveIntensity: 2.6 }),
  glassFire: pbr({ color: 0x050404, roughness: 0.1, metalness: 0.1, emissive: 0xff6a20, emissiveMap: TX.win, emissiveIntensity: 3 }),
  bulb: bas(0xffffff, { vertexColors: true }),
  wire: pbr({ color: 0x141414, roughness: 0.6, metalness: 0.3 }),
  far: pbr({ map: TX.facade, emissive: 0xffffff, emissiveMap: TX.facade, emissiveIntensity: 0.55, roughness: 0.9, vertexColors: true, snowU: SNOWU, snowT: 0.5 }),
  ice: pbr({ phys: true, color: 0xcfe4f4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.55, clearcoat: 1 }),
  steel: pbr({ tex: TX.iron, vertexColors: true, metalness: 0.85, roughness: 0.7 }),
  rough: pbr({ vertexColors: true, roughness: 0.9 })
};
MAT.bulb.color.setRGB(6, 6, 6); MAT.bulb.userData.noCast = true; MAT.bulb.fog = true;
MAT.glass.userData.noCast = true; MAT.glassFire.userData.noCast = true; MAT.wire.userData.noCast = true; MAT.ice.userData.noCast = true;
MAT.far.userData.noCast = true;
MAT.paper.map.encoding = T.sRGBEncoding;
const GSM = new T.SphereGeometry(1, 14, 10), GCN8 = new T.ConeGeometry(1, 1, 8);
// lighter primitives for the horde and for tiny lights
const GSG = new T.SphereGeometry(1, 11, 8), GSS = new T.SphereGeometry(1, 7, 5), GCN5 = new T.ConeGeometry(1, 1, 5), GBULB = new T.SphereGeometry(1, 6, 4);
const _sa = new T.Vector3(), _sy = new T.Vector3(0, 1, 0), _sq = new T.Quaternion();
// tapered cylinder from point a (radius r0) to point b (radius r1)
function seg(a, b, r0, r1, col, o) {
  _sa.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = _sa.length(); _sa.normalize();
  const g = new T.CylinderGeometry(r1, r0, len, (o && o.sides) || 8, 1);
  _sq.setFromUnitVectors(_sy, _sa); _m4.compose(_v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _sq, _s.set(1, 1, 1)); g.applyMatrix4(_m4);
  const r = pc(g, [0, 0, 0], 0, 1, col, o); g.dispose(); return r;
}

/* ---------------- sky, image-based lighting, ground shader ---------------- */
const SKY_VS = 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const SKY_FS = `uniform vec3 top; uniform vec3 hor; uniform vec3 bot; uniform vec3 glowCol; uniform vec3 glowDir; uniform vec3 moonDir; uniform float moonI; varying vec3 vD;
void main(){
  vec3 d = normalize(vD); float y = d.y;
  vec3 c = y > 0.0 ? mix(hor, top, pow(clamp(y, 0.0, 1.0), 0.5)) : mix(hor, bot, clamp(-y * 5.0, 0.0, 1.0));
  c += glowCol * pow(max(dot(d, glowDir), 0.0), 5.0) * (1.0 - clamp(y * 1.6, 0.0, 1.0));
  float md = dot(d, moonDir);
  c += vec3(1.0, 0.98, 0.92) * moonI * (smoothstep(0.9993, 0.99965, md) * 6.0 + pow(max(md, 0.0), 180.0) * 0.6);
  gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
}`;
function skyU0() { return { top: { value: new T.Color() }, hor: { value: new T.Color() }, bot: { value: new T.Color() }, glowCol: { value: new T.Color() }, glowDir: { value: new T.Vector3(0, 0, -1) }, moonDir: { value: new T.Vector3(0, 1, 0) }, moonI: { value: 0 } }; }
const skyU = skyU0();
const sky = new T.Mesh(new T.SphereGeometry(560, 40, 20), new T.ShaderMaterial({ uniforms: skyU, side: T.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VS, fragmentShader: SKY_FS }));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
function skySet(U, E) {
  U.top.value.copy(lin(E.sky[0])); U.hor.value.copy(lin(E.sky[1])); U.bot.value.copy(lin(E.sky[2]));
  U.glowCol.value.copy(lin(E.sky[3])).multiplyScalar(E.sky[4]); U.glowDir.value.set(E.glowDir[0], E.glowDir[1], E.glowDir[2]).normalize();
  U.moonDir.value.set(E.moonSky[0], E.moonSky[1], E.moonSky[2]).normalize(); U.moonI.value = E.moonSky[3];
}
const pmrem = new T.PMREMGenerator(renderer);
const envCache = {};
function makeEnv(E) {
  if (envCache[E.key]) return envCache[E.key];
  const s = new T.Scene(), U = skyU0(), k = E.envI || 1; skySet(U, E);
  for (const c of [U.top, U.hor, U.bot, U.glowCol]) c.value.multiplyScalar(k);
  U.moonI.value *= k;
  s.add(new T.Mesh(new T.SphereGeometry(40, 32, 16), new T.ShaderMaterial({ uniforms: U, side: T.BackSide, vertexShader: SKY_VS, fragmentShader: SKY_FS })));
  for (const b of E.blobs) { const m = new T.Mesh(new T.SphereGeometry(b[3], 12, 8), new T.MeshBasicMaterial({ color: lin(b[4]).multiplyScalar(b[5] * k) })); m.position.set(b[0], b[1], b[2]); s.add(m); }
  const t = pmrem.fromScene(s, 0.035).texture;
  s.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  envCache[E.key] = t; return t;
}
// ground: one physically lit surface that blends snow, cobblestone and wet asphalt with analytic masks,
// tyre tracks along the ring road, slush at the kerbs, snow in the cobble gaps and glints in fresh snow
const groundU = {
  tSA: { value: TX.snow.map }, tSN: { value: TX.snow.nrm }, tAA: { value: TX.asphalt.map }, tAN: { value: TX.asphalt.nrm }, tCA: { value: TX.cobble.map }, tCN: { value: TX.cobble.nrm },
  uR: { value: new T.Vector4(13.5, 17.5, 23.5, 52) }, uBurn: { value: 0 }
};
function groundMat() {
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.userData.ground = true;
  m.customProgramCacheKey = () => 'townground';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, groundU); sh.uniforms.uSpark = sparkU;
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', WP_CHUNK);
    sh.fragmentShader = `varying vec3 vWP;
uniform sampler2D tSA; uniform sampler2D tSN; uniform sampler2D tAA; uniform sampler2D tAN; uniform sampler2D tCA; uniform sampler2D tCN;
uniform vec4 uR; uniform float uBurn; uniform float uSpark;
` + GLSL_N + sh.fragmentShader
      .replace('#include <map_fragment>', `
vec2 gwp = vWP.xz; float gr = length(gwp);
float gen = vno(gwp * 0.35) - 0.5, gen2 = vno(gwp * 1.7 + 3.0) - 0.5;
vec4 sA = sRGBToLinear(texture2D(tSA, gwp / 5.0)), sN = texture2D(tSN, gwp / 5.0);
vec4 aA = sRGBToLinear(texture2D(tAA, gwp / 6.0)), aN = texture2D(tAN, gwp / 6.0);
vec4 cA = sRGBToLinear(texture2D(tCA, gwp / 2.8)), cN = texture2D(tCN, gwp / 2.8);
float plaza = 1.0 - smoothstep(uR.x - 0.5, uR.x + 0.5, gr + gen * 1.4);
float road = smoothstep(uR.y - 0.2, uR.y + 0.2, gr + gen2 * 0.35) * (1.0 - smoothstep(uR.z - 0.2, uR.z + 0.2, gr + gen2 * 0.35));
float walk = smoothstep(uR.w - 0.3, uR.w + 0.3, gr + gen * 0.6);
float ln1 = uR.y + (uR.z - uR.y) * 0.27, ln2 = uR.y + (uR.z - uR.y) * 0.73, tr = 0.0;
tr = max(tr, exp(-pow((gr - ln1 + 0.75) / 0.26, 2.0))); tr = max(tr, exp(-pow((gr - ln1 - 0.75) / 0.26, 2.0)));
tr = max(tr, exp(-pow((gr - ln2 + 0.75) / 0.26, 2.0))); tr = max(tr, exp(-pow((gr - ln2 - 0.75) / 0.26, 2.0)));
tr *= road * (0.7 + 0.3 * vno(gwp * 2.0));
float sl = vno(gwp * 0.9 + 11.0) * 0.6 + vno(gwp * 3.1) * 0.4;
float edge = min(gr - uR.y, uR.z - gr);
float slush = road * clamp(smoothstep(1.5, 0.1, edge) * 0.9 + smoothstep(0.56, 0.7, sl) * 0.8, 0.0, 1.0) * smoothstep(0.38, 0.55, sl + smoothstep(1.2, 0.0, edge) * 0.3) * (1.0 - tr);
float cSnow = plaza * smoothstep(0.56, 0.72, vno(gwp * 0.55 + 5.0) * 0.7 + vno(gwp * 2.3) * 0.3);
float wSnow = walk * smoothstep(0.44, 0.6, vno(gwp * 0.33 + 9.0) * 0.55 + vno(gwp * 1.4 + 1.0) * 0.3 + vno(gwp * 5.0) * 0.15 + smoothstep(uR.w + 3.0, uR.w, gr) * 0.25);
float wC = max(plaza, walk) * (1.0 - road), wA = road;
float tram = (1.0 - plaza) * (1.0 - road) * (1.0 - walk) * smoothstep(0.48, 0.72, vno(gwp * 0.16 + 2.0) * 0.65 + vno(gwp * 0.8 + 4.0) * 0.35);
vec3 galb = sA.rgb; float grou = sA.a; vec3 gtn = sN.xyz * 2.0 - 1.0;
galb = mix(galb, cA.rgb, wC); grou = mix(grou, cA.a, wC); gtn = mix(gtn, cN.xyz * 2.0 - 1.0, wC);
galb = mix(galb, aA.rgb * (1.0 - tr * 0.4), wA); grou = mix(grou, mix(aA.a, 0.13, tr * 0.85), wA); gtn = mix(gtn, mix(aN.xyz * 2.0 - 1.0, vec3(0.0, 0.0, 1.0), tr * 0.6), wA);
float cov = max(slush, max(cSnow, wSnow) * 0.92);
galb = mix(galb, sA.rgb * mix(vec3(1.0), vec3(0.42, 0.43, 0.46), road), cov);
grou = mix(grou, mix(sA.a, 0.32, road), cov); gtn = mix(gtn, sN.xyz * 2.0 - 1.0, cov);
galb = mix(galb, galb * vec3(0.74, 0.77, 0.82), tram); grou = mix(grou, 0.42, tram * 0.7);
float fresh = clamp(1.0 - wC - wA + cov * 0.6 - tram * 0.7, 0.0, 1.0);
galb *= mix(vec3(1.0), vec3(0.3, 0.27, 0.26) * (0.8 + 0.4 * vno(gwp * 0.8)), uBurn * (0.7 + 0.3 * fresh));
grou = mix(grou, grou * 0.85, uBurn);
diffuseColor.rgb *= galb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * grou;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(normalize(vec3(gtn.x, gtn.z, gtn.y)), 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.9, 0.95, 1.0) * fresh * (1.0 - uBurn) * uSpark * 1.4 * step(0.9972, hsh(floor(gwp * 64.0) + floor(dot(normalize(vViewPosition), vec3(5.3, 7.1, 3.7)) * 3.0)));`);
  };
  return m;
}
const GROUND = groundMat();
// soft contact shadow texture for blob shadows
const blobMat = op => new T.MeshBasicMaterial({ map: TX.blob, color: 0x000000, transparent: true, opacity: op, depthWrite: false });

/* ---------------- character models ----------------
   The Grinch: smooth fur-shaded body, Santa hat, long reaching arms. Each vertex carries a limb id
   (1/2 legs, 3/4 arms) that the vertex shader swings for the walk cycle, so hundreds animate at once. */
const FUR = 0x58903a, FUR2 = 0x3f7029, BELLY = 0x96b860, DARKC = 0x1a0c06, CLAW = 0xd8cf8a;
function grinchParts(k) {
  k = k || {};
  const fur = k.fur || FUR, fur2 = k.fur2 || FUR2, belly = k.belly || BELLY, L = [];
  const P = (g, p, r, s, c, lb) => { L.push(pc(g, p, r, s, c, { uv: 0.45, limb: lb || 0, keepCol: k.keep })); };
  // body: hunched torso, pot belly, hips, shoulder hump
  P(GSG, [0, 0.98, -0.03], [0.22, 0, 0], [0.46, 0.55, 0.4], fur);
  P(GSG, [0, 0.86, 0.14], [0.1, 0, 0], [0.35, 0.37, 0.27], belly);
  P(GSG, [0, 0.68, -0.03], 0, [0.36, 0.24, 0.31], fur2);
  P(GSG, [0, 1.24, -0.12], 0, [0.42, 0.22, 0.32], fur);
  // head: skull, muzzle, nose, a wide dark grin with teeth, angry brows, pointed ears
  P(GSG, [0, 1.5, 0.07], 0, [0.33, 0.3, 0.31], fur);
  P(GSG, [0, 1.4, 0.22], [0.15, 0, 0], [0.26, 0.15, 0.2], belly);
  P(GSS, [0, 1.48, 0.38], 0, [0.065, 0.05, 0.06], fur2);
  P(GSG, [0, 1.355, 0.33], 0, [0.2, 0.045, 0.1], DARKC);
  for (let i = 0; i < 5; i++) { const x = -0.12 + i * 0.06; P(GCN5, [x, 1.37, 0.415 - Math.abs(x) * 0.25], [Math.PI, 0, 0], [0.016, 0.045, 0.016], CLAW); }
  for (const sd of [-1, 1]) {
    P(GRB, [sd * 0.12, 1.62, 0.33], [0, 0, -sd * 0.45], [0.16, 0.04, 0.05], DARKC);
    P(GCN5, [sd * 0.33, 1.57, 0.03], [0, 0, -sd * 1.15], [0.075, 0.28, 0.075], fur);
    P(GCN5, [sd * 0.34, 1.565, 0.06], [0, 0, -sd * 1.15], [0.04, 0.2, 0.03], belly);
  }
  // Santa hat
  P(new T.ConeGeometry(1, 1, 10), [0.06, 1.96, -0.04], [0, 0, -0.32], [0.26, 0.62, 0.26], 0xb0121e, 5);
  P(new T.TorusGeometry(1, 0.32, 6, 14), [0, 1.71, 0.03], [Math.PI / 2 + 0.06, 0, 0.1], [0.3, 0.3, 0.3], 0xf2f0ea, 5);
  P(GSS, [0.16, 2.25, -0.04], 0, 0.085, 0xf2f0ea, 5);
  // arms (3 left, 4 right) hang from the shoulder pivot; the shader lifts them forward
  for (const sd of [-1, 1]) {
    const o = { uv: 0.45, limb: sd < 0 ? 3 : 4 };
    L.push(seg([sd * 0.42, 1.25, 0.02], [sd * 0.5, 0.92, 0.06], 0.1, 0.075, fur2, Object.assign({ sides: 7 }, o)));
    L.push(pc(GSS, [sd * 0.5, 0.92, 0.06], 0, 0.08, fur2, o));
    L.push(seg([sd * 0.5, 0.92, 0.06], [sd * 0.53, 0.62, 0.1], 0.075, 0.06, fur2, o));
    L.push(pc(GSS, [sd * 0.53, 0.56, 0.12], 0, [0.085, 0.09, 0.1], fur, o));
    for (let c = -1; c <= 1; c++) L.push(pc(GCN5, [sd * 0.53 + c * 0.045, 0.46, 0.17], [Math.PI - 0.5, 0, 0], [0.02, 0.1, 0.02], CLAW, o));
  }
  // legs (1 left, 2 right) swing from the hips
  for (const sd of [-1, 1]) {
    const o = { uv: 0.45, limb: sd < 0 ? 1 : 2 };
    L.push(seg([sd * 0.17, 0.66, -0.02], [sd * 0.19, 0.36, 0.03], 0.11, 0.08, fur2, o));
    L.push(seg([sd * 0.19, 0.36, 0.03], [sd * 0.2, 0.1, -0.01], 0.08, 0.065, fur2, o));
    L.push(pc(GSS, [sd * 0.2, 0.07, 0.07], 0, [0.1, 0.07, 0.17], fur2, o));
    for (let c = -1; c <= 1; c++) L.push(pc(GCN5, [sd * 0.2 + c * 0.05, 0.05, 0.24], [Math.PI / 2, 0, 0], [0.02, 0.07, 0.02], CLAW, o));
  }
  return L;
}
const grinchGeo = mergeI(grinchParts());
const eyeGeo = mergeI([-1, 1].map(sd => pc(GS2, [sd * 0.12, 1.555, 0.335], [0, 0, sd * 0.35], [0.075, 0.042, 0.05], 0xffffff)));

/* ---------------- instanced systems ---------------- */
function inst(geo, mat, n, colors) {
  const m = new T.InstancedMesh(geo, mat, n);
  m.instanceMatrix.setUsage(T.DynamicDrawUsage);
  m.frustumCulled = false;
  if (colors) { _c.setRGB(1, 1, 1); for (let i = 0; i < n; i++) m.setColorAt(i, _c); m.instanceColor.setUsage(T.DynamicDrawUsage); }
  m.count = 0; scene.add(m);
  return m;
}
const EMAX = 600;
const eAnim = new T.InstancedBufferAttribute(new Float32Array(EMAX * 2), 2); eAnim.setUsage(T.DynamicDrawUsage);
grinchGeo.setAttribute('iAnim', eAnim);
const grinchMat = pbr({ vertexColors: true, tex: TX.fur, tint: true, limb: true, fur: true, roughness: 0.95, nScale: 0.9 });
const eMesh = inst(grinchGeo, grinchMat, EMAX, true);
eMesh.castShadow = true; eMesh.receiveShadow = true; eMesh.customDepthMaterial = limbDepth();
const eyeMesh = inst(eyeGeo, bas(0xffffff, { vertexColors: true }), EMAX, true);
const shMesh = inst(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat(0.5), EMAX, false);
shMesh.renderOrder = 1;
const BMAX = 800;
const bMesh = inst(new T.SphereGeometry(1, 8, 6), bas(0xffffff, null, glowU.fx), BMAX, true);
const OMAX = 360;
const oMesh = inst(new T.IcosahedronGeometry(0.42, 2), bas(0xffffff), OMAX, true);
{ _c.setRGB(0.35, 6, 0.6); for (let i = 0; i < OMAX; i++) oMesh.setColorAt(i, _c); }
const DMAX = 520;
// wet splat decals: glossy, so street lights and the moon reflect in the puddles of Grinch goo
const dMesh = inst(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: TX.splat, transparent: true, depthWrite: false, roughness: 0.14, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }), DMAX, true);
dMesh.instanceMatrix.setUsage(T.StaticDrawUsage); dMesh.receiveShadow = true; dMesh.renderOrder = 1;

/* particles: struct of arrays, drawn three ways: solid lit droplets, additive glow (sparks, flames)
   and soft alpha smoke. Billboards face the camera in the vertex shader. */
const PMAX = 3600, GBMAX = 2400, SKMAX = 900;
const PK_SOLID = 0, PK_GLOW = 1, PK_SMOKE = 2, PK_FLAME = 3;
const chunkMesh = inst(new T.IcosahedronGeometry(1, 1), pbr({ roughness: 0.2, metalness: 0 }), PMAX, true);
const BB_VS = `uniform float uFogD; varying vec2 vUv; varying vec4 vCol; varying float vM; varying float vF;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float sz = instanceMatrix[0][0], ro = instanceMatrix[0][1], c = cos(ro), s = sin(ro);
  mv.xy += vec2(c * position.x - s * position.y, s * position.x + c * position.y) * sz;
  vCol = vec4(instanceColor, instanceMatrix[0][2]); vM = instanceMatrix[0][3];
  float fd = uFogD * -mv.z; vF = 1.0 - exp(-fd * fd);
  gl_Position = projectionMatrix * mv;
}`;
const BB_GLOW = `uniform sampler2D tA; uniform sampler2D tP; varying vec2 vUv; varying vec4 vCol; varying float vM; varying float vF;
void main(){ float a = mix(texture2D(tA, vUv).a, texture2D(tP, vUv).a, vM) * vCol.a; gl_FragColor = vec4(vCol.rgb * (1.0 - vF), a); }`;
const BB_SMOKE = `uniform sampler2D tP; uniform vec3 uFogC; varying vec2 vUv; varying vec4 vCol; varying float vM; varying float vF;
void main(){ float a = texture2D(tP, vUv).a * vCol.a; gl_FragColor = vec4(mix(vCol.rgb, uFogC, vF), a); }`;
const bbU = { tA: { value: TX.glow }, tP: { value: TX.puff }, uFogC: { value: new T.Color() }, uFogD: { value: 0.01 } };
const glowBB = inst(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ uniforms: bbU, vertexShader: BB_VS, fragmentShader: BB_GLOW, transparent: true, depthWrite: false, blending: T.AdditiveBlending }), GBMAX, true);
const smokeBB = inst(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ uniforms: bbU, vertexShader: BB_VS, fragmentShader: BB_SMOKE, transparent: true, depthWrite: false }), SKMAX, true);
smokeBB.renderOrder = 2; glowBB.renderOrder = 3;
const px = new Float32Array(PMAX), py = new Float32Array(PMAX), pz = new Float32Array(PMAX), pvx = new Float32Array(PMAX), pvy = new Float32Array(PMAX), pvz = new Float32Array(PMAX);
const pl = new Float32Array(PMAX), pml = new Float32Array(PMAX), ps = new Float32Array(PMAX), pg = new Float32Array(PMAX), pdr = new Float32Array(PMAX), pr = new Float32Array(PMAX), pgc = new Float32Array(PMAX), pb = new Float32Array(PMAX);
const pk = new Uint8Array(PMAX), pa = new Float32Array(PMAX), pw = new Float32Array(PMAX);
let pn = 0;
// kind: optional; by default slow/rising bright particles are flames, dark ones smoke, falling ones solid droplets
function emit(x, y, z, vx, vy, vz, life, size, r, g, b, grav, drag, kind) {
  if (pn >= PMAX) return;
  const i = pn++;
  grav = grav === undefined ? 1 : grav;
  if (kind === undefined) kind = grav <= 0.3 ? (Math.max(r, g, b) > 0.35 ? PK_FLAME : PK_SMOKE) : PK_SOLID;
  px[i] = x; py[i] = y; pz[i] = z; pvx[i] = vx; pvy[i] = vy; pvz[i] = vz; pl[i] = pml[i] = life; ps[i] = size;
  pg[i] = grav; pdr[i] = drag === undefined ? 0.6 : drag; pk[i] = kind; pa[i] = Math.random() * TAU; pw[i] = rand(-1.5, 1.5);
  if (kind === PK_SOLID) { pr[i] = sq(r); pgc[i] = sq(g); pb[i] = sq(b); }
  else if (kind === PK_SMOKE) { pr[i] = 0.025 + sq(r) * 0.5; pgc[i] = 0.025 + sq(g) * 0.5; pb[i] = 0.03 + sq(b) * 0.5; }
  else { const k = kind === PK_FLAME ? 3.4 : 5; pr[i] = sq(r) * k; pgc[i] = sq(g) * k; pb[i] = sq(b) * k; }
}
function updParticles(dt) {
  const MS = chunkMesh.instanceMatrix.array, CS = chunkMesh.instanceColor.array, MG = glowBB.instanceMatrix.array, CG = glowBB.instanceColor.array, MK = smokeBB.instanceMatrix.array, CK2 = smokeBB.instanceColor.array;
  let ns = 0, ng = 0, nk = 0;
  for (let i = 0; i < pn;) {
    pl[i] -= dt;
    if (pl[i] <= 0) {
      const j = --pn;
      if (i !== j) { px[i] = px[j]; py[i] = py[j]; pz[i] = pz[j]; pvx[i] = pvx[j]; pvy[i] = pvy[j]; pvz[i] = pvz[j]; pl[i] = pl[j]; pml[i] = pml[j]; ps[i] = ps[j]; pg[i] = pg[j]; pdr[i] = pdr[j]; pr[i] = pr[j]; pgc[i] = pgc[j]; pb[i] = pb[j]; pk[i] = pk[j]; pa[i] = pa[j]; pw[i] = pw[j]; }
      continue;
    }
    pvy[i] -= pg[i] * 22 * dt;
    const d = 1 - Math.min(0.9, pdr[i] * dt);
    pvx[i] *= d; pvz[i] *= d; if (pg[i] <= 0) pvy[i] *= d;
    px[i] += pvx[i] * dt; py[i] += pvy[i] * dt; pz[i] += pvz[i] * dt; pa[i] += pw[i] * dt;
    if (py[i] < 0.05 && pg[i] > 0) { py[i] = 0.05; pvy[i] *= -0.25; pvx[i] *= 0.45; pvz[i] *= 0.45; }
    const k = pl[i] / pml[i], kind = pk[i];
    if (kind === PK_SOLID) {
      const sc = ps[i] * 0.55 * (k < 0.35 ? k / 0.35 : 1), o = ns * 16;
      MS[o] = sc; MS[o + 1] = 0; MS[o + 2] = 0; MS[o + 3] = 0; MS[o + 4] = 0; MS[o + 5] = sc * 0.85; MS[o + 6] = 0; MS[o + 7] = 0;
      MS[o + 8] = 0; MS[o + 9] = 0; MS[o + 10] = sc; MS[o + 11] = 0; MS[o + 12] = px[i]; MS[o + 13] = py[i]; MS[o + 14] = pz[i]; MS[o + 15] = 1;
      CS[ns * 3] = pr[i]; CS[ns * 3 + 1] = pgc[i]; CS[ns * 3 + 2] = pb[i]; ns++;
    } else if (kind === PK_SMOKE) {
      if (nk < SKMAX) {
        const o = nk * 16;
        MK[o] = ps[i] * (1.4 + 2.4 * (1 - k)); MK[o + 1] = pa[i]; MK[o + 2] = 0.5 * Math.min(1, (1 - k) * 5) * Math.sqrt(k); MK[o + 3] = 1;
        MK[o + 12] = px[i]; MK[o + 13] = py[i]; MK[o + 14] = pz[i]; MK[o + 15] = 1;
        CK2[nk * 3] = pr[i]; CK2[nk * 3 + 1] = pgc[i]; CK2[nk * 3 + 2] = pb[i]; nk++;
      }
    } else if (ng < GBMAX) {
      const o = ng * 16, fl = kind === PK_FLAME;
      MG[o] = fl ? ps[i] * (1.5 + 1.1 * (1 - k)) * Math.min(1, k * 4) : ps[i] * 1.8 * (k < 0.35 ? k / 0.35 : 1);
      MG[o + 1] = pa[i]; MG[o + 2] = fl ? Math.min(1, k * 1.5) : 1; MG[o + 3] = fl ? 1 : 0;
      MG[o + 12] = px[i]; MG[o + 13] = py[i]; MG[o + 14] = pz[i]; MG[o + 15] = 1;
      const cool = fl ? k : 1;
      CG[ng * 3] = pr[i]; CG[ng * 3 + 1] = pgc[i] * (0.35 + 0.65 * cool); CG[ng * 3 + 2] = pb[i] * (0.2 + 0.8 * cool); ng++;
    }
    i++;
  }
  chunkMesh.count = ns; glowBB.count = ng; smokeBB.count = nk;
  for (const m of [chunkMesh, glowBB, smokeBB]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
}
let dIdx = 0;
function decal(x, z, s, r, g, b) {
  const i = dIdx % DMAX; dIdx++;
  setM(dMesh.instanceMatrix.array, i, x, 0.012 + (i % 9) * 0.002, z, Math.random() * TAU, s * rand(0.7, 1.3), 1, s * rand(0.7, 1.3));
  const C = dMesh.instanceColor.array; C[i * 3] = sq(r); C[i * 3 + 1] = sq(g); C[i * 3 + 2] = sq(b);
  dMesh.count = Math.min(dIdx, DMAX); dMesh.instanceMatrix.needsUpdate = true; dMesh.instanceColor.needsUpdate = true;
}

// explosion flash glows / shock rings / lights
const fxPool = [];
const ringG = new T.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
for (let i = 0; i < 14; i++) {
  const ball = new T.Sprite(new T.SpriteMaterial({ map: TX.glow, blending: T.AdditiveBlending, depthWrite: false, transparent: true })), ring = new T.Mesh(ringG, addMat(0xffaa33));
  ball.visible = ring.visible = false; ball.frustumCulled = ring.frustumCulled = false;
  scene.add(ball); scene.add(ring);
  fxPool.push({ ball, ring, t: 1, dur: 1, r: 1 });
}
let fxI = 0;
function fxFlash(x, z, r, col) {
  const f = fxPool[fxI++ % fxPool.length];
  f.t = 0; f.dur = 0.5; f.r = r; f.x = x; f.z = z;
  setL(f.ball.material.color, col).multiplyScalar(5); setL(f.ring.material.color, col).multiplyScalar(1.6);
  f.ball.visible = f.ring.visible = true; f.ball.position.set(x, 1.2, z); f.ring.position.set(x, 0.12, z);
}
function updFx(dt) {
  for (const f of fxPool) {
    if (!f.ball.visible) continue;
    f.t += dt; const k = f.t / f.dur;
    if (k >= 1) { f.ball.visible = f.ring.visible = false; continue; }
    const e = 1 - Math.pow(1 - k, 3);
    f.ball.scale.setScalar(f.r * (1.2 + 2.2 * e)); f.ball.material.opacity = (1 - k) * (1 - k);
    f.ring.scale.setScalar(f.r * (0.3 + 1.25 * e)); f.ring.material.opacity = (1 - k) * 0.7;
  }
  for (const L of xLights) { if (L.t > 0) { L.t -= dt; L.l.intensity = Math.max(0, L.t / L.d) * L.i; } else L.l.intensity = 0; }
  mLight.intensity *= Math.exp(-28 * dt);
}

/* ---------------- lights ----------------
   Shadowed moonlight, sky light from the environment map, the player's lantern, muzzle and explosion
   flashes, and a pool of point lights: every street lamp, window, fire and vat registers a light
   source, and each frame the pool goes to the sources nearest the view, fading in and out at the edge. */
const amb = new T.AmbientLight(0x404a70, 0); scene.add(amb);
const hemi = new T.HemisphereLight(0x5a6aa0, 0x10101a, 0.15); scene.add(hemi);
const moon = new T.DirectionalLight(0x8fa8ff, 0.6); moon.position.set(-30, 50, -20); scene.add(moon); scene.add(moon.target);
const pLight = new T.PointLight(0xffc890, 1.3, 9, 2); scene.add(pLight);
const mLight = new T.PointLight(0xff6050, 0, 11, 2); scene.add(mLight);
const xLights = [0, 1, 2].map(() => { const l = new T.PointLight(0xffaa40, 0, 26, 2); scene.add(l); return { l, t: 0, d: 1, i: 1 }; });
let xlI = 0;
function flashLight(x, z, col, inten, dur) { const L = xLights[xlI++ % 3]; setL(L.l.color, col); L.l.position.set(x, 2.4, z); L.t = L.d = dur; L.i = inten * 2.5; L.l.intensity = L.i; }
const NPOOL = 10, pool = [];
for (let i = 0; i < NPOOL; i++) { const l = new T.PointLight(0xffb060, 0, 12, 2); scene.add(l); pool.push(l); }
let LSRC = [];
// kind: 0 steady, 1 failing lamp, 2 fire, 3 slow glow, 4 pulse, 5 alarm
function addLight(x, y, z, col, inten, dist, kind) { const s = { x, y, z, c: lin(col), i: inten, d: dist, k: kind || 0, ph: Math.random() * 10, f: 1, sc: 0 }; LSRC.push(s); return s; }
const _lsort = [];
function updLights(t, fx, fz) {
  _lsort.length = 0;
  for (const s of LSRC) {
    let k = 1;
    if (s.k === 1) k = Math.random() < 0.05 ? 0.15 : 0.9 + Math.sin(t * 9 + s.ph) * 0.1;
    else if (s.k === 2) k = 0.72 + 0.22 * Math.sin(t * 13 + s.ph) * Math.sin(t * 7.3 + s.ph * 2) + Math.random() * 0.14;
    else if (s.k === 3) k = 0.75 + Math.sin(t * 1.3 + s.ph) * 0.25;
    else if (s.k === 4) k = 0.7 + Math.sin(t * 4) * 0.3;
    else if (s.k === 5) k = Math.max(0, Math.sin(t * 6 + s.ph)) * 1.2;
    s.f = k;
    const dx = s.x - fx, dz = s.z - fz; s.sc = Math.sqrt(dx * dx + dz * dz) - s.d * 0.6;
    _lsort.push(s);
  }
  _lsort.sort((a, b) => a.sc - b.sc);
  const cut = _lsort.length > NPOOL ? _lsort[NPOOL].sc : 1e9;
  for (let i = 0; i < NPOOL; i++) {
    const l = pool[i], s = _lsort[i];
    if (!s) { l.intensity = 0; continue; }
    const fade = cut > 1e8 ? 1 : clamp((cut - s.sc) / 5, 0, 1);
    l.position.set(s.x, s.y, s.z); l.color.copy(s.c); l.distance = s.d; l.intensity = s.i * s.f * fade;
  }
}

/* ---------------- falling snow / ash / spores ---------------- */
const SN = 2800, SNR = 36, SNH = 26, snowPos = new Float32Array(SN * 3);
for (let i = 0; i < SN; i++) { snowPos[i * 3] = rand(-SNR, SNR); snowPos[i * 3 + 1] = rand(0, SNH); snowPos[i * 3 + 2] = rand(-SNR, SNR); }
const snowGeo = new T.BufferGeometry(); snowGeo.setAttribute('position', new T.BufferAttribute(snowPos, 3));
const snowMat = glowify(new T.PointsMaterial({ color: 0xffffff, size: 0.1, map: TX.glow, transparent: true, depthWrite: false, opacity: 0.95 }), glowU.snow);
const snow = new T.Points(snowGeo, snowMat); snow.frustumCulled = false; snow.renderOrder = 4; scene.add(snow);
let snowCfg = { fall: 1.6, drift: 0.8 };
function updSnow(dt, cx, cz, t) {
  const a = snowPos;
  for (let i = 0; i < SN; i++) {
    const o = i * 3;
    a[o + 1] -= snowCfg.fall * dt * (0.7 + (i % 7) * 0.08);
    a[o] += Math.sin(t * 0.7 + i) * snowCfg.drift * dt;
    a[o + 2] += Math.cos(t * 0.5 + i * 1.3) * snowCfg.drift * 0.5 * dt;
    if (a[o + 1] < 0) a[o + 1] += SNH; else if (a[o + 1] > SNH) a[o + 1] -= SNH;
    if (a[o] - cx > SNR) a[o] -= SNR * 2; else if (a[o] - cx < -SNR) a[o] += SNR * 2;
    if (a[o + 2] - cz > SNR) a[o + 2] -= SNR * 2; else if (a[o + 2] - cz < -SNR) a[o + 2] += SNR * 2;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

/* ---------------- player (elf) ---------------- */
const elfMat = pbr({ vertexColors: true, tex: TX.velvet, tint: true, roughness: 0.9, nScale: 0.6 });
const skinMat = pbr({ vertexColors: true, roughness: 0.5, emissive: 0x240a04 });
const gunMat = pbr({ phys: true, vertexColors: true, roughness: 0.2, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 });
const metalMat = pbr({ vertexColors: true, roughness: 0.28, metalness: 1 });
const player = new T.Group(); player.scale.setScalar(1.22); scene.add(player);
const RED = 0xb0101e, WHT = 0xf2efe8, SKIN = 0xf0b888, GRN = 0x1c6a34, DRK = 0x161212, GOLD = 0xe8b84a;
const pmesh = (parts, mat, parent) => { const m = new T.Mesh(mergeI(parts), mat); m.castShadow = true; m.receiveShadow = true; (parent || player).add(m); return m; };
pmesh([
  pc(new T.CylinderGeometry(0.27, 0.36, 0.62, 18), [0, 0.86, 0], 0, 1, RED, { uv: 0.4 }),
  pc(GTO, [0, 0.57, 0], [Math.PI / 2, 0, 0], [0.36, 0.36, 0.26], WHT, { uv: 0.3 }),
  pc(GTO, [0, 1.16, 0], [Math.PI / 2, 0, 0], [0.26, 0.26, 0.22], WHT, { uv: 0.3 }),
  pc(GCY, [0, 0.8, 0], 0, [0.335, 0.08, 0.335], 0x2a1a12, { uv: 0.3 }),
  pc(GHEMI, [0, 1.6, 0], 0, [0.265, 0.12, 0.25], 0x7a4a26, { uv: 0.3 }),
  pc(new T.ConeGeometry(1, 1, 16), [0, 1.95, -0.08], [-0.45, 0, 0], [0.25, 0.74, 0.25], GRN, { uv: 0.3 }),
  pc(GTO, [0, 1.64, -0.01], [Math.PI / 2 - 0.1, 0, 0], [0.27, 0.27, 0.3], WHT, { uv: 0.3 }),
  seg([-0.3, 1.1, 0], [-0.37, 0.84, 0.18], 0.085, 0.072, RED, { uv: 0.3 }),
  seg([0.3, 1.1, 0], [0.3, 1.0, 0.3], 0.085, 0.072, RED, { uv: 0.3 }),
  pc(GTO, [-0.37, 0.84, 0.18], [0.9, 0, 0], [0.075, 0.075, 0.1], WHT, { uv: 0.3 }),
  pc(GTO, [0.3, 1.0, 0.3], [1.4, 0, 0], [0.075, 0.075, 0.1], WHT, { uv: 0.3 })
], elfMat);
pmesh([
  pc(GS, [0, 1.42, 0], 0, [0.25, 0.26, 0.24], SKIN),
  pc(GS2, [0, 1.41, 0.24], 0, 0.05, 0xe89080),
  pc(GCN8, [-0.25, 1.47, 0], [0, 0, 1.15], [0.06, 0.28, 0.045], SKIN), pc(GCN8, [0.25, 1.47, 0], [0, 0, -1.15], [0.06, 0.28, 0.045], SKIN),
  pc(GS2, [-0.13, 1.37, 0.19], 0, [0.05, 0.035, 0.03], 0xf09a90), pc(GS2, [0.13, 1.37, 0.19], 0, [0.05, 0.035, 0.03], 0xf09a90),
  pc(GS2, [-0.37, 0.8, 0.23], 0, 0.07, SKIN), pc(GS2, [0.27, 0.98, 0.37], 0, 0.07, SKIN)
], skinMat);
pmesh([
  pc(GS2, [-0.085, 1.47, 0.215], 0, 0.032, DRK), pc(GS2, [0.085, 1.47, 0.215], 0, 0.032, DRK),
  pc(GRB, [0, 0.8, 0.33], 0, [0.13, 0.1, 0.035], GOLD), pc(GS2, [0, 0.98, 0.31], 0, 0.025, GOLD), pc(GS2, [0, 1.07, 0.29], 0, 0.025, GOLD),
  pc(GS2, [0, 2.27, -0.27], 0, 0.07, GOLD)
], metalMat);
const legs = [-0.13, 0.13].map(lx => {
  const pv = new T.Group(); pv.position.set(lx, 0.55, 0); player.add(pv);
  const st = []; for (let k = 0; k < 5; k++) st.push(pc(GCY, [0, -0.06 - k * 0.08, 0], 0, [0.075, 0.08, 0.075], k % 2 ? RED : WHT, { uv: 0.3 }));
  st.push(pc(GS2, [0, -0.47, 0.06], 0, [0.09, 0.07, 0.17], GRN, { uv: 0.3 }), pc(GCN8, [0, -0.43, 0.24], [1.1, 0, 0], [0.04, 0.14, 0.04], GRN, { uv: 0.3 }));
  pmesh(st, elfMat, pv); return pv;
});
const gun = new T.Group(); gun.position.set(0.25, 1.02, 0.42); player.add(gun);
pmesh([pc(GRB, [0, 0, 0], 0, [0.2, 0.21, 0.42], 0x26262c), pc(GRB, [0, 0.13, -0.05], 0, [0.07, 0.05, 0.26], GOLD), pc(GCY, [0, -0.02, -0.2], [Math.PI / 2, 0, 0], [0.12, 0.1, 0.12], 0x3a3a42)], metalMat, gun);
const barrels = new T.Group(); barrels.position.set(0, 0, 0.2); gun.add(barrels);
{
  const bs = [], ms = [];
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * TAU, bx = Math.cos(a) * 0.07, by = Math.sin(a) * 0.07;
    for (let s = 0; s < 6; s++) bs.push(pc(GCY, [bx, by, 0.05 + s * 0.1], [Math.PI / 2, 0, 0], [0.045, 0.1, 0.045], s % 2 ? WHT : RED));
    ms.push(pc(GCY, [bx, by, 0.64], [Math.PI / 2, 0, 0], [0.05, 0.04, 0.05], 0xc8c8d0));
  }
  bs.push(pc(new T.TorusGeometry(1, 0.32, 8, 14, Math.PI), [0, 0.12, -0.02], [0, Math.PI / 2, 0], [0.12, 0.12, 0.12], RED));
  ms.push(pc(GCY, [0, 0, 0.3], [Math.PI / 2, 0, 0], [0.13, 0.05, 0.13], GOLD));
  pmesh(bs, gunMat, barrels); pmesh(ms, metalMat, barrels);
}
const muzzle = new T.Sprite(new T.SpriteMaterial({ map: TX.glow, color: lin(0xffd0a8).multiplyScalar(9), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
muzzle.position.set(0, 0, 0.85); muzzle.visible = false; barrels.add(muzzle);
const laser = new T.Mesh(new T.BoxGeometry(0.03, 0.03, 1), addMat(0xff2040, { opacity: 0.3 })); scene.add(laser); laser.frustumCulled = false;
laser.material.color.multiplyScalar(2.5);
const pRing = new T.Mesh(new T.RingGeometry(0.78, 0.9, 40).rotateX(-Math.PI / 2), addMat(0xff3050, { opacity: 0.35 })); scene.add(pRing);
const pShadow = new T.Mesh(new T.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), blobMat(0.5)); scene.add(pShadow);
const auraRing = new T.Mesh(new T.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), addMat(0x9fe8ff, { opacity: 0.35 })); scene.add(auraRing); auraRing.visible = false;
const orbCols = [0xd8101c, 0xe8b030, 0x2050d0, 0xe0e4f0, 0x20b050];
const orbMat = pbr({ phys: true, vertexColors: true, roughness: 0.1, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.04, emisV: 0.5 });
const orbMeshes = orbCols.map(c => { const m = new T.Mesh(mergeI([pc(GS, [0, 0, 0], 0, 0.42, c), pc(GCY, [0, 0.45, 0], 0, [0.1, 0.12, 0.1], GOLD), pc(GTO, [0, 0.56, 0], 0, [0.06, 0.06, 0.06], GOLD)]), orbMat); m.visible = false; m.castShadow = true; scene.add(m); return m; });

/* ---------------- pickups / thrown presents: glossy toys with a soft glow so they read at a glance ---------------- */
const pickMat = pbr({ phys: true, vertexColors: true, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12, emisV: 0.16 });
const CK = 0xa8622c, ICE = 0xf6f2ea;
const caneParts = (x, h, flip) => {
  const L = [], n = 8;
  for (let s = 0; s < n; s++) L.push(pc(GCY, [x, 0.06 + (s + 0.5) * h / n, 0], [0, 0, s % 2 ? 0.12 : -0.12], [0.05, h / n + 0.005, 0.05], s % 2 ? WHT : RED));
  L.push(pc(new T.TorusGeometry(0.09, 0.05, 8, 14, Math.PI), [x + (flip ? -0.09 : 0.09), 0.06 + h, 0], [0, flip ? Math.PI : 0, 0], 1, RED));
  return L;
};
const pickGeo = {
  hp: mergeI([
    pc(GCY, [0, 0.74, 0], [Math.PI / 2, 0, 0], [0.19, 0.09, 0.19], CK), pc(GRB2, [0, 0.42, 0], 0, [0.36, 0.38, 0.09], CK),
    pc(GRB2, [0, 0.5, 0], 0, [0.66, 0.13, 0.09], CK), pc(GRB2, [-0.12, 0.14, 0], [0, 0, 0.35], [0.14, 0.34, 0.09], CK), pc(GRB2, [0.12, 0.14, 0], [0, 0, -0.35], [0.14, 0.34, 0.09], CK),
    pc(GS2, [-0.07, 0.78, 0.045], 0, [0.025, 0.025, 0.012], DRK), pc(GS2, [0.07, 0.78, 0.045], 0, [0.025, 0.025, 0.012], DRK),
    pc(new T.TorusGeometry(0.06, 0.012, 6, 10, Math.PI), [0, 0.71, 0.045], [0, 0, Math.PI], 1, ICE),
    pc(GS2, [0, 0.5, 0.05], 0, [0.03, 0.03, 0.015], 0xd01020), pc(GS2, [0, 0.38, 0.05], 0, [0.03, 0.03, 0.015], 0x20a040),
    pc(GCY, [-0.28, 0.5, 0.045], [Math.PI / 2, 0, 0], [0.012, 0.01, 0.06], ICE), pc(GCY, [0.28, 0.5, 0.045], [Math.PI / 2, 0, 0], [0.012, 0.01, 0.06], ICE)
  ]),
  ammo: mergeI([].concat(caneParts(-0.15, 0.68, false), caneParts(0, 0.74, true), caneParts(0.15, 0.68, false), [pc(GRB, [0, 0.38, 0], 0, [0.46, 0.08, 0.13], 0x1f9a3a)])),
  bomb: mergeI([pc(GRB, [0, 0.32, 0], 0, [0.56, 0.5, 0.56], 0x1e48c0), pc(GBX, [0, 0.32, 0], 0, [0.58, 0.52, 0.1], 0xf0c040), pc(GBX, [0, 0.32, 0], 0, [0.1, 0.52, 0.58], 0xf0c040),
    pc(GTO, [-0.11, 0.62, 0], [0, 0, 0.6], [0.11, 0.11, 0.13], 0xf0c040), pc(GTO, [0.11, 0.62, 0], [0, 0, -0.6], [0.11, 0.11, 0.13], 0xf0c040)]),
  up: mergeI([pc(GSTAR, [0, 0.62, 0], 0, [0.46, 0.46, 0.55], 0xf0b830), pc(GS2, [0, 0.62, 0.09], 0, [0.12, 0.12, 0.05], 0xfff0b0)])
};
const throwGeo = mergeI([pc(GRB, [0, 0, 0], 0, [0.5, 0.45, 0.5], 0xb00e22), pc(GBX, [0, 0, 0], 0, [0.52, 0.47, 0.1], WHT), pc(GBX, [0, 0, 0], 0, [0.1, 0.47, 0.52], WHT), pc(GTO, [0, 0.27, 0], 0, [0.1, 0.1, 0.12], WHT)]);
const ringCol = { hp: 0xff3050, ammo: 0xffffff, bomb: 0x3a7dff, up: 0xffd23a };
const pickRingGeo = new T.RingGeometry(0.66, 0.8, 40).rotateX(-Math.PI / 2);
const pickRingMat = {}; for (const k in ringCol) pickRingMat[k] = addMat(ringCol[k], { opacity: 0.55 });

/* ---------------- world state ---------------- */
let world = new T.Group(); scene.add(world);
let obs = [], arena = { c: 1, R: 55 }, flick = [], emitters = [], spinners = [], glitchBits = [], signs = [];
const mapCanvas = document.createElement('canvas'); mapCanvas.width = mapCanvas.height = 300;
let mapExt = 80;

function addObsC(x, z, r, nb) { const o = { c: 1, x, z, r, br: r, nb: !!nb }; obs.push(o); return o; }
function addObsB(x, z, hw, hd) { obs.push({ c: 0, x, z, hw, hd, br: Math.hypot(hw, hd) }); }
function collideObs(o, r) {
  let hit = false;
  for (let i = 0; i < obs.length; i++) {
    const b = obs[i], dx0 = o.x - b.x, dz0 = o.z - b.z, lim = b.br + r;
    if (dx0 > lim || dx0 < -lim || dz0 > lim || dz0 < -lim) continue;
    if (b.c) {
      const rr = r + b.r, d2 = dx0 * dx0 + dz0 * dz0;
      if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001, p = (rr - d) / d; o.x += dx0 * p; o.z += dz0 * p; hit = true; }
    } else {
      const cx = clamp(o.x, b.x - b.hw, b.x + b.hw), cz = clamp(o.z, b.z - b.hd, b.z + b.hd), dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (r - d) / d; o.x += dx * p; o.z += dz * p; }
        else { const qx = b.hw - Math.abs(dx0) + r, qz = b.hd - Math.abs(dz0) + r; if (qx < qz) o.x += (dx0 >= 0 ? 1 : -1) * qx; else o.z += (dz0 >= 0 ? 1 : -1) * qz; }
        hit = true;
      }
    }
  }
  return hit;
}
function pointInObs(x, z) {
  for (let i = 0; i < obs.length; i++) {
    const b = obs[i];
    if (b.nb) continue;
    if (b.c) { const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz < b.r * b.r) return true; }
    else if (x > b.x - b.hw && x < b.x + b.hw && z > b.z - b.hd && z < b.z + b.hd) return true;
  }
  return false;
}
function bound(o, r) {
  if (arena.c) { const d = Math.hypot(o.x, o.z), m = arena.R - r; if (d > m) { o.x *= m / d; o.z *= m / d; return true; } return false; }
  let hit = false; const mx = arena.hw - r, mz = arena.hd - r;
  if (o.x < -mx) { o.x = -mx; hit = true; } else if (o.x > mx) { o.x = mx; hit = true; }
  if (o.z < -mz) { o.z = -mz; hit = true; } else if (o.z > mz) { o.z = mz; hit = true; }
  return hit;
}
function inArena(x, z, m) { return arena.c ? Math.hypot(x, z) < arena.R - m : Math.abs(x) < arena.hw - m && Math.abs(z) < arena.hd - m; }

function clearWorld() {
  scene.remove(world);
  world.traverse(o => { if (o.userData.own) { o.geometry.dispose(); if (o.userData.ownMat) { const t = o.material.userData.twin; o.material.dispose(); if (t) t.dispose(); } } });
  world = new T.Group(); scene.add(world);
  obs = []; flick = []; emitters = []; spinners = []; glitchBits = []; signs = []; LSRC = [];
  enemies.length = 0; bullets.length = 0; eOrbs.length = 0; thrown.length = 0; pickups.length = 0; exQ.length = 0; killQ.length = 0;
  machines = []; boss = null; pn = 0; if (typeof bossLight !== 'undefined') bossLight.intensity = 0; dIdx = 0; dMesh.count = 0;
  for (const f of fxPool) f.ball.visible = f.ring.visible = false;
  telRing.visible = telLine.visible = false;
}
function own(mesh, ownMat) { mesh.userData.own = true; if (ownMat) mesh.userData.ownMat = true; world.add(mesh); return mesh; }
function staticMesh(parts, mat) { return own(new T.Mesh(merge(parts), mat)); }

function makeSign(text, col, w, h, x, y, z, rot) {
  const t = ctex(256, 64, (c) => {
    c.fillStyle = 'rgba(0,0,0,0.85)'; c.fillRect(0, 0, 256, 64);
    c.strokeStyle = col; c.lineWidth = 3; c.strokeRect(4, 4, 248, 56);
    c.font = 'bold 34px "VT323", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = col; c.shadowBlur = 12; c.fillStyle = col; c.fillText(text, 128, 34); c.fillText(text, 128, 34);
  });
  const m = own(new T.Mesh(new T.PlaneGeometry(w, h), glowify(new T.MeshBasicMaterial({ map: t, transparent: true }), glowU.lamp)), true);
  m.material.color.setScalar(3.2); t.encoding = T.sRGBEncoding;
  m.position.set(x, y, z); m.rotation.y = rot || 0;
  addLight(x + Math.sin(rot || 0) * 1.5, y - 0.5, z + Math.cos(rot || 0) * 1.5, col, 1.4, 10, 1);
  signs.push(m);
  return m;
}
function addFlicker(parts, kind) {
  if (!parts.length) return;
  const m = own(new T.Mesh(merge(parts), bas(0xffffff, { vertexColors: true })), true);
  m.material.color.setScalar(4);
  flick.push({ m, kind: kind || 0, t: Math.random() * 10 });
}

/* ---- town (levels 1 & 3): brick terraces, Christmas market, lamps, pines, presents ---- */
const BRICK_T = [0xf08a66, 0xe0a07a, 0xd47a64, 0xf0b090, 0xc88a74, 0xe89a70];
const PLASTER_T = [0xf2e6d4, 0xe4d2b2, 0xc8d2d8, 0xead0c0, 0xd8dcc8];
const TRIM_T = [0xf4efe6, 0xe8e0d0, 0xd8d2c8];
const DOOR_T = [0x2a6a48, 0x8a2222, 0x23385e, 0x3a3a3a, 0x6a4a2a, 0x1f4f4f];
const AWN_T = [0xa8202a, 0x1f5a3a, 0x24406e, 0xc89a3a, 0x6a2a4a];
const SHOPS = ['BAKERY', 'TOY SHOP', 'CAFE', 'BOOKS', 'SWEETS', 'FLOWERS', 'TAILOR', 'PHARMACY', 'HOTEL', 'DELI', 'CLOCKS', 'TEA ROOM'];
const STALLS = ['HOT COCOA', 'GINGERBREAD', 'ORNAMENTS', 'MULLED CIDER', 'ROAST NUTS', 'CANDLES'];
const BULB_C = [0xffd9a0, 0xffd9a0, 0xff5040, 0x60ff70, 0x5aa0ff, 0xffd040];
const pickR = (rnd, a) => a[(rnd() * a.length) | 0];
const dk = (h, k) => { const c = lin(h); return c.multiplyScalar(k); };
function winCell(c) { const u = (c % 4) / 4, v = 1 - ((c >> 2) + 1) / 4, p = 0.012; return [u + p, v + p, u + 0.25 - p, v + 0.25 - p]; }
const signCache = {};
function signTex(text, bg, fg) {
  const k = text + bg + fg; if (signCache[k]) return signCache[k];
  return (signCache[k] = ctex(512, 128, c => {
    c.fillStyle = bg; c.fillRect(0, 0, 512, 128);
    c.strokeStyle = fg; c.lineWidth = 5; c.strokeRect(10, 10, 492, 108);
    c.font = '600 62px Georgia, "Times New Roman", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = fg; c.fillText(text, 256, 68);
  }));
}
function shopSign(text, M, x, y, z, w, glow) {
  const m = own(new T.Mesh(new T.PlaneGeometry(w, w * 0.25), new T.MeshStandardMaterial({ map: signTex(text, '#14110e', '#e8c27a'), roughness: 0.45, metalness: 0.3, emissive: lin(0xffd9a0), emissiveMap: signTex(text, '#14110e', '#e8c27a'), emissiveIntensity: glow })), true);
  m.position.set(x, y, z).applyMatrix4(M); m.quaternion.setFromRotationMatrix(M); m.userData.sh = 1;
  return m;
}
// wire between two points (cylinder along the segment)
const _wa = new T.Vector3(), _wb = new T.Vector3(), _wy = new T.Vector3(0, 1, 0);
function wireSeg(k, a, b, r, col) {
  _wa.subVectors(b, a); const L = _wa.length(); _wa.normalize();
  _q.setFromUnitVectors(_wy, _wa); _wb.addVectors(a, b).multiplyScalar(0.5);
  const g = GCY8.clone(); _m4.compose(_wb, _q, _s.set(r, L, r)); g.applyMatrix4(_m4);
  badd(k, pc(g, [0, 0, 0], 0, 1, col)); g.dispose();
}
const _p0 = new T.Vector3(), _p1 = new T.Vector3();
function stringLights(a, b, sag, n, rnd, warmOnly) {
  for (let k = 0; k <= n; k++) {
    const t = k / n; _p1.lerpVectors(a, b, t); _p1.y -= sag * 4 * t * (1 - t);
    if (k) wireSeg('wire', _p0, _p1, 0.014, 0x111111);
    if (k && k < n) badd('bulb', pc(GBULB, [_p1.x, _p1.y - 0.07, _p1.z], 0, 0.065, warmOnly ? BULB_C[0] : BULB_C[(rnd() * BULB_C.length) | 0]));
    _p0.copy(_p1);
  }
}
function townhouse(x, z, rot, w, d, fl, rnd, burnt) {
  const M = frame(x, 0, z, rot).clone(), P = (k, g) => bput(k, g, M);
  const fh = 3.25, H = fl * fh + 0.5, plaster = rnd() < 0.28, soot = burnt ? 0.32 : 1;
  const wallK = plaster ? 'stone' : 'brick', wallC = dk(plaster ? pickR(rnd, PLASTER_T) : pickR(rnd, BRICK_T), soot);
  const trim = dk(pickR(rnd, TRIM_T), burnt ? 0.3 : 1), frameC = dk(rnd() < 0.7 ? 0xf2efe8 : pickR(rnd, DOOR_T), burnt ? 0.25 : 1), zf = d / 2;
  P(wallK, pc(GBX, [0, H / 2, 0], 0, [w, H, d], wallC, { uv: plaster ? 1.6 : 2 }));
  P('stone', pc(GBX, [0, 0.4, 0], 0, [w + 0.12, 0.8, d + 0.12], dk(0x9a9488, soot), { uv: 1.5 }));
  for (let f = 1; f < fl; f++) P('stone', pc(GBX, [0, f * fh + 0.1, 0], 0, [w + 0.16, 0.2, d + 0.16], trim, { uv: 1.5 }));
  P('stone', pc(GBX, [0, H - 0.1, 0], 0, [w + 0.3, 0.22, d + 0.3], trim, { uv: 1.5 }));
  P('stone', pc(GBX, [0, H + 0.12, 0], 0, [w + 0.55, 0.26, d + 0.55], trim, { uv: 1.5 }));
  for (let i = 0; i <= Math.round(w / 0.55); i++) P('stone', pc(GBX, [-w / 2 + i * w / Math.round(w / 0.55), H - 0.3, zf + 0.12], 0, [0.16, 0.18, 0.12], trim, { uv: 1.5 }));
  // roof: gable with chimneys or a flat roof behind a parapet
  const roofless = burnt && rnd() < 0.35;
  if (!roofless) {
    if (rnd() < 0.7) {
      const rh = Math.min(3.2, d * 0.42);
      P('roof', pc(GPR, [0, H + 0.25, 0], Math.PI / 2, [d + 0.9, rh, w + 0.6], burnt ? 0x3a3330 : 0xffffff, { uv: 3 }));
      for (let c = 0; c < 1 + (rnd() < 0.5); c++) { const cx = (rnd() - 0.5) * w * 0.6; P(wallK, pc(GBX, [cx, H + rh * 0.62, -d * 0.12], 0, [0.75, rh * 1.05 + 0.4, 0.75], wallC, { uv: 2 })); P('stone', pc(GBX, [cx, H + rh * 1.17 + 0.2, -d * 0.12], 0, [0.9, 0.14, 0.9], trim, { uv: 1.5 })); }
    } else {
      P('roof', pc(GBX, [0, H + 0.3, 0], 0, [w + 0.2, 0.15, d + 0.2], 0xffffff, { uv: 3 }));
      P('stone', pc(GBX, [0, H + 0.6, zf + 0.05], 0, [w + 0.3, 0.7, 0.25], trim, { uv: 1.5 }));
    }
  } else for (let b = 0; b < 4; b++) P('wood', pc(GBX, [(b - 1.5) * w / 4, H + 0.6, 0], [0.3 + rnd() * 0.5, 0, 0.2], [0.2, 0.2, d * 0.9], 0x1a1410, { uv: 1 }));
  // facade windows
  const shop = !burnt ? rnd() < 0.5 : rnd() < 0.3, nw = Math.max(1, Math.floor((w - 0.8) / 2.2)), sp = w / nw;
  const win = (wx, wy, ww, wh, cell) => {
    P(burnt ? 'glassFire' : 'glass', pc(GPL, [wx, wy, zf + 0.015], 0, [ww, wh, 1], 0xffffff, { cell: winCell(cell) }));
    P('stone', pc(GBX, [wx, wy + wh / 2 + 0.15, zf + 0.07], 0, [ww + 0.4, 0.28, 0.16], trim, { uv: 1.5 }));
    P('stone', pc(GBX, [wx, wy - wh / 2 - 0.07, zf + 0.13], 0, [ww + 0.44, 0.12, 0.3], trim, { uv: 1.5 }));
    P('stone', pc(GBX, [wx - ww / 2 - 0.08, wy, zf + 0.05], 0, [0.16, wh, 0.12], trim, { uv: 1.5 }));
    P('stone', pc(GBX, [wx + ww / 2 + 0.08, wy, zf + 0.05], 0, [0.16, wh, 0.12], trim, { uv: 1.5 }));
    P('wood', pc(GBX, [wx, wy, zf + 0.04], 0, [0.06, wh, 0.05], frameC, { uv: 1 }));
    P('wood', pc(GBX, [wx, wy + wh * 0.18, zf + 0.04], 0, [ww, 0.06, 0.05], frameC, { uv: 1 }));
    P('wood', pc(GBX, [wx, wy - wh / 2 + 0.03, zf + 0.04], 0, [ww, 0.07, 0.06], frameC, { uv: 1 }));
    P('wood', pc(GBX, [wx, wy + wh / 2 - 0.03, zf + 0.04], 0, [ww, 0.07, 0.06], frameC, { uv: 1 }));
  };
  const cellFor = () => { const k = rnd(); return k < 0.16 ? [5, 10, 15][(rnd() * 3) | 0] : [0, 1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14][(rnd() * 13) | 0]; };
  for (let f = 1; f < fl; f++) for (let i = 0; i < nw; i++) {
    const wx = -w / 2 + sp * (i + 0.5);
    win(wx, f * fh + 1.75, 1.05, 1.7, cellFor());
    if (!burnt && f === 1 && rnd() < 0.3) { P('wood', pc(GBX, [wx, f * fh + 0.72, zf + 0.32], 0, [1.2, 0.26, 0.3], frameC, { uv: 1 })); for (let q = 0; q < 4; q++) P('needle', pc(GS2, [wx - 0.42 + q * 0.28, f * fh + 0.92, zf + 0.33], 0, [0.17, 0.13, 0.15], 0xd8f0d0, { uv: 0.6 })); }
  }
  // ground floor: a shop front with awning and sign, or a front door with steps and a wreath
  if (shop) {
    const sw = Math.min(w * 0.58, 5.2);
    win(-w * 0.12, 1.75, sw, 1.95, [0, 2, 3, 8, 12][(rnd() * 5) | 0]);
    const dx = Math.min(w / 2 - 0.9, w * 0.38), doorC = dk(pickR(rnd, DOOR_T), soot);
    P('wood', pc(GBX, [dx, 1.12, zf + 0.04], 0, [1.05, 2.24, 0.1], doorC, { uv: 1 }));
    P(burnt ? 'glassFire' : 'glass', pc(GPL, [dx, 1.55, zf + 0.1], 0, [0.6, 0.9, 1], 0xffffff, { cell: winCell(0) }));
    P('gold', pc(GS2, [dx - 0.36, 1.05, zf + 0.13], 0, 0.045, 0xe8c070));
    if (!burnt) {
      const ac = pickR(rnd, AWN_T), aw = sw + 0.5;
      P('fabric', pc(GBX, [-w * 0.12, 3.02, zf + 0.6], [0.42, 0, 0], [aw, 0.05, 1.3], ac, { uv: 1 }));
      for (let q = 0; q < Math.round(aw / 0.36); q++) P('fabric', pc(GBX, [-w * 0.12 - aw / 2 + (q + 0.5) * aw / Math.round(aw / 0.36), 2.63, zf + 1.17], 0, [aw / Math.round(aw / 0.36), 0.22, 0.03], q % 2 ? 0xf2ece0 : ac, { uv: 1 }));
      shopSign(SHOPS[(rnd() * SHOPS.length) | 0], M, -w * 0.12, 3.55, zf + 0.09, Math.min(sw, 3.4), 0.55);
      addLight(x + Math.sin(rot) * (zf + 1.6), 2.2, z + Math.cos(rot) * (zf + 1.6), 0xffb877, 1.6, 9, 0);
    } else addLight(x + Math.sin(rot) * (zf + 1.2), 2.2, z + Math.cos(rot) * (zf + 1.2), 0xff6a20, 2.4, 11, 2);
  } else {
    const dx = (rnd() < 0.5 ? -1 : 1) * Math.min(w / 2 - 1.1, w * 0.3), doorC = dk(pickR(rnd, DOOR_T), soot);
    P('wood', pc(GBX, [dx, 1.3, zf + 0.03], 0, [1.15, 2.3, 0.1], doorC, { uv: 1 }));
    P(burnt ? 'glassFire' : 'glass', pc(GPL, [dx, 2.72, zf + 0.04], 0, [1.1, 0.42, 1], 0xffffff, { cell: winCell(0) }));
    P('stone', pc(GBX, [dx, 3.06, zf + 0.1], 0, [1.6, 0.24, 0.2], trim, { uv: 1.5 }));
    P('stone', pc(GBX, [dx - 0.68, 1.6, zf + 0.07], 0, [0.2, 2.9, 0.14], trim, { uv: 1.5 }));
    P('stone', pc(GBX, [dx + 0.68, 1.6, zf + 0.07], 0, [0.2, 2.9, 0.14], trim, { uv: 1.5 }));
    for (let st = 0; st < 3; st++) P('stone', pc(GBX, [dx, 0.08 + st * 0.16, zf + 0.62 - st * 0.22], 0, [1.7 - st * 0.1, 0.16, 0.45], dk(0xb0aaa0, soot), { uv: 1.5 }));
    P('gold', pc(GS2, [dx + 0.38, 1.25, zf + 0.1], 0, 0.045, 0xe8c070));
    if (!burnt) {
      P('needle', pc(GTO, [dx, 1.85, zf + 0.12], 0, [0.3, 0.3, 0.45], 0xffffff, { uv: 0.5 }));
      P('satin', pc(GBX, [dx, 1.62, zf + 0.16], [0, 0, 0.5], [0.16, 0.1, 0.05], 0xc0101c)); P('satin', pc(GBX, [dx, 1.62, zf + 0.16], [0, 0, -0.5], [0.16, 0.1, 0.05], 0xc0101c));
      // wall lantern
      const lx = dx + (dx > 0 ? -0.95 : 0.95);
      P('iron', pc(GBX, [lx, 2.2, zf + 0.22], 0, [0.22, 0.32, 0.22], 0x1a1a1c, { uv: 1 })); P('lampGlass', pc(GBX, [lx, 2.18, zf + 0.22], 0, [0.16, 0.22, 0.16], 0xffffff));
      P('iron', pc(GCO, [lx, 2.42, zf + 0.22], 0, [0.17, 0.14, 0.17], 0x1a1a1c));
      addLight(x + Math.sin(rot) * (zf + 1.0) + Math.cos(rot) * lx, 2.3, z + Math.cos(rot) * (zf + 1.0) - Math.sin(rot) * lx, 0xffb066, 1.1, 7, 0);
    }
    for (let i = 0; i < nw; i++) { const wx = -w / 2 + sp * (i + 0.5); if (Math.abs(wx - dx) > 1.6) win(wx, 1.85, 1.05, 1.6, cellFor()); }
  }
  // string lights along the first cornice
  if (!burnt && rnd() < 0.75) {
    const a = new T.Vector3(-w / 2, fh + 0.02, zf + 0.25).applyMatrix4(M), b = new T.Vector3(w / 2, fh + 0.02, zf + 0.25).applyMatrix4(M);
    const mid = new T.Vector3().lerpVectors(a, b, 0.5);
    stringLights(a, mid, 0.28, 7, rnd, rnd() < 0.5); stringLights(mid, b, 0.28, 7, rnd, rnd() < 0.5);
  }
  // snow drift against the facade
  if (!burnt) P('snow', pc(GHEMI, [(rnd() - 0.5) * w * 0.5, 0, zf + 0.5], rnd() * 0.3, [w * 0.32, 0.32, 0.75], 0xffffff, { uv: 2 }));
  if (burnt) {
    const fx = x + Math.sin(rot) * zf, fz = z + Math.cos(rot) * zf;
    if (rnd() < 0.6) emitters.push({ x: fx, y: 2 + rnd() * (H - 2), z: fz, rate: 22, k: 0 });
    if (roofless || rnd() < 0.3) { emitters.push({ x, y: H + 0.5, z, rate: 30, k: 0 }); addLight(x, H + 1.5, z, 0xff5a18, 3.2, 18, 2); }
  }
}
function lampPost(x, z, burnt) {
  const C = 0x23262b;
  badd('iron', pc(GCY, [x, 0.22, z], 0, [0.24, 0.44, 0.24], C, { uv: 1 }));
  badd('iron', pc(GCY, [x, 0.52, z], 0, [0.17, 0.18, 0.17], C, { uv: 1 }));
  badd('iron', pc(new T.CylinderGeometry(0.055, 0.085, 1, 12), [x, 2.2, z], 0, [1, 3.3, 1], C, { uv: 1 }));
  for (const y of [0.75, 2.0, 3.6]) badd('iron', pc(GTO, [x, y, z], [Math.PI / 2, 0, 0], [0.1, 0.1, 0.13], C));
  badd('iron', pc(GBX, [x, 3.86, z], 0, [0.36, 0.06, 0.36], C, { uv: 1 }));
  badd('lampGlass', pc(GCY8, [x, 4.15, z], 0, [0.17, 0.5, 0.17], 0xffffff));
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Math.PI / 4; badd('iron', pc(GBX, [x + Math.cos(a) * 0.19, 4.15, z + Math.sin(a) * 0.19], 0, [0.03, 0.52, 0.03], C)); }
  badd('iron', pc(GCO, [x, 4.53, z], 0, [0.3, 0.26, 0.3], C));
  badd('iron', pc(GS2, [x, 4.72, z], 0, 0.05, C));
  addLight(x, 4.0, z, 0xffb060, burnt ? 1.6 : 2.6, 15, burnt ? 1 : 0);
}
function pineTree(x, z, sc, rnd, burnt) {
  const tint = burnt ? 0x504840 : pickR(rnd, [0xffffff, 0xe6ffe8, 0xfff4dc, 0xdff0ff]);
  badd('bark', pc(new T.CylinderGeometry(0.1, 0.2, 1, 9), [x, 0.9 * sc, z], 0, [sc, 1.8 * sc, sc], 0xffffff, { uv: 1 }));
  const n = burnt ? 4 : 7;
  for (let k = 0; k < n; k++) {
    const t = k / 6, r = lerp(2.1, 0.42, t) * sc, y = lerp(0.85, 5.6, t) * sc;
    badd('needle', pc(PINE_SK[k % 4], [x, y, z], rnd() * TAU, [r, sc * 1.45, r], tint));
  }
  if (!burnt) badd('needle', pc(GCO, [x, 6.35 * sc, z], 0, [0.28 * sc, 1.1 * sc, 0.28 * sc], tint, { uv: 0.5 }));
}
function present(x, y, z, w, h, dd, rot, cell, rib) {
  const M = frame(x, y, z, rot).clone(), c = winCell(0), u = (cell % 2) * 0.5, v = cell < 2 ? 0.5 : 0;
  bput('paper', pc(GRB, [0, h / 2, 0], 0, [w, h, dd], 0xffffff, { cell: [u + 0.01, v + 0.01, u + 0.49, v + 0.49] }), M);
  bput('satin', pc(GBX, [0, h / 2, 0], 0, [w + 0.02, h + 0.02, Math.min(w, dd) * 0.14], rib), M);
  bput('satin', pc(GBX, [0, h / 2, 0], 0, [Math.min(w, dd) * 0.14, h + 0.02, dd + 0.02], rib), M);
  bput('satin', pc(GTO, [-0.07, h + 0.05, 0], [0, 0, 0.7], [0.09, 0.09, 0.1], rib), M);
  bput('satin', pc(GTO, [0.07, h + 0.05, 0], [0, 0, -0.7], [0.09, 0.09, 0.1], rib), M);
  return c;
}
const RIBS = [0xf0d070, 0xf4f0e8, 0xc0101c, 0x2a8a4a, 0xe8c050];
function presentPile(x, z, n, rnd, spread) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, r = rnd() * spread, w = 0.4 + rnd() * 0.5, h = 0.3 + rnd() * 0.45;
    present(x + Math.cos(a) * r, 0, z + Math.sin(a) * r, w, h, 0.4 + rnd() * 0.45, rnd() * TAU, (rnd() * 4) | 0, pickR(rnd, RIBS));
  }
}
function snowman3(x, z, rot, rnd) {
  const M = frame(x, 0, z, rot).clone(), P = (k, g) => bput(k, g, M);
  P('snow', pc(GS, [0, 0.62, 0], 0, [0.78, 0.7, 0.78], 0xffffff, { uv: 1.5 }));
  P('snow', pc(GS, [0, 1.52, 0], 0, [0.56, 0.52, 0.56], 0xffffff, { uv: 1.5 }));
  P('snow', pc(GS, [0, 2.22, 0], 0, [0.38, 0.37, 0.38], 0xffffff, { uv: 1.5 }));
  P('plastic', pc(GCO, [0, 2.22, 0.5], [Math.PI / 2, 0, 0], [0.06, 0.34, 0.06], 0xe8641a));
  for (const ex of [-0.13, 0.13]) P('rubber', pc(GS2, [ex, 2.34, 0.33], 0, 0.045, 0x0c0c0c));
  for (let k = 0; k < 5; k++) { const a = -0.5 + k * 0.25; P('rubber', pc(GS2, [Math.sin(a) * 0.3, 2.1 - Math.cos(a) * 0.08 + 0.04, Math.cos(a) * 0.31], 0, 0.03, 0x0c0c0c)); }
  for (let k = 0; k < 3; k++) P('rubber', pc(GS2, [0, 1.3 + k * 0.2, 0.53 - Math.abs(k - 1) * 0.03], 0, 0.05, 0x0c0c0c));
  for (const sd of [-1, 1]) { P('bark', pc(GCY8, [sd * 0.85, 1.75, 0], [0, 0, sd * 1.0], [0.035, 1.0, 0.035], 0x5a4030, { uv: 1 })); P('bark', pc(GCY8, [sd * 1.18, 2.05, 0.05], [0, 0, sd * 0.3], [0.025, 0.3, 0.025], 0x5a4030, { uv: 1 })); }
  P('fabric', pc(GCY, [0, 2.6, 0], 0, [0.27, 0.36, 0.27], 0x15151a, { uv: 1 })); P('fabric', pc(GCY, [0, 2.44, 0], 0, [0.44, 0.04, 0.44], 0x15151a, { uv: 1 }));
  P('fabric', pc(GCY, [0, 2.47, 0], 0, [0.28, 0.07, 0.28], 0xa8141c, { uv: 1 }));
  const sc = pickR(rnd, [0xb8141e, 0x1f6a3a, 0x2a4a8a]);
  P('fabric', pc(GTO, [0, 1.95, 0], [Math.PI / 2, 0, 0], [0.38, 0.38, 0.5], sc, { uv: 0.4 }));
  P('fabric', pc(GBX, [0.2, 1.65, 0.34], [0.2, 0, 0.15], [0.14, 0.5, 0.05], sc, { uv: 0.4 }));
}
function stall(x, z, rot, rnd, burnt) {
  const M = frame(x, 0, z, rot).clone(), P = (k, g) => bput(k, g, M), wc = dk(burnt ? 0x3a302a : pickR(rnd, [0xc89a6a, 0xb07a4a, 0xd8b088]), 1), w = 3.4, d = 2.2, h = 2.4;
  P('wood', pc(GBX, [0, h / 2, -d / 2], 0, [w, h, 0.12], wc, { uv: 1 }));
  for (const sd of [-1, 1]) P('wood', pc(GBX, [sd * w / 2, h / 2, 0], 0, [0.12, h, d], wc, { uv: 1 }));
  P('wood', pc(GBX, [0, 0.55, d / 2 - 0.15], 0, [w, 1.1, 0.4], wc, { uv: 1 }));
  P('wood', pc(GBX, [0, 1.12, d / 2 - 0.1], 0, [w + 0.1, 0.06, 0.6], dk(0x8a5a3a, burnt ? 0.4 : 1), { uv: 1 }));
  for (const sd of [-1, 1]) P('wood', pc(GBX, [sd * (w / 2 - 0.06), h / 2 + 0.2, d / 2 - 0.05], 0, [0.12, h + 0.4, 0.12], wc, { uv: 1 }));
  P('wood', pc(GBX, [0, h + 0.55, -0.45], [0.55, 0, 0], [w + 0.6, 0.1, 1.6], dk(0x6a4a32, burnt ? 0.4 : 1), { uv: 1 }));
  P('wood', pc(GBX, [0, h + 0.55, 0.95], [-0.55, 0, 0], [w + 0.6, 0.1, 1.6], dk(0x6a4a32, burnt ? 0.4 : 1), { uv: 1 }));
  if (!burnt) {
    for (let q = 0; q < 10; q++) P('fabric', pc(GBX, [-w / 2 + (q + 0.5) * w / 10, h + 0.06, d / 2 + 0.38], 0, [w / 10, 0.3, 0.03], q % 2 ? 0xf4eee2 : 0xb4141e, { uv: 1 }));
    for (let q = 0; q < 5; q++) present(-1.2 + q * 0.6 + (rnd() - 0.5) * 0.1, 1.15, d / 2 - 0.15, 0.3, 0.22 + rnd() * 0.15, 0.3, rnd(), (rnd() * 4) | 0, pickR(rnd, RIBS)) && 0;
    const a = new T.Vector3(-w / 2 - 0.2, h + 0.22, d / 2 + 0.45).applyMatrix4(M), b = new T.Vector3(w / 2 + 0.2, h + 0.22, d / 2 + 0.45).applyMatrix4(M);
    stringLights(a, b, 0.18, 12, rnd, true);
    shopSign(pickR(rnd, STALLS), M, 0, h + 0.75, d / 2 + 0.8, 2.6, 0.6);
    addLight(x + Math.sin(rot) * 1.6, 2.0, z + Math.cos(rot) * 1.6, 0xffa860, 1.5, 8, 0);
  }
}
function gazebo(x, z, burnt) {
  const r = 2.9, C = burnt ? 0x2a2420 : 0xf0ece4;
  badd('stone', pc(GCY, [x, 0.15, z], 0, [r + 0.3, 0.3, r + 0.3], 0xb8b2a8, { uv: 1.5 }));
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * TAU, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    badd('wood', pc(GCY8, [px, 1.75, pz], 0, [0.11, 3.0, 0.11], C, { uv: 1 }));
    const a2 = (k + 1) / 8 * TAU, qx = x + Math.cos(a2) * r, qz = z + Math.sin(a2) * r;
    if (k !== 2) { wireSeg('wood', new T.Vector3(px, 1.05, pz), new T.Vector3(qx, 1.05, qz), 0.05, C); wireSeg('wood', new T.Vector3(px, 0.55, pz), new T.Vector3(qx, 0.55, qz), 0.035, C); }
    if (!burnt) stringLights(new T.Vector3(px, 3.2, pz), new T.Vector3(qx, 3.2, qz), 0.2, 6, mulberry(k + 3), true);
  }
  badd('roof', pc(new T.ConeGeometry(1, 1, 8), [x, 3.85, z], Math.PI / 8, [r + 0.7, 1.7, r + 0.7], burnt ? 0x3a3430 : 0xffffff, { uv: 2 }));
  badd('gold', pc(GS2, [x, 4.8, z], 0, 0.14, 0xe8c070));
  if (!burnt) addLight(x, 2.7, z, 0xffc080, 1.6, 10, 0);
}
function car(x, z, rot, rnd, burnt) {
  const M = frame(x, 0, z, rot).clone(), P = (k, g) => bput(k, g, M), col = burnt ? 0x1a1614 : pickR(rnd, [0x7a1a1e, 0x1e3a5a, 0x2a4a34, 0xd8d0c0, 0x2a2a2e]);
  P('paint', pc(GRB2, [0, 0.72, 0], 0, [1.75, 0.78, 4.3], col));
  P('paint', pc(GRB2, [0, 1.38, -0.25], 0, [1.6, 0.72, 2.3], col));
  P('glass', pc(GBX, [0, 1.42, -0.25], 0, [1.62, 0.5, 2.0], 0xffffff, { cell: winCell(5) }));
  for (const sx of [-0.82, 0.82]) for (const sz of [-1.35, 1.35]) { P('rubber', pc(GCY, [sx, 0.38, sz], [0, 0, Math.PI / 2], [0.38, 0.26, 0.38], 0x111111)); P('steel', pc(GCY, [sx * 1.02, 0.38, sz], [0, 0, Math.PI / 2], [0.2, 0.25, 0.2], 0xd8d8d8)); }
  for (const sz of [-2.18, 2.18]) P('steel', pc(GRB, [0, 0.5, sz], 0, [1.8, 0.16, 0.14], 0xd0d0d0));
  for (const sx of [-0.6, 0.6]) P('lampGlass', pc(GS2, [sx, 0.82, 2.16], 0, [0.15, 0.15, 0.06], 0xffffff));
  if (!burnt) P('snow', pc(GHEMI, [0, 1.72, -0.25], 0, [0.75, 0.1, 1.05], 0xffffff, { uv: 1.5 }));
}
function bench(x, z, rot) {
  const M = frame(x, 0, z, rot).clone(), P = (k, g) => bput(k, g, M);
  for (let k = 0; k < 4; k++) P('wood', pc(GBX, [0, 0.48, -0.2 + k * 0.14], 0, [1.8, 0.05, 0.1], 0x7a5236, { uv: 1 }));
  for (let k = 0; k < 2; k++) P('wood', pc(GBX, [0, 0.72 + k * 0.17, -0.3], [-0.2, 0, 0], [1.8, 0.1, 0.04], 0x7a5236, { uv: 1 }));
  for (const sx of [-0.8, 0.8]) { P('iron', pc(GBX, [sx, 0.25, 0], 0, [0.06, 0.5, 0.5], 0x1c1c1e, { uv: 1 })); P('iron', pc(GBX, [sx, 0.72, -0.33], [-0.2, 0, 0], [0.06, 0.5, 0.06], 0x1c1c1e, { uv: 1 })); }
}
function bush(x, z, sc, rnd) {
  const tint = pickR(rnd, [0xd8ecd0, 0xffffff, 0xe8f4e0]);
  for (let k = 0; k < 4; k++) badd('needle', pc(GS, [x + (rnd() - 0.5) * 0.8 * sc, (0.35 + rnd() * 0.25) * sc, z + (rnd() - 0.5) * 0.8 * sc], rnd() * 3, [0.62 * sc, 0.5 * sc, 0.6 * sc], tint, { uv: 0.7 }));
}
function xmasTree(burnt) {
  badd('bark', pc(new T.CylinderGeometry(0.25, 0.5, 1, 12), [0, 1.2, 0], 0, [1, 2.4, 1], 0xffffff, { uv: 1 }));
  const n = 11, rnd = mulberry(4);
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1), r = lerp(4.3, 0.7, t), y = lerp(1.6, 11.4, t);
    badd('needleLow', pc(PINE_SK[k % 4], [0, y, 0], k * 1.3, [r, 2.1, r], burnt ? 0x403830 : 0x7aa478));
    if (burnt) continue;
    const no = Math.round(r * 4.5);
    for (let i = 0; i < no; i++) {
      const a = i / no * TAU + k * 0.7 + rnd() * 0.3, rr = r * (0.82 + rnd() * 0.1);
      badd('orn', pc(GS, [Math.cos(a) * rr, y - 0.15 - rnd() * 0.35, Math.sin(a) * rr], 0, 0.15 + rnd() * 0.07, pickR(rnd, [0xc8101c, 0xe0b040, 0xd8dce4, 0x2050c0, 0xc8101c, 0xe0b040])));
    }
  }
  if (!burnt) {
    for (let i = 0; i < 260; i++) {
      const t = i / 260, a = t * TAU * 9, y = lerp(1.4, 11.6, t), r = lerp(4.0, 0.55, t) * 0.92;
      badd('bulb', pc(GBULB, [Math.cos(a) * r, y - 0.2, Math.sin(a) * r], 0, 0.07, i % 7 ? 0xffd9a0 : BULB_C[(i >> 3) % BULB_C.length]));
    }
    const st = pc(GSTAR, [0, 12.75, 0], 0, [0.85, 0.85, 0.85], 0xffd27a); badd('lampGlass', st);
    addLight(0, 7, 0, 0xffcf8a, 2.2, 16, 0); addLight(0, 3, 4.5, 0xff8a6a, 0.9, 8, 0);
    presentPile(0, 0, 0, rnd, 0) || 0;
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + rnd() * 0.2, r = 4.3 + rnd() * 0.9; present(Math.cos(a) * r, 0, Math.sin(a) * r, 0.5 + rnd() * 0.55, 0.38 + rnd() * 0.5, 0.45 + rnd() * 0.5, rnd() * TAU, (rnd() * 4) | 0, pickR(rnd, RIBS)); }
  } else { emitters.push({ x: 0, y: 6, z: 0, rate: 60, k: 1 }); addLight(0, 7, 0, 0xff5a10, 3.6, 24, 2); }
}
// far city ring (simple blocks with lit window grids) and mountains: only seen from the low title camera
function farCity(R, rnd, gaps) {
  const n = 46;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rnd() * 0.04;
    if (gaps.some(g => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.07)) continue;
    const r = R + 26 + rnd() * 26, w = 9 + rnd() * 9, h = 10 + rnd() * 18, x = Math.cos(a) * r, z = Math.sin(a) * r, rot = Math.atan2(-x, -z);
    const M = frame(x, 0, z, rot).clone();
    bput('far', pc(GBX, [0, h / 2, 0], 0, [w, h, 10], 0x9a9aa0, { uv: 22 }), M);
    if (rnd() < 0.5) bput('roof', pc(GPR, [0, h, 0], Math.PI / 2, [10.5, 3.5, w + 0.4], 0xffffff, { uv: 4 }), M);
    if (rnd() < 0.08) { bput('stone', pc(GBX, [0, h + 4, 0], 0, [2.4, 8, 2.4], 0xd8d0c0, { uv: 2 }), M); bput('roof', pc(new T.ConeGeometry(1, 1, 4), [0, h + 11, 0], Math.PI / 4, [2.2, 6, 2.2], 0xffffff, { uv: 2 }), M); }
  }
}
function mountains(hazeHex, snowHex) {
  const seg = 160, rows = 4, pos = [], col = [], idx = [], rnd = mulberry(9);
  const hz = lin(hazeHex), sn = lin(snowHex);
  const hgt = a => 40 + 70 * (0.5 + 0.5 * Math.sin(a * 3 + 1)) * (0.6 + 0.4 * Math.sin(a * 7 + 2)) + 25 * Math.sin(a * 17) * Math.sin(a * 5);
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * TAU, h = Math.max(18, hgt(a)), r = 330;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, y = -5 + (h + 5) * t + (j > 0 && j < rows ? (rnd() - 0.5) * 6 : 0), rr = r + t * (j === rows ? 0 : 0) - (1 - t) * 0;
      pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
      const k = t > 0.62 ? 1 : t * 0.4; const c = hz.clone().lerp(sn, k * 0.7);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const m = own(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, fog: false, side: T.DoubleSide })), true);
  m.renderOrder = -5; m.userData.sh = 1; return m;
}
MAT.lampGlass = bas(0xffd9a8, {}); MAT.lampGlass.color.setRGB(9, 6.2, 3.4); MAT.lampGlass.userData.noCast = true;
function buildVillage(seed, burnt) {
  const rnd = mulberry(seed), R = arena.R, rr = (a, b) => a + rnd() * (b - a);
  BAT = {};
  SNOWU.value = burnt ? 0.22 : 1; SNOWLOW.value = burnt ? 0.08 : 0.35; groundU.uBurn.value = burnt ? 1 : 0; groundU.uR.value.set(13.5, 17.5, 23.5, 25.5);
  const gg = new T.PlaneGeometry(R * 2 + 160, R * 2 + 160); gg.rotateX(-Math.PI / 2);
  const ground = own(new T.Mesh(gg, GROUND)); ground.receiveShadow = true; ground.userData.sh = 1;
  // kerbs along the ring road and the sidewalk
  for (const kr of [17.5, 23.5, R - 3]) {
    const n = Math.round(TAU * kr / 1.2);
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * TAU; badd('stone', pc(GBX, [Math.cos(a) * kr, 0.07, Math.sin(a) * kr], -a - Math.PI / 2, [TAU * kr / n - 0.015, 0.15, 0.26], burnt ? 0x5a5450 : 0x9a968e, { uv: 1.5 })); }
  }
  // perimeter terraces facing the square, with four side streets
  const gaps = [0.8, 2.4, 3.9, 5.5].map(g => g + rr(-0.1, 0.1)), front = R + 1.2;
  let a = 0;
  while (a < TAU - 0.02) {
    const inGap = gaps.find(g => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.075);
    if (inGap !== undefined) { a += 0.16; continue; }
    const w = rr(7, 11), d = rr(7, 9), fl = burnt ? (rnd() < 0.5 ? 2 : 3) : (rnd() < 0.25 ? 2 : rnd() < 0.7 ? 3 : 4);
    const am = a + w / 2 / front, x = Math.cos(am) * (front + d / 2), z = Math.sin(am) * (front + d / 2);
    townhouse(x, z, Math.atan2(-x, -z), w + 0.12, d, fl, rnd, burnt && rnd() < 0.85);
    a += (w + 0.05) / front;
  }
  // side streets: asphalt strips running out between the terraces
  for (const g of gaps) {
    const sg = new T.PlaneGeometry(9, 70); sg.rotateX(-Math.PI / 2); const sm = own(new T.Mesh(sg, MAT.street)); sm.position.set(Math.cos(g) * (R + 34), 0.012, Math.sin(g) * (R + 34)); sm.rotation.y = Math.atan2(-Math.cos(g), -Math.sin(g)); sm.receiveShadow = true; sm.userData.sh = 1;
    for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { const d = R + 8 + k * 14, px = Math.cos(g) * d - Math.sin(g) * sd * 5.6, pz = Math.sin(g) * d + Math.cos(g) * sd * 5.6; lampPost(px, pz, burnt); }
  }
  farCity(R, rnd, gaps);
  // central tree, plaza lamps strung to the tree top, benches
  xmasTree(burnt); addObsC(0, 0, 3.4);
  for (let i = 0; i < 8; i++) {
    const a2 = i / 8 * TAU + 0.2, x = Math.cos(a2) * 12.2, z = Math.sin(a2) * 12.2;
    lampPost(x, z, burnt); addObsC(x, z, 0.32);
    if (!burnt) stringLights(new T.Vector3(x, 4.5, z), new T.Vector3(Math.cos(a2) * 1.2, 11.2, Math.sin(a2) * 1.2), 0.9, 22, rnd, false);
    const b2 = a2 + TAU / 16; bench(Math.cos(b2) * 14.6, Math.sin(b2) * 14.6, Math.atan2(-Math.cos(b2), -Math.sin(b2)));
  }
  // lamps along both sides of the ring road
  for (let i = 0; i < 14; i++) { const a2 = i / 14 * TAU + 0.11, x = Math.cos(a2) * 24.4, z = Math.sin(a2) * 24.4; lampPost(x, z, burnt); addObsC(x, z, 0.32); }
  for (let i = 0; i < 20; i++) { const a2 = i / 20 * TAU + 0.05, x = Math.cos(a2) * (R - 3.6), z = Math.sin(a2) * (R - 3.6); lampPost(x, z, burnt); addObsC(x, z, 0.32); }
  const clear = (x, z, m) => {
    const d = Math.hypot(x, z);
    if (d < 25 + m || Math.hypot(x, z - 14) < 6 || !inArena(x, z, 3 + m)) return false;
    for (const o of obs) { if (o.c ? Math.hypot(x - o.x, z - o.z) < o.r + m : Math.abs(x - o.x) < o.hw + m && Math.abs(z - o.z) < o.hd + m) return false; }
    return true;
  };
  // Christmas market: two clusters of stalls facing the square
  for (const ca of [0.35, 3.5]) for (let k = 0; k < 4; k++) {
    const a2 = ca + (k - 1.5) * 0.15, r = 31.5 + (k % 2) * 0.6, x = Math.cos(a2) * r, z = Math.sin(a2) * r;
    stall(x, z, Math.atan2(-x, -z), rnd, burnt); addObsC(x, z, 1.9);
  }
  { const ga = 2.0, x = Math.cos(ga) * 34, z = Math.sin(ga) * 34; gazebo(x, z, burnt); addObsC(x, z, 3.3); }
  // parked cars along the outer kerb
  for (const ca of [1.3, 4.6, 5.9]) { const r = 26.2, x = Math.cos(ca) * r, z = Math.sin(ca) * r, rot = Math.atan2(-x, -z) + Math.PI / 2; car(x, z, rot, rnd, burnt); addObsC(x + Math.cos(rot) * 0 + Math.sin(rot) * 1.2, z + Math.cos(rot) * 1.2, 1.15); addObsC(x - Math.sin(rot) * 1.2, z - Math.cos(rot) * 1.2, 1.15); if (burnt) emitters.push({ x, y: 1.4, z, rate: 18, k: 0 }); }
  for (let i = 0, made = 0; i < 400 && made < 18; i++) { const x = rr(-R, R), z = rr(-R, R); if (!clear(x, z, 2.4)) continue; const sc = rr(0.85, 1.35); pineTree(x, z, sc, rnd, burnt); addObsC(x, z, 0.75 * sc); made++; }
  for (let i = 0, made = 0; i < 300 && made < (burnt ? 0 : 4); i++) { const x = rr(-R, R), z = rr(-R, R); if (!clear(x, z, 2)) continue; snowman3(x, z, Math.atan2(-x, -z), rnd); addObsC(x, z, 0.85); made++; }
  for (let i = 0, made = 0; i < 300 && made < 16; i++) { const a2 = rnd() * TAU, r = R - 1.6, x = Math.cos(a2) * r, z = Math.sin(a2) * r; bush(x, z, rr(0.8, 1.3), rnd); made++; }
  for (let i = 0, made = 0; i < 300 && made < 6; i++) { const x = rr(-R, R), z = rr(-R, R); if (!clear(x, z, 1.5)) continue; presentPile(x, z, 4 + (rnd() * 4 | 0), rnd, 0.8); addObsC(x, z, 1.0); made++; }
  for (let i = 0; i < 26; i++) { const x = rr(-R, R), z = rr(-R, R); if (!clear(x, z, 1)) continue; badd('snow', pc(GHEMI, [x, 0, z], rnd() * 3, [rr(0.8, 2.2), rr(0.18, 0.45), rr(0.8, 2.0)], 0xffffff, { uv: 2 })); }
  if (burnt) {
    const M = frame(14, 0, -20, 0.6).clone();
    bput('paint', pc(GRB2, [0, 0.85, 0], [0, 0, 0.25], [2.2, 1.3, 4.2], 0x6a0c14), M); bput('gold', pc(GBX, [0, 0.2, 0], [0, 0, 0.25], [2.5, 0.14, 4.6], 0xc8a040), M);
    addObsB(14, -20, 2.2, 2.2); emitters.push({ x: 14, y: 1.5, z: -20, rate: 30, k: 0 }); addLight(14, 2.5, -20, 0xff6020, 2.6, 14, 2);
  }
  bflush();
  mountains(burnt ? 0x3a2018 : 0x8d9db6, burnt ? 0x5a3a30 : 0xd8e2f0);
  // the corrupted neon signs on the north facades
  makeSign(burnt ? 'MERRY CHRISTMAS' : 'MERRY CHRISTMAS', '#ff3a4c', 8, 2, -10, 6.4, -R - 0.9, 0);
  makeSign(burnt ? 'NORTH POLE BAKERY' : 'NORTH POLE BAKERY', '#ffc46a', 8, 2, 12, 6.1, -R - 0.9, 0);
  drawMap();
}
MAT.street = pbr({ tex: TX.asphalt, color: 0xffffff, snowU: SNOWU, snowT: 2 });
MAT.street.userData.ground = true;

function glitchCubes(n, R) {
  const cols = [0xff00ff, 0x00ffcc, 0x8cff2e, 0xffffff, 0xff2340];
  for (let i = 0; i < n; i++) {
    const m = own(new T.Mesh(GB, addMat(pick(cols), { opacity: 0.8 })), true);
    m.userData.own = false; m.userData.ownMat = true;
    const a = Math.random() * TAU, r = rand(6, R);
    m.userData.h = { x: Math.cos(a) * r, z: Math.sin(a) * r, y: rand(2, 7) };
    m.position.set(m.userData.h.x, m.userData.h.y, m.userData.h.z);
    glitchBits.push(m);
  }
}

/* ---- Santa's Laboratory (level 2): concrete hall, steel panels, toxic vats, conveyor belts, reactor ---- */
function buildLab() {
  labTex();
  if (!MAT.concrete) {
    MAT.concrete = pbr({ tex: TX.concrete, vertexColors: true, nScale: 1.2 }); MAT.concrete.userData.ground = true; MAT.concrete.userData.noCast = true;
    MAT.panel = pbr({ tex: TX.panel, vertexColors: true, metalness: 0.75, nScale: 1.2 });
    MAT.goo = bas(0xffffff, { vertexColors: true }); MAT.goo.userData.noCast = true;
    MAT.hazard = pbr({ vertexColors: true, roughness: 0.6 });
    MAT.ceil = pbr({ tex: TX.panel, vertexColors: true, metalness: 0.55, nScale: 1 }); MAT.ceil.userData.noCast = true;
  }
  BAT = {};
  SNOWU.value = 0;
  const hw = arena.hw, hd = arena.hd, WH = 9;
  const goo = c => lin(c).multiplyScalar(4);
  badd('concrete', pc(GPL, [0, 0, 0], [-Math.PI / 2, 0, 0], [120, 120, 1], 0xffffff, { uv: 8 }));
  // walls: steel panels on a concrete plinth, hazard stripes, wall lights
  for (const [x, z, w, d] of [[0, -hd - 1, hw * 2 + 4, 2], [0, hd + 1, hw * 2 + 4, 2], [-hw - 1, 0, 2, hd * 2 + 4], [hw + 1, 0, 2, hd * 2 + 4]]) {
    badd('panel', pc(GBX, [x, WH / 2 + 1, z], 0, [w, WH, d], 0xb8c0c8, { uv: 4 }));
    badd('concrete', pc(GBX, [x, 0.5, z], 0, [w + 0.4, 1, d + 0.4], 0x9a9a9a, { uv: 4 }));
  }
  for (let i = -hw; i < hw; i += 1.2) for (const zz of [-hd + 0.02, hd - 0.02]) badd('hazard', pc(GBX, [i + 0.6, 1.25, zz], [0, 0, 0.6], [0.7, 0.5, 0.05], ((i + hw) / 1.2 | 0) % 2 ? 0x111111 : 0xe8b400));
  for (let i = -hw + 6; i < hw; i += 12) for (const zz of [-hd + 0.15, hd - 0.15]) {
    badd('goo', pc(GBX, [i, 6.2, zz], 0, [3, 0.16, 0.12], 0xffffff)); badd('steel', pc(GBX, [i, 6.32, zz], 0, [3.2, 0.1, 0.3], 0x707880));
    addLight(i, 5.6, zz + (zz < 0 ? 1.4 : -1.4), 0xdff6ff, 1.6, 13, 0);
  }
  for (let i = -hd + 6; i < hd; i += 12) for (const xx of [-hw + 0.15, hw - 0.15]) {
    badd('goo', pc(GBX, [xx, 6.2, i], 0, [0.12, 0.16, 3], 0xffffff)); addLight(xx + (xx < 0 ? 1.4 : -1.4), 5.6, i, 0xdff6ff, 1.6, 13, 0);
  }
  // ceiling: dark steel panels, girders and long fluorescent fixtures
  badd('ceil', pc(GPL, [0, WH + 1, 0], [Math.PI / 2, 0, 0], [hw * 2 + 4, hd * 2 + 4, 1], 0x4a5058, { uv: 6 }));
  for (let x = -hw + 6; x < hw; x += 12) badd('ceil', pc(GBX, [x, WH + 0.6, 0], 0, [0.5, 0.8, hd * 2 + 2], 0x7a828c, { uv: 2 }));
  for (let x = -hw + 12; x < hw - 4; x += 12) for (let z = -hd + 6; z < hd; z += 8) {
    badd('goo', pc(GBX, [x, WH + 0.86, z], 0, [0.7, 0.08, 5], goo(0xe6f4ff)));
    badd('ceil', pc(GBX, [x, WH + 0.93, z], 0, [0.9, 0.12, 5.3], 0x9aa2ac));
  }
  // pipes along the north wall, with glowing toxic sight glasses
  for (const y of [3.4, 4.6]) {
    badd('steel', pc(GCY, [0, y, -hd + 0.55], [0, 0, Math.PI / 2], [0.3, hw * 2, 0.3], 0xc0c8d0, { uv: 2 }));
    for (let i = -hw + 4; i < hw; i += 9) { badd('goo', pc(GCY, [i, y, -hd + 0.55], [0, 0, Math.PI / 2], [0.33, 1.1, 0.33], goo(0x6dff1a))); badd('steel', pc(GCY, [i - 0.6, y, -hd + 0.55], [0, 0, Math.PI / 2], [0.38, 0.12, 0.38], 0xd0d8e0)); badd('steel', pc(GCY, [i + 0.6, y, -hd + 0.55], [0, 0, Math.PI / 2], [0.38, 0.12, 0.38], 0xd0d8e0)); }
  }
  // toxic vats
  for (const [x, z] of [[-28, -4], [28, 4], [-8, 27], [10, -28], [-26, 26], [27, -27]]) {
    badd('steel', pc(GCY, [x, 1.25, z], 0, [1.8, 2.5, 1.8], 0xc0c8d0, { uv: 2 }));
    badd('steel', pc(GTO, [x, 2.5, z], [Math.PI / 2, 0, 0], [1.85, 1.85, 0.35], 0xa0a8b0));
    for (const y of [0.5, 1.6]) badd('steel', pc(GTO, [x, y, z], [Math.PI / 2, 0, 0], [1.82, 1.82, 0.25], 0x90989f));
    badd('goo', pc(GCY, [x, 2.42, z], 0, [1.62, 0.06, 1.62], goo(0x5aff1a)));
    badd('hazard', pc(GBX, [x, 1.1, z + 1.78], 0, [0.9, 0.5, 0.05], 0xe8b400));
    badd('steel', pc(GCY, [x + Math.sign(-x) * 0, 3.2, z], 0, [0.15, 1.4, 0.15], 0xc0c8d0));
    addObsC(x, z, 1.9); emitters.push({ x, y: 2.6, z, rate: 6, k: 2 }); addLight(x, 3.4, z, 0x5aff2a, 2.6, 12, 3);
  }
  // conveyor belts with half-built Grinch toys
  const toy = grinchParts({ keep: false });
  for (const [x, z] of [[0, 13], [0, -13]]) {
    badd('rubber', pc(GRB, [x, 0.95, z], 0, [16, 0.18, 2.1], 0x18181c));
    badd('steel', pc(GBX, [x, 0.45, z], 0, [16.2, 0.9, 2.3], 0x707880, { uv: 2 }));
    for (const sd of [-1, 1]) badd('hazard', pc(GBX, [x, 1.1, z + sd * 1.15], 0, [16.2, 0.14, 0.12], 0xe8b400));
    for (let i = -7.5; i <= 7.5; i += 1.5) badd('steel', pc(GCY, [x + i, 0.95, z + 1.2], [Math.PI / 2, 0, 0], [0.12, 0.1, 0.12], 0xd0d8e0));
    for (let i = -6.5; i <= 6.5; i += 2.6) { const M = frame(x + i, 1.04, z, i).clone(); M.scale(_s.set(0.5, 0.5, 0.5)); for (const g of toy) { const c = g.clone(); c.applyMatrix4(M); badd('plastic', c); } }
    addObsB(x, z, 8, 1.25);
  }
  for (const g of toy) g.dispose();
  // reactor core
  badd('steel', pc(GCY, [0, 0.6, 0], 0, [3.2, 1.2, 3.2], 0x90989f, { uv: 2 }));
  badd('steel', pc(GCY, [0, 5.5, 0], 0, [2.6, 0.6, 2.6], 0x90989f, { uv: 2 }));
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; badd('steel', pc(GCY, [Math.cos(a) * 2.2, 3, Math.sin(a) * 2.2], 0, [0.12, 4.6, 0.12], 0xc8d0d8)); }
  const core = own(new T.Mesh(mergeI([pc(GCY, [0, 3, 0], 0, [1.35, 4.4, 1.35], 0xffffff)]), bas(0xffffff)), true);
  core.material.color.copy(lin(0x7dff2e)).multiplyScalar(4);
  spinners.push({ m: core, k: 'pulse' });
  const rings = own(new T.Mesh(mergeI([pc(GTO, [0, 2.2, 0], [Math.PI / 2, 0, 0], [2.2, 2.2, 1.2], 0xe8b84a), pc(GTO, [0, 3.8, 0], [Math.PI / 2, 0, 0], [2.0, 2.0, 1.2], 0xc0303a)]), metalMat));
  rings.castShadow = true; spinners.push({ m: rings, k: 'spin' });
  addObsC(0, 0, 3.3); addLight(0, 4, 0, 0x6dff2e, 3.4, 18, 4);
  // crates and presents
  const rnd = mulberry(31);
  for (const [x, z] of [[-16, -26], [17, 25], [-30, 12], [30, -10], [-6, -30], [8, 30]]) {
    for (let k = 0; k < 3; k++) badd('wood', pc(GBX, [x + (k - 1) * 1.3, 0.6 + (k === 1 ? 1.2 : 0), z], [0, k * 0.3, 0], [1.2, 1.2, 1.2], 0xc0a070, { uv: 1.2 }));
    presentPile(x, z + 1.6, 3, rnd, 0.6);
    addObsB(x, z, 2.1, 0.9);
  }
  // alarm beacons
  for (const [x, z] of [[-hw + 0.6, -hd + 0.6], [hw - 0.6, -hd + 0.6], [-hw + 0.6, hd - 0.6], [hw - 0.6, hd - 0.6]]) {
    badd('steel', pc(GCY, [x, 6.9, z], 0, [0.35, 0.2, 0.35], 0x333333));
    addFlicker([part(GS2, 0xff1010, [x, 7.2, z], 0, [0.3, 0.3, 0.3], false)], 0);
    addLight(x, 6.5, z, 0xff1a10, 2.4, 16, 5);
  }
  bflush();
  makeSign("SANTA'S LAB · EXPERIMENT 7", '#8cff2e', 14, 3.5, -8, 7.4, -hd + 0.2, 0);
  makeSign('CLONING BAY · ELVES ONLY', '#ff3a4c', 10, 2.5, 16, 7.4, -hd + 0.2, 0);
  drawMap();
}

/* ---- minimap background ---- */
function drawMap() {
  const c = mapCanvas.getContext('2d'), S = mapCanvas.width;
  mapExt = arena.c ? arena.R + 6 : Math.max(arena.hw, arena.hd) + 6;
  const k = S / (mapExt * 2), tx = x => (x + mapExt) * k;
  c.fillStyle = '#05080a'; c.fillRect(0, 0, S, S);
  c.fillStyle = arena.c ? (G.lvl === 2 ? '#1c1012' : '#16222c') : '#141a16';
  if (arena.c) { c.beginPath(); c.arc(S / 2, S / 2, arena.R * k, 0, TAU); c.fill(); }
  else c.fillRect(tx(-arena.hw), tx(-arena.hd), arena.hw * 2 * k, arena.hd * 2 * k);
  c.fillStyle = '#3a4656';
  for (const o of obs) { if (o.c) { c.beginPath(); c.arc(tx(o.x), tx(o.z), Math.max(1.5, o.r * k), 0, TAU); c.fill(); } else c.fillRect(tx(o.x - o.hw), tx(o.z - o.hd), o.hw * 2 * k, o.hd * 2 * k); }
}

/* ---------------- game state ---------------- */
const P = { x: 0, z: 12, vx: 0, vz: 0, kx: 0, kz: 0, r: 0.55, hp: 100, inv: 0, dashT: 0, dashCd: 0, dx: 0, dz: -1, ang: Math.PI, fireCd: 0, ammo: 400, presents: 3, wl: 1, perks: {}, dead: false, presCd: 0, walk: 0, spin: 0, muz: 0, deadT: 0 };
const G = { mode: 'boot', t: 0, lvl: 0, timeScale: 1, slowT: 0, slowScale: 1, xp: 0, xpLvl: 1, combo: 0, comboT: 0, bestCombo: 0, run: { kills: 0, time: 0 }, pendingPicks: 0, leechC: 0, orbA: 0, carry: null, punIdx: 0, attractT: 0, lastHundred: 0, muted: false, pauseFrom: 'play' };
const FX = { shake: 0, ab: 0, gl: 0, dmg: 0 };
let L = null;
const enemies = [], bullets = [], eOrbs = [], thrown = [], pickups = [], exQ = [], killQ = [];
let machines = [], boss = null, eid = 1;
const maxHp = () => 100 + 25 * (P.perks.hp | 0);
const xpFor = lv => Math.round(10 + lv * 6 + lv * lv * 1.2);
const shake = v => { FX.shake = Math.min(1, FX.shake + v * (reduceMotion ? 0.35 : 1)); };

/* ---------------- enemy definitions ---------------- */
const ET = {
  grunt: { hp: 28, spd: 4.3, s: 1, r: 0.6, dmg: 8, xp: 1, tint: [1, 1, 1], eye: [1, 0.08, 0.06] },
  runner: { hp: 12, spd: 7.6, s: 0.72, r: 0.46, dmg: 5, xp: 1, tint: [1.3, 1.3, 0.55], eye: [1, 0.6, 0.05] },
  brute: { hp: 190, spd: 2.7, s: 1.9, r: 1.15, dmg: 18, xp: 6, tint: [0.6, 0.45, 0.85], eye: [1, 0, 0.3] },
  bloater: { hp: 45, spd: 3.3, s: 1.25, sx: 1.55, r: 0.95, dmg: 25, xp: 2, tint: [0.75, 1.75, 0.35], eye: [1, 1, 0.2], explode: true }
};
function spawnEnemy(type, x, z, o) {
  if (enemies.length >= EMAX - 2) return null;
  const d = ET[type], hm = (L ? L.hpMul : 1) * (o && o.hpMul || 1);
  const e = {
    id: eid++, type, x, z, kx: 0, kz: 0, hp: d.hp * hm, maxHp: d.hp * hm, spd: d.spd * rand(0.9, 1.12), r: d.r, s: d.s, sx: d.sx || 1, dmg: d.dmg, xp: d.xp,
    rot: Math.random() * TAU, ph: Math.random() * 10, flash: 0, slow: 0, spawn: 0, dead: false, tint: d.tint, eye: d.eye, explode: !!d.explode, golden: false, orbCd: 0
  };
  if (o && o.golden) { e.golden = true; e.tint = [2.4, 1.9, 0.35]; e.eye = [1, 1, 1]; e.hp = e.maxHp = 260 * hm; e.spd = 5.2; e.xp = 12; e.s = 1.2; e.r = 0.72; }
  if (o && o.instant) e.spawn = 1;
  enemies.push(e);
  if (!o || !o.quiet) for (let k = 0; k < 5; k++) emit(x + rand(-0.5, 0.5), 0.2, z + rand(-0.5, 0.5), rand(-2, 2), rand(3, 6), rand(-2, 2), 0.6, rand(0.12, 0.25), 0.85, 0.9, 1);
  return e;
}
function spawnRing(type, cx, cz, dmin, dmax, o) {
  const front = G.mode === 'play' && cx === P.x && cz === P.z && Math.random() < 0.65, af = Math.atan2(Math.cos(cam.yaw), Math.sin(cam.yaw));
  for (let t = 0; t < 8; t++) {
    const a = front && t < 5 ? af + rand(-1.25, 1.25) : Math.random() * TAU, r = rand(dmin, dmax), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (inArena(x, z, 1.5) && !pointInObs(x, z)) return spawnEnemy(type, x, z, o);
  }
  // fall back to a point inside the arena on the line toward the centre
  const a = Math.random() * TAU, x = cx + Math.cos(a) * dmin, z = cz + Math.sin(a) * dmin;
  const o2 = { x, z }; bound(o2, 2);
  return spawnEnemy(type, o2.x, o2.z, o);
}
function pickType(mix) {
  let tot = 0; for (const m of mix) tot += m[1];
  let r = Math.random() * tot; for (const m of mix) { r -= m[1]; if (r <= 0) return m[0]; }
  return 'grunt';
}

/* ---------------- spatial grid ---------------- */
const CELL = 2.5, GN = 100, GOFF = GN * CELL / 2;
const gHead = new Int32Array(GN * GN), gNext = new Int32Array(EMAX + 64);
function gridBuild() {
  gHead.fill(-1);
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (e.dead) continue;
    const cx = ((e.x + GOFF) / CELL) | 0, cz = ((e.z + GOFF) / CELL) | 0;
    if (cx < 0 || cz < 0 || cx >= GN || cz >= GN) continue;
    const c = cz * GN + cx; gNext[i] = gHead[c]; gHead[c] = i;
  }
}
function gridEach(x, z, rad, fn) {
  const x0 = Math.max(0, ((x - rad + GOFF) / CELL) | 0), x1 = Math.min(GN - 1, ((x + rad + GOFF) / CELL) | 0);
  const z0 = Math.max(0, ((z - rad + GOFF) / CELL) | 0), z1 = Math.min(GN - 1, ((z + rad + GOFF) / CELL) | 0);
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
    let i = gHead[cz * GN + cx];
    while (i !== -1) { const e = enemies[i]; if (e && !e.dead && fn(e)) return; i = gNext[i]; }
  }
}

/* ---------------- enemies update ---------------- */
function updEnemies(dt) {
  const tx = P.x, tz = P.z, prr = P.r, kd = Math.exp(-7 * dt), playing = G.mode === 'play' && !P.dead;
  const turn = 1 - Math.exp(-10 * dt);
  for (let i = 0, n = enemies.length; i < n; i++) {
    const e = enemies[i]; if (e.dead) continue;
    if (e.spawn < 1) e.spawn = Math.min(1, e.spawn + dt * 2.8);
    let dx = tx - e.x, dz = tz - e.z; const d = Math.sqrt(dx * dx + dz * dz) + 1e-4; dx /= d; dz /= d;
    const sp = e.spd * (e.slow > 0 ? 0.5 : 1) * (e.spawn < 1 ? 0.15 : 1);
    if (e.slow > 0) e.slow -= dt;
    e.x += (dx * sp + e.kx) * dt; e.z += (dz * sp + e.kz) * dt; e.kx *= kd; e.kz *= kd;
    e.rot = angLerp(e.rot, Math.atan2(dx, dz), turn);
    e.ph += dt * (3 + sp * 1.6);
    if (e.flash > 0) e.flash -= dt;
    if (e.orbCd > 0) e.orbCd -= dt;
    const cx = ((e.x + GOFF) / CELL) | 0, cz = ((e.z + GOFF) / CELL) | 0;
    for (let yy = cz - 1; yy <= cz + 1; yy++) {
      if (yy < 0 || yy >= GN) continue;
      for (let xx = cx - 1; xx <= cx + 1; xx++) {
        if (xx < 0 || xx >= GN) continue;
        let j = gHead[yy * GN + xx];
        while (j !== -1) {
          if (j !== i) {
            const o = enemies[j];
            if (!o.dead) { const ox = e.x - o.x, oz = e.z - o.z, rr = e.r + o.r, d2 = ox * ox + oz * oz; if (d2 < rr * rr && d2 > 1e-6) { const dd = Math.sqrt(d2), p = (rr - dd) * 0.5 / dd; e.x += ox * p; e.z += oz * p; } }
          }
          j = gNext[j];
        }
      }
    }
    collideObs(e, e.r); bound(e, e.r);
    if (playing) {
      const qx = e.x - tx, qz = e.z - tz, q2 = qx * qx + qz * qz, rr = e.r + prr;
      if (q2 < rr * rr) {
        const qd = Math.sqrt(q2) + 1e-4; e.x = tx + qx / qd * rr; e.z = tz + qz / qd * rr;
        if (e.spawn >= 1) { if (e.explode) { killEnemy(e, -dx, -dz); continue; } hurtPlayer(e.dmg * 0.8 * (L ? L.dmgMul : 1), false, e.x, e.z); }
      }
    }
  }
}
function hurtEnemy(e, dmg, kx, kz) {
  if (e.dead) return;
  e.hp -= dmg; e.flash = 0.07; e.kx += kx / e.s; e.kz += kz / e.s;
  if (e.hp <= 0) killEnemy(e, kx, kz);
}
const PUNS = [[15, 'SLEIGH-AUGHTER!'], [30, 'HO-HO-HOMICIDE!'], [50, 'JINGLE BRAWLS!'], [80, 'FELIZ NAVI-DEAD!'], [120, 'SILENT FRIGHT!'], [170, 'YULE-TIDE OF GORE!'], [240, 'MERRY CHRISTMASSACRE!'], [320, 'DECK THE HALLS WITH GRINCH GUTS!'], [450, 'SANTA IS PROUD. AND SCARED.']];
function killEnemy(e, kx, kz) {
  if (e.dead) return;
  e.dead = true;
  const inPlay = G.mode === 'play';
  gore(e.x, e.z, e.s, kx || 0, kz || 0, e.golden);
  sfx.splat(e.x, e.z);
  if (!inPlay) return;
  G.run.kills++; if (L) L.kills++;
  G.combo++; G.comboT = 2.6; if (G.combo > G.bestCombo) G.bestCombo = G.combo;
  while (G.punIdx < PUNS.length && G.combo >= PUNS[G.punIdx][0]) { showPun(PUNS[G.punIdx][1]); G.punIdx++; }
  const h = Math.floor(G.run.kills / 100);
  if (h > G.lastHundred) { G.lastHundred = h; toast(`${(h * 100).toLocaleString()} DOWN · ${(4294967296 - h * 100).toLocaleString()} TO GO`); }
  gainXp(e.xp);
  shake(0.04 * e.s);
  if (P.perks.leech) { G.leechC++; if (G.leechC >= 4 - P.perks.leech) { G.leechC = 0; P.hp = Math.min(maxHp(), P.hp + 1); } }
  if (e.explode) boom(e.x, e.z, 4, 65, { hp: true, kind: 'toxic', delay: 0.05 });
  else if (P.perks.fuse && Math.random() < 0.1 * P.perks.fuse) boom(e.x, e.z, 3.2, 45, { kind: 'fire', delay: 0.06, small: true });
  if (e.golden) { dropPickup('up', e.x, e.z); toast('GOLDEN GRINCH DOWN · WEAPON UPGRADE!'); }
  const r = Math.random(), low = P.hp < maxHp() * 0.35 ? 2 : 1;
  if (e.type === 'brute') { if (r < 0.35) dropPickup('ammo', e.x, e.z); else if (r < 0.55) dropPickup('hp', e.x, e.z); else if (r < 0.72) dropPickup('bomb', e.x, e.z); }
  else if (r < 0.026 * low) dropPickup('hp', e.x, e.z);
  else if (r < 0.026 * low + 0.06) dropPickup('ammo', e.x, e.z);
  else if (r < 0.026 * low + 0.075) dropPickup('bomb', e.x, e.z);
}
function gore(x, z, s, kx, kz, golden) {
  const kl = Math.hypot(kx, kz) || 1, bx = kx / kl * 3, bz = kz / kl * 3;
  const n = Math.round(10 + s * 9);
  for (let i = 0; i < n; i++) {
    const g = Math.random();
    const col = golden ? [1, 0.85, 0.2] : g < 0.4 ? [0.3, 1, 0.12] : g < 0.75 ? [0.12, 0.62, 0.05] : [0.6, 1, 0.3];
    emit(x, 0.6 * s + rand(0, 0.6), z, rand(-5, 5) + bx, rand(3, 10), rand(-5, 5) + bz, rand(0.5, 1.2), rand(0.12, 0.3) * Math.sqrt(s), col[0], col[1], col[2], 1, 0.4);
  }
  for (let i = 0; i < 3; i++) emit(x, 1 * s, z, rand(-4, 4) + bx, rand(5, 9), rand(-4, 4) + bz, rand(0.9, 1.6), rand(0.25, 0.4) * s, 0.22, 0.5, 0.12, 1, 0.3);
  if (Math.random() < 0.5) emit(x, 1.9 * s, z, rand(-3, 3), rand(6, 10), rand(-3, 3), 1.4, 0.22 * s, 0.75, 0.05, 0.1, 1, 0.3);
  decal(x + rand(-0.4, 0.4), z + rand(-0.4, 0.4), 0.9 * s, golden ? 0.8 : 0.15, golden ? 0.6 : rand(0.55, 0.95), golden ? 0.1 : 0.06);
  if (Math.random() < 0.6) decal(x + bx * 0.5 + rand(-1, 1), z + bz * 0.5 + rand(-1, 1), 0.5 * s, 0.1, rand(0.4, 0.8), 0.04);
}
function compactEnemies() { let w = 0; for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (!e.dead) enemies[w++] = e; } enemies.length = w; }
function writeEnemies() {
  const M = eMesh.instanceMatrix.array, C = eMesh.instanceColor.array, EM = eyeMesh.instanceMatrix.array, EC = eyeMesh.instanceColor.array, SM = shMesh.instanceMatrix.array, AN = eAnim.array;
  let k = 0; const ccx = camera.position.x, ccz = camera.position.z, near = G.mode === 'play';
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (e.dead) continue;
    if (near) { const qx = e.x - ccx, qz = e.z - ccz, rr = e.r * e.s + 0.55; if (qx * qx + qz * qz < rr * rr) continue; }
    const b = Math.abs(Math.sin(e.ph)), sp = e.spawn, s = e.s * 1.2 * (0.3 + 0.7 * sp);
    const sy = s * (1 + b * 0.05), sxz = s * (1 - b * 0.02), y = b * 0.08 * e.s - (1 - sp) * 1.4 * e.s;
    AN[k * 2] = e.ph; AN[k * 2 + 1] = e.slow > 0 ? 0.5 : 1;
    setM(M, k, e.x, y, e.z, e.rot, sxz * e.sx, sy, sxz);
    setM(EM, k, e.x, y, e.z, e.rot, sxz * e.sx, sy, sxz);
    setM(SM, k, e.x, 0.025, e.z, 0, e.r * 2.6, 1, e.r * 2.6);
    const f = e.flash > 0 ? 6 : 1, t = e.tint;
    C[k * 3] = t[0] * t[0] * f; C[k * 3 + 1] = t[1] * t[1] * f; C[k * 3 + 2] = t[2] * t[2] * f;
    EC[k * 3] = e.eye[0] * 7; EC[k * 3 + 1] = e.eye[1] * 7; EC[k * 3 + 2] = e.eye[2] * 7;
    k++;
  }
  eMesh.count = eyeMesh.count = shMesh.count = k;
  eMesh.instanceMatrix.needsUpdate = eyeMesh.instanceMatrix.needsUpdate = shMesh.instanceMatrix.needsUpdate = true;
  eMesh.instanceColor.needsUpdate = eyeMesh.instanceColor.needsUpdate = true; eAnim.needsUpdate = true;
  eMesh.castShadow = k < (lookI === 0 ? 320 : 160);
}

/* ---------------- explosions ---------------- */
function boom(x, z, r, dmg, o) { o = o || {}; exQ.push({ x, z, r, dmg, t: o.delay || 0, hp: !!o.hp, kind: o.kind || 'fire', small: !!o.small, conf: !!o.conf }); }
function updExplosions(dt) {
  for (let i = exQ.length - 1; i >= 0; i--) { const x = exQ[i]; x.t -= dt; if (x.t <= 0) { exQ.splice(i, 1); doBoom(x); } }
}
function doBoom(x) {
  const r2 = x.r * x.r;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (e.dead) continue;
    const dx = e.x - x.x, dz = e.z - x.z, d2 = dx * dx + dz * dz;
    if (d2 < r2) { const d = Math.sqrt(d2) + 0.01, f = 1 - d / x.r * 0.55; hurtEnemy(e, x.dmg * f, dx / d * 20 * f, dz / d * 20 * f); }
  }
  if (boss && boss.st !== 'dead' && Math.hypot(boss.x - x.x, boss.z - x.z) < x.r + boss.r) hurtBoss(x.dmg * 0.8);
  for (const m of machines) if (m.alive && Math.hypot(m.x - x.x, m.z - x.z) < x.r + 2.2) hurtMachine(m, x.dmg * 0.8);
  if (x.hp && G.mode === 'play' && Math.hypot(P.x - x.x, P.z - x.z) < x.r * 0.8) hurtPlayer(Math.min(22, x.dmg * 0.35), false, x.x, x.z);
  boomFX(x.x, x.z, x.r, x.kind, x.conf, x.small);
}
function boomFX(x, z, r, kind, conf, small) {
  const toxic = kind === 'toxic', n = small ? 14 : Math.min(70, 20 + r * 7);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = rand(2, 7 + r);
    if (toxic) { const g = Math.random(); emit(x, rand(0.3, 1.5), z, Math.cos(a) * sp, rand(3, 11), Math.sin(a) * sp, rand(0.4, 0.9), rand(0.2, 0.5), g * 0.4, 1, g * 0.2, 0.6, 1.2, i % 3 ? PK_GLOW : PK_SOLID); }
    else emit(x, rand(0.3, 1.6), z, Math.cos(a) * sp, rand(2, 10), Math.sin(a) * sp, rand(0.3, 0.75), rand(0.25, 0.6), 1, rand(0.35, 0.85), rand(0, 0.25), 0.25, 2.2);
  }
  if (!small) for (let i = 0; i < 10; i++) emit(x + rand(-1, 1), rand(0.5, 2), z + rand(-1, 1), rand(-2, 2), rand(1.5, 4), rand(-2, 2), rand(1, 1.7), rand(0.6, 1.3), 0.1, 0.09, 0.1, -0.06, 1.5);
  if (conf) { const cc = [[1, 0.1, 0.15], [1, 1, 1], [0.2, 1, 0.3], [1, 0.85, 0.2], [0.3, 0.5, 1]]; for (let i = 0; i < 40; i++) { const c = pick(cc), a = Math.random() * TAU, sp = rand(4, 14); emit(x, 1, z, Math.cos(a) * sp, rand(6, 16), Math.sin(a) * sp, rand(0.9, 1.8), rand(0.08, 0.16), c[0], c[1], c[2], 0.6, 1); } }
  fxFlash(x, z, r, toxic ? 0x7dff2e : 0xffa030);
  flashLight(x, z, toxic ? 0x7dff2e : 0xff8a30, small ? 2 : 4, small ? 0.25 : 0.45);
  decal(x, z, r * 0.5, toxic ? 0.2 : 0.05, toxic ? 0.7 : 0.04, toxic ? 0.05 : 0.04);
  shake(small ? 0.12 : Math.min(0.9, r / 9));
  FX.ab = Math.min(0.012, FX.ab + (small ? 0.002 : 0.006));
  sfx.boom(r > 5 && !small, x, z);
}

/* ---------------- weapons ---------------- */
const WEP = [null,
  { name: 'CANDY CANE SMG', pat: [[0, 0]], rate: 10 },
  { name: 'TWIN CANES', pat: [[0, -0.22], [0, 0.22]], rate: 10.5 },
  { name: 'PEPPERMINT SPREADER', pat: [[-0.12, 0], [0, 0], [0.12, 0]], rate: 11 },
  { name: 'CANDY CANE MINIGUN', pat: [[-0.09, -0.16], [0, 0], [0.09, 0.16]], rate: 17 },
  { name: 'HOLLY JOLLY ANNIHILATOR', pat: [[-0.22, 0], [-0.11, 0], [0, 0], [0.11, 0], [0.22, 0]], rate: 19, pierce: 1 }
];
const SNOWBALL = { name: 'SNOWBALL FLINGER', pat: [[0, 0]], rate: 4 };
let candyFlip = 0;
function fire() {
  const out = P.ammo <= 0, w = out ? SNOWBALL : WEP[P.wl];
  const rateMul = out ? 1 : 1 + 0.18 * (P.perks.rate | 0);
  P.fireCd += 1 / (w.rate * rateMul); if (P.fireCd < 0) P.fireCd = 0;
  const a0 = P.ang, fx = Math.sin(a0), fz = Math.cos(a0), rx = Math.cos(a0), rz = -Math.sin(a0);
  const mx = P.x + fx * 1.15 + rx * 0.25, mz = P.z + fz * 1.15 + rz * 0.25;
  const dmg = (out ? 22 : 12) * (1 + 0.22 * (P.perks.dmg | 0)), sp = out ? 34 : 56;
  const pierce = out ? 0 : (P.perks.pierce | 0) + (w.pierce || 0);
  for (const [ao, lo] of w.pat) {
    const a = a0 + ao + rand(-0.035, 0.035);
    if (bullets.length < BMAX - 1) bullets.push({ x: mx + rx * lo, z: mz + rz * lo, vx: Math.sin(a) * sp, vz: Math.cos(a) * sp, life: out ? 0.8 : 0.85, dmg, pierce, hits: pierce ? [] : null, snow: out, c: (candyFlip++) & 1 });
  }
  if (!out) { P.ammo--; if (P.ammo === 0) { toast('OUT OF CANES · SNOWBALLS!'); } }
  P.muz = 0.05; P.spin += 1;
  mLight.position.set(mx, 1.4, mz); mLight.intensity = 2.6;
  emit(P.x + rx * 0.3, 1.1, P.z + rz * 0.3, rx * rand(2, 4), rand(2, 4), rz * rand(2, 4), 0.5, 0.07, 1, candyFlip & 1 ? 1 : 0.1, candyFlip & 1 ? 1 : 0.15, 1, 0.5);
  cam.kick = Math.min(0.05, cam.kick + 0.006); cam.shot = 0.06;
  out ? sfx.snow() : sfx.shoot();
}
function updBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.life -= dt; let dead = b.life <= 0;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vz) * dt / 0.45)), sdt = dt / steps;
    for (let s = 0; s < steps && !dead; s++) {
      b.x += b.vx * sdt; b.z += b.vz * sdt;
      if (!inArena(b.x, b.z, 0) || pointInObs(b.x, b.z)) { dead = true; for (let k = 0; k < 3; k++) emit(b.x, 1, b.z, rand(-3, 3), rand(1, 4), rand(-3, 3), 0.3, 0.1, 1, 0.85, 0.6, 1, 1, PK_GLOW); break; }
      const cx = ((b.x + GOFF) / CELL) | 0, cz = ((b.z + GOFF) / CELL) | 0;
      for (let yy = cz - 1; yy <= cz + 1 && !dead; yy++) {
        if (yy < 0 || yy >= GN) continue;
        for (let xx = cx - 1; xx <= cx + 1 && !dead; xx++) {
          if (xx < 0 || xx >= GN) continue;
          let j = gHead[yy * GN + xx];
          while (j !== -1) {
            const e = enemies[j];
            if (!e.dead && (!b.hits || b.hits.indexOf(e.id) < 0)) {
              const dx = e.x - b.x, dz = e.z - b.z, rr = e.r + 0.24;
              if (dx * dx + dz * dz < rr * rr) {
                const sp = Math.hypot(b.vx, b.vz), nx = b.vx / sp, nz = b.vz / sp;
                hurtEnemy(e, b.dmg, nx * (b.snow ? 7 : 3.2), nz * (b.snow ? 7 : 3.2));
                for (let k = 0; k < 2; k++) emit(b.x, 1, b.z, nx * rand(2, 6) + rand(-2, 2), rand(1, 4), nz * rand(2, 6) + rand(-2, 2), 0.35, rand(0.08, 0.16), 0.3, 1, 0.12, 1, 0.8);
                sfx.hit(e.x, e.z); hitMark();
                if (b.hits) { b.hits.push(e.id); if (b.pierce-- <= 0) { dead = true; break; } }
                else { dead = true; break; }
              }
            }
            j = gNext[j];
          }
        }
      }
      if (dead) break;
      if (boss && boss.st !== 'dead' && boss.st !== 'rise') {
        const dx = boss.x - b.x, dz = boss.z - b.z;
        if (dx * dx + dz * dz < boss.r * boss.r) { hurtBoss(b.dmg); emit(b.x, 2, b.z, rand(-3, 3), rand(2, 6), rand(-3, 3), 0.4, 0.2, 0.3, 1, 0.1, 1, 0.5); sfx.hit(b.x, b.z); hitMark(); dead = true; break; }
      }
      for (const m of machines) {
        if (!m.alive) continue;
        const dx = m.x - b.x, dz = m.z - b.z;
        if (dx * dx + dz * dz < 2.3 * 2.3) { hurtMachine(m, b.dmg); emit(b.x, 1.5, b.z, rand(-4, 4), rand(2, 6), rand(-4, 4), 0.3, 0.12, 1, 1, 0.5, 1, 0.5, PK_GLOW); sfx.hit(b.x, b.z); hitMark(); dead = true; break; }
      }
    }
    if (dead) { bullets[i] = bullets[bullets.length - 1]; bullets.pop(); }
  }
}
function writeBullets() {
  const M = bMesh.instanceMatrix.array, C = bMesh.instanceColor.array;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i];
    if (b.snow) { setM(M, i, b.x, 1, b.z, 0, 0.17, 0.17, 0.17); C[i * 3] = 1.6; C[i * 3 + 1] = 1.7; C[i * 3 + 2] = 1.9; }
    else { setM(M, i, b.x, 1, b.z, Math.atan2(b.vx, b.vz), 0.075, 0.075, 0.7); const w = b.c ? 1 : 0; C[i * 3] = 6; C[i * 3 + 1] = w ? 5 : 0.25; C[i * 3 + 2] = w ? 5 : 0.3; }
  }
  bMesh.count = bullets.length; bMesh.instanceMatrix.needsUpdate = true; bMesh.instanceColor.needsUpdate = true;
}

/* ---- thrown explosive presents ---- */
function throwPresent() {
  if (G.mode !== 'play' || P.dead || P.presCd > 0) return;
  if (P.presents <= 0) { toast('NO PRESENTS LEFT'); P.presCd = 0.4; return; }
  P.presents--; P.presCd = 0.35;
  let tx = aim.x, tz = aim.z; const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz);
  if (d > 17) { tx = P.x + dx / d * 17; tz = P.z + dz / d * 17; }
  if (d < 2) { tx = P.x + Math.sin(P.ang) * 4; tz = P.z + Math.cos(P.ang) * 4; }
  const m = new T.Mesh(throwGeo, pickMat); world.add(m);
  thrown.push({ m, sx: P.x, sz: P.z, tx, tz, t: 0, T: 0.55 });
  sfx.throwp();
}
function updThrown(dt) {
  const rad = 6.2 * (1 + 0.35 * (P.perks.bomb | 0));
  for (let i = thrown.length - 1; i >= 0; i--) {
    const p = thrown[i]; p.t += dt; const k = Math.min(1, p.t / p.T);
    p.m.position.set(lerp(p.sx, p.tx, k), 1.2 + Math.sin(k * Math.PI) * 4, lerp(p.sz, p.tz, k));
    p.m.rotation.set(p.t * 9, p.t * 7, 0);
    if (Math.random() < 0.7) emit(p.m.position.x, p.m.position.y, p.m.position.z, 0, 0.5, 0, 0.35, 0.14, 1, 0.9, 0.4, 0, 1);
    if (k >= 1) { world.remove(p.m); thrown.splice(i, 1); boom(p.tx, p.tz, rad, 170 * (1 + 0.22 * (P.perks.dmg | 0)), { conf: true }); }
  }
}

/* ---------------- perks ---------------- */
const PERKS = [
  { id: 'rate', n: 'Sugar Rush', d: '+18% fire rate', max: 6 },
  { id: 'dmg', n: 'Peppermint Rounds', d: '+22% damage for canes, presents and ornaments', max: 6 },
  { id: 'speed', n: 'Elf Cardio', d: '+10% move speed', max: 4 },
  { id: 'hp', n: 'Extra Cookies', d: '+25 max health and a full heal', max: 5 },
  { id: 'bomb', n: 'Bigger Bows', d: '+35% present blast radius and +2 presents', max: 4 },
  { id: 'pierce', n: 'Candy Shrapnel', d: 'Canes pierce one more Grinch', max: 3 },
  { id: 'magnet', n: 'Magnet Mittens', d: '+70% pickup range', max: 3 },
  { id: 'orb', n: 'Killer Ornaments', d: 'One more bauble orbits you, smashing Grinches', max: 5 },
  { id: 'aura', n: 'Frostbite Aura', d: 'A freezing ring hurts and slows nearby Grinches', max: 4 },
  { id: 'leech', n: 'Eggnog Vampire', d: 'Kills heal you (1 HP per few kills)', max: 3 },
  { id: 'fuse', n: 'Fruitcake Fuse', d: 'Slain Grinches have a 10% chance to explode', max: 4 },
  { id: 'boots', n: 'Rocket Boots', d: 'Dash recharges faster and scorches Grinches', max: 3 }
];
let perkOpts = [];
function gainXp(v) {
  G.xp += v;
  while (G.xp >= xpFor(G.xpLvl)) { G.xp -= xpFor(G.xpLvl); G.xpLvl++; G.pendingPicks++; }
}
function openPerks() {
  const avail = PERKS.filter(p => (P.perks[p.id] | 0) < p.max);
  perkOpts = [];
  while (perkOpts.length < 3 && avail.length) perkOpts.push(avail.splice((Math.random() * avail.length) | 0, 1)[0]);
  while (perkOpts.length < 3) perkOpts.push({ id: 'cocoa', n: 'Hot Cocoa', d: 'Heal 50% health and +150 ammo', max: 99 });
  const cards = $('cards'); cards.textContent = '';
  perkOpts.forEach((p, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'card';
    const lv = P.perks[p.id] | 0;
    const add = (cls, txt) => { const s = document.createElement('span'); s.className = cls; s.textContent = txt; b.appendChild(s); };
    add('k', 'KEY ' + (i + 1)); add('n', p.n); add('d', p.d);
    if (p.id !== 'cocoa') add('pp', '◆'.repeat(lv + 1) + '◇'.repeat(Math.max(0, p.max - lv - 1)));
    b.addEventListener('click', () => choosePerk(i));
    cards.appendChild(b);
  });
  $('perksub').textContent = G.pendingPicks > 1 ? `Pick an upgrade (${G.pendingPicks} waiting). Keys 1, 2, 3 also work.` : 'Pick an upgrade. Keys 1, 2, 3 also work.';
  G.mode = 'perk'; dropLock(); document.body.classList.remove('playing'); $('perk').classList.remove('hide');
  mouse.down = false;
  sfx.level();
  setTimeout(() => { const f = cards.querySelector('button'); if (f && !touchDev) f.focus({ preventScroll: true }); }, 30);
}
function choosePerk(i) {
  if (G.mode !== 'perk') return;
  const p = perkOpts[i]; if (!p) return;
  if (p.id === 'cocoa') { P.hp = Math.min(maxHp(), P.hp + maxHp() * 0.5); P.ammo += 150; }
  else {
    P.perks[p.id] = (P.perks[p.id] | 0) + 1;
    if (p.id === 'hp') P.hp = maxHp();
    if (p.id === 'bomb') P.presents = Math.min(12, P.presents + 2);
  }
  G.pendingPicks = Math.max(0, G.pendingPicks - 1);
  $('perk').classList.add('hide');
  sfx.pickup();
  if (G.pendingPicks > 0) openPerks(); else { G.mode = 'play'; document.body.classList.add('playing'); wantLock(); }
  updPerkLine();
}
function updPerkLine() {
  const parts = PERKS.filter(p => P.perks[p.id]).map(p => p.n + (P.perks[p.id] > 1 ? ' ×' + P.perks[p.id] : ''));
  $('perkline').textContent = parts.join(' · ');
  $('pperks').textContent = parts.length ? 'Upgrades: ' + parts.join(' · ') : 'No upgrades yet. Kill Grinches to level up.';
}
function updPerks(dt) {
  const n = Math.min(5, P.perks.orb | 0);
  G.orbA += dt * 3.4;
  const od = 30 * (1 + 0.22 * (P.perks.dmg | 0));
  for (let k = 0; k < orbMeshes.length; k++) {
    const m = orbMeshes[k];
    if (k >= n || P.dead || G.mode === 'title') { m.visible = false; continue; }
    m.visible = true;
    const a = G.orbA + k * TAU / n, ox = P.x + Math.cos(a) * 3.3, oz = P.z + Math.sin(a) * 3.3;
    m.position.set(ox, 1.1, oz); m.rotation.y += dt * 4;
    gridEach(ox, oz, 1.6, e => { const dx = e.x - ox, dz = e.z - oz, rr = e.r + 0.5; if (e.orbCd <= 0 && dx * dx + dz * dz < rr * rr) { e.orbCd = 0.35; hurtEnemy(e, od, Math.cos(a) * 14, Math.sin(a) * 14); sfx.hit(); } return false; });
    if (boss && boss.st !== 'dead' && boss.st !== 'rise' && Math.hypot(boss.x - ox, boss.z - oz) < boss.r + 0.5 && boss.orbCd <= 0) { boss.orbCd = 0.2; hurtBoss(od); }
    for (const mc of machines) if (mc.alive && Math.hypot(mc.x - ox, mc.z - oz) < 2.7 && mc.orbCd <= 0) { mc.orbCd = 0.25; hurtMachine(mc, od); }
  }
  const al = P.perks.aura | 0;
  auraRing.visible = al > 0 && !P.dead && G.mode !== 'title';
  if (auraRing.visible) {
    const rad = 3.2 + al * 0.8, dps = 20 * al;
    auraRing.position.set(P.x, 0.12, P.z); auraRing.scale.setScalar(rad); auraRing.rotation.y += dt;
    auraRing.material.opacity = 0.25 + Math.sin(G.t * 6) * 0.1;
    gridEach(P.x, P.z, rad, e => { const dx = e.x - P.x, dz = e.z - P.z; if (dx * dx + dz * dz < rad * rad) { e.slow = 0.25; hurtEnemy(e, dps * dt, 0, 0); } return false; });
    if (boss && boss.st !== 'dead' && Math.hypot(boss.x - P.x, boss.z - P.z) < rad + boss.r) hurtBoss(dps * dt);
    if (Math.random() < 0.5) { const a = Math.random() * TAU; emit(P.x + Math.cos(a) * rad, 0.3, P.z + Math.sin(a) * rad, 0, rand(0.5, 1.5), 0, 0.6, 0.12, 0.7, 0.95, 1, -0.05, 1); }
  }
}

/* ---------------- pickups ---------------- */
function dropPickup(type, x, z) {
  if (pickups.length > 45) return;
  const o = { x: x + rand(-0.4, 0.4), z: z + rand(-0.4, 0.4) }; bound(o, 1); collideObs(o, 0.6);
  const m = new T.Mesh(pickGeo[type], pickMat); m.scale.setScalar(type === 'up' ? 1.8 : 1.35); world.add(m);
  const ring = new T.Mesh(pickRingGeo, pickRingMat[type]); world.add(ring); ring.position.set(o.x, 0.08, o.z);
  pickups.push({ type, x: o.x, z: o.z, m, ring, t: Math.random() * 6, life: type === 'up' ? 60 : 24, pulled: false });
}
function updPickups(dt) {
  const mag = 3.6 * (1 + 0.7 * (P.perks.magnet | 0));
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i]; p.t += dt; p.life -= dt;
    const dx = P.x - p.x, dz = P.z - p.z, d = Math.hypot(dx, dz);
    if (!P.dead && (d < mag || p.pulled)) { p.pulled = true; const sp = 16 + p.t; p.x += dx / (d + 0.01) * Math.min(d, sp * dt); p.z += dz / (d + 0.01) * Math.min(d, sp * dt); }
    p.m.position.set(p.x, 0.25 + Math.sin(p.t * 3) * 0.18, p.z); p.m.rotation.y = p.t * 2.2;
    p.ring.position.set(p.x, 0.08, p.z); p.ring.scale.setScalar(1 + Math.sin(p.t * 5) * 0.15);
    const blink = p.life < 5 && Math.sin(p.t * 20) > 0;
    p.m.visible = p.ring.visible = !blink;
    if (!P.dead && d < 1.1) { collect(p); world.remove(p.m); world.remove(p.ring); pickups.splice(i, 1); continue; }
    if (p.life <= 0) { world.remove(p.m); world.remove(p.ring); pickups.splice(i, 1); }
  }
}
function collect(p) {
  const burst = (r, g, b) => { for (let k = 0; k < 14; k++) { const a = Math.random() * TAU; emit(P.x, 1, P.z, Math.cos(a) * 5, rand(2, 6), Math.sin(a) * 5, 0.5, 0.14, r, g, b, 0.5, 1.5, PK_GLOW); } };
  if (p.type === 'hp') { P.hp = Math.min(maxHp(), P.hp + 28); toast('+28 HEALTH · GINGERBREAD'); burst(1, 0.3, 0.3); }
  else if (p.type === 'ammo') { P.ammo = Math.min(1999, P.ammo + 130); toast('+130 CANDY CANES'); burst(1, 1, 1); }
  else if (p.type === 'bomb') { P.presents = Math.min(12, P.presents + 2); toast('+2 EXPLOSIVE PRESENTS'); burst(0.3, 0.5, 1); }
  else if (p.type === 'up') {
    if (P.wl < 5) { P.wl++; announce('WEAPON UPGRADE', WEP[P.wl].name, '', 2.2); }
    else { P.ammo += 250; P.presents = Math.min(12, P.presents + 3); toast('WEAPON MAXED · +250 CANES +3 PRESENTS'); }
    burst(1, 0.85, 0.2);
  }
  sfx.pickup();
}

/* ---------------- cloning machines (level 2) ---------------- */
const innerMat = pbr({ vertexColors: true, tex: TX.fur, tint: true, fur: true, roughness: 0.92, emissive: 0x0a2205 });
const charMat = pbr({ vertexColors: true, roughness: 0.95, color: 0x2a2624 });
function buildMachine(x, z, idx) {
  const g = new T.Group(); g.position.set(x, 0, z); world.add(g);
  const base = new T.Mesh(mergeI([
    pc(GCY, [0, 0.5, 0], 0, [2.3, 1, 2.3], 0xa8b0b8, { uv: 2 }), pc(GTO, [0, 1.02, 0], [Math.PI / 2, 0, 0], [2.25, 2.25, 0.4], 0x8a929c),
    pc(GCY, [0, 5.2, 0], 0, [1.8, 0.6, 1.8], 0x9aa2ac, { uv: 2 }), pc(GTO, [0, 4.92, 0], [Math.PI / 2, 0, 0], [1.75, 1.75, 0.4], 0x8a929c),
    pc(GRB, [2.1, 2.6, 0], 0, [0.5, 5, 0.5], 0xb8c0c8, { uv: 2 }), pc(GRB, [-2.1, 2.6, 0], 0, [0.5, 5, 0.5], 0xb8c0c8, { uv: 2 }),
    pc(GCY, [0, 6.1, 0], 0, [0.4, 1.4, 0.4], 0xc8d0d8), pc(GBX, [0, 1.05, 2.25], 0, [2.4, 0.18, 0.1], 0xe8b400),
    seg([1.4, 5.6, 0.6], [2.1, 4.6, 0.3], 0.08, 0.08, 0x202024), seg([-1.4, 5.6, -0.6], [-2.1, 4.6, -0.3], 0.08, 0.08, 0x202024),
    seg([0, 6.8, 0], [0, 9, -3], 0.12, 0.12, 0x202024)
  ]), MAT.steel);
  base.castShadow = true; base.receiveShadow = true; g.add(base);
  const tube = new T.Mesh(GCY, glowify(new T.MeshBasicMaterial({ color: lin(0x5aff2a).multiplyScalar(0.8), transparent: true, opacity: 0.3, depthWrite: false, blending: T.AdditiveBlending }), glowU.fx));
  tube.scale.set(1.5, 4, 1.5); tube.position.y = 3; g.add(tube);
  const glass = new T.Mesh(GCY, MAT.ice); glass.scale.set(1.58, 4, 1.58); glass.position.y = 3; g.add(glass);
  const inner = new T.Mesh(grinchGeo, innerMat); inner.scale.setScalar(1.6); inner.position.y = 1.2; inner.castShadow = true; g.add(inner);
  const lights = new T.Mesh(mergeI([pc(GS2, [1.2, 5.7, 1.2], 0, 0.22, 0xffffff), pc(GS2, [-1.2, 5.7, -1.2], 0, 0.22, 0xffffff)]), bas(0xff1010)); lights.material.color.multiplyScalar(5); g.add(lights);
  const bar = new T.Group(); bar.position.set(0, 7.4, 0); g.add(bar);
  const bg = new T.Mesh(new T.PlaneGeometry(4.2, 0.5), new T.MeshBasicMaterial({ color: 0x000000 })); bar.add(bg);
  const fg = new T.Mesh(new T.PlaneGeometry(4, 0.34), new T.MeshBasicMaterial({ color: lin(0x8cff2e).multiplyScalar(2) })); fg.position.z = 0.01; bar.add(fg);
  addObsC(x, z, 2.35, true);
  const lt = addLight(x, 3.4, z, 0x5aff2a, 3, 14, 4);
  const hpM = 1300;
  return { x, z, hp: hpM, maxHp: hpM, alive: true, g, tube, inner, lights, bar, fg, base, glass, lt, spawnT: 1 + idx * 0.4, flash: 0, orbCd: 0, idx };
}
function hurtMachine(m, dmg) {
  if (!m.alive) return;
  m.hp -= dmg; m.flash = 0.06;
  if (Math.random() < 0.3) emit(m.x + rand(-1.5, 1.5), rand(1, 5), m.z + rand(-1.5, 1.5), rand(-4, 4), rand(2, 7), rand(-4, 4), 0.4, 0.12, 1, 0.9, 0.3, 1, 0.5, PK_GLOW);
  if (m.hp <= 0) destroyMachine(m);
}
function destroyMachine(m) {
  m.alive = false; m.tube.visible = false; m.inner.visible = false; m.bar.visible = false; m.lights.visible = false;
  m.base.material = charMat; m.glass.visible = false; m.lt.k = 2; m.lt.c = lin(0xff7a30); m.lt.i = 2.6; m.lt.y = 2.5;
  for (let k = 0; k < 5; k++) boom(m.x + rand(-2, 2), m.z + rand(-2, 2), k === 4 ? 9 : 4.5, k === 4 ? 260 : 80, { kind: k % 2 ? 'toxic' : 'fire', delay: k * 0.14 });
  emitters.push({ x: m.x, y: 2, z: m.z, rate: 20, k: 0 });
  const left = machines.filter(q => q.alive).length;
  shake(0.8);
  if (m.idx % 2 === 0) dropPickup('up', m.x, m.z + 3.2);
  dropPickup('hp', m.x + 3, m.z); dropPickup('bomb', m.x - 3, m.z); dropPickup('ammo', m.x, m.z - 3);
  if (left > 0) announce('MACHINE DESTROYED', `${left} CLONING MACHINE${left > 1 ? 'S' : ''} LEFT`, '', 2.2);
  else levelComplete();
}
function updMachines(dt) {
  for (const m of machines) {
    if (!m.alive) continue;
    m.inner.rotation.y += dt * 0.8; m.inner.position.y = 1.2 + Math.sin(G.t * 2 + m.idx) * 0.25;
    if (m.flash > 0) m.flash -= dt;
    if (m.orbCd > 0) m.orbCd -= dt;
    setL(m.tube.material.color, m.flash > 0 ? 0xffffff : 0x5aff2a).multiplyScalar(m.flash > 0 ? 2 : 0.8);
    m.tube.material.opacity = 0.25 + Math.sin(G.t * 5 + m.idx) * 0.08;
    m.lights.visible = Math.sin(G.t * 8 + m.idx) > 0;
    m.bar.quaternion.copy(camera.quaternion);
    const k = Math.max(0, m.hp / m.maxHp); m.fg.scale.x = Math.max(0.001, k); m.fg.position.x = -2 * (1 - k);
    setL(m.fg.material.color, k > 0.5 ? 0x8cff2e : k > 0.25 ? 0xffd23a : 0xff2340).multiplyScalar(2);
    if (k < 0.5 && Math.random() < 0.15) emit(m.x + rand(-1, 1), 5.5, m.z + rand(-1, 1), rand(-1, 1), rand(1, 3), rand(-1, 1), 1.2, rand(0.4, 0.8), 0.12, 0.12, 0.12, -0.08, 1);
    m.spawnT -= dt;
    if (m.spawnT <= 0 && !L.done) {
      const alive = machines.filter(q => q.alive).length;
      m.spawnT = alive === 1 ? 1.1 : 1.6;
      if (enemies.length < L.cap) {
        for (let k2 = 0; k2 < 2; k2++) {
          const a = Math.random() * TAU, x = m.x + Math.cos(a) * 3, z = m.z + Math.sin(a) * 3;
          spawnEnemy(Math.random() < 0.25 ? 'runner' : Math.random() < 0.1 ? 'brute' : 'grunt', x, z, { quiet: true });
        }
        for (let k2 = 0; k2 < 10; k2++) emit(m.x, 2, m.z, rand(-6, 6), rand(2, 8), rand(-6, 6), 0.5, 0.2, 0.4, 1, 0.2, 0.5, 1);
        sfx.clone();
      }
    }
  }
}

/* ---------------- boss: the mutant Grinch ---------------- */
const telRing = new T.Mesh(new T.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), addMat(0xff1030, { opacity: 0.8 })); telRing.visible = false; scene.add(telRing);
const telLine = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), addMat(0xff1030, { opacity: 0.45 })); telLine.visible = false; scene.add(telLine);
function buildBoss(x, z) {
  const g = new T.Group(); g.position.set(x, -10, z); world.add(g);
  const mat = pbr({ vertexColors: true, tex: TX.fur, tint: true, fur: true, roughness: 0.92, nScale: 1.3, emissive: 0x000000 });
  const fur = 0x3e7a26, fur2 = 0x2c5c1c, dark = 0x140804, belly = 0x7aa848, sick = 0x6aa83a;
  const o = { uv: 0.35 }, P = (gg, p, r, s, c) => pc(gg, p, r, s, c, o);
  const bp = [
    P(GS, [0, 1.0, 0], [0.15, 0, 0], [0.8, 0.84, 0.64], fur), P(GS, [0, 0.92, 0.3], 0, [0.52, 0.56, 0.38], belly),
    P(GS, [0, 1.6, -0.12], 0, [0.86, 0.44, 0.62], fur), P(GS, [0, 2.0, 0.12], 0, [0.56, 0.5, 0.52], fur),
    P(GS, [0, 1.86, 0.42], [0.2, 0, 0], [0.44, 0.24, 0.32], belly), P(GS, [0, 1.79, 0.6], 0, [0.36, 0.075, 0.12], dark),
    P(GS, [0.62, 1.66, -0.02], 0, [0.32, 0.29, 0.3], sick), P(GS, [-0.5, 1.12, 0.36], 0, [0.16, 0.15, 0.14], sick),
    P(GS2, [0, 1.98, 0.66], 0, [0.09, 0.07, 0.08], fur2),
    P(new T.ConeGeometry(1, 1, 14), [0.16, 2.76, -0.02], [0, 0, -0.5], [0.42, 0.85, 0.42], 0x7a0a14),
    P(new T.TorusGeometry(1, 0.3, 10, 20), [0, 2.42, 0.06], [Math.PI / 2 + 0.2, 0, 0.15], [0.5, 0.5, 0.5], 0xeeeeee),
    P(GS2, [0.56, 3.1, -0.02], 0, 0.14, 0xeeeeee)
  ];
  for (let i = 0; i < 9; i++) bp.push(P(GCN8, [-0.3 + i * 0.075, 1.82, 0.67 - Math.abs(i - 4) * 0.01], [Math.PI + (i % 2 ? 0.2 : -0.2), 0, 0], [0.03, 0.12, 0.03], CLAW));
  for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; bp.push(P(GCN8, [Math.sin(a) * 0.62, 1.4 + (i % 2) * 0.2, -0.45 - Math.cos(a) * 0.12], [-0.9, 0, a * 0.6], [0.1, 0.5, 0.1], 0xb8c850)); }
  for (const sd of [-1, 1]) {
    bp.push(P(GRB, [sd * 0.2, 2.2, 0.56], [0, 0, -sd * 0.5], [0.26, 0.06, 0.07], dark));
    bp.push(P(GCN8, [sd * 0.55, 2.12, 0.02], [0, 0, -sd * 1.1], [0.11, 0.45, 0.11], fur));
    bp.push(seg([sd * 0.3, 0.7, 0], [sd * 0.34, 0.34, 0.06], 0.27, 0.22, fur2, o), seg([sd * 0.34, 0.34, 0.06], [sd * 0.34, 0.08, 0], 0.22, 0.2, fur2, o));
    bp.push(P(GS, [sd * 0.34, 0.08, 0.14], 0, [0.24, 0.12, 0.34], fur2));
    for (let c = -1; c <= 1; c++) bp.push(P(GCN8, [sd * 0.34 + c * 0.1, 0.06, 0.48], [Math.PI / 2, 0, 0], [0.04, 0.14, 0.04], CLAW));
  }
  for (let i = 0; i < 5; i++) bp.push(P(GRB, [-0.25 + i * 0.12, 1.0, 0.68], 0, [0.035, 0.36, 0.03], 0x111111), P(GRB, [-0.27 + i * 0.12, 1.0, 0.69], [0, 0, 1.57], [0.025, 0.11, 0.025], 0x111111));
  const body = new T.Mesh(mergeI(bp), mat); body.castShadow = true; body.receiveShadow = true; g.add(body);
  const glow = new T.Mesh(mergeI([
    pc(GS2, [-0.2, 2.08, 0.6], [0, 0, 0.35], [0.11, 0.06, 0.05], 0xffffff), pc(GS2, [0.2, 2.08, 0.6], [0, 0, -0.35], [0.11, 0.06, 0.05], 0xffffff),
    pc(GS2, [0, 2.26, 0.57], 0, [0.07, 0.05, 0.04], 0xffffff), pc(GS2, [0.58, 1.74, 0.24], 0, [0.05, 0.04, 0.03], 0xffff60), pc(GS2, [0.72, 1.72, 0.18], 0, [0.05, 0.04, 0.03], 0xffff60),
    pc(GS2, [-0.5, 1.3, 0.48], 0, 0.09, 0x60ff30), pc(GS2, [0.45, 0.8, 0.52], 0, 0.08, 0x60ff30), pc(GS2, [-0.3, 0.62, 0.55], 0, 0.07, 0x60ff30)
  ]), bas(0xff2020, { vertexColors: true }));
  glow.material.color.multiplyScalar(5);
  g.add(glow);
  const arms = [-1, 1].map(sd => {
    const pv = new T.Group(); pv.position.set(sd * 0.75, 1.5, 0.1); g.add(pv);
    const am = new T.Mesh(mergeI([
      seg([0, 0, 0], [sd * 0.08, -0.6, 0.05], 0.2, 0.15, fur2, o), pc(GS2, [sd * 0.08, -0.6, 0.05], 0, 0.15, fur2, o),
      seg([sd * 0.08, -0.6, 0.05], [sd * 0.06, -1.15, 0.12], 0.15, 0.12, fur2, o), pc(GS, [sd * 0.06, -1.25, 0.12], 0, [0.2, 0.18, 0.2], fur, o),
      pc(GCN8, [sd * 0.06 - 0.09, -1.45, 0.2], [Math.PI - 0.3, 0, 0], [0.05, 0.26, 0.05], CLAW), pc(GCN8, [sd * 0.06, -1.47, 0.22], [Math.PI - 0.3, 0, 0], [0.05, 0.28, 0.05], CLAW),
      pc(GCN8, [sd * 0.06 + 0.09, -1.45, 0.2], [Math.PI - 0.3, 0, 0], [0.05, 0.26, 0.05], CLAW)
    ]), mat);
    am.castShadow = true; pv.add(am);
    return pv;
  });
  g.scale.setScalar(4.3);
  const hp = 40000;
  return { x, z, y: -10, g, body, glow, arms, mat, hp, maxHp: hp, r: 3.3, st: 'rise', t: 0, atk: 2.5, phase: 1, spd: 3.4, rot: 0, flash: 0, orbCd: 0, cdx: 0, cdz: 0, rings: 0, nextRing: 0, did: false, hitP: 0 };
}
const bossLight = new T.PointLight(0x7dff2e, 0, 30, 2); scene.add(bossLight);
function spawnBoss() {
  let x = 0, z = -14;
  if (Math.hypot(P.x - x, P.z - z) < 16) { x = -P.x * 0.4; z = -P.z * 0.4 - 10; const o = { x, z }; bound(o, 6); x = o.x; z = o.z; }
  boss = buildBoss(x, z);
  $('bossbar').classList.remove('hide');
  announce('MUTANT GRINCH', 'It ate the cloning machines', 'Shoot it until it stops', 3);
  sfx.roar(); shake(1);
  M.layer = 3; M.tempo = 0.15;
}
function setBoss(st) { boss.st = st; boss.t = 0; boss.did = false; }
function hurtBoss(dmg) {
  const b = boss; if (!b || b.st === 'dead' || b.st === 'rise') return;
  b.hp -= dmg * (b.st === 'stun' ? 2 : 1); b.flash = 0.05;
  if (b.phase === 1 && b.hp < b.maxHp * 0.5) {
    b.phase = 2; b.spd = 4.6; announce('IT IS MUTATING', 'Phase two · it got angrier', '', 2.2); sfx.roar(); shake(0.8);
    for (let k = 0; k < 18; k++) spawnRing(k % 3 ? 'runner' : 'grunt', b.x, b.z, 5, 9, { quiet: false });
  }
  if (b.hp <= 0) bossDie();
}
function bossFire(n, spd, off) {
  for (let k = 0; k < n; k++) { const a = off + k / n * TAU; if (eOrbs.length < OMAX - 1) eOrbs.push({ x: boss.x + Math.cos(a) * 3, z: boss.z + Math.sin(a) * 3, vx: Math.cos(a) * spd, vz: Math.sin(a) * spd, life: 4.5 }); }
  sfx.spit();
}
function updBoss(dt) {
  const b = boss; if (!b) return;
  b.t += dt; if (b.flash > 0) b.flash -= dt; if (b.orbCd > 0) b.orbCd -= dt;
  const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz) + 1e-4, ux = dx / d, uz = dz / d;
  let walk = 0, armA = Math.sin(G.t * 3) * 0.3, face = true;
  telRing.visible = false; telLine.visible = false;
  switch (b.st) {
    case 'rise': {
      const k = Math.min(1, b.t / 2.6); b.y = -10 * Math.pow(1 - k, 2);
      shake(0.05);
      for (let i = 0; i < 4; i++) emit(b.x + rand(-4, 4), 0.3, b.z + rand(-4, 4), rand(-4, 4), rand(4, 10), rand(-4, 4), 1, rand(0.3, 0.6), 0.9, 0.95, 1, 1, 0.5);
      if (k >= 1) setBoss('walk');
      break;
    }
    case 'walk':
      walk = b.spd; b.atk -= dt;
      if (b.atk <= 0) {
        const opts = ['barr'];
        if (d < 14) opts.push('slamW', 'slamW');
        if (b.phase === 2 || Math.random() < 0.5) opts.push('chW');
        if (enemies.length < 140) opts.push('summon');
        setBoss(pick(opts));
        b.atk = b.phase === 1 ? rand(2.2, 3.2) : rand(1.3, 2.1);
        if (b.st === 'barr') { b.rings = b.phase === 1 ? 3 : 4; b.nextRing = 0.2; }
        if (b.st === 'slamW' || b.st === 'chW') sfx.alarm();
      }
      break;
    case 'slamW': {
      armA = -2.6 * Math.min(1, b.t / 0.5);
      telRing.visible = true; telRing.position.set(b.x, 0.12, b.z); telRing.scale.setScalar(10 * Math.min(1, b.t / 0.9));
      telRing.material.opacity = 0.5 + Math.sin(b.t * 30) * 0.3;
      if (b.t > 0.95) {
        armA = -0.8;
        for (const e of enemies) if (!e.dead && Math.hypot(e.x - b.x, e.z - b.z) < 10) killEnemy(e, e.x - b.x, e.z - b.z);
        if (Math.hypot(P.x - b.x, P.z - b.z) < 10.5 && P.dashT <= 0) { hurtPlayer(30, true, b.x, b.z); P.kx += ux * 28; P.kz += uz * 28; }
        for (let i = 0; i < 60; i++) { const a = i / 60 * TAU; emit(b.x + Math.cos(a) * 3, 0.3, b.z + Math.sin(a) * 3, Math.cos(a) * 18, rand(2, 6), Math.sin(a) * 18, 0.7, rand(0.3, 0.6), 0.9, 0.95, 1, 1, 1.5); }
        fxFlash(b.x, b.z, 10, 0xff3030); flashLight(b.x, b.z, 0xff2020, 4, 0.5); decal(b.x, b.z, 5, 0.05, 0.03, 0.03);
        shake(1); sfx.boom(true); FX.ab = 0.014;
        setBoss('rec');
      }
      break;
    }
    case 'rec': armA = -0.8 * (1 - b.t / 0.7); if (b.t > 0.7) setBoss('walk'); break;
    case 'barr':
      armA = -1.2;
      if (b.t >= b.nextRing && b.rings > 0) { bossFire(b.phase === 1 ? 14 : 20, b.phase === 1 ? 10 : 12, b.t * 0.7); b.rings--; b.nextRing += 0.45; }
      if (b.phase === 2 && b.rings === 1 && !b.did) { b.did = true; for (let k = -2; k <= 2 && eOrbs.length < OMAX - 1; k++) { const a = Math.atan2(uz, ux) + k * 0.12; eOrbs.push({ x: b.x + ux * 3, z: b.z + uz * 3, vx: Math.cos(a) * 16, vz: Math.sin(a) * 16, life: 3 }); } }
      if (b.rings <= 0 && b.t > b.nextRing) setBoss('walk');
      break;
    case 'summon':
      armA = -2.2 + Math.sin(b.t * 20) * 0.2; shake(0.03);
      if (b.t > 0.8 && !b.did) { b.did = true; sfx.roar(); for (let k = 0; k < 16; k++) spawnRing(k % 4 === 0 ? 'bloater' : k % 2 ? 'runner' : 'grunt', b.x, b.z, 5, 10); }
      if (b.t > 1.4) setBoss('walk');
      break;
    case 'chW':
      telLine.visible = true; telLine.position.set(b.x, 0.13, b.z); telLine.rotation.y = Math.atan2(ux, uz); telLine.scale.set(4, 1, 34);
      telLine.material.opacity = 0.25 + Math.sin(b.t * 30) * 0.2; b.cdx = ux; b.cdz = uz;
      if (b.t > 0.85) setBoss('charge');
      break;
    case 'charge': {
      face = false; armA = 1.2;
      b.x += b.cdx * 27 * dt; b.z += b.cdz * 27 * dt;
      for (let i = 0; i < 3; i++) emit(b.x + rand(-2, 2), 0.3, b.z + rand(-2, 2), rand(-3, 3), rand(2, 6), rand(-3, 3), 0.6, 0.4, 0.9, 0.95, 1, 1, 1);
      for (const e of enemies) if (!e.dead && Math.hypot(e.x - b.x, e.z - b.z) < b.r + e.r) killEnemy(e, b.cdx, b.cdz);
      const o = { x: b.x, z: b.z };
      if (bound(o, b.r)) { b.x = o.x; b.z = o.z; setBoss('stun'); shake(0.9); sfx.boom(true); announce('', 'IT IS STUNNED', 'Double damage!', 1.4); break; }
      if (b.t > 1.2) setBoss('walk');
      break;
    }
    case 'stun':
      face = false; armA = Math.sin(b.t * 12) * 0.3;
      if (Math.random() < 0.3) { const a = b.t * 8; emit(b.x + Math.cos(a) * 2, 10, b.z + Math.sin(a) * 2, 0, 0.5, 0, 0.4, 0.3, 1, 1, 0.3, 0, 1); }
      if (b.t > 1.8) setBoss('walk');
      break;
    case 'dead': {
      face = false; armA = Math.sin(b.t * 30) * 0.5;
      b.g.position.x = b.x + rand(-0.3, 0.3);
      if (b.t > 2.6 && b.g.visible) {
        b.g.visible = false; $('bossbar').classList.add('hide');
        boom(b.x, b.z, 14, 500, { conf: true });
        for (let i = 0; i < 160; i++) { const a = Math.random() * TAU, sp = rand(5, 24); emit(b.x, rand(2, 8), b.z, Math.cos(a) * sp, rand(6, 18), Math.sin(a) * sp, rand(1, 2.2), rand(0.2, 0.7), 0.3, 1, 0.12, 1, 0.3); }
        for (let i = 0; i < 12; i++) decal(b.x + rand(-7, 7), b.z + rand(-7, 7), rand(1.5, 3.5), 0.15, 0.8, 0.06);
        for (const e of enemies) if (!e.dead) killQ.push(e);
      }
      if (b.t > 5 && G.mode === 'play') showWin();
      break;
    }
  }
  if (b.st !== 'dead' && b.st !== 'rise') {
    if (walk) { b.x += ux * walk * dt; b.z += uz * walk * dt; }
    const o = { x: b.x, z: b.z }; bound(o, b.r); b.x = o.x; b.z = o.z;
    if (face) b.rot = angLerp(b.rot, Math.atan2(ux, uz), 1 - Math.exp(-3 * dt));
    if (d < b.r + P.r + 0.2) { hurtPlayer(b.st === 'charge' ? 38 : 24, false, b.x, b.z); P.kx += ux * 22; P.kz += uz * 22; }
  }
  if (b.st !== 'dead') b.g.position.set(b.x, b.y + Math.abs(Math.sin(G.t * 3.5)) * (walk ? 0.5 : 0.1), b.z);
  b.g.rotation.y = b.rot;
  b.arms[0].rotation.x = b.arms[1].rotation.x = armA;
  const fl = b.flash > 0 ? 1 : 0;
  b.mat.emissive.setRGB(0.015 + fl + (b.phase === 2 ? 0.12 : 0) + (b.st === 'stun' ? 0.1 * Math.sin(G.t * 20) : 0), 0.05 + fl, 0.008 + fl);
  bossLight.position.set(b.x, 12, b.z + 3); bossLight.intensity = b.st === 'dead' && !b.g.visible ? 0 : 3 + Math.sin(G.t * 5) * 0.6;
  setL(b.glow.material.color, b.phase === 2 && Math.sin(G.t * 16) > 0 ? 0xffffff : 0xff2020).multiplyScalar(5);
  $('bossfill').style.transform = `scaleX(${Math.max(0, b.hp / b.maxHp)})`;
}
function bossDie() {
  const b = boss; if (b.st === 'dead') return;
  setBoss('dead'); L.done = true;
  slowmo(0.35, 2.2);
  announce('MUTANT DOWN', '', '', 2.5);
  for (let k = 0; k < 12; k++) boom(b.x + rand(-5, 5), b.z + rand(-5, 5), rand(4, 7), 0, { kind: k % 2 ? 'toxic' : 'fire', delay: k * 0.2 });
  sfx.roar();
}
function updEOrbs(dt) {
  const M = oMesh.instanceMatrix.array;
  for (let i = eOrbs.length - 1; i >= 0; i--) {
    const o = eOrbs[i]; o.life -= dt; o.x += o.vx * dt; o.z += o.vz * dt;
    let dead = o.life <= 0 || !inArena(o.x, o.z, -4);
    if (!dead && !P.dead && G.mode === 'play' && Math.hypot(P.x - o.x, P.z - o.z) < P.r + 0.45) { hurtPlayer(14, false, o.x - o.vx, o.z - o.vz); dead = true; for (let k = 0; k < 10; k++) emit(o.x, 1, o.z, rand(-4, 4), rand(2, 6), rand(-4, 4), 0.5, 0.18, 0.4, 1, 0.1, 1, 1); }
    if (Math.random() < 0.3) emit(o.x, 1.2, o.z, 0, 0.5, 0, 0.3, 0.16, 0.4, 1, 0.1, -0.05, 1);
    if (dead) { eOrbs[i] = eOrbs[eOrbs.length - 1]; eOrbs.pop(); }
  }
  for (let i = 0; i < eOrbs.length; i++) { const s = 1 + Math.sin(G.t * 20 + i) * 0.15; setM(M, i, eOrbs[i].x, 1.2, eOrbs[i].z, 0, s, s, s); }
  oMesh.count = Math.min(eOrbs.length, OMAX); oMesh.instanceMatrix.needsUpdate = true;
}

/* ---------------- player ---------------- */
const keys = {};
const mouse = { x: 0, y: 0, nx: 0, ny: 0, down: false, moved: false };
const aim = { x: 0, z: -10, d: 10, target: null };
const ptr = { locked: false, err: 0, want: false };
const tL = { id: null, ox: 0, oy: 0, vx: 0, vy: 0 }, tR = { id: null, ox: 0, oy: 0, vx: 0, vy: 0, on: false };
const _ray = new T.Vector3();
function updAim() {
  const free = !touchDev && !ptr.locked && mouse.moved;
  _ray.set(free ? mouse.nx : 0, free ? mouse.ny : 0, 0.5).unproject(camera).sub(camera.position).normalize();
  const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z;
  const hl = Math.max(1e-5, Math.hypot(_ray.x, _ray.z)), dx = _ray.x / hl, dz = _ray.z / hl, slope = _ray.y / hl;
  const assist = touchDev ? 0.09 : 0.03;
  let best = 1e9, bt = 0, tgt = null;
  for (const e of enemies) {
    if (e.dead || e.spawn < 0.5) continue;
    const ex = e.x - ox, ez = e.z - oz, t = ex * dx + ez * dz;
    if (t < 1.5 || t > 75) continue;
    const perp = Math.abs(ex * dz - ez * dx);
    if (perp > e.r * 1.05 + t * assist) continue;
    if (oy + slope * t > e.s * 3.1 + 0.6) continue;
    const sc = t + perp * 8;
    if (sc < best) { best = sc; bt = t; tgt = e; }
  }
  if (boss && boss.st !== 'dead' && boss.st !== 'rise') {
    const ex = boss.x - ox, ez = boss.z - oz, t = ex * dx + ez * dz;
    if (t > 1.5 && Math.abs(ex * dz - ez * dx) < boss.r + t * assist && t + 2 < best) { best = t; bt = t; tgt = boss; }
  }
  for (const m of machines) {
    if (!m.alive) continue;
    const ex = m.x - ox, ez = m.z - oz, t = ex * dx + ez * dz;
    if (t > 1.5 && Math.abs(ex * dz - ez * dx) < 2.3 && t < best) { best = t; bt = t; tgt = m; }
  }
  aim.target = tgt;
  if (tgt) { aim.x = tgt.x; aim.z = tgt.z; aim.d = bt; }
  else {
    let D = slope < -0.01 ? (oy - 1) / -slope : 48; D = clamp(D, 9, 48);
    aim.x = ox + dx * D; aim.z = oz + dz * D; aim.d = D;
  }
}
function hurtPlayer(dmg, force, sx, sz) {
  if (P.dead || G.mode !== 'play' || L.done) return;
  if (!force && (P.inv > 0 || P.dashT > 0)) return;
  if (force && P.dashT > 0) return;
  if (force && P.inv > 0.2) return;
  P.hp -= dmg; P.inv = 0.45;
  shake(0.4); FX.dmg = 1; FX.ab = Math.max(FX.ab, 0.003);
  if (sx !== undefined) threatHit(sx, sz);
  for (let k = 0; k < 8; k++) emit(P.x, 1.2, P.z, rand(-4, 4), rand(2, 6), rand(-4, 4), 0.5, 0.14, 1, 0.1, 0.15, 1, 1);
  sfx.hurt();
  if (P.hp <= 0) playerDie();
}
function playerDie() {
  P.hp = 0; P.dead = true; P.deadT = 0; player.visible = false; laser.visible = false;
  slowmo(0.3, 1.6);
  for (let i = 0; i < 80; i++) { const a = Math.random() * TAU, sp = rand(3, 14); const c = i % 3 === 0 ? [1, 1, 1] : i % 3 === 1 ? [0.85, 0.05, 0.12] : [0.1, 0.6, 0.2]; emit(P.x, 1.2, P.z, Math.cos(a) * sp, rand(4, 14), Math.sin(a) * sp, rand(0.8, 1.8), rand(0.12, 0.3), c[0], c[1], c[2], 1, 0.4); }
  fxFlash(P.x, P.z, 5, 0xff2040); shake(1); sfx.boom(true); sfx.hurt();
  announce('ELF DOWN', '', '', 2);
}
function slowmo(scale, dur) { G.slowScale = scale; G.slowT = dur; G.timeScale = scale; }
function updPlayer(dt) {
  updAim();
  if (P.dead) { P.deadT += dt; if (P.deadT > 2.2 && G.mode === 'play') showOver(); return; }
  let ix = 0, iz = 0;
  if (keys.KeyA || keys.ArrowLeft) ix -= 1; if (keys.KeyD || keys.ArrowRight) ix += 1;
  if (keys.KeyW || keys.ArrowUp) iz -= 1; if (keys.KeyS || keys.ArrowDown) iz += 1;
  if (tL.id !== null) { ix = tL.vx; iz = tL.vy; }
  { const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), mx = fx * -iz - fz * ix, mz = fz * -iz + fx * ix; ix = mx; iz = mz; }
  const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
  const spd = 8.6 * (1 + 0.1 * (P.perks.speed | 0));
  if (P.dashT > 0) {
    P.dashT -= dt; P.vx = P.dx * 30; P.vz = P.dz * 30;
    emit(P.x, 0.8, P.z, rand(-1, 1), rand(0, 2), rand(-1, 1), 0.35, 0.3, 1, 0.3, 0.35, 0, 2);
    if (P.perks.boots) gridEach(P.x, P.z, 2, e => { if (Math.hypot(e.x - P.x, e.z - P.z) < 1.6 && e.orbCd <= 0) { e.orbCd = 0.3; hurtEnemy(e, 40 * P.perks.boots, P.dz * 12, -P.dx * 12); } return false; });
  } else {
    const k = 1 - Math.exp(-14 * dt); P.vx = lerp(P.vx, ix * spd, k); P.vz = lerp(P.vz, iz * spd, k);
  }
  if (il > 0.1) { P.dx = ix / Math.max(il, 1e-3); P.dz = iz / Math.max(il, 1e-3); }
  P.x += (P.vx + P.kx) * dt; P.z += (P.vz + P.kz) * dt;
  const kd = Math.exp(-8 * dt); P.kx *= kd; P.kz *= kd;
  collideObs(P, P.r); bound(P, P.r);
  const ax = aim.x - P.x, az = aim.z - P.z;
  P.ang = angLerp(P.ang, ax * ax + az * az > 4 ? Math.atan2(ax, az) : cam.yaw, 1 - Math.exp(-40 * dt));
  P.fireCd -= dt; P.presCd -= dt; P.inv -= dt; P.dashCd -= dt;
  if ((mouse.down || tR.on) && P.fireCd <= 0) fire();
  if (P.fireCd < -0.2) P.fireCd = -0.2;
  if (P.muz > 0) P.muz -= dt;
  P.walk += dt * Math.hypot(P.vx, P.vz) * 1.3;
}
function dash() {
  if (G.mode !== 'play' || P.dead || P.dashCd > 0 || P.dashT > 0) return;
  let dx = P.dx, dz = P.dz;
  const mv = Math.hypot(P.vx, P.vz) > 2.5;
  if (!mv) { dx = Math.sin(cam.yaw); dz = Math.cos(cam.yaw); }
  P.dx = dx; P.dz = dz; P.dashT = 0.17; P.dashCd = 1.1 * Math.pow(0.72, P.perks.boots | 0); P.inv = Math.max(P.inv, 0.28);
  sfx.dash();
}
function writePlayer() {
  player.position.set(P.x, 0, P.z); player.rotation.y = P.ang;
  const mv = Math.min(1, Math.hypot(P.vx, P.vz) / 6);
  legs[0].rotation.x = Math.sin(P.walk * 2.4) * 0.8 * mv; legs[1].rotation.x = -Math.sin(P.walk * 2.4) * 0.8 * mv;
  player.position.y = Math.abs(Math.sin(P.walk * 2.4)) * 0.12 * mv;
  barrels.rotation.z += P.spin * 0.4; P.spin *= 0.85;
  muzzle.visible = P.muz > 0; muzzle.scale.setScalar(rand(0.7, 1.4)); muzzle.rotation.z = Math.random() * 3;
  player.visible = !P.dead && !(P.inv > 0 && Math.sin(G.t * 50) > 0.3 && P.dashT <= 0);
  pLight.position.set(P.x, 3.2, P.z);
  const ax = aim.x - P.x, az = aim.z - P.z, ad = Math.hypot(ax, az);
  const len = clamp(ad - 1.2, 0.5, 40), fx = Math.sin(P.ang), fz = Math.cos(P.ang);
  laser.visible = !P.dead && !touchDev && cam.intro <= 0; laser.position.set(P.x + fx * (1.2 + len / 2) + Math.cos(P.ang) * 0.25, 1.02, P.z + fz * (1.2 + len / 2) - Math.sin(P.ang) * 0.25);
  laser.rotation.y = P.ang; laser.scale.z = len;
  pRing.visible = false;
  pShadow.position.set(P.x, 0.04, P.z); pShadow.visible = !P.dead;
}

/* ---------------- camera: over the shoulder, at Grinch height ---------------- */
const cam = { x: 0, z: 12, yaw: Math.PI, pitch: 0.12, dist: 4.3, dc: 4.3, h: 1.85, kick: 0, shot: 0, intro: 0, fov: 52, bob: 0, zoom: 1, kx: 0, kz: 0 };
const _cp = new T.Vector3(), _cl = new T.Vector3(), _ci = new T.Vector3();
function setFov(f) { if (Math.abs(camera.fov - f) < 0.01) return; camera.fov = f; camera.updateProjectionMatrix(); const ty = Math.tan(f * Math.PI / 360); fxU.uTanH.value.set(ty * W / H, ty); }
function camBlocked(x, z) {
  if (arena.c ? Math.hypot(x, z) > arena.R + 0.6 : Math.abs(x) > arena.hw - 0.3 || Math.abs(z) > arena.hd - 0.3) return true;
  for (let i = 0; i < obs.length; i++) {
    const b = obs[i]; if (b.br < 1.1 || b.nb) continue;
    if (b.c) { if ((x - b.x) ** 2 + (z - b.z) ** 2 < b.r * b.r) return true; }
    else if (Math.abs(x - b.x) < b.hw && Math.abs(z - b.z) < b.hd) return true;
  }
  return false;
}
function updCamera(dt) {
  // free-mouse fallback (no pointer lock): steer by holding the cursor toward the screen edges
  if (!touchDev && !ptr.locked && mouse.moved && G.mode === 'play') {
    const ex = Math.sign(mouse.nx) * Math.max(0, Math.abs(mouse.nx) - 0.3) / 0.7, ey = Math.sign(mouse.ny) * Math.max(0, Math.abs(mouse.ny) - 0.45) / 0.55;
    cam.yaw -= ex * Math.abs(ex) * 2.6 * dt; cam.pitch = clamp(cam.pitch - ey * Math.abs(ey) * 1.2 * dt, -0.32, 0.8);
  }
  if (tR.on) { cam.yaw -= tR.vx * Math.abs(tR.vx) * 2.8 * dt; cam.pitch = clamp(cam.pitch + tR.vy * 0.9 * dt, -0.2, 0.6); }
  const bossOn = boss && boss.st !== 'dead';
  if (P.dead) { cam.yaw += dt * 0.25; cam.pitch = lerp(cam.pitch, 0.55, 1 - Math.exp(-1.5 * dt)); }
  let crowd = 0;
  if (G.mode === 'play' && !P.dead) for (let i = 0; i < enemies.length && crowd < 7; i++) { const e = enemies[i]; if (e.dead) continue; const qx = e.x - P.x, qz = e.z - P.z; if (qx * qx + qz * qz < 20) crowd += e.s; }
  cam.crowd = lerp(cam.crowd || 0, Math.min(1, crowd / 6), 1 - Math.exp(-2.5 * dt));
  const cr = cam.crowd, wd = (P.dead ? 10 : bossOn ? 6.6 : 4.3) + cr * 1.6, wh = (bossOn ? 2.5 : 1.85) + cr * 1.1, sh = bossOn ? 1.1 : 0.82;
  cam.dist = lerp(cam.dist, wd, 1 - Math.exp(-2 * dt)); cam.h = lerp(cam.h, wh, 1 - Math.exp(-2 * dt));
  cam.kick *= Math.exp(-10 * dt); cam.shot -= dt;
  const k = 1 - Math.exp(-20 * dt); cam.x = lerp(cam.x, P.x, k); cam.z = lerp(cam.z, P.z, k);
  const sp = Math.hypot(P.vx, P.vz), ph0 = Math.floor(cam.bob / Math.PI); cam.bob += dt * sp * 1.25;
  if (Math.floor(cam.bob / Math.PI) !== ph0 && sp > 2 && !P.dead && cam.intro <= 0) sfx.step();
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx;
  const pt = cam.pitch - cam.kick + cam.crowd * 0.1, cp = Math.cos(pt), spt = Math.sin(pt);
  const bobY = Math.sin(cam.bob * 2) * 0.035 * Math.min(1, sp / 8), bobX = Math.cos(cam.bob) * 0.03 * Math.min(1, sp / 8);
  _ci.set(cam.x + rx * (sh + bobX), cam.h + bobY, cam.z + rz * (sh + bobX));
  // pull the camera in when a wall, house or big prop is behind it
  let want = cam.dist;
  for (let i = 1; i <= 8; i++) { const d = cam.dist * i / 8; if (camBlocked(_ci.x - fx * cp * d, _ci.z - fz * cp * d)) { want = Math.max(1.4, d - 0.6); break; } }
  cam.dc = want < cam.dc ? want : lerp(cam.dc, want, 1 - Math.exp(-3 * dt));
  _cp.set(_ci.x - fx * cp * cam.dc, Math.max(0.45, _ci.y + spt * cam.dc), _ci.z - fz * cp * cam.dc);
  // tilt up to frame the mutant when it looms over you
  const bd = bossOn && boss.st !== 'rise' ? Math.hypot(boss.x - P.x, boss.z - P.z) : 99;
  cam.up = lerp(cam.up || 0, clamp((20 - bd) / 13, 0, 1) * 3.4, 1 - Math.exp(-2 * dt));
  _cl.set(_ci.x + fx * cp * 10, _ci.y - spt * 10 + cam.up, _ci.z + fz * cp * 10);
  if (cam.intro > 0) {
    cam.intro = Math.max(0, cam.intro - dt / 2.6);
    const e = cam.intro * cam.intro * (3 - 2 * cam.intro);
    _cp.lerp(_v.set(P.x - fx * 26 + rx * 8, 22, P.z - fz * 26 + rz * 8), e);
    _cl.lerp(_v.set(P.x + fx * 4, 0.5, P.z + fz * 4), e);
  }
  const s = FX.shake * FX.shake * 0.5;
  camera.position.set(_cp.x + rand(-1, 1) * s, _cp.y + rand(-1, 1) * s, _cp.z + rand(-1, 1) * s);
  camera.lookAt(_cl);
  camera.rotation.z += rand(-1, 1) * s * 0.04;
  camera.updateMatrixWorld();
  setFov(lerp(camera.fov, (bossOn ? 56 : 52) + (P.dashT > 0 ? 8 : 0) + Math.min(4, sp * 0.25), 1 - Math.exp(-8 * dt)));
  dofFocus = Math.max(4, Math.min(aim.d || 12, 40));
  viewFocus.set(P.x + fx * 13, 0, P.z + fz * 13);
}
/* ---------------- level definitions ---------------- */
const LV = [
  {
    name: 'SILENT NIGHT', brief: 'The first Grinches crawl out of the snow. Survive the invasion and thin the herd.',
    goal: 'kills', target: 220, hpMul: 1, dmgMul: 1,
    rate: t => Math.min(1.7 + t * 0.07, 9), cap: t => Math.min(90 + t * 1.7, 270),
    mix: t => [['grunt', 1], ['runner', t > 18 ? 0.35 : 0], ['bloater', t > 40 ? 0.1 : 0], ['brute', t > 65 ? 0.06 : 0]],
    horde: 17, hordeN: t => 16 + Math.floor(t * 0.22), golden: [30, 95]
  },
  {
    name: "SANTA'S LABORATORY", brief: 'Experiment 7 is still running. Four cloning machines are printing Grinches by the second. Shut them down.',
    goal: 'machines', hpMul: 1.35, dmgMul: 1.15,
    rate: t => Math.min(1.8 + t * 0.035, 5.5), cap: t => Math.min(170 + t, 330),
    mix: t => [['grunt', 1], ['runner', 0.5], ['bloater', 0.16], ['brute', t > 20 ? 0.12 : 0.04]],
    horde: 22, hordeN: t => 20 + Math.floor(t * 0.2), golden: []
  },
  {
    name: 'GRINCHPOCALYPSE', brief: 'The village is burning and the army is endless. Survive the onslaught, then kill the giant mutant Grinch that started it all.',
    goal: 'boss', survive: 75, hpMul: 1.7, dmgMul: 1.3,
    rate: t => Math.min(5 + t * 0.14, 16), cap: t => Math.min(260 + t * 3, 500),
    mix: t => [['grunt', 1], ['runner', 0.65], ['bloater', 0.24], ['brute', 0.26]],
    horde: 11, hordeN: t => 34 + Math.floor(t * 0.4), golden: [20]
  }
];
// per-level atmosphere: blue-hour snowfall, the lab's sickly fluorescent hall, the burning town
const ENV = [
  { key: 'night', fog: [0x6c7c96, 0.0105], sky: [0x18233c, 0x7d8ca8, 0x3a4458, 0xffb27a, 0.16], glowDir: [0.25, 0.04, -1], moonSky: [-0.48, 0.42, -0.66, 1],
    moon: [0xb4c8ff, 0.6], hemi: [0x8898c0, 0x1a1a18, 0.1], rim: 0x5a6a90, snow: [0xffffff, 1.5, 0.8], tint: [1, 1, 1], envI: 0.9,
    blobs: [[0, 5, -32, 7, 0xffb070, 0.9], [26, 3, 20, 5, 0xffa060, 0.7], [-28, 4, 12, 6, 0xffc080, 0.7]] },
  { key: 'lab', fog: [0x101a14, 0.011], sky: [0x0a100e, 0x1a2620, 0x080c0a, 0x5aff2a, 0.0], glowDir: [0, 0.1, -1], moonSky: [0, 1, 0, 0],
    moon: [0xd8ffe4, 0.42], hemi: [0x50705a, 0x101410, 0.16], rim: 0x3a6a48, snow: [0x9cff4e, -0.5, 0.5], tint: [0.99, 1.02, 0.99], envI: 1,
    blobs: [[0, 16, 0, 5, 0xe8fff0, 2.4], [22, 15, 22, 4, 0xe8fff0, 2], [-22, 15, -22, 4, 0xe8fff0, 2], [-22, 15, 22, 4, 0xe8fff0, 2], [22, 15, -22, 4, 0xe8fff0, 2], [32, 3, 0, 4, 0x5aff2a, 1.6], [-32, 3, 0, 4, 0x5aff2a, 1.6]] },
  { key: 'burn', fog: [0x4a2a22, 0.0115], sky: [0x160a0c, 0x8a3c24, 0x2a1410, 0xff6a2a, 0.7], glowDir: [0, 0.02, -1], moonSky: [0.42, 0.5, -0.7, 0.35],
    moon: [0xffb490, 0.42], hemi: [0xc06040, 0x200808, 0.14], rim: 0x7a4030, snow: [0xffa060, 1.0, 1.6], tint: [1.02, 0.99, 0.96], envI: 0.85,
    blobs: [[0, 3, -42, 12, 0xff5a1a, 1.6], [42, 3, 10, 9, 0xff4a10, 1.3], [-38, 3, 20, 9, 0xff6a20, 1.2]] }
];
function envSetup(i) {
  const E = ENV[i];
  if (!scene.fog || !scene.fog.isFogExp2) scene.fog = new T.FogExp2(0, 0.01);
  scene.fog.color.copy(lin(E.fog[0])); scene.fog.density = E.fog[1];
  scene.background = scene.fog.color.clone();
  skySet(skyU, E); sky.visible = i !== 1;
  scene.environment = makeEnv(E);
  hemi.color.copy(lin(E.hemi[0])); hemi.groundColor.copy(lin(E.hemi[1])); hemi.intensity = E.hemi[2];
  moon.color.copy(lin(E.moon[0])); moon.intensity = E.moon[1];
  furRimU.value.copy(lin(E.rim));
  sparkU.value = i === 1 ? 0 : 1;
  snowMat.color.copy(lin(E.snow[0])).multiplyScalar(1.1); snowCfg = { fall: E.snow[1], drift: E.snow[2] };
  postU.tint.value.set(E.tint[0], E.tint[1], E.tint[2]);
  bbU.uFogC.value.copy(scene.fog.color); bbU.uFogD.value = E.fog[1];
}
function updEnv(dt, t) {
  for (const f of flick) {
    f.t += dt;
    f.m.visible = true; f.m.material.color.setScalar(f.kind === 0 ? 1.2 + 3.6 * Math.pow(0.5 + 0.5 * Math.sin(f.t * 4), 2) : 3.5);
  }
  for (const g of glitchBits) {
    if (Math.random() < 0.08) { const h = g.userData.h; g.position.set(h.x + rand(-1.5, 1.5), h.y + rand(-1, 1), h.z + rand(-1.5, 1.5)); g.scale.set(rand(0.1, 1.4), rand(0.05, 0.6), rand(0.1, 1)); g.visible = Math.random() > 0.3; }
    g.rotation.y += dt;
  }
  for (const s of spinners) { if (s.k === 'spin') s.m.rotation.y += dt * 1.6; else s.m.scale.set(1 + Math.sin(t * 6) * 0.06, 1, 1 + Math.sin(t * 6) * 0.06); }
  for (const em of emitters) {
    let n = em.rate * dt; while (n > 0) { if (n < 1 && Math.random() > n) break; n -= 1;
      if (em.k === 2) emit(em.x + rand(-1.2, 1.2), em.y, em.z + rand(-1.2, 1.2), rand(-0.3, 0.3), rand(1, 2.5), rand(-0.3, 0.3), rand(0.8, 1.6), rand(0.15, 0.3), 0.4, 1, 0.15, -0.05, 0.5);
      else {
        const big = em.k === 1;
        emit(em.x + rand(-1.5, 1.5) * (big ? 2 : 1), em.y + rand(0, big ? 6 : 1), em.z + rand(-1.5, 1.5) * (big ? 2 : 1), rand(-0.6, 0.6), rand(2, 5), rand(-0.6, 0.6), rand(0.5, 1.1), rand(0.3, 0.65), 1, rand(0.3, 0.75), 0.05, -0.15, 1);
        if (Math.random() < 0.3) emit(em.x + rand(-1, 1), em.y + rand(0.5, big ? 8 : 2), em.z + rand(-1, 1), rand(-0.5, 0.5), rand(1.5, 3), rand(-0.5, 0.5), rand(2.5, 4), rand(0.7, 1.4) * (big ? 1.6 : 1), 0.12, 0.1, 0.1, -0.06, 0.6);
      }
    }
  }
}

/* ---------------- level flow ---------------- */
function defaultCarry(lvl) { return { wl: [1, 3, 5][lvl], perks: {}, ammo: 400 + lvl * 150, presents: 3 + lvl * 2, free: [0, 3, 6][lvl], xpLvl: 1 + [0, 3, 6][lvl], xp: 0 }; }
function carryNow() { return { wl: P.wl, perks: Object.assign({}, P.perks), ammo: Math.max(P.ammo, 300), presents: Math.max(P.presents, 3), free: G.pendingPicks, xpLvl: G.xpLvl, xp: G.xp }; }
function buildLevel(i) {
  G.lvl = i;
  if (i === 1) { arena = { c: 0, hw: 36, hd: 36 }; buildLab(); }
  else { arena = { c: 1, R: i === 2 ? 60 : 55 }; buildVillage(i === 2 ? 77 : 12, i === 2); }
  envSetup(i);
}
function startLevel(i, carry) {
  audioInit();
  hideOverlays();
  clearWorld(); buildLevel(i);
  const lv = LV[i];
  G.carry = JSON.parse(JSON.stringify(carry));
  P.wl = carry.wl; P.perks = Object.assign({}, carry.perks); P.ammo = carry.ammo; P.presents = carry.presents;
  P.hp = maxHp(); P.dead = false; P.x = 0; P.z = arena.c ? 14 : 20; P.vx = P.vz = P.kx = P.kz = 0; P.inv = 1.5; P.dashT = 0; P.dashCd = 0; P.ang = Math.PI; P.fireCd = 0;
  G.xpLvl = carry.xpLvl; G.xp = carry.xp || 0; G.pendingPicks = carry.free || 0; G.combo = 0; G.comboT = 0; G.punIdx = 0; G.timeScale = 1; G.slowT = 0;
  cam.x = P.x; cam.z = P.z; cam.yaw = Math.PI; cam.pitch = 0.1; cam.kick = 0; cam.dist = cam.dc = 4.3; cam.intro = 1;
  aim.x = P.x; aim.z = P.z - 10;
  L = { idx: i, t: 0, kills: 0, done: false, doneT: 0, spawnAcc: 0, hordeT: lv.horde * 0.6, hpMul: lv.hpMul, dmgMul: lv.dmgMul, cap: 100, goldenI: 0, warned: false, bossT: -1 };
  if (i === 1) machines = [[-20, -18], [20, -18], [20, 18], [-20, 18]].map((p, k) => buildMachine(p[0], p[1], k));
  for (let k = 0; k < 6; k++) spawnRing('grunt', P.x, P.z, 18, 26, { quiet: true });
  player.visible = true;
  $('hud').classList.remove('hide'); $('cross').classList.toggle('hide', touchDev); $('touch').classList.toggle('hide', !touchDev);
  $('bossbar').classList.add('hide');
  $('lvlname').textContent = `LEVEL ${i + 1}/3 · ${lv.name}`;
  announce(`LEVEL ${i + 1}`, lv.name, lv.goal === 'kills' ? `Kill ${lv.target} Grinches` : lv.goal === 'machines' ? 'Destroy the 4 cloning machines' : `Survive ${lv.survive} seconds. Then kill the mutant.`, 3.2);
  G.mode = 'play'; document.body.classList.add('playing'); wantLock();
  M.on = true; M.layer = i === 2 ? 2 : 1; M.tempo = [0.18, 0.17, 0.155][i]; M.major = false; M.prev = M.layer;
  updPerkLine();
  ambApply(); sfx.sting();
}
function director(dt) {
  const lv = LV[L.idx];
  if (L.done) return;
  const t = L.t, bossOn = !!boss;
  L.cap = bossOn ? 170 : lv.cap(t);
  const rate = bossOn ? 2.4 : lv.rate(t);
  L.spawnAcc = Math.min(6, L.spawnAcc + rate * dt);
  const mix = lv.mix(t);
  while (L.spawnAcc >= 1) { L.spawnAcc -= 1; if (enemies.length >= L.cap) break; spawnRing(pickType(mix), P.x, P.z, 30, 38); }
  if (!bossOn) {
    L.hordeT -= dt;
    if (L.hordeT <= 0) {
      L.hordeT = lv.horde;
      const n = lv.hordeN(t), a = Math.random() * TAU, cx = P.x + Math.cos(a) * 30, cz = P.z + Math.sin(a) * 30;
      for (let k = 0; k < n && enemies.length < L.cap + 40; k++) spawnRing(pickType(mix), cx, cz, 0, 7, { quiet: true });
      toast('HORDE INCOMING');
      sfx.alarm();
    }
  }
  if (L.goldenI < lv.golden.length && t >= lv.golden[L.goldenI]) { L.goldenI++; if (P.wl < 5) { spawnRing('grunt', P.x, P.z, 22, 26, { golden: true }); toast('A GOLDEN GRINCH APPEARED · KILL IT'); } }
}
function levelLogic(dt) {
  const lv = LV[L.idx];
  if (L.done) {
    L.doneT += dt;
    let n = 0; while (killQ.length && n < 14) { const e = killQ.shift(); n++; if (!e.dead) killEnemy(e, rand(-1, 1), rand(-1, 1)); }
    if (L.idx < 2 && L.doneT > 3.2 && G.mode === 'play' && !P.dead) showInter();
    return;
  }
  if (lv.goal === 'kills' && L.kills >= lv.target) levelComplete();
  if (lv.goal === 'boss' && !boss) {
    if (L.t >= lv.survive && !L.warned) { L.warned = true; L.bossT = 3; announce('WARNING', 'Massive mutation detected', 'Something big is coming', 2.8); sfx.alarm(); }
    if (L.warned) { L.bossT -= dt; if (L.bossT <= 0) spawnBoss(); }
  }
}
function levelComplete() {
  if (L.done) return;
  L.done = true; L.doneT = 0;
  slowmo(0.3, 1.2);
  announce('LEVEL CLEAR', LV[L.idx].name + ' survived', 'The horde bursts…', 3);
  for (const e of enemies) if (!e.dead) killQ.push(e);
  killQ.sort(() => Math.random() - 0.5);
  shake(0.6);
  prog.unlocked = Math.max(prog.unlocked, Math.min(3, L.idx + 2)); saveProg();
}
function saveProg() { prog.best = Math.max(prog.best, G.run.kills); prog.bestCombo = Math.max(prog.bestCombo, G.bestCombo); store.set(prog); }

/* ---------------- overlays ---------------- */
function hideOverlays() { dropLock(); document.body.classList.remove('playing'); $('lockhint').classList.add('hide'); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); for (const id of ['title', 'perk', 'pause', 'inter', 'over', 'win']) $(id).classList.add('hide'); }
function statsHTML(el, rows) {
  el.textContent = '';
  for (const [v, l] of rows) { const d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'); b.textContent = v; s.textContent = l; d.append(b, s); el.appendChild(d); }
}
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function showInter() {
  G.mode = 'inter'; saveProg(); dropLock(); document.body.classList.remove('playing'); $('lockhint').classList.add('hide');
  const next = LV[L.idx + 1];
  $('iTitle').textContent = `LEVEL ${L.idx + 1} CLEAR · ${LV[L.idx].name}`;
  statsHTML($('iStats'), [[L.kills, 'Grinches slain'], [fmtT(L.t), 'Time'], [G.bestCombo, 'Best combo'], [WEP[P.wl].name.split(' ').slice(-1)[0], 'Weapon']]);
  $('iNext').textContent = `Next: ${next.name}`;
  $('iBrief').textContent = next.brief;
  G.nextCarry = carryNow(); G.nextLvl = L.idx + 1;
  $('inter').classList.remove('hide'); $('bNext').focus({ preventScroll: true });
  mouse.down = false;
}
function showOver() {
  G.mode = 'over'; saveProg(); dropLock(); document.body.classList.remove('playing'); $('lockhint').classList.add('hide');
  statsHTML($('oStats'), [[L.kills, 'Slain this level'], [G.run.kills, 'Slain this run'], [G.bestCombo, 'Best combo'], [`${L.idx + 1}/3`, 'Level']]);
  $('over').classList.remove('hide'); $('bRetry').focus({ preventScroll: true });
  mouse.down = false; M.layer = 0;
}
function showWin() {
  G.mode = 'win'; prog.wins++; saveProg(); dropLock(); document.body.classList.remove('playing'); $('lockhint').classList.add('hide');
  statsHTML($('wStats'), [[G.run.kills.toLocaleString(), 'Grinches slain'], [fmtT(G.run.time), 'Run time'], [G.bestCombo, 'Best combo'], [`LV ${G.xpLvl}`, 'Elf level']]);
  $('win').classList.remove('hide'); $('bAgain').focus({ preventScroll: true });
  mouse.down = false; M.layer = 2; M.tempo = 0.19; M.major = true;
}
function pause() { if (G.mode !== 'play') return; G.mode = 'pause'; G.pauseAt = performance.now(); dropLock(); $('lockhint').classList.add('hide'); $('pause').classList.remove('hide'); mouse.down = false; updPerkLine(); $('bResume').focus({ preventScroll: true }); }
function resume() { if (G.mode !== 'pause') return; G.mode = 'play'; $('pause').classList.add('hide'); wantLock(); }
let annT = 0, toastT = 0, toastOn = false;
function announce(big, mid, sm, dur) {
  const a = $('announce'); a.textContent = '';
  const add = (c, t) => { if (!t) return; const d = document.createElement('div'); d.className = c; d.textContent = t; a.appendChild(d); };
  add('big', big); add('mid', mid); add('sm', sm);
  a.classList.remove('show'); void a.offsetWidth; a.classList.add('show');
  annT = dur || 2.5;
}
function showPun(t) { const p = $('pun'); p.textContent = t; p.classList.remove('show'); void p.offsetWidth; p.classList.add('show'); sfx.pun(); }
function toast(t) { $('toast').textContent = t; toastT = 2.2; toastOn = true; }

/* ---------------- title / attract mode ---------------- */
const TERM = [
  ['> BOOT NORTHPOLE_OS v24.12 ............ OK', 0], ['> LOAD santa_workshop/lab/experiment_7.exe', 0],
  ['> CLONE SUBJECT  G.R.I.N.C.H. ...... STABLE', 0], ['> CLONE SUBJECT  G.R.I.N.C.H. ...... UNSTABLE', 1],
  ['> GRINCH COUNT: 1 > 2 > 4 > 8 > 16 > 4,294,967,296', 1], ['> !! INTEGER OVERFLOW IN CHRISTMAS SPIRIT !!', 1],
  ['> ELVES REMAINING: 1', 0], ['> PRESS START TO SAVE CHRISTMAS_', 0]
];
let termI = 0, termC = 0, termAcc = 0;
function updTerm(dt) {
  if (termI >= TERM.length) return;
  termAcc += dt;
  while (termAcc > 0.022 && termI < TERM.length) {
    termAcc -= 0.022; termC++;
    if (termC > TERM[termI][0].length) { termI++; termC = 0; termAcc -= 0.25; }
  }
  const el = $('term'); el.textContent = '';
  for (let i = 0; i <= Math.min(termI, TERM.length - 1); i++) {
    const s = document.createElement('div'); if (TERM[i][1]) s.className = 'r';
    s.textContent = i < termI ? TERM[i][0] : TERM[i][0].slice(0, termC) + (Math.floor(performance.now() / 300) % 2 ? '█' : '');
    el.appendChild(s);
  }
}
function enterTitle() {
  hideOverlays();
  G.mode = 'title';
  clearWorld(); buildLevel(0);
  for (let k = 0; k < 60; k++) spawnRing(pick(['grunt', 'grunt', 'runner', 'brute', 'bloater']), 0, 0, 14, 40, { instant: true, quiet: true });
  player.visible = false; laser.visible = false; pRing.visible = false; pShadow.visible = false; auraRing.visible = false;
  $('hud').classList.add('hide'); $('cross').classList.add('hide'); $('touch').classList.add('hide');
  $('title').classList.remove('hide');
  P.dead = false;
  M.layer = 0; M.tempo = 0.21; M.on = true; M.major = false;
  if (A.ctx) ambApply();
  renderTitle();
}
function renderTitle() {
  const sel = $('lvlsel'); sel.textContent = '';
  if (prog.unlocked > 1) {
    LV.forEach((lv, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'alt';
      b.textContent = `${i + 1} · ${lv.name}`; b.disabled = i + 1 > prog.unlocked;
      b.addEventListener('click', () => { G.run = { kills: 0, time: 0 }; G.bestCombo = 0; G.lastHundred = 0; startLevel(i, defaultCarry(i)); });
      sel.appendChild(b);
    });
  }
  const sv = G.saved;
  $('bCont').classList.toggle('hide', !(sv && sv.carry && sv.lvl >= 0));
  if (sv && sv.carry) $('bCont').textContent = `CONTINUE · LEVEL ${sv.lvl + 1}`;
  $('best').textContent = prog.best ? `Best run: ${prog.best.toLocaleString()} Grinches slain · best combo ${prog.bestCombo}${prog.wins ? ' · Christmas saved ×' + prog.wins : ''}` : '';
}
function attract(dt) {
  G.attractT += dt; G.t += dt;
  const t = G.attractT;
  P.x = Math.cos(t * 0.35) * 12; P.z = Math.sin(t * 0.35) * 12;
  gridBuild(); updEnemies(dt);
  if (enemies.length < 70) spawnRing(pick(['grunt', 'grunt', 'runner', 'bloater', 'brute']), 0, 0, 30, 44, { quiet: true });
  if (Math.random() < dt * 1.6) {
    const e = pick(enemies);
    if (e && !e.dead) { if (Math.random() < 0.35) boom(e.x, e.z, 4, 100, { kind: Math.random() < 0.5 ? 'toxic' : 'fire', conf: Math.random() < 0.5 }); else killEnemy(e, rand(-1, 1), rand(-1, 1)); }
  }
  updExplosions(dt); compactEnemies();
  const Rr = arena.R || 60, ca = 1.15 + t * 0.012, cr = Rr - 5.2 + Math.sin(t * 0.13) * 0.6, la = ca + 0.36;
  camera.position.set(Math.cos(ca) * cr, 1.9 + Math.sin(t * 0.21) * 0.25, Math.sin(ca) * cr);
  viewFocus.set(Math.cos(la) * (Rr - 11), 3.4 + Math.sin(t * 0.17) * 0.4, Math.sin(la) * (Rr - 11));
  camera.lookAt(viewFocus); camera.updateMatrixWorld();
  dofFocus = camera.position.distanceTo(viewFocus);
  setFov(48);
}

/* ---------------- HUD ---------------- */
const hc = {};
const setT = (id, v) => { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } };
const setW = (id, v) => { v = Math.round(clamp(v, 0, 1) * 500) / 500; if (hc[id] !== v) { hc[id] = v; $(id).style.transform = `scaleX(${v})`; } };
const mm = $('minimap'), mctx = mm.getContext('2d');
const marks = $('marks'), markEls = [];
// red arcs around the crosshair for Grinches close behind or beside you
const threatEl = $('threat'), thr = [];
for (let i = 0; i < 8; i++) { const d = document.createElement('i'); d.style.transform = `rotate(${i * 45}deg)`; threatEl.appendChild(d); thr.push({ el: d, v: 0, hit: 0, o: -1 }); }
function sectorOf(x, z) { const vx = x - P.x, vz = z - P.z, fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw); const rel = Math.atan2(vx * -fz + vz * fx, vx * fx + vz * fz); return ((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8; }
function threatHit(x, z) { thr[sectorOf(x, z)].hit = 1; }
function updThreat(dt) {
  for (const t of thr) t.v = 0;
  if (G.mode === 'play' && !P.dead) {
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]; if (e.dead || e.spawn < 1) continue;
      const vx = e.x - P.x, vz = e.z - P.z; if (vx * vx + vz * vz > 72) continue;
      const d = Math.hypot(vx, vz), ahead = (vx * fx + vz * fz) / (d || 1); if (ahead > 0.6) continue;
      const t = thr[sectorOf(e.x, e.z)]; t.v = Math.max(t.v, (1 - d / 8.5) * 0.75);
    }
  }
  for (const t of thr) { t.hit = Math.max(0, t.hit - dt * 1.8); const o = Math.round(Math.min(1, Math.max(t.v, t.hit)) * 20) / 20; if (o !== t.o) { t.o = o; t.el.style.opacity = o; } }
}
let hitT = 0;
function hitMark() { hitT = 0.09; cross.classList.add('hit'); }
function updHUD(dt) {
  const mh = maxHp();
  setW('hpfill', P.hp / mh); setT('hptxt', `${Math.ceil(Math.max(0, P.hp))} / ${mh}`);
  $('hpbox').classList.toggle('low', P.hp < mh * 0.3 && !P.dead);
  setW('dashfill', P.dashCd > 0 ? 1 - P.dashCd / (1.1 * Math.pow(0.72, P.perks.boots | 0)) : 1);
  setT('kills', G.run.kills.toLocaleString());
  setT('combo', G.combo >= 5 ? `COMBO ×${G.combo}` : '');
  const out = P.ammo <= 0;
  setT('wepname', out ? SNOWBALL.name : WEP[P.wl].name + (P.wl > 1 ? ` · MK${P.wl}` : ''));
  setT('ammo', out ? '∞ SNOW' : `${P.ammo} CANES`);
  $('ammo').classList.toggle('out', out);
  setT('presents', `PRESENTS ×${P.presents}`);
  setW('xpfill', G.xp / xpFor(G.xpLvl)); setT('xplvl', `ELF LV ${G.xpLvl}`);
  const lv = LV[L.idx];
  if (lv.goal === 'kills') { setT('objtxt', `Kill ${lv.target} Grinches · ${Math.min(L.kills, lv.target)}/${lv.target}`); setW('objfill', L.kills / lv.target); }
  else if (lv.goal === 'machines') { const left = machines.filter(m => m.alive).length; setT('objtxt', `Cloning machines left: ${left}/4`); setW('objfill', (4 - left) / 4); }
  else if (!boss) { const rem = Math.max(0, lv.survive - L.t); setT('objtxt', L.warned ? 'Something is coming…' : `Survive ${fmtT(rem)}`); setW('objfill', L.t / lv.survive); }
  else { setT('objtxt', boss.st === 'dead' ? 'MUTANT DESTROYED' : 'Kill the mutant Grinch'); setW('objfill', 1 - Math.max(0, boss.hp) / boss.maxHp); }
  annT -= dt; if (annT <= 0 && $('announce').firstChild) $('announce').textContent = '';
  toastT -= dt; if (toastT <= 0 && toastOn) { $('toast').textContent = ''; toastOn = false; }
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) cross.classList.remove('hit'); }
  updThreat(dt);
  // edge markers for objectives
  const tg = [];
  for (const m of machines) if (m.alive) tg.push([m.x, m.z, 0]);
  if (boss && boss.st !== 'dead' && boss.st !== 'rise') tg.push([boss.x, boss.z, 0]);
  for (const e of enemies) if (e.golden && !e.dead) tg.push([e.x, e.z, 1]);
  while (markEls.length < tg.length) { const d = document.createElement('div'); d.className = 'mk'; marks.appendChild(d); markEls.push(d); }
  markEls.forEach((el, i) => {
    const t = tg[i]; if (!t) { el.style.display = 'none'; return; }
    _v.set(t[0], 2.5, t[1]).applyMatrix4(camera.matrixWorldInverse);
    if (_v.z < -0.5) { _v.applyMatrix4(camera.projectionMatrix); if (Math.abs(_v.x) < 0.92 && Math.abs(_v.y) < 0.88) { el.style.display = 'none'; return; } }
    else { _v.set(_v.x, Math.min(_v.y, -Math.abs(_v.x) * 0.2) - 0.5, 0); const l = Math.hypot(_v.x, _v.y) || 1; _v.x = _v.x / l * 3; _v.y = _v.y / l * 3; }
    const ang = Math.atan2(_v.x, _v.y), m = Math.max(Math.abs(_v.x) / 0.9, Math.abs(_v.y) / 0.72);
    const sx = (_v.x / m * 0.5 + 0.5) * W, sy = (-_v.y / m * 0.5 + 0.5) * H;
    el.style.display = 'block'; el.className = t[2] ? 'mk gold' : 'mk';
    el.style.transform = `translate(${sx}px,${sy}px) rotate(${ang}rad)`;
  });
}
let mmT = 0;
function drawMinimap(dt) {
  mmT -= dt; if (mmT > 0) return; mmT = 0.06;
  const S = 150, view = 40, k = S / (view * 2), mk = mapCanvas.width / (mapExt * 2);
  mctx.save(); mctx.clearRect(0, 0, S, S);
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2, 0, TAU); mctx.clip();
  mctx.fillStyle = '#000'; mctx.fillRect(0, 0, S, S);
  mctx.translate(S / 2, S / 2); mctx.rotate(-Math.PI / 2 - Math.atan2(Math.cos(cam.yaw), Math.sin(cam.yaw))); mctx.translate(-S / 2, -S / 2);
  mctx.drawImage(mapCanvas, (P.x - view * 1.5 + mapExt) * mk, (P.z - view * 1.5 + mapExt) * mk, view * 3 * mk, view * 3 * mk, -S / 4, -S / 4, S * 1.5, S * 1.5);
  const tx = x => (x - P.x + view) * k, tz = z => (z - P.z + view) * k;
  mctx.fillStyle = '#7dff2e';
  for (const e of enemies) { if (e.dead) continue; const x = tx(e.x), y = tz(e.z); if (x < 0 || y < 0 || x > S || y > S) continue; const s = e.s > 1.5 ? 3 : 2; mctx.fillRect(x - 1, y - 1, s, s); }
  for (const p of pickups) { mctx.fillStyle = p.type === 'hp' ? '#ff5a6a' : p.type === 'up' ? '#ffd23a' : p.type === 'bomb' ? '#5a8aff' : '#fff'; mctx.fillRect(tx(p.x) - 2, tz(p.z) - 2, 4, 4); }
  mctx.fillStyle = '#ff2340';
  for (const m of machines) if (m.alive) mctx.fillRect(tx(m.x) - 5, tz(m.z) - 5, 10, 10);
  if (boss && boss.st !== 'dead') { mctx.beginPath(); mctx.arc(tx(boss.x), tz(boss.z), 7, 0, TAU); mctx.fill(); }
  mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.translate(S / 2, S / 2);
  mctx.fillStyle = 'rgba(255,230,180,.14)'; mctx.beginPath(); mctx.moveTo(0, 0); mctx.arc(0, 0, S / 2, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); mctx.closePath(); mctx.fill();
  mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.moveTo(0, -6); mctx.lineTo(4.5, 5); mctx.lineTo(-4.5, 5); mctx.closePath(); mctx.fill();
  mctx.restore();
}

/* ---------------- input ---------------- */
addEventListener('keydown', e => {
  audioInit();
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  if (G.mode === 'perk' && ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].includes(e.code)) { choosePerk(+e.code.slice(-1) - 1); return; }
  if (lookBox && /^(Digit|Numpad)[0-5]$/.test(e.code)) { setLook(+e.code.slice(-1)); return; }
  if (lookBox && (e.code === 'BracketRight' || e.code === 'BracketLeft')) { setLook((lookI + (e.code === 'BracketRight' ? 1 : LOOKS.length - 1)) % LOOKS.length); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (G.mode === 'play') pause(); else if (G.mode === 'pause' && performance.now() - (G.pauseAt || 0) > 350) resume(); return; }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (G.mode === 'play') {
    if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'KeyQ') throwPresent();
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') dash();
  }
  if (G.mode === 'title' && e.code === 'Enter' && !$('bStart').disabled && document.activeElement === document.body) $('bStart').click();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
const cross = $('cross');
const SENS = 0.0023;
addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return;
  if (ptr.locked) {
    if (G.mode === 'play' && !P.dead) { cam.yaw -= (e.movementX || 0) * SENS; cam.pitch = clamp(cam.pitch + (e.movementY || 0) * SENS, -0.32, 0.8); }
    return;
  }
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.nx = e.clientX / W * 2 - 1; mouse.ny = -(e.clientY / H) * 2 + 1; mouse.moved = true;
  cross.style.transform = `translate(${e.clientX - W / 2}px,${e.clientY - H / 2}px)`;
});
function wantLock() {
  if (touchDev || ptr.locked || !canvas.requestPointerLock || performance.now() - ptr.err < 1200) return;
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { ptr.err = performance.now(); }); } catch (e) { ptr.err = performance.now(); }
}
function dropLock() { if (ptr.locked && document.exitPointerLock) document.exitPointerLock(); }
document.addEventListener('pointerlockchange', () => {
  ptr.locked = document.pointerLockElement === canvas;
  if (ptr.locked) cross.style.transform = '';
  else if (G.mode === 'play') pause();
  $('lockhint').classList.toggle('hide', ptr.locked || G.mode !== 'play' || touchDev);
});
document.addEventListener('pointerlockerror', () => { ptr.err = performance.now(); $('lockhint').classList.toggle('hide', G.mode !== 'play' || touchDev); });
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') return;
  audioInit();
  if (!ptr.locked) { mouse.nx = e.clientX / W * 2 - 1; mouse.ny = -(e.clientY / H) * 2 + 1; mouse.moved = true; }
  if (G.mode === 'play') wantLock();
  if (e.button === 0) mouse.down = true;
  if (e.button === 2) throwPresent();
});
addEventListener('pointerup', e => { if (e.pointerType !== 'touch' && e.button === 0) mouse.down = false; });
addEventListener('contextmenu', e => { if (G.mode === 'play' || e.target === canvas) e.preventDefault(); });
// touch: left half = move stick, right half = aim + fire stick
const touchEl = $('touch'), stL = $('stL'), stR = $('stR');
function stickPos(el, s, x, y) { el.style.left = s.ox + 'px'; el.style.top = s.oy + 'px'; el.firstChild.style.transform = `translate(${x}px,${y}px)`; }
touchEl.addEventListener('touchstart', e => {
  audioInit();
  for (const t of e.changedTouches) {
    if (t.target.closest && t.target.closest('button')) continue;
    if (t.clientX < W / 2 && tL.id === null) { tL.id = t.identifier; tL.ox = t.clientX; tL.oy = t.clientY; tL.vx = tL.vy = 0; stL.classList.remove('hide'); stickPos(stL, tL, 0, 0); }
    else if (t.clientX >= W / 2 && tR.id === null) { tR.id = t.identifier; tR.ox = t.clientX; tR.oy = t.clientY; tR.vx = tR.vy = 0; tR.on = true; stR.classList.remove('hide'); stickPos(stR, tR, 0, 0); }
  }
  e.preventDefault();
}, { passive: false });
touchEl.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    for (const s of [tL, tR]) {
      if (s.id !== t.identifier) continue;
      let dx = t.clientX - s.ox, dy = t.clientY - s.oy; const l = Math.hypot(dx, dy), mx = 55;
      if (l > mx) { dx = dx / l * mx; dy = dy / l * mx; }
      s.vx = dx / mx; s.vy = dy / mx;
      stickPos(s === tL ? stL : stR, s, dx, dy);
    }
  }
  e.preventDefault();
}, { passive: false });
const touchEnd = e => {
  for (const t of e.changedTouches) {
    if (tL.id === t.identifier) { tL.id = null; tL.vx = tL.vy = 0; stL.classList.add('hide'); }
    if (tR.id === t.identifier) { tR.id = null; tR.on = false; stR.classList.add('hide'); }
  }
};
touchEl.addEventListener('touchend', touchEnd); touchEl.addEventListener('touchcancel', touchEnd);
$('tBomb').addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); audioInit(); throwPresent(); }, { passive: false });
$('tDash').addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); audioInit(); dash(); }, { passive: false });
$('tBomb').addEventListener('click', throwPresent); $('tDash').addEventListener('click', dash);
$('tpause').addEventListener('click', pause);

// buttons
$('bStart').addEventListener('click', () => { audioInit(); G.run = { kills: 0, time: 0 }; G.bestCombo = 0; G.lastHundred = 0; G.saved = null; startLevel(0, defaultCarry(0)); });
$('bCont').addEventListener('click', () => { const s = G.saved; if (!s) return; G.run = s.run || { kills: 0, time: 0 }; G.bestCombo = s.bestCombo || 0; G.lastHundred = Math.floor(G.run.kills / 100); startLevel(s.lvl, s.carry); });
$('bResume').addEventListener('click', resume);
$('bQuit').addEventListener('click', () => { saveProg(); G.saved = L ? { lvl: L.idx, carry: G.carry, run: G.run, bestCombo: G.bestCombo } : null; enterTitle(); });
$('bMute').addEventListener('click', toggleMute);
$('bNext').addEventListener('click', () => startLevel(G.nextLvl, G.nextCarry));
$('bRetry').addEventListener('click', () => startLevel(L.idx, G.carry));
$('bMenu').addEventListener('click', () => { G.saved = { lvl: L.idx, carry: G.carry, run: G.run, bestCombo: G.bestCombo }; enterTitle(); });
$('bAgain').addEventListener('click', () => { G.run = { kills: 0, time: 0 }; G.bestCombo = 0; G.lastHundred = 0; G.saved = null; startLevel(0, defaultCarry(0)); });
$('bWinMenu').addEventListener('click', () => { G.saved = null; enterTitle(); });

/* ---------------- audio: a synthesized orchestra, ambience and positional effects ---------------- */
const A = { ctx: null, master: null, sfx: null, mus: null, amb: null, rev: null, wet: null, dist: null, nb: null, bn: null, vibG: null, ambN: null, ambT: 0, last: {} };
const MV = 0.8;
function audioGraph(c) {
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.22; comp.connect(c.destination);
  A.master = c.createGain(); A.master.gain.value = G.muted ? 0 : MV; A.master.connect(comp);
  // concert-hall reverb from a generated impulse response that darkens as it decays
  const sr = c.sampleRate, len = Math.floor(sr * 3.4), ir = c.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let y = 0;
    for (let i = 0; i < len; i++) { const tt = i / sr, k = 0.5 * Math.exp(-tt * 1.6) + 0.035; y += ((Math.random() * 2 - 1) - y) * k; d[i] = tt < 0.022 ? 0 : y * Math.pow(1 - i / len, 2.4) * (2.2 - k * 2); }
  }
  const conv = c.createConvolver(); conv.buffer = ir; const rvo = c.createGain(); rvo.gain.value = 0.55; conv.connect(rvo); rvo.connect(A.master);
  A.rev = c.createGain(); A.rev.connect(conv);
  const bus = (v, send) => { const g = c.createGain(); g.gain.value = v; g.connect(A.master); const s = c.createGain(); s.gain.value = send; g.connect(s); s.connect(A.rev); return g; };
  A.mus = bus(0.7, 0.5); A.sfx = bus(0.9, 0.14); A.amb = bus(0.6, 0.3);
  A.wet = c.createGain(); A.wet.gain.value = 0.7; A.wet.connect(A.rev);
  const sh = c.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) cv[i] = Math.tanh((i / 512 - 1) * 2.6); sh.curve = cv;
  const shg = c.createGain(); shg.gain.value = 0.55; sh.connect(shg); shg.connect(A.mus); shg.connect(A.wet); A.dist = sh;
  A.nb = c.createBuffer(1, sr, sr); const d = A.nb.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1;
  A.bn = c.createBuffer(1, sr * 4, sr); const b = A.bn.getChannelData(0); let br = 0;
  for (let i = 0; i < b.length; i++) { br = (br + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = br * 3.5; }
  const drift = b[b.length - 1] - b[0]; for (let i = 0; i < b.length; i++) b[i] -= drift * i / b.length;
  const vib = c.createOscillator(); vib.frequency.value = 5.1; A.vibG = c.createGain(); A.vibG.gain.value = 9; vib.connect(A.vibG); vib.start();
}
function audioInit() {
  if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {}); return; }
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = A.ctx = new C();
    audioGraph(c); ambBuild();
    if (c.state === 'suspended') c.resume().catch(() => {});
  } catch (e) { A.ctx = null; }
}
function envG(g, t, a, d, v) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function osc(type, f0, f1, dur, vol, dest, t, a) {
  const c = A.ctx; t = t || c.currentTime; a = a || 0.004;
  const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + dur);
  envG(g, t, a, dur, vol); o.connect(g); g.connect(dest || A.sfx); o.start(t); o.stop(t + a + dur + 0.05);
}
function noi(dur, vol, ft, f0, f1, dest, t, q) {
  const c = A.ctx; t = t || c.currentTime;
  const s = c.createBufferSource(); s.buffer = A.nb; const f = c.createBiquadFilter(); f.type = ft; f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = q || 1;
  const g = c.createGain(); envG(g, t, 0.003, dur, vol); s.connect(f); f.connect(g); g.connect(dest || A.sfx);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function can(n, gap) { if (!A.ctx) return false; const t = A.ctx.currentTime; if ((A.last[n] || -1) > t - gap) return false; A.last[n] = t; return true; }
function route(g, pan, dest) {
  if (pan && A.ctx.createStereoPanner) { const p = A.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest); } else g.connect(dest);
}
// a sound at a world position: panned by where it is relative to the camera, quieter with distance
function at(x, z, v) {
  if (x === undefined || !A.ctx.createStereoPanner) return A.sfx;
  const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz), fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
  const p = A.ctx.createStereoPanner(); p.pan.value = clamp((dx * -fz + dz * fx) / (d + 3), -0.85, 0.85);
  const g = A.ctx.createGain(); g.gain.value = (v || 1) / (1 + d / 15); p.connect(g); g.connect(A.sfx); return p;
}
const sfx = {
  shoot() { if (!can('sh', 0.05)) return; const t = A.ctx.currentTime; noi(0.07, 0.16, 'bandpass', 2400, 500, null, t, 0.9); osc('sine', 170, 55, 0.07, 0.2, null, t, 0.002); noi(0.012, 0.06, 'highpass', 6000, 0, null, t); },
  snow() { if (!can('sn', 0.1)) return; noi(0.1, 0.13, 'lowpass', 1100, 220); osc('sine', 140, 70, 0.06, 0.08); },
  hit(x, z) { if (!can('hit', 0.04)) return; const d = at(x, z, 1.2); noi(0.05, 0.1, 'bandpass', rand(700, 1100), 300, d, 0, 1.4); osc('sine', rand(220, 280), 90, 0.05, 0.07, d); },
  splat(x, z) { if (!can('sp', 0.045)) return; const d = at(x, z, 1.1); noi(0.2, 0.17, 'lowpass', rand(1400, 2200), 160, d); osc('sine', rand(150, 210), 45, 0.16, 0.12, d); if (Math.random() < 0.3) osc('sawtooth', rand(150, 190), 70, 0.22, 0.03, d, 0, 0.02); },
  boom(big, x, z) {
    if (!can('bm', 0.08)) return; const d = at(x, z, big ? 1.4 : 1), t = A.ctx.currentTime;
    noi(big ? 1.8 : 0.9, big ? 0.7 : 0.45, 'lowpass', big ? 2600 : 1800, 45, d, t); osc('sine', 85, 24, big ? 1.4 : 0.7, big ? 0.7 : 0.45, d, t, 0.006);
    noi(big ? 0.6 : 0.3, big ? 0.16 : 0.1, 'highpass', 2500, 900, d, t + 0.03);
  },
  pickup() { if (!can('pk', 0.05)) return; const t = A.ctx.currentTime; [76, 83, 88].forEach((m, i) => bell(m, t + i * 0.055, 0.07, 0, A.sfx)); },
  hurt() { if (!can('hu', 0.12)) return; osc('sine', 130, 55, 0.22, 0.32); noi(0.2, 0.16, 'bandpass', 700, 260, null, 0, 1.2); },
  dash() { if (!can('da', 0.1)) return; noi(0.28, 0.15, 'bandpass', 400, 2600, null, 0, 1.2); },
  throwp() { if (!can('th', 0.1)) return; noi(0.2, 0.08, 'bandpass', 600, 1800, null, 0, 2); },
  level() { if (!can('lv', 0.2)) return; const t = A.ctx.currentTime; [67, 71, 74, 79].forEach((m, i) => brass(m, t + i * 0.07, 0.7, 0.03, (i - 1.5) * 0.25, 2400, A.sfx)); },
  roar(x, z) {
    if (!can('ro', 0.6)) return; const d = at(x === undefined && boss ? boss.x : x, z === undefined && boss ? boss.z : z, 1.6), t = A.ctx.currentTime;
    for (const [f, v] of [[78, 0.3], [83, 0.24], [117, 0.12]]) osc('sawtooth', f, f * 0.45, 1.7, v, d, t, 0.12);
    noi(1.6, 0.3, 'bandpass', 500, 140, d, t, 1.5); taiko(t, 0.5, 0.6, d);
  },
  alarm() { if (!can('al', 0.9)) return; const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 1400; o.frequency.setValueAtTime(420, t); o.frequency.linearRampToValueAtTime(760, t + 0.45); o.frequency.linearRampToValueAtTime(420, t + 0.9); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.045, t + 0.05); g.gain.setTargetAtTime(0.0001, t + 0.8, 0.06); o.connect(f); f.connect(g); g.connect(A.sfx); o.start(t); o.stop(t + 1.2); },
  clone(x, z) { if (!can('cl', 0.25)) return; const d = at(x, z); osc('sine', 160, 520, 0.3, 0.06, d); noi(0.3, 0.05, 'bandpass', 900, 2600, d, 0, 4); },
  spit(x, z) { if (!can('spi', 0.2)) return; noi(0.3, 0.2, 'bandpass', 380, 1400, at(x, z, 1.3), 0, 2.5); },
  pun() { if (!can('pu', 0.3)) return; const t = A.ctx.currentTime; [79, 83, 86, 91].forEach((m, i) => bell(m, t + i * 0.05, 0.05, (i - 1.5) * 0.3, A.sfx)); },
  step() { if (!can('st', 0.16)) return; const lab = L && L.idx === 1; noi(lab ? 0.05 : 0.09, lab ? 0.06 : 0.05, lab ? 'bandpass' : 'highpass', lab ? 900 : rand(1500, 2400), lab ? 300 : 0, null, 0, lab ? 1.5 : 0.8); },
  sting() { if (!A.ctx) return; const t = A.ctx.currentTime + 0.05; braam(31, t, 2.6, 0.24); taiko(t, 0.9, 0.55); crash(t, 0.06); }
};
function toggleMute() {
  G.muted = !G.muted; if (A.master) A.master.gain.value = G.muted ? 0 : MV;
  $('bMute').textContent = G.muted ? 'SOUND: OFF' : 'SOUND: ON'; toast(G.muted ? 'SOUND OFF' : 'SOUND ON');
}

/* instruments */
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function strings(m, t, dur, vol, pan, bright, dest) { // short bowed notes: three detuned saws through a closing filter
  const c = A.ctx, f = mtof(m), g = c.createGain(), lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.7; lp.frequency.setValueAtTime(bright * 1.8, t); lp.frequency.exponentialRampToValueAtTime(bright * 0.6, t + dur + 0.1);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.setTargetAtTime(vol * 0.4, t + 0.014, dur * 0.4); g.gain.setTargetAtTime(0.0001, t + dur, 0.06);
  for (const dt of [-9, 1, 10]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + dur + 0.4); }
  lp.connect(g); route(g, pan, dest || A.mus);
}
function lowStr(m, t, dur, vol, cut, a) { // cellos and basses
  const c = A.ctx, f = mtof(m), g = c.createGain(), lp = c.createBiquadFilter(); a = a || 0.012;
  lp.type = 'lowpass'; lp.Q.value = 1; lp.frequency.setValueAtTime(cut * 1.6, t); lp.frequency.setTargetAtTime(cut, t + a, 0.08);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.setTargetAtTime(vol * 0.55, t + a, Math.max(0.05, dur * 0.4)); g.gain.setTargetAtTime(0.0001, t + dur, 0.08);
  for (const [r, dt] of [[1, -6], [1, 6], [0.5, 0]]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * r; o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + dur + 0.5); }
  lp.connect(g); g.connect(A.mus);
}
function brass(m, t, dur, vol, pan, bright, dest) { // horns and trombones: the filter opens as the note swells
  const c = A.ctx, f = mtof(m), g = c.createGain(), lp = c.createBiquadFilter(), at = Math.min(0.45, dur * 0.3);
  lp.type = 'lowpass'; lp.Q.value = 1.4; lp.frequency.setValueAtTime(160, t); lp.frequency.linearRampToValueAtTime(bright, t + at); lp.frequency.setTargetAtTime(bright * 0.55, t + at, dur * 0.5);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + at); g.gain.setTargetAtTime(vol * 0.7, t + at, dur * 0.5); g.gain.setTargetAtTime(0.0001, t + dur, 0.16);
  for (const dt of [-8, -2, 3, 9]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + dur + 0.9); }
  lp.connect(g); route(g, pan, dest || A.mus);
}
function braam(m, t, dur, vol) { // the huge low brass hit of a trailer
  const c = A.ctx, g = c.createGain(), lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 2; lp.frequency.setValueAtTime(140, t); lp.frequency.exponentialRampToValueAtTime(1500, t + 0.18); lp.frequency.exponentialRampToValueAtTime(240, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.06); g.gain.setTargetAtTime(vol * 0.5, t + 0.1, dur * 0.4); g.gain.setTargetAtTime(0.0001, t + dur * 0.8, dur * 0.15);
  for (const [r, dt] of [[1, -10], [1, 10], [1.5, 0], [2, -5], [2, 6]]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m) * r; o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + dur + 0.5); }
  lp.connect(g); g.connect(A.dist);
}
function choir(m, t, dur, vol, pan) { // "aah": saws through vowel formants, with vibrato
  const c = A.ctx, f = mtof(m), g = c.createGain(), mix = c.createGain(); mix.gain.value = 1;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.9, dur * 0.35)); g.gain.setTargetAtTime(0.0001, t + dur * 0.82, dur * 0.12);
  for (const [fr, q, v] of [[730, 6, 1], [1090, 8, 0.7], [2440, 10, 0.25], [400, 0.8, 0.12]]) { const bp = c.createBiquadFilter(); bp.type = fr === 400 ? 'lowpass' : 'bandpass'; bp.frequency.value = fr; bp.Q.value = q; const bg = c.createGain(); bg.gain.value = v; mix.connect(bp); bp.connect(bg); bg.connect(g); }
  for (const dt of [-13, -3, 5, 14]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; A.vibG.connect(o.detune); o.connect(mix); o.start(t); o.stop(t + dur + 0.6); }
  route(g, pan, A.mus); g.connect(A.wet);
}
function bell(m, t, vol, pan, dest) { // celesta and church bells: inharmonic partials, fast decay
  const c = A.ctx, f = mtof(m), g = c.createGain(); g.gain.value = 1;
  for (const [r, v, d] of [[1, 1, 1.5], [2, 0.3, 0.9], [2.76, 0.32, 0.55], [5.4, 0.12, 0.25]]) { const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.value = f * r; og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(vol * v, t + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(og); og.connect(g); o.start(t); o.stop(t + d + 0.05); }
  route(g, pan, dest || A.mus);
}
function taiko(t, vol, pitch, dest) {
  const c = A.ctx, o = c.createOscillator(), g = c.createGain(); pitch = pitch || 1; dest = dest || A.mus;
  o.type = 'sine'; o.frequency.setValueAtTime(130 * pitch, t); o.frequency.exponentialRampToValueAtTime(46 * pitch, t + 0.22);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7 / Math.sqrt(pitch)); o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.9);
  noi(0.12, vol * 0.35, 'lowpass', 1200, 180, dest, t);
}
function timp(m, t, vol) {
  const c = A.ctx, f = mtof(m), g = c.createGain(); g.gain.value = 1;
  for (const [r, v, d] of [[1, 1, 1.6], [1.5, 0.45, 0.9], [1.98, 0.25, 0.6]]) { const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f * r * 1.02, t); o.frequency.exponentialRampToValueAtTime(f * r, t + 0.08); og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(vol * v, t + 0.005); og.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(og); og.connect(g); o.start(t); o.stop(t + d + 0.05); }
  g.connect(A.mus); g.connect(A.wet);
  noi(0.08, vol * 0.3, 'lowpass', 600, 150, A.mus, t);
}
function drum(t, vol) { noi(0.11, vol, 'bandpass', 1700, 700, A.mus, t, 0.8); osc('sine', 230, 160, 0.07, vol * 0.6, A.mus, t, 0.002); }
function shaker(t, vol) { noi(0.035, vol, 'highpass', 7500, 0, A.mus, t); }
function crash(t, vol) { noi(2.4, vol, 'highpass', 4200, 2600, A.mus, t); noi(1.6, vol * 0.6, 'bandpass', 7000, 5000, A.wet, t, 2); }
function swell(t, dur, vol) { // reversed cymbal leading into a downbeat
  const c = A.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = A.nb; s.loop = true; f.type = 'highpass'; f.frequency.setValueAtTime(2500, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur); g.gain.setTargetAtTime(0.0001, t + dur, 0.02); s.connect(f); f.connect(g); g.connect(A.mus); s.start(t); s.stop(t + dur + 0.2);
}

/* Score: an original arrangement on the public-domain "Shchedryk" (Carol of the Bells) ostinato.
   3/4 in G minor, six eighths a bar, four bars a phrase over a descending G–F–Eb–D bass.
   Layers: 0 title and menus, 1 combat, 2 intense, 3 boss. */
const M = { on: false, step: 0, next: 0, tempo: 0.21, layer: 0, major: false, prev: 0 };
const OST = [70, 0, 69, 70, 67, 0], BASS = [43, 41, 39, 38], BASS_MAJ = [43, 42, 40, 38];
const CH = [[55, 58, 62], [53, 58, 62], [51, 55, 58], [50, 54, 57]], CH_MAJ = [[55, 59, 62], [54, 59, 62], [52, 55, 59], [50, 54, 57]];
const HORN = [[62, 60, 58, 57], [55, 57, 58, 62]], HORN_MAJ = [[62, 59, 59, 57], [55, 57, 59, 62]];
const TAIKO = [[0.55, 0, 0, 0.38, 0, 0], [0.62, 0, 0.3, 0.48, 0.26, 0], [0.75, 0.32, 0.46, 0.66, 0.34, 0.48]];
function musicTick() {
  if (!A.ctx || A.ctx.state !== 'running') return;
  ambTick();
  if (!M.on) return;
  const ct = A.ctx.currentTime;
  if (M.next < ct) M.next = ct + 0.05;
  while (M.next < ct + 0.16) { playStep(M.step, M.next); M.next += M.tempo; M.step++; }
}
function musLayer() {
  let ly = M.layer;
  if (G.mode === 'play' && ly >= 1 && ly < 3 && enemies.length > 150) ly++;
  return ly;
}
function playStep(s, t) {
  const bar = Math.floor(s / 6) % 4, i = s % 6, ph = Math.floor(s / 24) % 8, tp = M.tempo, ly = musLayer();
  const mj = M.major, bass = (mj ? BASS_MAJ : BASS)[bar], ch = (mj ? CH_MAJ : CH)[bar];
  let n = OST[i]; if (mj && n === 70) n = 71;
  const down = bar === 0 && i === 0;
  if (ly > M.prev && ly >= 2 && i === 0) { braam(31, t, tp * 12, 0.2); crash(t, 0.05); }
  if (i === 0) M.prev = ly;
  if (ly === 0) {
    // title: bells ring the ostinato, the choir breathes the harmony, low strings hold the bass
    if (n) bell(n + (ph % 4 === 2 ? 12 : 0) + 12, t, 0.065, i === 3 ? 0.3 : -0.2);
    if (n && ph % 4 >= 2) strings(n, t, tp * 0.55, 0.024, 0.25, 1500);
    if (i === 0) { lowStr(bass, t, tp * 6.2, 0.045, 380, 0.35); for (const [k, m] of ch.entries()) choir(m + 12, t, tp * 6.6, 0.07, (k - 1) * 0.45); }
    if (down) timp(bass + 12, t, 0.18);
    if (ph % 4 === 3 && bar === 3 && i >= 3) timp(bass, t, 0.06 + (i - 3) * 0.03);
    return;
  }
  // strings: the ostinato, spiccato, climbing an octave in the last phrase of each four
  const lift = ph % 4 === 3 ? 12 : 0;
  if (n) {
    strings(n + lift, t, tp * 0.62, 0.05, -0.3, 2600);
    strings(n + lift - 12, t, tp * 0.62, 0.04, 0.3, 1700);
    if (ly >= 2) strings(n + lift + 12, t, tp * 0.5, 0.026, -0.5, 4200);
    if (ph % 4 === 0) bell(n + 24, t, 0.018, 0.4);
  }
  // low strings drive eighths on the bass
  lowStr(bass + 12, t, tp * 0.75, i === 0 || i === 3 ? 0.05 : 0.034, 620);
  if (i === 0) lowStr(bass, t, tp * 5.8, 0.045, 300, 0.03);
  // brass chords swell on each bar once the music builds; the horns sing the counter-melody on odd phrases
  const brassOn = ly >= 2 || ph % 4 >= 2;
  if (i === 0 && brassOn) for (const [k, m] of ch.entries()) brass(m, t, tp * 5.6, ly >= 3 ? 0.034 : 0.026, (k - 1) * 0.5, ly >= 3 ? 2200 : 1500);
  if (i === 0 && ph % 2 === 1) brass((mj ? HORN_MAJ : HORN)[(ph >> 1) & 1][bar], t, tp * 5.8, 0.05, 0.15, 1800);
  if (i === 0 && ly >= 3) brass(ch[0] + 12, t, tp * 2.8, 0.03, -0.2, 3200);
  // choir: on even phrases in combat, always when things get intense
  if (i === 0 && (ly >= 2 || ph % 2 === 0)) for (const [k, m] of ch.entries()) choir(m + 12, t, tp * 6.4, ly >= 2 ? 0.05 : 0.035, (k - 1) * 0.5);
  // percussion
  const tk = TAIKO[Math.min(2, ly - 1)][i]; if (tk) taiko(t, tk, i === 0 ? 0.9 : 1.05);
  if (ly >= 3 && i === 0) taiko(t, 0.5, 0.55);
  if (i === 0 && (ly >= 2 || bar === 0)) timp(bass + 12, t, ly >= 2 ? 0.16 : 0.12);
  if (i === 5 || (ly >= 2 && i === 2)) drum(t, ly >= 3 ? 0.12 : 0.08);
  shaker(t, i === 0 || i === 3 ? 0.03 : 0.016);
  if (bar === 3 && ph % 4 === 3 && i >= 3) { drum(t, 0.1); drum(t + tp / 2, 0.12); }
  if (bar === 3 && i === 0 && ph % 4 === 3) swell(t, tp * 6, 0.05);
  if (down && ph % 4 === 0) crash(t, ly >= 2 ? 0.06 : 0.04);
}

/* ambience: wind over the rooftops, a lab's electrical hum, fire, distant growls */
function ambBuild() {
  const c = A.ctx;
  const loop = (buf, type, f, q, lf, la) => {
    const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const bp = c.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q;
    const g = c.createGain(); g.gain.value = 0; s.connect(bp); bp.connect(g); g.connect(A.amb);
    const l = c.createOscillator(); l.frequency.value = lf; const lg = c.createGain(); lg.gain.value = la; l.connect(lg); lg.connect(bp.frequency); l.start(); s.start(); return g;
  };
  const wind = loop(A.bn, 'bandpass', 520, 0.6, 0.06, 300), gust = loop(A.nb, 'bandpass', 1300, 9, 0.04, 520), fire = loop(A.bn, 'lowpass', 260, 0.7, 0.3, 80);
  const hum = c.createGain(); hum.gain.value = 0; hum.connect(A.amb);
  for (const [f, v] of [[55, 0.5], [110, 0.28], [165, 0.1], [220, 0.05]]) { const o = c.createOscillator(); o.frequency.value = f; const g = c.createGain(); g.gain.value = v; o.connect(g); g.connect(hum); o.start(); }
  A.ambN = { wind, gust, fire, hum };
  ambApply();
}
function ambApply() {
  if (!A.ambN) return;
  const k = G.mode === 'title' || !L ? 0 : L.idx, t = A.ctx.currentTime, n = A.ambN;
  n.wind.gain.setTargetAtTime(k === 1 ? 0.04 : 0.5, t, 1);
  n.gust.gain.setTargetAtTime(k === 1 ? 0 : 0.035, t, 1);
  n.fire.gain.setTargetAtTime(k === 2 ? 0.5 : 0, t, 1);
  n.hum.gain.setTargetAtTime(k === 1 ? 0.07 : 0, t, 1);
}
function ambTick() {
  const c = A.ctx, t = c.currentTime;
  if (G.mode === 'play' && L && L.idx === 2 && Math.random() < 0.22) noi(rand(0.004, 0.018), rand(0.02, 0.07), 'highpass', rand(1800, 5200), 0, A.amb, t + rand(0, 0.03));
  if (t < A.ambT) return;
  A.ambT = t + rand(3.5, 8);
  if (G.mode !== 'play' && G.mode !== 'title') return;
  // a Grinch growls somewhere out of sight
  const a = rand(0, TAU), p = c.createStereoPanner ? c.createStereoPanner() : null, g = c.createGain(), bp = c.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = rand(320, 520); bp.Q.value = 3; g.gain.value = 1; bp.connect(g);
  if (p) { p.pan.value = Math.sin(a) * 0.8; g.connect(p); p.connect(A.amb); p.connect(A.wet); } else g.connect(A.amb);
  const f = rand(70, 105); osc('sawtooth', f, f * 0.6, rand(0.8, 1.4), 0.07, bp, t, 0.15); osc('sawtooth', f * 1.03, f * 0.58, rand(0.8, 1.4), 0.05, bp, t + 0.04, 0.15);
}

/* ---------------- frame graph: moon shadows, bloom, depth of field, composite ---------------- */
const _lx = new T.Vector3(), _ly = new T.Vector3(), _lz = new T.Vector3(), _up = new T.Vector3(0, 1, 0), _sc = new T.Vector3();
// the moon's shadow box follows the view, snapped to whole shadow texels so edges don't crawl
function updShadowCam() {
  const title = G.mode === 'title', ext = title ? 46 : 36, n = LK.shadow.size, sc = moon.shadow.camera;
  if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 260; sc.updateProjectionMatrix(); }
  const d = LK.moonDir; _lz.set(d[0], d[1], d[2]).normalize(); _lx.crossVectors(_up, _lz).normalize(); _ly.crossVectors(_lz, _lx);
  _sc.copy(viewFocus);
  _sc.y = 0;
  const ts = 2 * ext / n, u = _sc.dot(_lx), v = _sc.dot(_ly);
  _sc.addScaledVector(_lx, Math.round(u / ts) * ts - u).addScaledVector(_ly, Math.round(v / ts) * ts - v);
  moon.target.position.copy(_sc); moon.position.copy(_sc).addScaledVector(_lz, 120);
}
const viewFocus = new T.Vector3();
function renderFX() {
  updShadowCam();
  sky.position.copy(camera.position);
  renderer.setRenderTarget(FT.s); renderer.render(scene, camera);
  const B = LK.bloom;
  downPass(FT.s, FT.a1, B.th, B.knee);
  blurPass(FT.a1, FT.a2, B.sa, 0); blurPass(FT.a2, FT.a1, 0, B.sa);
  downPass(FT.a1, FT.b1, -1);
  blurPass(FT.b1, FT.b2, B.sb, 0); blurPass(FT.b2, FT.b1, 0, B.sb);
  blurPass(FT.b1, FT.b2, B.sb * 2, 0); blurPass(FT.b2, FT.b1, 0, B.sb * 2);
  if (FT.d1 && fxU.uDof.value > 0) { downPass(FT.s, FT.d1, -1); blurPass(FT.d1, FT.d2, 1.4, 0); blurPass(FT.d2, FT.d1, 0, 1.4); }
  fxU.tBA.value = FT.a1.texture; fxU.tBB.value = FT.b1.texture;
  fxU.sres.value.set(canvas.width, canvas.height); fxU.uFocus.value = dofFocus;
  pass(fxMat, null);
}
function setLook(i) {
  i = clamp(i | 0, 0, LOOKS.length - 1); lookI = i; LK = LOOKS[i];
  moon.castShadow = true;
  const n = LK.shadow.size;
  if (moon.shadow.mapSize.x !== n) { moon.shadow.mapSize.set(n, n); if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; } }
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.045;
  applyPost(); resize();
  document.body.dataset.look = LK.key;
  try { localStorage.setItem('grinchexe_q', LK.key); } catch (e) { /* storage may be blocked */ }
}
// automatic quality: if frames stay slow at HIGH, step the internal resolution down, then switch to FAST
const perf = { t: 0, n: 0, acc: 0, locked: false, settle: 3 };
function autoQuality(rdt) {
  if (perf.locked || document.hidden) return;
  if (perf.settle > 0) { perf.settle -= rdt; return; }
  if (rdt > 0.0499) return;
  perf.acc += rdt; perf.n++;
  if (perf.acc < 2.5) return;
  const avg = perf.acc / perf.n; perf.acc = 0; perf.n = 0;
  if (avg > 0.024) {
    if (qScale > 0.6) { qScale *= 0.8; resize(); }
    else if (lookI === 0) { qScale = 1; setLook(1); }
    else if (qScale > 0.45) { qScale *= 0.85; resize(); }
    perf.settle = 1.5;
  }
}

/* ---------------- main loop ---------------- */
function update(dt, rdt) {
  G.t += dt; L.t += dt; if (!L.done && !P.dead) G.run.time += dt;
  if (G.pendingPicks > 0 && !L.done && !P.dead && L.t > 1.4) { openPerks(); return; }
  updPlayer(dt);
  director(dt);
  gridBuild();
  updEnemies(dt);
  updBullets(dt);
  updPerks(dt);
  updThrown(dt);
  updExplosions(dt);
  updEOrbs(dt);
  updMachines(dt);
  updBoss(dt);
  updPickups(dt);
  levelLogic(dt);
  compactEnemies();
  G.comboT -= dt; if (G.comboT <= 0 && G.combo) { G.combo = 0; G.punIdx = 0; }
  updCamera(rdt);
  writePlayer();
  updHUD(rdt);
  drawMinimap(rdt);
}
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const rdt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  postU.time.value = (now / 1000) % 1000;
  snowMat.size = 0.1 * RH / (renderer.getPixelRatio() * H * Math.tan(camera.fov * Math.PI / 360));
  ptMaxU.value = 0.05 * RH;
  if (G.mode === 'play') {
    if (G.slowT > 0) { G.slowT -= rdt; G.timeScale = G.slowT > 0 ? G.slowScale : 1; }
    const dt = rdt * G.timeScale;
    update(dt, rdt);
    updParticles(dt); updFx(dt);
    updEnv(dt, G.t);
    updSnow(dt, camera.position.x, camera.position.z, G.t);
  } else if (G.mode === 'title') {
    attract(rdt);
    updParticles(rdt); updFx(rdt); updEnv(rdt, G.attractT);
    updSnow(rdt, camera.position.x, camera.position.z, G.attractT);
  } else if (G.mode === 'inter' || G.mode === 'over' || G.mode === 'win') {
    G.t += rdt; updParticles(rdt); updFx(rdt); updEnv(rdt, G.t); updSnow(rdt, camera.position.x, camera.position.z, G.t);
    if (G.mode === 'win' && Math.random() < rdt * 3) boom(P.x + rand(-16, 16), P.z + rand(-12, 8), 3, 0, { conf: true, small: true });
    updExplosions(rdt);
  }
  // decay screen effects
  FX.shake = Math.max(0, FX.shake - rdt * 1.8);
  FX.ab = Math.max(0, FX.ab - rdt * 0.03);
  FX.dmg = Math.max(0, FX.dmg - rdt * 2.2);
  postU.ab.value = 0.0005 + FX.ab * 0.25;
  postU.gl.value = 0;
  postU.dmg.value = Math.max(FX.dmg * 0.8, P.dead ? 0.4 : 0, G.mode === 'play' && P.hp < maxHp() * 0.3 ? 0.25 + Math.sin(now / 160) * 0.1 : 0);
  writeEnemies(); writeBullets();
  if (G.mode !== 'play') { oMesh.count = Math.min(eOrbs.length, OMAX); }
  musicTick();
  updLights(G.mode === 'title' ? G.attractT : G.t, viewFocus.x, viewFocus.z);
  fxU.uDof.value = G.mode === 'title' ? 0.55 : 0;
  autoQuality(rdt);
  renderFX();
}

/* ---------------- boot ---------------- */
function start(data) {
  if (data && data.save && data.save.carry && LV[data.save.lvl]) G.saved = data.save;
  const hq = (location.hash.match(/q=(\w+)/) || [])[1];
  if (hq) perf.locked = true;
  setLook(hq === 'lite' ? 1 : 0);
  enterTitle();
  $('bootmsg').classList.add('hide');
  $('bStart').disabled = false;
  if (!touchDev) $('bStart').focus({ preventScroll: true });
  requestAnimationFrame(loop);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => {
  let save = G.saved || null;
  if (L && (G.mode === 'play' || G.mode === 'pause' || G.mode === 'perk' || G.mode === 'over')) save = { lvl: L.idx, carry: G.carry, run: G.run, bestCombo: G.bestCombo };
  if (G.mode === 'inter' && G.nextCarry) save = { lvl: G.nextLvl, carry: G.nextCarry, run: G.run, bestCombo: G.bestCombo };
  return { save: save ? JSON.parse(JSON.stringify(save)) : null };
});
window.__grinch = { setLook: i => setLook(i), get look() { return LK.key; }, LOOKS, setQuality: (i, q) => { perf.locked = true; qScale = q || 1; setLook(i); }, get qScale() { return qScale; }, dbg: { audio: { A, M, audioGraph, playStep, ambBuild, ambApply, inst: { strings, lowStr, brass, braam, choir, bell, taiko, timp, drum, shaker, crash, swell }, sfx }, ptr, aim, fxU, get FT() { return FT; }, snow, sky, MAT, TX, pool, get LSRC() { return LSRC; }, moon, hemi, pLight, eMesh, glowBB, smokeBB, chunkMesh, LOOKS, ENV, envSetup, skyU, groundU, bbU, get LK() { return LK; } }, renderer, scene, camera, cam, spawnRing: (t, n, a, b) => { for (let k = 0; k < n; k++) spawnRing(t, P.x, P.z, a, b, { instant: true, quiet: true }); }, G, P, LV, get L() { return L; }, get boss() { return boss; }, get machines() { return machines; }, hurtBoss: d => hurtBoss(d), hurtMachine: (m, d) => hurtMachine(m, d), enemies, startLevel, defaultCarry, levelComplete, spawnBoss, killAll: () => { for (const e of enemies) killEnemy(e, 0, 0); } };
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
};
if (window.THREE) {
  try { boot(); }
  catch (err) { const b = document.getElementById('err'); b.classList.remove('hide'); b.textContent = 'Error: ' + err.message + '\n' + (err.stack || ''); }
} else {
  const m = document.getElementById('bootmsg');
  if (m) m.textContent = 'Could not load the 3D engine (Three.js). Check your connection and reload.';
}
}
