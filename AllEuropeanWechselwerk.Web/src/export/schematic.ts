export interface SchematicOp {
  name: string;
  country: string;
  cumulativeKm: number;
}

export interface Schematic {
  png: Uint8Array;
  width: number;
  height: number;
}

const PALETTE = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf'];
const FONT = '"Segoe UI", Arial, sans-serif';

/** Line diagram of the route, scaled by distance, coloured by country. */
export async function renderSchematic(ops: SchematicOp[], totalKm: number): Promise<Schematic> {
  const W = 1100, H = 380, X0 = 30, X1 = W - 30, Y = 190;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const countries = [...new Set(ops.map((o) => o.country))];
  const colorFor = (c: string) => PALETTE[Math.max(0, countries.indexOf(c)) % PALETTE.length];
  const total = totalKm > 0 ? totalKm : 1;
  const xOf = (km: number) => X0 + ((X1 - X0) * km) / total;

  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, W, H);

  ctx.lineWidth = 8;
  for (let i = 1; i < ops.length; i++) {
    ctx.strokeStyle = colorFor(ops[i].country !== '' ? ops[i].country : ops[i - 1].country);
    ctx.beginPath();
    ctx.moveTo(xOf(ops[i - 1].cumulativeKm), Y);
    ctx.lineTo(xOf(ops[i].cumulativeKm), Y);
    ctx.stroke();
  }

  let lastLabel = -1e9;
  let up = true;
  ctx.font = `15px ${FONT}`;
  ctx.textBaseline = 'middle';
  for (const o of ops) {
    const x = xOf(o.cumulativeKm);
    ctx.beginPath();
    ctx.arc(x, Y, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'black';
    ctx.stroke();
    if (x - lastLabel < 18) continue;
    lastLabel = x;
    const w = ctx.measureText(o.name).width;
    ctx.save();
    ctx.translate(x, Y + (up ? -16 : 16));
    ctx.rotate(((up ? -60 : 60) * Math.PI) / 180);
    ctx.fillStyle = 'black';
    ctx.fillText(o.name, up ? -w : 0, 0);
    ctx.restore();
    up = !up;
  }

  const step = total > 1000 ? 200 : total > 400 ? 100 : total > 150 ? 50 : 10;
  ctx.font = `12px ${FONT}`;
  ctx.textBaseline = 'top';
  ctx.lineWidth = 1;
  for (let km = 0; km <= total; km += step) {
    const x = xOf(km);
    ctx.strokeStyle = 'gray';
    ctx.beginPath();
    ctx.moveTo(x, H - 30);
    ctx.lineTo(x, H - 22);
    ctx.stroke();
    const label = `${km.toFixed(0)} km`;
    ctx.fillStyle = 'gray';
    ctx.fillText(label, x - ctx.measureText(label).width / 2, H - 20);
  }

  ctx.font = `13px ${FONT}`;
  for (let c = 0; c < countries.length; c++) {
    ctx.fillStyle = colorFor(countries[c]);
    ctx.fillRect(X0 + c * 70, 8, 14, 14);
    ctx.fillStyle = 'black';
    ctx.fillText(countries[c] === '' ? '?' : countries[c], X0 + c * 70 + 20, 8);
  }

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), width: W, height: H };
}
