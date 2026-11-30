import { describe, expect, it } from "vitest";

import { coordenadasDoTexto } from "./coordenadas.ts";

describe("coordenadas de um link ou texto", () => {
  it("texto e links de mapa", () => {
    expect(coordenadasDoTexto("-26.9078, -48.6619")).toEqual({ lat: -26.9078, lng: -48.6619 });
    expect(coordenadasDoTexto("https://www.google.com/maps/place/Itaja%C3%AD/@-26.9078,-48.6619,15z/data=!4m6")).toEqual({ lat: -26.9078, lng: -48.6619 });
    expect(coordenadasDoTexto("https://www.google.com/maps/place/X/data=!3d-26.91!4d-48.66")).toEqual({ lat: -26.91, lng: -48.66 });
    expect(coordenadasDoTexto("https://www.google.com/maps/search/?api=1&query=-26.9078,-48.6619")).toEqual({ lat: -26.9078, lng: -48.6619 });
    expect(coordenadasDoTexto("https://maps.google.com/?q=-26.9%2C-48.6")).toEqual({ lat: -26.9, lng: -48.6 });
    expect(coordenadasDoTexto("https://www.openstreetmap.org/?mlat=-26.9&mlon=-48.6#map=15/-26.9/-48.6")).toEqual({ lat: -26.9, lng: -48.6 });
    expect(coordenadasDoTexto("geo:-26.9,-48.6")).toEqual({ lat: -26.9, lng: -48.6 });
  });

  it("o que não dá: link curto, fora do mapa, texto qualquer", () => {
    expect(coordenadasDoTexto("https://maps.app.goo.gl/abc123")).toBeNull();
    expect(coordenadasDoTexto("95, 10")).toBeNull();
    expect(coordenadasDoTexto("Rua Exemplo, 100")).toBeNull();
    expect(coordenadasDoTexto("0, 0")).toBeNull();
    expect(coordenadasDoTexto("")).toBeNull();
  });
});
