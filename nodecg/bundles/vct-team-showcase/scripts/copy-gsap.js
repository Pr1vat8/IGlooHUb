'use strict';
const fs = require('fs');
const path = require('path');
const source = path.join(__dirname, '..', 'node_modules', 'gsap', 'dist', 'gsap.min.js');
const dest = path.join(__dirname, '..', 'graphics', 'vendor', 'gsap.min.js');
if (!fs.existsSync(source)) {
  console.error('GSAP not installed. Run npm install in this bundle folder.');
  process.exit(1);
}
fs.mkdirSync(path.dirname(dest), {recursive:true});
fs.copyFileSync(source, dest);
console.log('Installed local GSAP at graphics/vendor/gsap.min.js (works offline).');
