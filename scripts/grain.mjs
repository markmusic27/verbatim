// Draws src/grain.png: a small seamless tile of crayon grain (mostly solid, with paler specks, not holes), used as a
// mask so text set in the handwriting font looks drawn in crayon without a costly live filter.
import {Resvg} from '@resvg/resvg-js'
import {writeFileSync} from 'node:fs'
const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><filter id="g" x="0" y="0" width="256" height="256" filterUnits="userSpaceOnUse">
<feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="2" seed="5" stitchTiles="stitch"/>
<feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -9 5.6"/>
<feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .42 .58"/></filter><rect width="256" height="256" filter="url(#g)"/></svg>`
writeFileSync('src/grain.png',new Resvg(svg,{fitTo:{mode:'width',value:256}}).render().asPng())
