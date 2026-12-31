// Draws Verbatim's crayon-doodle icons: naive creatures and scrawls, hand-placed in a 48 box, wobbled and
// stippled by an SVG filter, then rendered once into a single alpha sprite (src/icons.png) that CSS masks
// tint with currentColor. `node scripts/icons.mjs build [sheet.png] [before.png]` writes everything;
// `preview` only the sheet. The sheet compares the new sprite with before.png (default: the sprite on disk).
import {Resvg} from '@resvg/resvg-js'
import {readFileSync,writeFileSync} from 'node:fs'
import {crc32,deflateSync} from 'node:zlib'

// Drawing helpers. Strokes are the default; `blob` is a solid crayon fill whose extra subpaths punch holes.
const line=(d,w)=>`<path${w?` stroke-width="${w}"`:''} d="${d}"/>`
const dot=(x,y,r=1.6)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="#000" stroke="none"/>`
const blob=d=>`<path fill="#000" fill-rule="evenodd" stroke="none" d="${d}"/>`
const hole=(x,y,r=1.9,ry=r)=>`M${x-r} ${y}a${r} ${ry} 0 1 0 ${2*r} 0a${r} ${ry} 0 1 0 ${-2*r} 0z`
const at=(x,y,turn,body,scale=1)=>`<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${body}</g>`
// A ring drawn the way a hand closes a circle: round the back, then overshoot the start a little.
const ring=(x,y,r,w=3)=>line(`M${x+.7} ${y-r}A${r} ${r*1.05} 0 0 0 ${x-.3} ${y+r*1.05}A${r*1.07} ${r} 0 0 0 ${x+1.7} ${y-r+.8}`,w)
// Every arrow ends in the same solid dart, pointing right until turned.
const dart=blob('M14 0C9.4-2.2 4.8-4.8.4-8 1.8-5.2 2.6-2.6 2.8 0 2.6 2.6 1.8 5.2.6 7.8 5 5 9.6 2.4 14 0Z')
// The mascot: a one-eyed ghost glancing sideways, about 33 by 38 around its own middle. It is the favicon,
// and it is who leaves when you sign out.
export const ghost=blob('M-14.9 15.6C-15.9 7.4-17.3-2.4-13.9-9.8-11.1-16-5.9-19.2.1-19 6.3-18.8 11.5-15.4 14.1-9 16.9-1.8 15.7 7.4 14.9 15.8 13.3 18.8 9.7 18.4 8.3 13.8 6.9 18.4 2.1 18.8.5 14-.9 18.6-5.7 19-7.3 14.2-8.7 18.4-12.9 19-14.9 15.6Z'+hole(.9,-4.4,8.4,7.6))+dot(4.4,-3.8,3.4)

export const icons={
 help:line('M16.6 18.6c-2.6-.4-4-2.8-3.4-5.4 1.2-4.8 5.8-8 11.6-7.8 6.2.2 10.4 4.4 10 9.8-.4 4.6-4.6 6.4-7.4 9.6-1.2 1.4-1.6 2-1.6 2.6',4)+ring(25.6,38,4.6,2.4)+dot(26.7,38.8,1.5),
 restart:line('M10.2 25.6c-.6 7.2 3.8 14 11.2 15.6 7.6 1.6 15-2.8 16.8-10.2 1.8-7.4-2.4-14.8-9.6-17')+at(29,14,186,dart)+ring(24,28,4.6,2.4)+dot(22.9,27,1.5),
 skip:line('M7.6 36.8c.2-13.2 5.2-23.6 13.4-26 6.2-1.6 11.4 2 13.4 8.4')+at(34,18.6,70,dart)+ring(20.4,35,4.4,2.4)+dot(21.5,34,1.5),
 expand:line('M7.5 17c-.4-3.2-1-6.4.2-9 2.6-1 6-.4 9.4-.8')+line('M31 7.4c3.2.4 6.6-.4 9.2.6 1 2.8.2 6 .6 9.2')+line('M40.6 31c.2 3.2 1 6.4-.4 9-2.6 1.2-6 .2-9.2.8')+line('M17.2 40.6c-3.2-.4-6.4.6-9-.6-1.2-2.6-.2-5.8-.8-9')+line('M12.6 24.8c3.2-5 7-7.4 11.4-7.4 4.4.2 8 2.6 11 7-3.2 4.6-7 6.8-11.4 6.6-4.2-.2-8-2.2-11-6.2z',3)+dot(24,24.2,3.4)+line('M16.8 18.4l-1.6-3M24 15.6l.2-3.2M31.2 18l1.8-2.8',2.6),
 shrink:line('M15.2 6.6c.4 2.8.8 5.8-.2 8.2-2.4 1-5.4.4-8.4.6')+line('M41.4 15.2c-2.8.4-5.8.8-8.2-.2-1-2.4-.4-5.4-.6-8.4')+line('M32.8 41.4c-.4-2.8-.8-5.8.2-8.2 2.4-1 5.4-.4 8.4-.6')+line('M6.6 32.8c2.8-.4 5.8-.8 8.2.2 1 2.4.4 5.4.6 8.4')+line('M15.4 20.4c2.2 3.6 5.2 5.2 8.6 5.2 3.4-.2 6.4-1.8 8.6-5.2',3)+line('M18.4 25.4l-1.6 2.6M24 27.4l.1 3M29.6 25.4l1.6 2.6',2.4),
 settings:line('M11.2 6.4c.3 1.4-.2 2.4.1 3.4M11 24.4c-.5 5.6.4 11.6-.1 17.2',3.6)+ring(11,17,5,2.4)+dot(10.2,16.4,1.5)+line('M24.2 6.4c-.6 5.6.4 11.4-.2 17M24 37.6c.2 1.4-.1 2.6.1 4',3.6)+ring(24,30.5,5,2.4)+dot(24.8,31.4,1.5)+line('M37 6.4c.4 2.8-.3 5.4.1 8.2M36.8 28.6c-.4 4.2.4 8.6 0 13',3.6)+ring(37,21.5,5,2.4)+dot(38,21.2,1.5),
 moon:blob('M31 6.6C20 5.4 9.6 12.4 9.2 24 8.8 35 18 42.6 31.6 40.8 26 39.4 22.6 35.6 22 31.2l2.6-1.6-2-1.8C24.2 26.6 27.2 26 28.2 24 26 22.2 23.6 20.6 22.6 17.6 22 13 25.6 9 31 6.6Z'+hole(17.6,19.4,2))+line('M37.6 11.6l.4 6.4M34.6 13.6l6 2.6M35 17l5.4-4',2.2),
 sun:line('M14.8 24.2c.2-5.4 4.2-9.2 9.4-9 5.4.2 9.2 4.4 9 9.6-.4 5.2-4.4 9-9.6 8.8-5.2-.4-9-4.2-8.8-9.4z')+dot(20.6,22.8,1.5)+dot(27.4,22.6,1.5)+line('M20 27.2c1.6 2.2 5.6 2.4 7.8-.2',2.6)+line('M24.2 10.6l-.4-5M32.6 13.8l3.4-3.8M37.6 24.4l5-.6M33.6 34.4l3.4 3.6M23.8 38.2l.4 4.6M14.6 34.6l-3.6 3.4M10.6 24.6l-5 .4M15 14.4l-3.4-3.6',3.2),
 practice:line('M7.6 13.4c9.4-1.8 23.6-2 32.8-.4 1.6 5 1.4 11-.2 16-9.8 1.6-23 1.6-32.4.2-1.6-5.2-1.6-10.6-.2-15.8z')+dot(14,18.8,1.8)+dot(20.6,18.4,1.8)+dot(27.4,18.6,1.8)+dot(34,18.4,1.8)+line('M16.8 24.6c4.8.6 9.8.2 14.4-.2',3.2)+line('M16 30.4c.4 2.6-.2 5-.4 7.4l4.4.6M31.2 30.2c.2 2.6.6 5 .2 7.6l4.6.2',3.2),
 profile:line('M13.6 41.6c.6-3.2.8-6-.6-9.4-3.6-3.8-5-9.4-3.4-14.8C11.4 11.6 17 7.6 23.4 7.8c5.4.2 9.4 3.6 10.2 8.6l6 8-5 1.8c.4 1.6.4 2.8 0 4.2')+line('M34.6 30.6l-4.6-.8',3)+line('M34.4 30.8c.2 2.8-1.4 5-4.2 5.4l-4.2-.4c-.6 2-.4 3.8 0 5.8')+dot(27.8,19.4,2)+line('M17.8 20.6c-2 1.2-2 3.8.2 4.8',2.6)+line('M17.6 10l-2-3.2M21.6 8.2l-.4-3.4M25.6 8.4l1.4-3',2.6),
 test:line('M13 24.2c.2-6.4 4.8-11 11.2-10.8 6.4.2 11 5.2 10.8 11.6-.4 6.2-5.2 10.8-11.4 10.6-6.2-.4-10.8-5.2-10.6-11.4z')+line('M24.2 13v-4.6M19.6 7.6c3 .6 6.2.2 9-.2',3.6)+line('M33.6 15l2.8-2.8',3.4)+line('M24.2 25l-3.8-6.2',3)+dot(24.2,25,1.9)+line('M19.6 35.4c-.4 1.8-.6 3.6-.4 5.4l3.8.4M28.6 35.4c.6 1.6 1 3.4.8 5.2l4 .2',3.2),
 vocabulary:line('M24.4 7.4C14 7 6.6 13.2 6.4 21.4c-.2 5.2 2.6 9.4 6.8 12-.2 2.8-1.2 5.4-3.2 7.8 4.6-.6 8.2-2.4 10.8-5 9.8 1.4 20.4-3.6 21-13.6.6-9-7-15-17.4-15.2z')+line('M13.8 21.8c3-4.6 6.6-6.8 10.6-6.8 4 .2 7.4 2.4 10.2 6.6-3 4.2-6.4 6.2-10.4 6-4-.2-7.4-2-10.4-5.8z',2.6)+dot(24.8,21.4,2.8),
 signout:line('M17.6 7.4c-3 .4-6-.4-8.6.6-1 10.4-.6 21.6.2 32 2.8.8 5.6.2 8.6.6')+at(32,24.4,12,ghost,.6),
 close:line('M9.4 9.8c5 4.6 9.8 10 15 15 4.8 4.8 9.8 9.4 14.4 14.6',4)+line('M39 9.2c-5.4 5.4-10.4 10.2-15.4 15.6-4.8 5-9.4 9.8-14.6 15'),
 check:line('M8.6 25.4c3.4 3.2 6.4 7 9.2 11.2',4.6)+line('M17.8 36.8c5-10 11.8-19.2 21.4-27.6',4.2),
 // Sentences: a capital A, a small a and a full stop, scrawled.
 // The day streak: a flame with a smaller one inside, and crayon numerals to count the days.
 flame:line('M24.8 5.2c1.4 6.6-3.4 10-6.8 14.4-3.6 4.6-5.8 9.6-4.4 14.8 1.4 5.2 5.8 8.4 11.2 8.4 6-.2 10.6-4 11.2-9.8.6-5.6-2.2-9.6-4.8-13.8-1 2.6-2.4 4.4-4.4 5.6.8-7 0-14.4-2-19.6z',4)+line('M24.4 29.4c-2.6 2.4-3.8 5-3.2 7.4.6 2.2 2.2 3.2 3.8 3 2-.2 3.4-1.6 3.6-3.6.2-2.6-1.8-4.6-4.2-6.8z',3),
 d0:line('M24 7.5c-6.5.3-9.6 7.6-9.4 16.8.2 9 3.4 16.2 9.8 16.2 6.4-.2 9.4-7.6 9.2-16.6-.2-9-3.2-16.6-9.6-16.4z',4.2),
 d1:line('M17 15.6c3.2-2 5.8-4.6 8-7.8.6 11 .2 22.2.6 33.2',4.2),
 d2:line('M15.2 15.4c1.8-5.2 6-8 10.4-7.6 5 .4 8 4 7.6 8.6-.6 6.4-10.6 14.6-17.8 23.8 6.4-.6 12.6-.4 18.6.2',4.2),
 d3:line('M15.4 10.8c5-3.6 14.6-4.2 16 2.6 1 5.4-4 8.8-9.6 9.8 6.6.2 11.6 3.6 11 9.4-.8 7.6-11.6 9.6-18.2 4.8',4.2),
 d4:line('M27.6 7.8c-4.6 7.4-9.2 14.6-13.4 22.4 6.8.4 13.6.2 20.2-.2',4.2)+line('M28.2 18.4c-.4 7.4.2 15 .2 22.4',4.2),
 d5:line('M32 8.2c-4.8-.4-9.6-.2-14.2.2-.6 4.8-1.2 9.6-1.4 14.4 5.6-3 13.6-2.4 16 3.8 2.4 6.4-2 12.6-8.4 13.6-3.6.4-6.8-.8-9.2-3',4.2),
 d6:line('M30.8 8c-8 2.6-13.6 10.6-14.6 20.4-.8 7.2 2.6 12 8.2 12.2 5.4.2 9.2-4 9-9.4-.2-5.2-4-8.6-8.8-8.4-3.8.2-6.8 2.6-8.2 6',4.2),
 d7:line('M14.8 8.6c6.2-.6 12.6-.4 18.8.2-5.4 10-9.6 20.8-12.2 32',4.2),
 d8:line('M24.2 23c-5-1.4-8.2-4.6-7.8-8.6.4-4.2 3.8-6.8 8-6.6 4.2.2 7.4 3 7.2 7-.2 3.8-3.2 6.6-7.4 8.2-5.6 1.6-9.4 5-9.2 9.8.2 4.8 4 7.8 9.2 7.8 5.2-.2 8.8-3.4 8.8-8 0-4.6-3.6-7.8-8.8-9.6z',4.2),
 d9:line('M32 17.6c-.6-5.6-4-9.6-9-9.6-5.2.2-8.6 4.2-8.4 9.2.2 5 3.8 8.2 8.6 8 4.4-.2 7.8-3.2 8.8-7.6.6 8.6-.6 17.8-9.6 23.2',4.2),
 sentences:line('M5.6 37.6c2.6-8.6 5.4-17.4 9-25.8 3.4 8.2 6.2 17 8.6 25.6',4)+line('M9.2 29.4c3.6-.6 7-.4 10.6.2',3.2)+line('M37.4 27.4c-3.4-3.6-9.8-1.8-10.2 3.8-.4 5.4 6 8 10.4 3.4',3.6)+line('M37.8 24.8c-.4 4.4.2 8.6.6 12.8',3.6)+dot(43.6,37.2,2.2),
 export:line('M24.2 5.6c.5 3.2-.3 6.4-.1 9.4',4)+at(24,13.5,90,dart)+line('M7.6 28.6c-.4 2.8-.8 5.8.6 8.2 10.2 1.2 21.4 1 31.4-.2 1.4-2.4.8-5.4.6-8.4')+line('M14 38.4l-1 4.2M33.6 38.2l1.2 4.4',3),
}
// The app has no dark mode and no help button, so the moon, sun and question mark stay out of the sprite.
export const names=Object.keys(icons).filter(name=>!["moon","sun","help","check"].includes(name))

// One drawing's crayon. An unsteady hand first (low-frequency displacement, in drawing units, so every size
// wobbles alike), then crayon in two layers, each thresholded hard so the result is near-binary alpha that
// stays crisp when the browser scales it down:
// - the core: the mark blurred a little plus coarse noise, so it stays solid but its edge is ragged and the
//   odd pinhole opens inside;
// - the specks: the peaks of a second noise, kept only in a thin band on and right beside the mark (no
//   speckled paper), so the edge breaks into stipple and a few specks stray just outside.
// `speck` is the grain in drawing units (the box is 48). Size it for the pixels the drawing finally gets on
// screen, not the pixels it is rendered at: grain finer than a screen pixel is averaged into gray fuzz when
// the image is scaled down. `weight` thickens every mark a touch.
// (Mind that `ink` parses: a NaN in the last matrix makes resvg drop it silently, threshold and all, which
// is what once left every mark in a soft gray halo.)
const rgb=hex=>(hex.length===4?hex.replace(/\w/g,'$&$&'):hex).match(/\w\w/g).map(c=>(parseInt(c,16)/255).toFixed(3))
export const crayon=(id,seed,{ink='#000',speck=1,weight=0}={})=>{
 const [r,g,b]=rgb(ink)
 return `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="48" height="48" color-interpolation-filters="sRGB">
 <feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="${seed}"/>
 <feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="wave"/>
 <feDisplacementMap in="SourceGraphic" in2="wave" scale="5" xChannelSelector="R" yChannelSelector="G"/>
 ${weight?`<feMorphology operator="dilate" radius="${weight}"/>`:''}
 <feGaussianBlur stdDeviation="${.45*speck}" result="soft"/>
 <feTurbulence type="fractalNoise" baseFrequency="${.5/speck}" numOctaves="1" seed="${seed+40}"/>
 <feComposite in="soft" operator="arithmetic" k2="1" k3="1.3" k4="-.65" result="core"/>
 <feGaussianBlur in="soft" stdDeviation="${.95*speck}"/>
 <feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 30 -3" result="near"/>
 <feTurbulence type="fractalNoise" baseFrequency="${.5/speck}" numOctaves="1" seed="${seed+80}"/>
 <feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 30 -19.5"/>
 <feComposite in2="near" operator="in"/>
 <feComposite in="core" operator="over"/>
 <feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 24 -11"/>
