// GPGPU plumbing.
//  • GPUComputationRenderer (original class `l`) — three.js examples' GPUComputationRenderer (MIT),
//    as embedded in the bundle: ping-pong float RTs per variable, dependencies become sampler
//    uniforms prepended ("\nuniform sampler2D <dep>;\n") in dependency-list order (so the final
//    shader lists them REVERSED), and `resolution` is a #define.
//  • ParamSet (original class `he`) — typed parameter bag that emits "uniform <type> <name>;\n"
//    lines and injects { value } uniforms.
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl } from '../src/shaders/index.js';
const THREE = window.THREE;

export class GPUComputationRenderer {
	constructor(sizeX, sizeY, renderer) {
		this.variables = [];
		this.fused = null;
		this.currentTextureIndex = 0;
		let dataType = THREE.FloatType;
		const scene = new THREE.Scene();
		const camera = new THREE.Camera();
		camera.position.z = 1;
		const passThruUniforms = { passThruTexture: { value: null } };
		const passThruShader = createShaderMaterial(glsl('gpgpu/passthru.frag'), passThruUniforms);
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), passThruShader);

		function addResolutionDefine(material) {
			material.defines.resolution = 'vec2( ' + sizeX.toFixed(1) + ', ' + sizeY.toFixed(1) + ' )';
		}
		function createShaderMaterial(fragmentShader, uniforms) {
			uniforms = uniforms || {};
			const material = new THREE.ShaderMaterial({ uniforms, vertexShader: glsl('gpgpu/fullscreen.vert'), fragmentShader });
			addResolutionDefine(material);
			return material;
		}
		scene.add(mesh);

		this.setDataType = function (type) { dataType = type; return this; };
		this.addVariable = function (variableName, computeFragmentShader, initialValueTexture) {
			const variable = {
				name: variableName, initialValueTexture, material: this.createShaderMaterial(computeFragmentShader),
				dependencies: null, renderTargets: [], wrapS: null, wrapT: null, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
				frozenAfter: -1, // EFF: >= 0 → stop recomputing after that many compute() calls (variable proven static); -1 = always
			};
			this.variables.push(variable);
			return variable;
		};
		this.setVariableDependencies = function (variable, dependencies) { variable.dependencies = dependencies; };
		this.init = function () {
			if (false === renderer.capabilities.isWebGL2 && false === renderer.extensions.has('OES_texture_float')) return 'No OES_texture_float support for float textures.';
			if (0 === renderer.capabilities.maxVertexTextures) return 'No support for vertex shader textures.';
			for (let i = 0; i < this.variables.length; i++) {
				const variable = this.variables[i];
				variable.renderTargets[0] = this.createRenderTarget(sizeX, sizeY, variable.wrapS, variable.wrapT, variable.minFilter, variable.magFilter);
				variable.renderTargets[1] = this.createRenderTarget(sizeX, sizeY, variable.wrapS, variable.wrapT, variable.minFilter, variable.magFilter);
				this.renderTexture(variable.initialValueTexture, variable.renderTargets[0]);
				this.renderTexture(variable.initialValueTexture, variable.renderTargets[1]);
				const material = variable.material, uniforms = material.uniforms;
				if (null !== variable.dependencies) {
					for (let d = 0; d < variable.dependencies.length; d++) {
						const depVar = variable.dependencies[d];
						if (depVar.name !== variable.name) {
							let found = false;
							for (let j = 0; j < this.variables.length; j++) if (depVar.name === this.variables[j].name) { found = true; break; }
							if (!found) return 'Variable dependency not found. Variable=' + variable.name + ', dependency=' + depVar.name;
						}
						uniforms[depVar.name] = { value: null };
						material.fragmentShader = '\nuniform sampler2D ' + depVar.name + ';\n' + material.fragmentShader;
					}
				}
			}
			this.currentTextureIndex = 0;
			return null;
		};
		this.computeCount = 0;
		this.compute = function () {
			const currentTextureIndex = this.currentTextureIndex;
			const nextTextureIndex = 0 === this.currentTextureIndex ? 1 : 0;
			const fused = this.fused; // opt-in fused step (src/fusedSim.js, ?fused=1); null = the original per-variable passes
			for (let i = 0, il = this.variables.length; i < il; i++) {
				const variable = this.variables[i];
				// EFF: a frozen variable holds the same texels in BOTH ping-pong targets, so whichever index readers bind, they read the
				// value its pass would have written again. Skipping the pass is then bit-identical.
				if (fused && fused.has(variable)) continue;
				if (variable.frozenAfter >= 0 && this.computeCount >= variable.frozenAfter) {
					// EFF2a: once frozen, free what nobody can read any more. A variable marked `freeAll` (read only by other frozen
					// variables) gives back both targets; otherwise both ping-pong slots point at the SAME target (both held identical
					// texels, so readers bind the same bits whichever index they ask for) and the second target is disposed.
					if (!variable.released) {
						variable.released = true;
						if (variable.freeAll) { variable.renderTargets.forEach(rt => rt.dispose()); variable.renderTargets = [null, null]; }
						else { const keep = variable.renderTargets[0]; variable.renderTargets[1].dispose(); variable.renderTargets = [keep, keep]; }
					}
					continue;
				}
				if (null !== variable.dependencies) {
					const uniforms = variable.material.uniforms;
					for (let d = 0, dl = variable.dependencies.length; d < dl; d++) {
						const depVar = variable.dependencies[d];
						uniforms[depVar.name].value = depVar.renderTargets[currentTextureIndex].texture;
					}
				}
				this.doRenderTarget(variable.material, variable.renderTargets[nextTextureIndex]);
			}
			if (fused) fused.compute(currentTextureIndex, nextTextureIndex);
			this.currentTextureIndex = nextTextureIndex;
			this.computeCount++;
		};
		this.getCurrentRenderTarget = function (variable) { return variable.renderTargets[this.currentTextureIndex]; };
		this.getAlternateRenderTarget = function (variable) { return variable.renderTargets[0 === this.currentTextureIndex ? 1 : 0]; };
		this.addResolutionDefine = addResolutionDefine;
		this.createShaderMaterial = createShaderMaterial;
		this.createRenderTarget = function (sx, sy, wrapS, wrapT, minFilter, magFilter) {
			sx = sx || sizeX; sy = sy || sizeY;
			wrapS = wrapS || THREE.ClampToEdgeWrapping; wrapT = wrapT || THREE.ClampToEdgeWrapping;
			minFilter = minFilter || THREE.NearestFilter; magFilter = magFilter || THREE.NearestFilter;
			return new THREE.WebGLRenderTarget(sx, sy, { wrapS, wrapT, minFilter, magFilter, format: THREE.RGBAFormat, type: dataType, depthBuffer: false });
		};
		/** zero-filled float texture. NB: needsUpdate is never set, so three binds its empty texture → initial state = 0 */
		this.createTexture = function () {
			// EFF: the original allocated a zero Float32Array (sizeX·sizeY·4 = 24 MB at 1225²) that three never uploads (needsUpdate is
			// never set, so the pass-through samples an empty texture → 0). A DataTexture with no data behaves the same without the 24 MB.
			return new THREE.DataTexture(null, sizeX, sizeY, THREE.RGBAFormat, THREE.FloatType);
		};
		this.renderTexture = function (input, output) {
			passThruUniforms.passThruTexture.value = input;
			this.doRenderTarget(passThruShader, output);
			passThruUniforms.passThruTexture.value = null;
		};
		this.doRenderTarget = function (material, output) {
			const current = renderer.getRenderTarget();
			mesh.material = material;
			renderer.setRenderTarget(output);
			renderer.render(scene, camera);
			mesh.material = passThruShader;
			renderer.setRenderTarget(current);
		};
	}
}

export class ParamSet {
	#meta = {};
	#values = {};
	constructor(defs) { Object.keys(defs).forEach(n => this.addParameter(n, defs[n].type, defs[n].value, defs[n].metaData)); }
	addParameter(name, type, value, metaData) { this.#meta[name] = { type, metaData }; this.#values[name] = value; }
	injectUniforms(uniforms) { Object.keys(this.#meta).forEach(n => { uniforms[n] = { value: this.#values[n] }; }); }
	getUniformsString() { let s = ''; Object.keys(this.#meta).forEach(n => { s += 'uniform ' + this.#meta[n].type + ' ' + n + ';\n'; }); return s; }
	getValues() { return this.#values; }
	setValue(name, value) { this.#values[name] = value; }
	getParam(name) { return this.#meta[name]; }
	getParams() { return this.#meta; }
}
