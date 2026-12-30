import * as THREE from 'three';
import lime from './art/lime.webp';

// Static meshes are batched in metres. Moving doors keep local coordinates so
// the paint travels with the leaf. Never add radiance or change the light set.
const grain = new THREE.TextureLoader().load(lime);
grain.wrapS = grain.wrapT = THREE.MirroredRepeatWrapping;
grain.anisotropy = 4;

const projection = /* glsl */`
  vec3 axis = abs(normal);
  rainUV = axis.y > .7 ? position.xz : (axis.x > .7 ? position.zy : position.xy);
  rainHeight = position.y;
  rainUp = normal.y;
`;
const varyings = /* glsl */`
  varying vec2 rainUV;
  varying float rainHeight;
  varying float rainUp;
`;
const common = /* glsl */`
  uniform sampler2D limeDetail;
  float patina(vec2 p) { return texture2D(limeDetail, p).g; }
  float tileBatch(vec2 cell) {
    vec3 q = fract(cell.xyx * vec3(.1031,.1030,.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
`;
const finish = {
  // 8 courses per metre. Integrate thin mortar lines over the pixel footprint
  // so they fade to their coverage at a distance, even at grazing angles.
  facade: /* glsl */`
    vec2 tile = rainUV * 8.0;
    vec2 fw = max(fwidth(tile), vec2(.001));
    vec2 edge = .5 - abs(fract(tile) - .5);
    vec2 coverage = clamp((.5 * fw + .024 - edge) / fw, 0., 1.)
                  - clamp((.5 * fw - .024 - edge) / fw, 0., 1.);
    coverage = mix(coverage, vec2(.048), smoothstep(.35, .95, fw));
    float mortar = max(coverage.x, coverage.y);
    float kiln = (tileBatch(floor(tile)) - .5) * (1. - smoothstep(.38, 1., max(fw.x, fw.y)));
    float course = mod(rainHeight + .04, 3.);
    float runoff = patina(rainUV * vec2(1.74, .087) + .14);
    float flow = patina(rainUV * vec2(.37, .076) + vec2(.41,.06));
    float eave = smoothstep(2.03, 3., course + (weather - .5) * 1.45 + (flow - .5) * 1.9);
    float soil = 1. - smoothstep(-.25, .72, rainHeight + (fine - .5) * .48);
    float streak = (1. - smoothstep(.34,.53,runoff)) * (.38 + .62 * eave);
    float dirt = clamp(soil * .85 + eave * .28 + streak * .85 + .92 - weather * .87 - flow * .77, 0., .94);
    vec3 glaze = vec3(.53,.47,.395) * (1. + .23 * kiln);
    glaze *= mix(vec3(1.), vec3(.16,.17,.14), dirt);
    diffuseColor.rgb *= glaze * (.57 + .97 * fine) * (1. - .78 * mortar);
    roughnessFactor = .26 + .45 * mortar + .15 * dirt + .11 * fine;
  `,
  wall: /* glsl */`
    float y = mod(rainHeight + .025, 3.);
    float base = 1. - smoothstep(.0, .54, y + (fine - .5) * .28);
    float ceiling = smoothstep(2.4, 2.96, y - (weather - .48) * .42);
    float run = patina(rainUV * vec2(1.12, .108) + .32);
    float stain = clamp(.67 * base + ceiling * (.34 + .8 * (1. - run))
                + .48 * (1. - smoothstep(.25,.46, weather + fine * .18)), 0., .84);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.32,.265,.205), stain * (1. - abs(rainUp)));
    float flake = 1. - smoothstep(.312, .385, fine + .45 * (run - .5));
    diffuseColor.rgb *= clamp(-.37 + fine * 1.94 + weather * .83, .31, 1.34);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19,.151,.104), flake * .38);
    // Faint tide line left by rising moisture on porous wall finishes.
    float rim = abs(y - .245 - .24 * (run - .5) - .41 * (weather - .5) - .08 * (fine - .5));
    diffuseColor.rgb *= 1. - .29 * (1. - smoothstep(.006,.035,rim)) * (1. - abs(rainUp));
    roughnessFactor += (fine - .5) * .4 - .14 * stain;
  `,
  stone: /* glsl */`
    float wet = 1. - smoothstep(.26, .55, weather + fine * .17);
    diffuseColor.rgb *= (.55 + fine * .95) * (1. - .35 * wet);
    roughnessFactor *= 1. - .52 * wet;
  `,
  timber: /* glsl */`
    float grain = patina(rainUV * vec2(2.6, .16) + .19);
    float scuff = smoothstep(.57,.75,fine + grain * .18);
    diffuseColor.rgb = diffuseColor.rgb * vec3(1.06,1.11,1.17) * (.43 + .98 * grain + .38 * weather)
                     + vec3(.065,.041,.024) * scuff;
    roughnessFactor += .22 * scuff - .08 * grain;
  `,
  enamel: /* glsl */`
    float oxide = 1. - smoothstep(.26,.38, fine * .67 + weather * .33);
    diffuseColor.rgb = mix(diffuseColor.rgb * (.54 + 1.12 * fine), vec3(.112,.049,.022) * fine, oxide * .8);
    roughnessFactor += .34 * oxide + .16 * (weather - .5);
  `,
  fibre: /* glsl */`
    diffuseColor.rgb *= .62 + .58 * fine + .22 * weather;
    roughnessFactor *= .84 + .24 * fine;
  `
};

