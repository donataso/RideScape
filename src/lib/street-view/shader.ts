// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { PanoNode } from './panorama';

const noStrip = new THREE.DataTexture(new Uint8Array(4), 1, 1);
noStrip.needsUpdate = true;
const noStripBounds = new THREE.Vector4();

export const panoUniforms = () => ({
  center: { value: new THREE.Vector3() },
  heading: { value: 0 },
  base: { value: null as THREE.Texture | null },
  strip: { value: null as THREE.Texture | null },
  stripBounds: { value: new THREE.Vector4() },
});

export type PanoUniforms = ReturnType<typeof panoUniforms>;

export function bindPano(uniforms: PanoUniforms, node: PanoNode) {
  uniforms.center.value.copy(node.position);
  uniforms.heading.value = THREE.MathUtils.degToRad(node.meta.heading);
  uniforms.base.value = node.base;
  uniforms.strip.value = node.strip?.texture ?? noStrip;
  uniforms.stripBounds.value.copy(node.strip?.bounds ?? noStripBounds);
}

const panoUniformNames = (prefix: string) => `
  uniform vec3 ${prefix}Center;
  uniform float ${prefix}Heading;
  uniform sampler2D ${prefix}Base;
  uniform sampler2D ${prefix}Strip;
  uniform vec4 ${prefix}StripBounds;
`;

export const streetShader = {
  vertexShader: `
    varying vec3 vWorld;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: `
    #define PI 3.141592653589793
    varying vec3 vWorld;
    uniform float blend;
    uniform float cameraHeight;
    uniform float wallDistance;
    uniform float wallHeight;
    uniform float farDistance;
    uniform float parallax;
    uniform float groundDistance;
    ${panoUniformNames('a')}
    ${panoUniformNames('b')}

    float hitWall(vec3 origin, vec3 dir, vec3 center) {
      vec2 o = origin.xz - center.xz;
      vec2 d = dir.xz;
      float a = dot(d, d);
      if (a < 1e-6) return farDistance;
      float b = dot(o, d);
      float radius = max(wallDistance, length(o) + 1.0);
      float c = dot(o, o) - radius * radius;
      float t = (-b + sqrt(max(0.0, b * b - a * c))) / a;
      return origin.y + dir.y * t > wallHeight ? farDistance : t;
    }

    vec3 sampleSource(vec3 dir, vec3 center, float heading, sampler2D base, sampler2D strip, vec4 bounds) {
      vec3 origin = center + (cameraPosition - center) * parallax;
      float t = hitWall(origin, dir, center);
      if (dir.y < 0.0) {
        float groundT = (origin.y + cameraHeight) / -dir.y;
        if (groundT * length(dir.xz) < groundDistance) t = min(t, groundT);
      }
      vec3 q = normalize(origin + dir * t - center);
      float compass = atan(q.x, -q.z);
      float u = fract(0.5 + (compass - heading) / (2.0 * PI));
      float v = 0.5 - asin(clamp(q.y, -1.0, 1.0)) / PI;
      if (bounds.y > 0.0) {
        float su = fract(u - bounds.x) / bounds.y;
        float sv = (v - bounds.z) / bounds.w;
        if (su <= 1.0 && sv >= 0.0 && sv <= 1.0) {
          vec4 detail = texture2D(strip, vec2(su, 1.0 - sv));
          if (detail.a > 0.5) return detail.rgb;
        }
      }
      return texture2D(base, vec2(u, 1.0 - v)).rgb;
    }

    void main() {
      vec3 dir = normalize(vWorld - cameraPosition);
      vec3 a = sampleSource(dir, aCenter, aHeading, aBase, aStrip, aStripBounds);
      vec3 b = blend > 0.0 ? sampleSource(dir, bCenter, bHeading, bBase, bStrip, bStripBounds) : a;
      gl_FragColor = vec4(mix(a, b, blend), 1.0);
      #include <colorspace_fragment>
    }
  `,
};
