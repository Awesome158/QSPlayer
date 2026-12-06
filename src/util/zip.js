async function pump(bytes, s) { const w = s.writable.getWriter(); w.write(bytes); w.close(); return new Uint8Array(await new Response(s.readable).arrayBuffer()); }
export const deflate = (b) => pump(b, new CompressionStream('deflate-raw'));
export const inflate = (b) => pump(b, new DecompressionStream('deflate-raw'));
export function sniffSaveVersion(bytes) {
  if (bytes.length < 40 || bytes[1] !== 0) return null;
  const n = Math.min(64, bytes.length >> 1); let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(bytes[i * 2] | (bytes[i * 2 + 1] << 8));
  const l = s.split('\r\n');
  return l[0] === 'QSPSAVEDGAME' && l.length > 2 ? l[1] : null;
}
