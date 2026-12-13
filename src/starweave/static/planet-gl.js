// Orbit's camera uses orthographic rays. Sphere and ring intersections are
// analytic, so even the silhouettes and shadows need no mesh or depth buffer.
// This module also ships verbatim in the self-contained HTML player.

const vertexSource = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const fragmentSource = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 color;
uniform sampler2D terrain;
uniform sampler2D detail;
uniform sampler2D stars;
uniform sampler2D bands;
uniform vec2 size;
uniform float radius;
uniform vec2 center;
uniform vec3 sun;
uniform vec2 roll;
uniform float sea;
uniform float clouds;
uniform float air;
uniform float time;
uniform int biome;
uniform bool rings;
uniform vec3 haze;
uniform vec3 deep;
uniform vec3 shelf;
uniform vec3 dry;
uniform vec3 wet;
uniform vec3 rock;
const int DESERT = 1;
const int ICE = 2;
const int VOLCANIC = 3;
const float TAU = 6.283185307;
const vec3 eye = vec3(0.,0.,1.);

// Return longitude/latitude in turns. Textures start at the north pole.
// Explicit LOD prevents a blurry vertical streak at the atan branch cut.
vec2 globeUV(vec3 point, vec3 north) {
  float y = dot(north, point);
  float z = dot(point.yz, vec2(-north.z, north.y));
  float lon = abs(z)+abs(point.x)<1.e-7 ? 0. : atan(point.x, z);
  return vec2(.5 + lon / TAU + center.x,
              .5 - asin(clamp(y,-1.,1.)) / (TAU * .5));
}

// Choose the mip level from the projected width of a radial texel.
// This removes moiré even on narrow or nearly edge-on rings.
vec4 ringProfile(float r, float pixel) {
  return textureLod(bands, vec2(r-1.,.5), log2(max(1.,pixel*2048.)));
}

vec3 ring(vec3 scene, vec3 pos, float r, vec3 north, float pixel) {
  vec4 dust = ringProfile(r, pixel);
  float opening = north.z;
  float incidence = dot(sun, north);
  float projection = dot(pos,sun);
  float d2 = r*r - projection*projection;
  float shadow = projection < 0. ? 1.-smoothstep(.89,1.1,d2) : 0.;
  float back = smoothstep(-.08,.08,opening*incidence);
  float illumination = .36 + .62 * sqrt(abs(incidence));
  illumination *= mix(.66,1.05,back) * (1.-.91*shadow);
  float opacity = dust.a * (1.22 - .27*abs(opening));
  return mix(scene, dust.rgb * illumination, min(1.,opacity));
}

float cover(float b) {
  float edge = .7 - (clouds-.5)*1.02;
  return smoothstep(edge, edge+.22, b) * smoothstep(0.,.10,clouds);
}

