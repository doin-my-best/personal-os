import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

/*
 * The Doin' My Best mark: the day line, white on semi-black. A track with the morning filled in
 * and a dot for "now", set off from the line by a ring of background, like the app's day line.
 * Needs sharp (npm i --no-save --include=dev sharp && npm run icons).
 */
const BG = '#1C1C1E';
const mark = (scale = 1) => `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
  <path d="M120 256H392" stroke="#fff" stroke-opacity="0.34" stroke-width="24" stroke-linecap="round"/>
  <path d="M120 256H300" stroke="#fff" stroke-width="24" stroke-linecap="round"/>
  <circle cx="300" cy="256" r="48" fill="${BG}"/>
  <circle cx="300" cy="256" r="32" fill="#fff"/>
</g>`;
const icon = (radius, scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="${BG}"/>${mark(scale)}</svg>`;

const write = async (svg, size, file) => writeFileSync(`public/${file}`, await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer());
// iPhone rounds the corners itself, so its icon is a full square.
await write(icon(0, 1.25), 180, 'apple-touch-icon.png');
await write(icon(112, 1.2), 192, 'icon-192.png');
await write(icon(112, 1.2), 512, 'icon-512.png');
// Maskable icons get cropped to a circle or squircle; the mark already sits inside the safe zone.
await write(icon(0, 1.05), 512, 'icon-512-maskable.png');
writeFileSync('public/favicon.svg', icon(112, 1.3));
console.log('icons written');