</filter>`
}
// A drawing in its cell, drawn a touch small so the wobble and the fringe stay inside it.
const draw=(body,id,x=0)=>`<g transform="translate(${x} 0)" filter="url(#${id})"><g transform="translate(1 1) scale(.958)" fill="none" stroke="#000" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></g>`
const svg=(w,h,body)=>`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}">${body}</svg>`
const png=(markup,width)=>new Resvg(markup,{fitTo:{mode:'width',value:width}}).render().asPng()

// The sprite. The app shows a cell at 25 to 34 CSS px, 50 to 68 device px on a Retina screen, so a 144 px
// cell is scaled down about 2.5 times; a speck of one drawing unit lands on about one device pixel there.
const cell=144,speck=1,weight=.1,n=names.length
const strip=(ink,list=names)=>png(svg(list.length*48,48,list.map((name,i)=>crayon('f'+i,500+i,{ink,speck,weight})+draw(icons[name],'f'+i,i*48)).join('')),list.length*cell)
const sprite=strip('#000')

// The favicon is the crayon keyboard himself, the way theodore.net does its bear: black crayon on a
// flat light-gray square, no rounding (a shade paler than that site's #dadada, with a lighter line: he asked for it lighter). Like that site, the page links one large picture and
// leaves the scaling to the browser, which does it more smoothly than a tiny hand-made copy would look.
// The sign-in page gets him on nothing, in the page's ink.
const tile='#ececec',ink='#282640'
const keyboard=at(24,24,0,`<g transform="translate(-24.1 -25.4)">${icons.practice}</g>`,1.16)
const portrait=(color,background='')=>png(svg(48,48,background+crayon('fav',11,{ink:color,speck:.3,weight:.12})+`<g transform="translate(4.3 4.3) scale(.82)">${draw(keyboard,'fav')}</g>`),512)
const master=portrait('#000000',`<rect width="48" height="48" fill="${tile}"/>`)
const shrunk=size=>png(svg(size,size,`<image width="${size}" height="${size}" image-rendering="optimizeQuality" xlink:href="data:image/png;base64,${master.toString('base64')}"/>`),size)
const favicons=Object.fromEntries([180,192,512].map(size=>[size,size===512?master:shrunk(size)]))
const mascot=png(svg(48,48,crayon('fav',11,{ink,speck:.3,weight:.1})+draw(keyboard,'fav')),360)
// What a link to the site shows in Messages and other chats: the favicon's own flat gray tile, wide, with him
// small in the middle in the same black. (Beige with a brown figure was tried; he liked this one more.)
const card=tile,figure=portrait('#000000').toString('base64')
const social=png(svg(1200,630,`<rect width="1200" height="630" fill="${card}"/><image x="465" y="180" width="270" height="270" image-rendering="optimizeQuality" xlink:href="data:image/png;base64,${figure}"/>`),1200)

