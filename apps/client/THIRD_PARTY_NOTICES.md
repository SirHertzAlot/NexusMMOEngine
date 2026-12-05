# Third-party notices

Code adapted from the projects below keeps their notices here. Each adapted
file names its source in its header comment. The last section is not adapted
code: it is a licence that does not travel inside the npm package that ships
the binary, so it is reproduced here instead.

## ProceduralTerrains

Source: https://github.com/ZyFou/ProceduralTerrains (commit 96c094e, 2026-09-24).
Adapted: the procedural sky shader and the time-of-day keyframes
(`src/render/sky/`), and the water's wave field, Fresnel and GGX sun
specular (`src/render/water-material.ts`).

```
MIT License

Copyright (c) 2026 ZyFou

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Next.js Nights galaxy shader

Source: https://github.com/vercel-labs/nextjs-nights-shader (commit 8158863, 2026-06-03).
Adapted: the star sky (`src/render/sky/star-field.ts`): the sech² Milky Way
bands, star palette and sizes, twinkle, and size clamp, ported from
WebGPU/TSL to WebGL/GLSL.

```
MIT License

Copyright (c) 2026 Vercel, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## ToonShading

Source: https://github.com/KallkaGo/ToonShading (commit 0d0755e, 2026-03-18).
Adapted: the toon body and face shading (`src/render/toon/toon-material.ts`),
ported onto three's own lighting; the inverted-hull outline
(`src/render/toon/outline.ts`); and the Gran Turismo tone curve
(`src/render/effects/gt-tonemap-effect.ts`). Only the code was taken: the
demo's character model and textures are not in this repository.

```
MIT License

Copyright (c) 2024 KallkaGo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Terrain surface textures (not in this repository)

`npm run surfaces:fetch` downloads CC0-1.0 ground textures (Poly Haven,
ambientCG) as prepared by ProceduralTerrains into `public/surfaces/`, which
is git-ignored. The script writes their credits to
`public/surfaces/ATTRIBUTION.md`. CC0 needs no notice; the credit is a courtesy.

## NVIDIA PhysX, compiled into `physx-js-webidl`'s WASM

Not adapted code. `physx-js-webidl` 2.9.1 is an MIT wrapper, and the package
carries that MIT licence, but its `physx-js-webidl.wasm` has **NVIDIA PhysX
5.12.0 compiled into it** and the package ships no licence for the PhysX
inside. `src/physics/physx-world.ts` imports the module and the `.wasm` at
run time, so this app redistributes that binary and owes its notice.

The text below was taken from `LICENSE.md` in
https://github.com/fabmax/PhysX at branch `webidl-bindings`, which is the
tree the wrapper builds the WASM from, on 2026-12-04. It is byte-identical
to `LICENSE.md` at https://github.com/NVIDIA-Omniverse/PhysX on `main`,
checked the same day. It is a copy of those files, not a template filled in
from memory.

```
BSD 3-Clause License

Copyright (c) 2008-2025, NVIDIA Corporation
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

 * Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   
 * Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
   
 * Neither the name of NVIDIA CORPORATION nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS "AS IS" AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY
OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
