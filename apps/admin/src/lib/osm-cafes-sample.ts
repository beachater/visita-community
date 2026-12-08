// SAMPLE DATA, NOT REAL CAFES (2026-12-08). Invented coffee shops in
// Cagayan de Oro, shaped like a Geoapify Places answer, so "Refresh now" can
// be tried locally before the Geoapify key exists. The admin Worker only uses
// this during local development (vite dev on localhost), never in production.
// Names, addresses, hours and OSM ids are made up; the ids sit far above real
// OpenStreetMap node ids so they can't collide with a real cafe.

const cafe = (
  id: number,
  name: string | null,
  lat: number,
  lon: number,
  street: string,
  categories: string[],
  hours?: string,
) => ({
  type: "Feature",
  properties: {
    name,
    lat,
    lon,
    country: "Philippines",
    city: "Cagayan de Oro",
    address_line1: name ?? street,
    address_line2: `${street}, Cagayan de Oro, 9000 Misamis Oriental, Philippines`,
    formatted: `${name ? `${name}, ` : ""}${street}, Cagayan de Oro, 9000 Misamis Oriental, Philippines`,
    categories: ["catering", ...categories],
    ...(hours ? { opening_hours: hours } : {}),
    place_id: `sample${id}`,
    datasource: {
      sourcename: "openstreetmap",
      attribution: "© OpenStreetMap contributors",
      license: "Open Database License",
      url: "https://www.openstreetmap.org/copyright",
      raw: { osm_id: 99_000_000_000 + id, osm_type: "n", amenity: "cafe", ...(name ? { name } : {}), ...(hours ? { opening_hours: hours } : {}) },
    },
  },
  geometry: { type: "Point", coordinates: [lon, lat] },
});

export const SAMPLE_PLACES = {
  type: "FeatureCollection",
  features: [
    cafe(1, "Sample Brew Lab", 8.4818, 124.6478, "Tiano Brothers Street", ["catering.cafe", "catering.cafe.coffee_shop"], "Mo-Sa 08:00-22:00; Su 09:00-20:00"),
    cafe(2, "Sample Kape Corner", 8.4792, 124.6441, "Corrales Avenue", ["catering.cafe", "catering.cafe.coffee"], "Mo-Su 07:00-23:00"),
    cafe(3, "Sample Tea House", 8.4851, 124.6512, "Pabayo Street", ["catering.cafe", "catering.cafe.tea"]),
    cafe(4, "Sample Night Owl Coffee", 8.4769, 124.6532, "Osmeña Street", ["catering.cafe", "catering.cafe.coffee_shop"], "24/7"),
    cafe(5, "Sample Riverside Cafe", 8.4880, 124.6455, "Rizal Street", ["catering.cafe"], "Tu-Su 10:00-21:00; Mo off"),
    cafe(6, "Sample Uptown Roasters", 8.4702, 124.6223, "Masterson Avenue", ["catering.cafe", "catering.cafe.coffee_shop"], "Mo-Fr 07:00-19:00,20:00-23:00"),
    // Left out by the refresh: dessert, not coffee or tea; and a cafe with no name.
    cafe(7, "Sample Ice Cream Bar", 8.4830, 124.6490, "Hayes Street", ["catering.cafe", "catering.cafe.ice_cream"]),
    cafe(8, null, 8.4808, 124.6501, "Velez Street", ["catering.cafe"]),
  ],
};