// The sprite on disk before this build (or the one given as a third argument), kept for the sheet's
// before-and-after; then write everything.
const before=readFileSync(process.argv[4]??'src/icons.png')
if(process.argv[2]!=='preview'){
 writeFileSync('src/icons.png',sprite)
 writeFileSync('src/icons.json',JSON.stringify(names))
 for(const size in favicons)writeFileSync(`public/icon-${size}.png`,favicons[size])
 writeFileSync('public/mascot.png',mascot)
 writeFileSync('public/social.png',social)
}

// Raw pixels in and out, for scaling the sprite the way a browser does: resvg decodes (premultiplied RGBA),
// a box filter averages each screen pixel's share of the sprite, and a minimal encoder writes straight RGBA.
const decode=buf=>{const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20),r=new Resvg(svg(w,h,image(buf,0,0,w,h)),{fitTo:{mode:'width',value:w}}).render();return {w,h,px:r.pixels}}
const encode=(w,h,rgba)=>{
 const chunk=(type,data)=>{const len=Buffer.alloc(4),crc=Buffer.alloc(4),td=Buffer.concat([Buffer.from(type),data]);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc])}
 const head=Buffer.alloc(13);head.writeUInt32BE(w,0);head.writeUInt32BE(h,4);head.set([8,6,0,0,0],8)
 const rows=Buffer.alloc((w*4+1)*h);for(let y=0;y<h;y++)rows.set(rgba.subarray(y*w*4,(y+1)*w*4),y*(w*4+1)+1)
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
// A strip of square alpha cells scaled so each cell is `size` px, tinted `color`.
const scaled=(buf,size,color)=>{
 const {w,h,px}=decode(buf),f=h/size,W=Math.round(w/f),out=Buffer.alloc(W*size*4),[r,g,b]=rgb(color).map(v=>Math.round(v*255))
 for(let y=0;y<size;y++)for(let x=0;x<W;x++){
  let sum=0,area=0
  for(let sy=Math.floor(y*f);sy<Math.ceil((y+1)*f);sy++)for(let sx=Math.floor(x*f);sx<Math.ceil((x+1)*f);sx++){
   const k=(Math.min(sy+1,(y+1)*f)-Math.max(sy,y*f))*(Math.min(sx+1,(x+1)*f)-Math.max(sx,x*f));sum+=px[(sy*w+sx)*4+3]*k;area+=k
  }
  out.set([r,g,b,Math.round(sum/area)],(y*W+x)*4)
 }
 return encode(W,size,out)
}

