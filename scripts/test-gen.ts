import { buildBuckyball } from '../src/geometry';
import { generate, validate, DENSITIES } from '../src/generator';

const g = buildBuckyball();
let bad = 0;
for (const k of [3, 4, 5, 6]) {
  for (const d of DENSITIES) {
    const used: number[] = [];
    let ms = 0;
    for (let i = 0; i < 20; i++) {
      const t = Date.now();
      const sol = generate(g, k, d.fraction);
      ms += Date.now() - t;
      const errs = validate(g, sol.edgeColor, k);
      if (errs.length) { bad++; console.log('INVALID', k, d.id, errs); }
      used.push(sol.edgeColor.filter((c) => c >= 0).length);
    }
    console.log(`colors=${k} ${d.id.padEnd(6)} target=${Math.round(90 * d.fraction)} used min=${Math.min(...used)} max=${Math.max(...used)} avg=${(used.reduce((a, b) => a + b) / used.length).toFixed(1)} avgms=${(ms / 20).toFixed(0)}`);
  }
}
console.log(bad ? `${bad} invalid` : 'all valid');