vec3 world(vec3 p, vec3 north, float day, float lit) {
  vec2 uv = globeUV(p, north);
  float latitude = abs(uv.y*2.-1.);
  float lod = max(0., log2(float(textureSize(terrain,0).x) / (TAU * radius * max(.1,p.z))));
  vec4 fields = textureLod(terrain,uv,lod);
  // Detail uses a separate azimuthal projection near the poles to avoid
  // pinching thousands of noise samples into the same point.
  vec2 coord = vec2(uv.x*2.,uv.y);
  float polar = smoothstep(.48,.77,latitude);
  vec2 cap = vec2(sin(TAU*uv.x),cos(TAU*uv.x))*(1.-latitude)*.5;
  vec4 noise = texture(detail, coord * 3.);
  vec4 fine = texture(detail, coord * 12. + .084*noise.rg);
  if (polar>0.) {
    noise = mix(noise,texture(detail,cap*3.),polar);
    fine = mix(fine,texture(detail,cap*12.+.084*noise.rg),polar);
  }
  float grain = .50*(noise.r-.5) + .32*(fine.g-.5) + .18*(fine.r-.5);
  float level = fields.r - sea;
  float land = sea>=1. ? 0. : sea<=0. ? 1. : smoothstep(-.003,.003,level);
  float altitude = max(0.,level/max(.04,1.-sea));
  float aridity = fields.g + grain*.46;
  float frost = smoothstep(.70,.86,latitude + .26*grain + altitude*.09);
  float mountains = smoothstep(.39,.96,altitude + .25*grain);
  float snow = smoothstep(.81,.99,altitude + grain*.26 + .18*latitude);

  // Central differences in the local east/north basis avoid block-shaped
  // derivative artefacts when the camera moves past a mountain ridge.
  vec2 texel = vec2(1.,2.) * max(1./float(textureSize(terrain,0).x), .75/(TAU*radius));
  float dx = textureLod(terrain,uv+vec2(texel.x,0.),lod).r -
             textureLod(terrain,uv-vec2(texel.x,0.),lod).r;
  float dy = textureLod(terrain,uv+vec2(0.,texel.y),lod).r -
             textureLod(terrain,uv-vec2(0.,texel.y),lod).r;
  vec3 east = cross(north,p);
  float parallel = max(.001,length(east));
  east /= parallel;
  float intensity = (.006+.011*mountains)/(texel.x*TAU*max(.6,2.*(1.-sea)));
  vec3 slope = (dx*east/max(.32,parallel) - dy*cross(p,east))*intensity;
  vec2 detailSlope = (noise.ba-.5) + .62*(fine.ba-.5);
  vec3 textureSlope = detailSlope.x*east - detailSlope.y*cross(p,east);
  slope += textureSlope * (.27+1.12*mountains);
  vec3 normal = normalize(p - slope * smoothstep(0.,.16,p.z));
  float slopeLight = dot(normal,sun);
  float tropical = 1.-smoothstep(.25,.65,latitude);
  float shallows = exp(min(0.,level)*(12. + 8.*tropical));
  vec3 water = mix(deep,shelf,shallows*(.93+grain));
  vec3 ground = mix(dry,wet,smoothstep(.21,.76,aridity));
  float beach = sea>0. ? 1.-smoothstep(.0,.028,altitude + grain*.015) : 0.;
  ground = mix(ground,dry*1.18,.78*beach);
  ground = mix(ground,rock,mountains*(.88+.12*noise.g));
  ground *= 1. + .74*grain;
  if (biome == DESERT) {
    ground *= .86 + .2 * noise.g + grain*.32;
    frost *= .05;
    snow *= .12;
  } else if (biome == ICE) {
    frost = smoothstep(.35,.7,latitude+grain*.4);
    snow = .44 + .55*snow;
  } else if (biome == VOLCANIC) {
    snow = frost = 0.;
  }
  vec3 ice = vec3(.82,.91,.99) * (.95+.42*grain);
  vec3 albedo = mix(water, mix(ground,ice,snow), land);
  albedo = mix(albedo,ice,frost);
  float terrainLight = mix(day, slopeLight, max(land,frost));
  float sunWeight = smoothstep(-.055,.06,day);
  float exposure = sqrt(max(0., terrainLight)) * sunWeight;
  vec3 warmth = mix(vec3(1.24,.61,.35),vec3(1.06,1.,.96),smoothstep(-.04,.35,day));
  float shadow = 1.;
  if (rings) {
    float incline = dot(north,sun);
    float t = -dot(p,north) / (abs(incline)<.0001 ? .0001 : incline);
    if (t > 0.) {
      float r = length(p+t*sun);
      if (r>1.1 && r<2.) {
        // Finite solar diameter softens shadows at grazing incidence.
        float incidence = abs(incline);
        float width = (.004 + 1./radius)/max(.02,incidence);
        shadow -= .72 * ringProfile(r,width).a * smoothstep(.015,.13,incidence);
      }
    }
  }
  float waterArea = (1.-land)*(1.-frost);
  float highlight = clamp(dot(p,normalize(eye+sun)),0.,1.);
  float glitter = pow(highlight, 180.+100.*noise.g) + .21*pow(highlight,28.);
  vec3 reflection = vec3(1.,.83,.63) * glitter * waterArea * (.95+1.7*grain) * sunWeight;
  vec3 direct = albedo * exposure * warmth * 1.18 + reflection;
  vec3 ambient = albedo * (.055 + .15 * lit) + vec3(.003,.006,.016);
  vec3 surface = direct * shadow + ambient;

  // An elevated, wind-advected cloud deck. The camera and sunlight
  // intersect the deck at different points, separating cloud and shadow.
  vec2 drift = vec2(.0019*time,0.);
  float elevation = .008;
  float dz = sqrt(p.z*p.z + 2.*elevation) - p.z;
  vec3 cloudPoint = (p + eye*dz) / sqrt(1.+2.*elevation);
  vec2 cuv = globeUV(cloudPoint,north) - drift;
  vec4 swirls = mix(texture(detail, vec2(cuv.x*2.,cuv.y)*5.),noise,polar);
  float density = textureLod(terrain,cuv,lod).b + (swirls.g-.5)*.17 + (fine.r-.5)*.065;
  float cloud = cover(density);
  float cloudLight = clamp(.82 + (swirls.g-.5)*.28 + (density-.78)*.58, .60,1.12);
  if (clouds > 0.) {
    vec3 shadowPoint = normalize(p + sun * elevation/max(.14,day));
    vec2 suv = globeUV(shadowPoint,north) - drift;
    float shade = cover(textureLod(terrain,suv,lod+.36).b);
    surface -= direct * shadow * shade * .59;
  }
  // Settlement lights and luminous fissures illuminate the underside.
  float lights = fields.a + .32*textureLod(terrain,uv,lod+2.5).a;
  float city = lights * land * (1.-frost) * (1.-smoothstep(-.27,.08,day));
  vec3 emission = vec3(1.,.62,.26) * city * (1.14 + 1.1*grain);
  if (biome == VOLCANIC) {
    float lava = exp(-abs(level + grain*.2)*77.) * (.42 + noise.r);
    lava += (smoothstep(.78,.98,fields.g) + .40*pow(1.-abs(fine.g*2.-1.),5.)) * mountains;
    lava += .3*exp(-abs(level)*17.);
    emission += vec3(1.6,.36,.026) * lava;
  }
  surface += emission;
  vec3 vapor = vec3(.024,.038,.064) + .13*lit + warmth * sqrt(max(0.,dot(cloudPoint,sun))) * shadow;
  vapor *= cloudLight;
  surface = mix(surface,vapor + emission*.17,cloud*.96);

  // Longer paths through the limb increase the scattered fraction.
  float limb = 1.-p.z;
  float optical = (air * .16 + .83*air*limb*limb) * lit;
  surface = mix(surface,haze * (.52+.54*limb), optical);
  float rim = pow(limb,7.);
  surface += air * rim * (haze*1.26 + .65) * (.04+lit);
  return surface;
}

