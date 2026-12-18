import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { normalizeState } from '../electron/defaults.js';

const bundle = await build({
  entryPoints: ['src/lib/appearance.js'], platform: 'node', format: 'esm', bundle: true, write: false,
});
const { palettes, defaultAccent, normalizeColor, activeAccent, themeStyle } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

assert.equal(normalizeColor(' #aaBbee '), '#AABBEE');
for (const bad of [null, 123, {}, '', '#123', '#1234567', 'ffg433', 'red', 'var(--ink)']) {
  assert.equal(normalizeColor(bad), null);
  assert.equal(activeAccent({appearance:'custom',customAccent:bad}), defaultAccent);
}
assert.equal(activeAccent(normalizeState({}).settings),defaultAccent);
const saved = normalizeState({settings:{ appearance:'custom',customAccent:'#121212' }});
assert.equal(activeAccent(saved.settings),'#121212');
assert.equal(activeAccent({...saved.settings,appearance:defaultAccent}),defaultAccent);

function lightness(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
    .map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
for (const [,color] of palettes) assert.equal(activeAccent({appearance:color}),color);
const samples=palettes.map(([,color])=>color);
for(let r=0;r<256;r+=17) for(let g=0;g<256;g+=17) for(let b=0;b<256;b+=17) {
  samples.push('#'+[r,g,b].map(x=>x.toString(16).padStart(2,'0')).join(''));
}
for(const input of samples){
  const style=themeStyle(input);
  assert.ok(1.05/(lightness(style['--accent'])+0.05)>=4.5,input+' button');
  assert.ok((lightness(style['--accent-soft'])+0.05)/(lightness(style['--accent-dark'])+0.05)>=4.5,input+' tint');
}
console.log(samples.length+' palette and custom accent tests passed.');
