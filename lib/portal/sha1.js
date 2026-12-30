// SHA-1 em hexadecimal, sem dependências. Só para ids curtos e estáveis de links, não para segurança.
export function sha1(texto) {
  const dados = new TextEncoder().encode(String(texto));
  const blocos = new Uint8Array((((dados.length + 8) >> 6) + 1) * 64);
  blocos.set(dados);
  blocos[dados.length] = 0x80;
  const visao = new DataView(blocos.buffer);
  visao.setUint32(blocos.length - 8, Math.floor(dados.length / 0x20000000));
  visao.setUint32(blocos.length - 4, (dados.length << 3) >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  const girar = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
  for (let ini = 0; ini < blocos.length; ini += 64) {
    for (let i = 0; i < 16; i++) w[i] = visao.getUint32(ini + i * 4);
    for (let i = 16; i < 80; i++) w[i] = girar(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const [f, k] =
        i < 20 ? [(b & c) | (~b & d), 0x5a827999]
        : i < 40 ? [b ^ c ^ d, 0x6ed9eba1]
        : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
        : [b ^ c ^ d, 0xca62c1d6];
      const t = (girar(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0;
      [a, b, c, d, e] = [t, a, girar(b, 30), c, d];
    }
    [a, b, c, d, e].forEach((v, i) => (h[i] = (h[i] + v) >>> 0));
  }
  return h.map((v) => v.toString(16).padStart(8, "0")).join("");
}