// A review sheet made from the very pixels the app gets: the sprite magnified (then the drawings that are
// not shipped), the icons at interface size (44 device px, and 22 for a plain display) on the page and on a
// dark one, that row magnified; then the real sprite before and after this build, box-scaled to 50, 56 and
// 68 px cells as a Retina screen shows them, at actual size and a few magnified 4x pixel for pixel; then
// the favicon at 16, 32 (both also magnified), 180 and 512 on light and dark tab bars.
const W=1720
const image=(buf,x,y,w,h,crisp)=>`<image x="${x}" y="${y}" width="${w}" height="${h}" xlink:href="data:image/png;base64,${buf.toString('base64')}"${crisp?' image-rendering="optimizeSpeed"':''}/>`
const shrink=(buf,w,h,to)=>png(svg(w,h,image(buf,0,0,w,h)),to)
const shown=[...names,...Object.keys(icons).filter(name=>!names.includes(name))],m=shown.length
// Cell i of a strip of `count` cells `was` px square, drawn `size` px square at x, y.
const cut=(buf,was,count,i,x,y,size)=>`<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 ${was} ${was}">${image(buf,-i*was,0,count*was,was,size>was)}</svg>`
const cells=(buf,was,from,to,x,y,size,gap=0)=>shown.slice(from,to).map((_,k)=>cut(buf,was,m,from+k,x+k*(size+gap),y,size)).join('')
const wrap=(buf,was,per,x,y,size)=>Array.from({length:Math.ceil(m/per)},(_,r)=>cells(buf,was,r*per,r*per+per,x,y+r*size,size)).join('')
const page=(bg,fg,y,zoomed)=>{
 const big=strip(fg,shown),real=shrink(big,m*cell,cell,m*44),plain=shrink(real,m*44,44,m*22),h=zoomed?Math.ceil(m/9)*160:0
 return [`<rect y="${y}" width="${W}" height="${h+70+Math.ceil(m/16)*88+16}" fill="${bg}"/>${zoomed?wrap(big,cell,9,24,y+8,160):''}
 ${cells(real,44,0,m,24,y+h+14,44,8)}${cells(plain,22,0,m,24+m*52+24,y+h+25,22,6)}${wrap(real,44,16,24,y+h+70,88)}`,h+70+Math.ceil(m/16)*88+16]
}
const [light,a]=page(tile,ink,0,true),[dark,b]=page('#333','#9f9999',a,false)
// Before (left of each pair of rows, a gray bar) and after (a dark bar), at 50, 56 and 68 px.
const picked=['help','practice','profile','vocabulary'].map(name=>names.indexOf(name))
let c=a+b+16
const compare=[50,56,68].flatMap(size=>[[before,'#bbb'],[sprite,ink]].map(([buf,mark])=>{
 const small=scaled(buf,size,ink),count=Math.round(decode(small).w/size),y=c
 c+=size*4+12
 return `<rect x="8" y="${y}" width="6" height="${size*4}" fill="${mark}"/>`+names.map((_,i)=>cut(small,size,count,i,24+(i%7)*(size+6),y+Math.floor(i/7)*(size+6),size)).join('')
  +picked.map((i,k)=>cut(small,size,count,i,24+7*(size+6)+16+k*(size*4+8),y,size*4)).join('')
})).join('')
const comparison=`<rect y="${a+b}" width="${W}" height="${c-a-b+4}" fill="${tile}"/>${compare}`,t=c+4
const tabs=[['#dee1e6',t],['#202124',t+200]].map(([bg,y])=>`<rect y="${y}" width="${W}" height="200" fill="${bg}"/>${image(favicons[192],24,y+12,16,16)}${image(favicons[192],52,y+12,32,32)}${image(favicons[192],110,y+10,128,128,1)}${image(favicons[192],260,y+10,128,128,1)}${image(favicons[180],410,y+10,180,180)}${image(favicons[512],610,y+10,180,180)}`).join('')
writeFileSync(process.argv[3]??'/tmp/icons-sheet.png',png(svg(W,t+400,light+dark+comparison+tabs),W))