void main() {
  vec2 xy = gl_FragCoord.xy - size*.5;
  vec2 p = mat2(roll.x,roll.y,-roll.y,roll.x)*xy/radius;
  vec2 screen = xy / max(size.x/1.6,size.y);
  vec3 scene = texture(stars,screen*vec2(.625,1.)+.5).rgb;
  vec3 north = vec3(0.,cos(center.y),sin(center.y));
  float d = length(p);
  float pixel = 1./radius;
  vec3 n = vec3(p,sqrt(max(0.,1.-d*d)));
  float day = dot(n,sun);
  float lit = smoothstep(-.19,.37,day);
  if (d < 1.45) {
    float x = max(0.,d-1.);
    float scattering = exp(-x*67.) + .22*exp(-x*13.);
    scene += air * haze * scattering * (.065+lit*1.48);
    if (d < 1.+pixel) {
      vec3 surface = world(n,north,day,lit);
      scene = mix(surface,scene,smoothstep(1.-pixel*.65,1.+pixel*.65,d));
    }
  }
  if (rings) {
    float opening = north.z;
    float f = max(abs(opening),pixel*.52);
    float r = length(vec2(p.x,p.y/f));
    if (r>1.10 && r<2. && (d>=1. || p.y*opening<0.)) {
      float width = pixel * length(vec2(p.x,p.y/(f*f))) / r;
      vec3 dust = ring(scene,vec3(p,-p.y*north.y/f*sign(opening)),r,north,width);
      scene = mix(scene,dust,smoothstep(.4,2.3,abs(opening)/pixel));
    }
  }
  color = vec4(scene,1.);
}`

// Sea floor, continental shelf, arid and humid land, rock, atmosphere.
const palettes = {
  ocean: [0x041b4c, 0x16bfbd, 0xbe9a5d, 0x206a4b, 0x7b675d, 0x419bff],
  desert: [0x3d141e, 0xa14330, 0xffc36d, 0xc36037, 0x9b422f, 0xff9e5c],
  ice: [0x0c356a, 0x67d4f0, 0xe6f6ff, 0x9abeda, 0x698fb2, 0x83ceff],
  volcanic: [0x0f0618, 0x39172f, 0x5f3933, 0x312733, 0x52454e, 0xff541f],
  forest: [0x031c34, 0x0fa198, 0x9faf42, 0x10562e, 0x777a50, 0x4bd6dc],
}

function orbitRandom(seed) {
  let state = 2166136261
  for (const c of seed) state = Math.imul(state ^ c.codePointAt(0), 16777619)
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Periodic value noise. The texture repeats exactly over the longitude seam.
// All expensive synthesis runs once. Camera and lighting edits use texture reads.
function noiseTile() {
  const rand = orbitRandom('Orbit')
  const tile = new Uint8Array(512 * 512 * 4)
  const lattice = Float32Array.from({ length: 512 * 512 }, rand)
  const sample = (x, y, mask) => lattice[(x & mask) + ((y & mask) << 9)]
  function noise(x, y, octave) {
    const mask = (1 << octave) - 1
    const scale = 1 << (9 - octave)
    const u = x / scale
    const v = y / scale
    const i = Math.floor(u)
    const j = Math.floor(v)
    const fx = u - i
    const fy = v - j
    const a = fx * fx * (3 - 2 * fx)
    const b = fy * fy * (3 - 2 * fy)
    return (
      (sample(i, j, mask) * (1 - a) + sample(i + 1, j, mask) * a) * (1 - b) +
      (sample(i, j + 1, mask) * (1 - a) + sample(i + 1, j + 1, mask) * a) * b
    )
  }
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4
      let broad = 0
      let fine = 0
      for (let k = 2; k <= 9; k++) {
        const n = noise(x, y, k)
        broad += n * (10 - k)
        if (k >= 5) fine += n * (10 - k)
      }
      tile[i] = Math.max(0, Math.min(255, (broad / 36 - 0.5) * 465 + 128))
      tile[i + 1] = Math.max(0, Math.min(255, (fine / 15 - 0.5) * 412 + 128))
    }
  }
  // Store signed slope in BA. Compute derivatives before mipmapping so
  // small ridges gradually flatten as the viewer moves out into orbit.
  function relief(x, y) {
    const i = ((x & 511) + ((y & 511) << 9)) * 4
    return tile[i] - 0.9 * Math.abs(tile[i + 1] - 128)
  }
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4
      tile[i + 2] = Math.max(0, Math.min(255, 128 + (relief(x + 1, y) - relief(x - 1, y)) * 3))
      tile[i + 3] = Math.max(0, Math.min(255, 128 + (relief(x, y + 1) - relief(x, y - 1)) * 3))
    }
  }
  return tile
}

// A distant band of dust and individually resolved stars. Seeded points
// are baked into a fixed, mipmapped sky so the background cannot shimmer.
function skyTexture(seed, tile) {
  const rand = orbitRandom(seed)
  const width = 1920
  const height = 1200
  const pixels = new Uint8ClampedArray(width * height * 4)
  const offset = Math.floor(rand() * 512)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const a = (((x >> 2) + offset) & 511) + ((y >> 2) << 9)
      const b = (((x + offset) & 511) + ((y & 511) << 9)) * 4
      const grain = rand()
      const dust = (tile[a * 4] / 255) * 0.68 + (tile[b] / 255) * 0.32
      const d = (y - 0.44 * x - 150 + dust * 210) / 195
      const band = (dust * dust * 0.9 + grain * 0.07) / (1 + d * d)
      pixels[i] = 3 + 22 * band + grain * 1.75
      pixels[i + 1] = 5 + 24 * band + grain * 1.75
      pixels[i + 2] = 13 + 58 * band + grain * 1.75
      pixels[i + 3] = 255
    }
  }
  for (let j = 0; j < 7600; j++) {
    const x = Math.floor(rand() * width)
    const y = Math.floor(rand() * height)
    const power = rand() ** 6
    const weight = 0.34 + 0.65 * power
    const red = rand() * 0.5 + 0.63
    const span = power > 0.94 ? 11 : 2
    for (let row = -span; row <= span; row++) {
      for (let col = -span; col <= span; col++) {
        if (x + col < 0 || x + col >= width || y + row < 0 || y + row >= height) continue
        const i = ((y + row) * width + x + col) * 4
        const d = row * row + col * col
        let v = (65 + 285 * power) * Math.exp(-d / weight)
        if (span > 2) v += 72 / (1 + d * 0.55)
        pixels[i] += v * red
        pixels[i + 1] += v * 0.89
        pixels[i + 2] += v * (1.88 - red)
      }
    }
  }
  return { width, height, data: new Uint8Array(pixels.buffer) }
}

// Optical depth and albedo across a radial slice, from one radius to two.
// Each texel stands for a group of narrow ringlets. Mipmaps average out
// details finer than a pixel while retaining the broad gaps between bands.
function glRingProfile() {
  const pixels = new Uint8ClampedArray(2048 * 4)
  const rand = orbitRandom('Ringlets')
  for (let i = 0; i < 2048; i++) {
    const r = 1 + (i + 0.5) / 2048
    const ramp = (a, b) => Math.max(0, Math.min(1, (r - a) / (b - a)))
    const band = (a, b, w) => ramp(a, a + w) * (1 - ramp(b - w, b))
    const fine = 0.14 * rand() + 0.1 * Math.sin(443 * r) + 0.09 * Math.sin(895 * r)
    const stripes = fine + 0.1 * Math.sin(78 * r) + 0.07 * Math.sin(156 * r)
    const dust = band(1.19, 1.66, 0.035) * (0.24 + 0.6 * ramp(1.32, 1.39))
    const ice = band(1.69, 1.87, 0.012) * (0.61 - 0.42 * band(1.808, 1.823, 0.003))
    const outer = 0.49 * band(1.902, 1.923, 0.007) + 0.24 * band(1.668, 1.676, 0.002)
    const warm = band(1.29, 1.78, 0.16)
    const tone = 0.84 + stripes
    pixels[i * 4] = tone * (186 + 69 * warm)
    pixels[i * 4 + 1] = tone * (182 + 21 * warm)
    pixels[i * 4 + 2] = tone * (210 - 40 * warm)
    pixels[i * 4 + 3] = (dust + ice + outer) * (1 + stripes) * 255
  }
  return { width: 2048, height: 1, data: new Uint8Array(pixels.buffer) }
}

function programFor(gl) {
  const program = gl.createProgram()
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ]) {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) || 'Could not compile the Orbit shader.')
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) || 'Could not link the Orbit shader.')
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}

export function createGlobe(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    preserveDrawingBuffer: true,
  })
  if (!gl) throw new Error('WebGL 2 is unavailable.')
  const program = programFor(gl)
  gl.useProgram(program)
  const uniforms = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i)
    uniforms[name] = gl.getUniformLocation(program, name)
  }
  const textures = ['terrain', 'detail', 'stars', 'bands'].map((name, unit) => {
    const tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(uniforms[name], unit)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, unit === 1 ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    return tex
  })
  function upload(unit, { width, height, data }) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, textures[unit])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  upload(3, glRingProfile())
  const tile = noiseTile()
  upload(1, { width: 512, height: 512, data: tile })
  const rad = Math.PI / 180
  let seed, biome
  return {
    setFields(fields) {
      upload(0, fields)
    },
    draw(project, view, time = 0) {
      const w = gl.drawingBufferWidth
      const h = gl.drawingBufferHeight
      if (project.seed !== seed) {
        seed = project.seed
        upload(2, skyTexture(seed, tile))
      }
      gl.viewport(0, 0, w, h)
      const tilt = project.tilt * rad
      const cos = Math.cos(tilt)
      const sin = Math.sin(tilt)
      const light = project.light * rad
      // The light follows the screen. Rotate both the ray and the light
      // into the same north-up frame before intersection and shading.
      const up = 0.35
      const horizontal = Math.sqrt(1 - up * up)
      const side = horizontal * Math.sin(light)
      gl.uniform3f(
        uniforms.sun,
        side * cos - up * sin,
        side * sin + up * cos,
        horizontal * Math.cos(light),
      )
      gl.uniform2f(uniforms.roll, cos, sin)
      gl.uniform2f(uniforms.size, w, h)
      gl.uniform2f(uniforms.center, view.lon / 360, view.lat * rad)
      gl.uniform1f(uniforms.radius, Math.min(w, h) * 0.37 * view.zoom)
      gl.uniform1f(uniforms.time, time)
      gl.uniform1i(uniforms.rings, Number(project.rings))
      gl.uniform1f(uniforms.sea, project.sea / 100)
      gl.uniform1f(uniforms.clouds, project.clouds / 100)
      gl.uniform1f(uniforms.air, project.atmosphere / 100)
      if (biome !== project.biome) {
        biome = project.biome
        const flags = { desert: 1, ice: 2, volcanic: 3 }
        gl.uniform1i(uniforms.biome, flags[biome] || 0)
        const colors = palettes[biome]
        for (const [i, name] of ['deep', 'shelf', 'dry', 'wet', 'rock', 'haze'].entries()) {
          const c = colors[i]
          gl.uniform3f(uniforms[name], (c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255)
        }
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      for (const texture of textures) gl.deleteTexture(texture)
      gl.useProgram(null)
      gl.deleteProgram(program)
    },
  }
}
