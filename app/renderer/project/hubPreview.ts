import { isPart, normal, partGeometry } from "../../shared/hubParts";

/** Orthographic technical illustration. A depth buffer handles the bore,
 * grooves and overlapping teeth. Depth and normal discontinuities ink edges. */
export function preview(id: string, width: number, angle = 0.38, tilt = 0.56, divisions = 4) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(width * 0.65);
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d")!;
  const h = canvas.height;
  const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt);
  const rotate = ([x,y,z]: number[]) => [x*ca-y*sa, (x*sa+y*ca)*st-z*ct, (x*sa+y*ca)*ct+z*st];
  if (!isPart(id)) {
    const n = Math.min(24, Math.max(1, Math.floor(divisions) || 4));
    const cube = id === "block";
    const scale = width * (cube ? 0.35 : 0.56);
    ctx.translate(width/2,h/2);
    ctx.lineWidth = Math.max(1,width/500);
    ctx.strokeStyle = "#245786";
    for (const face of cube ? [1,2,0] : [0]) {
      ctx.fillStyle = ["#b6d9f6","#7da9ce","#598abd"][face];
      for (let i=0;i<n;i++) for (let j=0;j<n;j++) {
        ctx.beginPath();
        for (const [u,v] of [[0,0],[1,0],[1,1],[0,1],[0,0], ...(id === "plate" ? [[1,1]] : [])]) {
          const x = (i+u)/n-0.5, y = (j+v)/n-0.5;
          const [a,b] = rotate(face === 0 ? [x,y,cube ? 0.5 : 0] : face === 1 ? [x,0.5,y] : [0.5,x,y]);
          ctx.lineTo(a*scale,b*scale);
        }
        ctx.fill(); ctx.stroke();
      }
    }
    return canvas;
  }
  const triangles = partGeometry(id);
  const projected = triangles.map(tri => tri.map(rotate));
  const points = projected.flat();
  const bounds = [0,1].map(axis => {
    const coords = points.map(p => p[axis]);
    return [Math.min(...coords), Math.max(...coords)];
  });
  const scale = 0.85 * Math.min(...bounds.map(([a,b],i) => (i ? h : width)/(b-a)));
  for (const p of points) {
    for (const i of [0,1]) p[i] = (p[i] - (bounds[i][0]+bounds[i][1])/2)*scale + (i ? h : width)/2;
    p[2] *= scale;
  }
  const depth = new Float32Array(width*h).fill(-Infinity);
  const surface = new Int32Array(width*h).fill(-1);
  const normals = triangles.map(face => rotate(normal(face)));
  projected.forEach(([a,b,c], index) => {
    const dx = b[0]-a[0], dy = b[1]-a[1], ex = c[0]-a[0], ey = c[1]-a[1];
    const det = dx*ey-dy*ex;
    if (det <= 0) return;
    const xmax = Math.max(a[0],b[0],c[0]), ymax = Math.max(a[1],b[1],c[1]);
    for (let y = Math.ceil(Math.min(a[1],b[1],c[1])); y <= ymax; y++)
      for (let x = Math.ceil(Math.min(a[0],b[0],c[0])); x <= xmax; x++) {
        const u = ((x-a[0])*ey-(y-a[1])*ex)/det, v = ((y-a[1])*dx-(x-a[0])*dy)/det;
        if (u < -1e-7 || v < -1e-7 || u+v > 1.0000001) continue;
        const z = a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]), pos = y*width+x;
        if (z > depth[pos]) { surface[pos] = index; depth[pos] = z; }
      }
  });
  const pixels = ctx.createImageData(width,h);
  const shades = normals.map(([x,y,z]) => 144 + 38*z - 28*x - 40*y + 25*Math.pow(Math.max(0,0.7*z-0.7*x),12));
  for (let i=0;i<surface.length;i++) {
    const f = surface[i];
    if (f < 0) continue;
    const n = normals[f];
    let edge = false;
    for (const j of [i-1,i+1,i-width,i+width]) {
      const other = normals[surface[j]];
      if (!other || Math.abs(depth[i]-depth[j]) > 9 || n[0]*other[0]+n[1]*other[1]+n[2]*other[2] < 0.93) {
        edge = true; break;
      }
    }
    const shade = edge ? 64 : shades[f];
    pixels.data.set([shade-9,shade,shade+10,255],i*4);
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
