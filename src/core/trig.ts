// Sine, cosine, arc tangent and length that give the same bits in every browser and in Node.
// The language leaves the last digit of Math.sin, cos, atan2, hypot, pow, exp and log to the engine, and engines differ: one
// shot steered by atan2 came out one bit apart in Node 24 and Chrome, and that run ended a frame apart 27,000 frames later.
// Only + - * / and Math.sqrt are exact by the standard, so these are built from those (the method and constants are fdlibm's).
// Everything in src/sim and src/gen uses these, never the Math ones; tools/fullrun.ts checks it.

const PIO2_HI = 1.57079632673412561417, PIO2_LO = 6.07710050650619224932e-11; // pi/2 in two parts; the first has room to be multiplied exactly

/** sin(x + y) and cos(x + y) for |x| up to pi/4, y the tail that did not fit in x */
function kSin(x: number, y: number): number {
  const z = x * x, v = z * x;
  const r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
  return x - ((z * (0.5 * y - v * r) - y) - v * -1.66666666666666324348e-01);
}
function kCos(x: number, y: number): number {
  const z = x * x;
  const r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05 + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
  const hz = 0.5 * z, w = 1 - hz;
  return w + (((1 - w) - hz) + (z * r - x * y));
}
/** Good for angles up to about a million, far beyond anything here. `q`: 0 for sine, 1 for cosine (a quarter turn on). */
function turn(a: number, q: number): number {
  const n = Math.floor(a / (PIO2_HI + PIO2_LO) + 0.5), r = a - n * PIO2_HI, w = n * PIO2_LO, x = r - w, y = (r - x) - w;
  switch ((n + q) & 3) {
    case 0: return kSin(x, y);
    case 1: return kCos(x, y);
    case 2: return -kSin(x, y);
    default: return -kCos(x, y);
  }
}
export function sin(a: number): number { return turn(a, 0); }
export function cos(a: number): number { return turn(a, 1); }

const AT_HI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const AT_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
/** arc tangent of t >= 0 */
function atan(t: number): number {
  let i = -1, x = t;
  if (t >= 2.4375) { i = 3; x = -1 / t; }
  else if (t >= 1.1875) { i = 2; x = (t - 1.5) / (1 + 1.5 * t); }
  else if (t >= 0.6875) { i = 1; x = (t - 1) / (t + 1); }
  else if (t >= 0.4375) { i = 0; x = (2 * t - 1) / (2 + t); }
  const z = x * x, w = z * z;
  const s1 = z * (3.33333333333329318027e-01 + w * (1.42857142725034663711e-01 + w * (9.09088713343650656196e-02 + w * (6.66107313738753120669e-02 + w * (4.97687799461593236017e-02 + w * 1.62858201153657823623e-02)))));
  const s2 = w * (-1.99999999998764832476e-01 + w * (-1.11111104054623557880e-01 + w * (-7.69187620504482999495e-02 + w * (-5.83357013379057348645e-02 + w * -3.65315727442169155270e-02))));
  return i < 0 ? x - x * (s1 + s2) : AT_HI[i] - ((x * (s1 + s2) - AT_LO[i]) - x);
}
/** The angle of the direction (x, y), -pi to pi; 0 for no direction at all. */
export function atan2(y: number, x: number): number {
  if (y === 0) return x < 0 ? Math.PI : 0;
  const a = x === 0 ? Math.PI / 2 : atan(Math.abs(y / x)), b = x < 0 ? Math.PI - (a - 1.2246467991473531772e-16) : a;
  return y < 0 ? -b : b;
}

export function hypot(x: number, y: number): number { return Math.sqrt(x * x + y * y); }