export function finishSurface(material, kind) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':wet-night:' + kind;
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.limeDetail = { value: grain };
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n' + projection);
    shader.fragmentShader = varyings + common + shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        float fine = patina(rainUV * .72);
        float weather = patina(rainUV * .163 + .37);
        ${finish[kind]}
        diffuseColor.rgb *= .78 + .22 * max(rainUp, 0.) + .14 * (1. - abs(rainUp));
        roughnessFactor = clamp(roughnessFactor, .11, 1.);
      `);
  };
}

export function weatherSurfaces(M) {
  const groups = {
    facade: 'exterior exteriorWet',
    wall: 'plaster plasterDamp dado concrete brick roomWhite roomGreen roomPink wallpaper wallpaperBlue',
    stone: 'concreteWet terrazzo terrazzoWet livingFloor stairTop tileWall tileKitchen bathFloor curb road',
    timber: 'woodFloor bedroomFloor woodDark woodMid woodLight woodCeiling woodFrame doorWood',
    enamel: 'rust ironGreen ironDark alu aluBlue pipeGalv pipeYellow acBody acRust doorRed doorBlue doorGreen doorFrame gasBottle fridgeBody enamel',
    fibre: 'mattress quilt pillow sofa cardboard wovenBag'
  };
  for (const [kind, names] of Object.entries(groups)) {
    for (const name of names.split(' ')) finishSurface(M[name], kind);
  }
  // Replace the original brown brick pattern on the building only. Trees and
  // distant buildings can keep using the original shared texture.
  for (const m of [M.exterior, M.exteriorWet]) {
    m.map = m.bumpMap = null;
    m.metalness = 0;
  }
  // Old painted steel still scatters light. High metalness with no environment
  // map previously made every railing look like a void in the dark.
  M.ironDark.color.setHex(0x868480);
  M.ironDark.metalness = .32;
  M.alu.metalness = .46;
  M.doorGreen.metalness = .17;
  M.acBody.color.setHex(0xe1ded1);
  M.acBody.metalness = .16;
  M.leaf.roughness = .34;
}

// Reconstruct camera-space positions from the existing scene depth. One short
// spiral per pixel, no normal buffer and no second draw of the building.
export const contactShade = /* glsl */`
  uniform sampler2D sceneDepth;
  uniform mat4 inverseProjection;
  uniform int samplesAO;

  vec3 viewAt(vec2 uv) {
    float depth = texture2D(sceneDepth, uv).x;
    vec4 p = inverseProjection * vec4(uv * 2. - 1., depth * 2. - 1., 1.);
    return p.xyz / p.w;
  }
  float visibility(vec2 uv) {
    vec3 p = viewAt(uv);
    vec3 n = cross(dFdx(p), dFdy(p));
    n *= inversesqrt(max(dot(n,n), 1.e-20));
    if (p.z < -38.) return 1.;
    float angle = 6.283185 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 scale = .5 / vec2(inverseProjection[0].x, inverseProjection[1].y);
    float radius = clamp(-p.z * .07, .16, .68);
    float occ = 0.;
    for (int i = 0; i < 12; ++i) {
      if (i >= samplesAO) break;
      float stepLen = (float(i) + .75) / float(samplesAO);
      vec2 sampleUV = uv + scale * dir * (radius / -p.z) * stepLen * stepLen;
      vec3 delta = viewAt(sampleUV) - p;
      float dist = max(length(delta), .001);
      float toward = max(0., (dot(delta, n) - .002) / dist - .085);
      occ += toward * (1. - smoothstep(radius * .1, radius, dist));
      dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
    }
    return 1. - min(.59, 2.62 * occ / float(samplesAO)) * (1. - smoothstep(22.,38.,-p.z));
  }
`;
