import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

// A sun mark on the default accent. Needs sharp: npm i -D sharp && npm run icons
const sun = (scale) => `<g transform="translate(256 256) scale(${scale}) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"/></g>`;
const square = (radius, scale) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="#1F6F68"/>${sun(scale)}</svg>`;

const write = async (svg, size, file) => writeFileSync(`public/${file}`, await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer());
await write(square(0, 11), 180, 'apple-touch-icon.png');
await write(square(112, 11), 192, 'icon-192.png');
await write(square(112, 11), 512, 'icon-512.png');
await write(square(0, 8), 512, 'icon-512-maskable.png');
writeFileSync('public/favicon.svg', square(112, 11));
console.log('icons written');
