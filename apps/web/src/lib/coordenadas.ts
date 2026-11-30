/**
 * Coordenadas de um link de mapa ou de um texto (enviar localização, 30/11/2026): "-26.9078, -48.6619",
 * links do Google Maps (@lat,lng · q=/query=/ll=lat,lng · !3dLAT!4dLNG), do OpenStreetMap
 * (mlat/mlon ou #map=z/lat/lng) e "geo:lat,lng". Link curto (maps.app.goo.gl) não traz o ponto.
 */
export function coordenadasDoTexto(texto: string): { lat: number; lng: number } | null {
  const t = texto.trim();
  if (!t) return null;
  const num = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const padroes = [
    new RegExp(String.raw`!3d${num}!4d${num}`),
    new RegExp(String.raw`@${num},${num}`),
    new RegExp(String.raw`[?&](?:q|query|ll|destination|center)=${num}(?:,|%2C)\s*${num}`, "i"),
    new RegExp(String.raw`mlat=${num}&mlon=${num}`, "i"),
    new RegExp(String.raw`#map=\d{1,2}/${num}/${num}`),
    new RegExp(String.raw`^geo:${num},${num}`, "i"),
    new RegExp(String.raw`^${num}\s*[,;]\s*${num}$`),
  ];
  for (const p of padroes) {
    const m = p.exec(t);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) return { lat, lng };
  }
  return null;
}
