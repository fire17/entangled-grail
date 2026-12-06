// Reaction-diffusion on a 400×400 float ping-pong (original: anonymous base class + `Se`).
// Gray-Scott with a 9-tap laplacian (.2 edges ± bias, .05 corners), Da=1, Db=.5, f=.029,
// k=.05876, t=1, all scaled by `scale`; iteration 0 seeds B in a ring of discs (rd/seedMain).
// © Bjørn Staal, "Entangled" (fxhash VERTEX 2024) — this file is derived from it, see NOTICE.md
import { glsl, lib } from '../src/shaders/index.js';
import { ParamSet } from './gpgpu.js';
const THREE = window.THREE;

/** generic full-screen ping-pong pass with an `iteration` counter */
class PingPongPass {
	#rtOptions; #renderer; #scene; #camera; #mesh; #size; #material; #targets = []; #prevIndex = 1; #curIndex = 0; #iteration = 0; #screenMaterial;
	constructor(renderer, fragmentShader, uniforms, width, height, options = {}) {
		fragmentShader = this.#withHeader(fragmentShader);
		this.#rtOptions = {
			type: THREE.FloatType, format: THREE.RGBAFormat,
			wrapS: options.wrapS || THREE.ClampToEdgeWrapping, wrapT: options.wrapT || THREE.ClampToEdgeWrapping,
			minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
		};
		this.#renderer = renderer;
		this.#scene = new THREE.Scene();
		this.#camera = new THREE.Camera();
		this.#camera.position.z = 1;
		this.#size = new THREE.Vector2(width, height);
		this.#targets.push(this.#createTarget(width, height));
		this.#targets.push(this.#createTarget(width, height));
		(uniforms = uniforms || {}).iteration = { value: 0 };
		uniforms.prevTex = { value: this.#targets[0].texture };
		this.uniforms = uniforms;
		this.#material = this.#createMaterial(fragmentShader, uniforms);
		this.#mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.#material);
		this.#scene.add(this.#mesh);
		this.#createScreenMaterial();
	}
	#createScreenMaterial() {
		const frag = this.#withHeader(glsl('rd/screen.frag'));
		const size = new THREE.Vector2();
		this.#renderer.getSize(size);
		this.#screenMaterial = this.#createMaterial(frag, { prevTex: { value: this.#targets[0].texture }, screenSize: { value: size } });
	}
	#withHeader(s) { return glsl('rd/header') + s; }
	#createMaterial(fragmentShader, uniforms) {
		uniforms = uniforms || {};
		const m = new THREE.ShaderMaterial({ uniforms, vertexShader: glsl('gpgpu/fullscreen.vert'), fragmentShader });
		m.defines.resolution = 'vec2( ' + this.#size.x.toFixed(1) + ', ' + this.#size.x.toFixed(1) + ' )'; // sic: x twice (square anyway)
		return m;
	}
	/** NB: ignores its arguments and always uses #rtOptions (verbatim quirk) */
	#createTarget = function (w, h) { return new THREE.WebGLRenderTarget(w, h, this.#rtOptions); };
	#swap() { this.#prevIndex = this.#curIndex; this.#curIndex = 0 == this.#curIndex ? 1 : 0; }
	render() {
		const prev = this.#renderer.getRenderTarget(), target = this.getCurrentTarget();
		this.#mesh.material = this.#material;
		this.updateUniforms();
		this.#renderer.setRenderTarget(target);
		this.#renderer.render(this.#scene, this.#camera);
		this.#renderer.setRenderTarget(prev);
		this.#swap();
		this.#iteration++;
	}
	getCurrentTarget() { return this.#targets[this.#curIndex]; }
	getPrevTarget() { return this.#targets[this.#prevIndex]; }
	updateUniforms() {
		const prev = this.getPrevTarget(), u = this.#material.uniforms;
		u.iteration.value = this.#iteration;
		u.prevTex.value = prev.texture;
		return u;
	}
	renderToScreen() {
		const size = new THREE.Vector2();
		this.#renderer.getSize(size);
		this.#screenMaterial.uniforms.screenSize.value = size;
		this.#mesh.material = this.#screenMaterial;
		this.#renderer.render(this.#scene, this.#camera);
	}
	/** the texture of the CURRENT write target (i.e. after a render: the older state) — verbatim */
	getTexture() { return this.#targets[this.#curIndex].texture; }
	getSize() { return this.#size; }
	restart() { this.#iteration = 0; }
}

export class ReactionDiffusionPass extends PingPongPass {
	parameters;
	constructor(renderer, width, height, mainShader, options = {}) {
		mainShader = mainShader || glsl('rd/defaultMain');
		const params = new ParamSet({
			Da: { type: 'float', value: 1, metaData: { min: 0, max: 1 } },
			Db: { type: 'float', value: .5, metaData: { min: 0, max: 1 } },
			f: { type: 'float', value: .029, metaData: { min: 0, max: .1, step: .001 } },
			k: { type: 'float', value: .05876, metaData: { min: 0, max: .1 }, step: .001 },
			t: { type: 'float', value: 1, metaData: { min: 0, max: 1 } },
			scale: { type: 'float', value: 1, metaData: { min: 1, max: 100 } },
			biasX: { type: 'float', value: 0, metaData: { min: -.1, max: .1, step: .001 } },
			biasY: { type: 'float', value: 0, metaData: { min: -.1, max: .1, step: .001 } },
		});
		const uniforms = {};
		params.injectUniforms(uniforms);
		super(renderer, glsl('rd/reactionDiffusion.frag', { UNIFORMS: params.getUniformsString(), PI: lib.PI, MAIN: mainShader }), uniforms, width, height, options);
		this.parameters = params;
	}
	updateUniforms() { const u = super.updateUniforms(); this.parameters.injectUniforms(u); }
	render() { super.render(); }
}
