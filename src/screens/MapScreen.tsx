import { motion } from "framer-motion";
import { geoMercator, geoPath, type GeoProjection } from "d3-geo";
import { select } from "d3-selection";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { useLiveQuery } from "dexie-react-hooks";
import { Crosshair, Hand, LocateFixed, MapPin, Minus, Move, Plus, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { feature } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import { categoryMeta } from "../data/categories";
import { db } from "../db/database";
import type { Category, Expense, Trip } from "../types";
import { money } from "../utils/format";
import { buildGazetteer, lookupCity, placeKey, type City, type Gazetteer, type GeoHit } from "../utils/geocode";

type Land = Feature<Geometry, { name: string }>[];
interface Place {
  key: string;
  label: string;
  expenses: Expense[];
  total: number;
  firstTime: string;
  category: Category;
  hit: GeoHit | null;
  order: number;
}

// Loaded once per session, only when the map is opened.
let geoCache: Promise<{ land: Land; gazetteer: Gazetteer }> | undefined;
function loadGeo(onProgress: (loaded: number) => void) {
  geoCache ??= (async () => {
    let loaded = 0;
    const get = async (url: string) => {
      const response = await fetch(url);
      if (!response.ok || !response.body) throw new Error(`Could not load ${url}`);
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        onProgress(loaded);
      }
      return JSON.parse(await new Blob(chunks as BlobPart[]).text());
    };
    const [topology, cities] = await Promise.all([get("./geo/countries-50m.json"), get("./geo/places.json")]) as [Topology, City[]];
    const collection = feature(topology, topology.objects.countries as GeometryCollection<{ name: string }>) as FeatureCollection<Geometry, { name: string }>;
    return { land: collection.features, gazetteer: buildGazetteer(cities) };
  })();
  geoCache.catch(() => { geoCache = undefined; });
  return geoCache;
}

const HEIGHT = 380;

export function MapScreen({ trip, expenses }: { trip: Trip; expenses: Expense[] }) {
  const [geo, setGeo] = useState<{ land: Land; gazetteer: Gazetteer } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [progress, setProgress] = useState(0);
  const [width, setWidth] = useState(0);
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [selected, setSelected] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const pins = useLiveQuery(() => db.places.toArray(), [], []);

  const load = useCallback(() => {
    setLoadError("");
    loadGeo(setProgress).then(setGeo).catch(() => setLoadError("The map data couldn't load. Check your connection and try again."));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const withoutLocation = expenses.filter((expense) => !expense.location?.trim()).length;

  const places = useMemo<Place[]>(() => {
    const groups = new Map<string, Expense[]>();
    for (const expense of expenses) {
      const location = expense.location?.trim();
      if (!location) continue;
      const key = placeKey(location);
      if (!key) continue;
      groups.set(key, [...(groups.get(key) ?? []), expense]);
    }
    const pinByKey = new Map(pins.map((pin) => [pin.key, pin]));
    return [...groups.entries()].map(([key, items]) => {
      const spelled = new Map<string, number>();
      const byCategory = new Map<Category, number>();
      for (const item of items) {
        const spelling = item.location!.trim();
        spelled.set(spelling, (spelled.get(spelling) ?? 0) + 1);
        byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.amount_home);
      }
      const label = [...spelled.entries()].sort((a, b) => b[1] - a[1] || Number(/[A-Z]/.test(b[0])) - Number(/[A-Z]/.test(a[0])))[0][0];
      const pin = pinByKey.get(key);
      const hit: GeoHit | null = pin ? { lat: pin.lat, lon: pin.lon, label: "Pinned by you", source: "manual" } : geo ? lookupCity(geo.gazetteer, label) : null;
      return {
        key, label, expenses: [...items].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
        total: items.reduce((sum, item) => sum + item.amount_home, 0),
        firstTime: items.reduce((min, item) => (item.timestamp < min ? item.timestamp : min), items[0].timestamp),
        category: [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0][0],
        hit, order: 0,
      };
    }).sort((a, b) => a.firstTime.localeCompare(b.firstTime)).map((place, index) => ({ ...place, order: index + 1 }));
  }, [expenses, geo, pins]);

  const located = places.filter((place) => place.hit);
  const missing = places.filter((place) => !place.hit);

  // Fit the trip's places (or the world) into the frame.
  const projection = useMemo<GeoProjection | null>(() => {
    if (!width) return null;
    const p = geoMercator();
    const pad = 40;
    const coords = located.map((place) => [place.hit!.lon, place.hit!.lat] as [number, number]);
    if (!coords.length) {
      p.fitExtent([[10, 10], [width - 10, HEIGHT - 10]], { type: "MultiPoint", coordinates: [[-170, -55], [170, 75]] });
      return p;
    }
    const lons = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    const midLon = (Math.min(...lons) + Math.max(...lons)) / 2;
    const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const extra: [number, number][] = [[midLon - 2.5, midLat - 1.2], [midLon + 2.5, midLat + 1.2]]; // never zoom in to street level
    // keep pins clear of the zoom buttons (right) and the info badge (bottom)
    p.fitExtent([[pad, pad + 4], [width - pad - 30, HEIGHT - pad - 78]], { type: "MultiPoint", coordinates: [...coords, ...extra] });
    return p;
  }, [width, located.map((place) => `${place.key}:${place.hit!.lat},${place.hit!.lon}`).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const landPaths = useMemo(() => {
    if (!projection || !geo) return [];
    const path = geoPath(projection);
    return geo.land.map((country) => path(country) ?? "").filter(Boolean);
  }, [projection, geo]);

  const route = useMemo(() => {
    if (!projection || located.length < 2) return "";
    return geoPath(projection)({ type: "LineString", coordinates: located.map((place) => [place.hit!.lon, place.hit!.lat]) }) ?? "";
  }, [projection, located]);

  // Pan + pinch/scroll zoom
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !projection) return;
    const behavior = d3zoom<SVGSVGElement, unknown>().scaleExtent([1, 60]).clickDistance(5)
      .on("zoom", (event) => setTransform(event.transform));
    zoomRef.current = behavior;
    select(svg).call(behavior).call(behavior.transform, zoomIdentity);
    return () => { select(svg).on(".zoom", null); };
  }, [projection]);

  const zoomBy = (factor: number) => svgRef.current && zoomRef.current && select(svgRef.current).call(zoomRef.current.scaleBy, factor);
  const resetView = () => svgRef.current && zoomRef.current && select(svgRef.current).call(zoomRef.current.transform, zoomIdentity);
  const focus = (place: Place) => {
    setSelected(place.key);
    if (!place.hit || !projection || !svgRef.current || !zoomRef.current) return;
    const [x, y] = projection([place.hit.lon, place.hit.lat])!;
    const k = Math.max(transform.k, 3);
    select(svgRef.current).call(zoomRef.current.transform, zoomIdentity.translate(width / 2 - k * x, HEIGHT / 2 - k * y).scale(k));
    wrapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  async function onMapClick(event: React.MouseEvent<SVGSVGElement>) {
    if (!placing || !projection) return;
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = transform.invert([event.clientX - box.left, event.clientY - box.top]);
    const lonLat = projection.invert?.([x, y]);
    if (!lonLat) return;
    const place = places.find((item) => item.key === placing);
    await db.places.put({ key: placing, label: place?.label ?? placing, lon: +lonLat[0].toFixed(4), lat: +lonLat[1].toFixed(4), updated_at: new Date().toISOString() });
    setSelected(placing);
    setPlacing(null);
  }

  const startPlacing = (place: Place) => {
    setPlacing(place.key);
    setSelected(place.key);
    wrapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const removePin = (key: string) => db.places.delete(key);

  const selectedPlace = places.find((place) => place.key === selected);
  const placingPlace = places.find((place) => place.key === placing);
  const sizeMB = (progress / 1_000_000).toFixed(1);

  return (
    <motion.div className="screen" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="page-heading"><p className="eyebrow">Your route</p><h1>Travel map</h1><p>Every place you spent money, in the order you visited.</p></div>

      <section className={`travel-map ${placing ? "is-placing" : ""}`} ref={wrapRef} style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg ref={svgRef} width={width} height={HEIGHT} onClick={onMapClick} role="img" aria-label={`Map of ${located.length} places from ${trip.name}`}>
            <rect width={width} height={HEIGHT} className="map-sea" />
            <g transform={transform.toString()}>
              {landPaths.map((d, index) => <path key={index} d={d} className="map-land" vectorEffect="non-scaling-stroke" />)}
              {route && <path d={route} className="map-route-line" vectorEffect="non-scaling-stroke" />}
            </g>
          </svg>
        )}
        {projection && located.map((place) => {
          const [x, y] = transform.apply(projection([place.hit!.lon, place.hit!.lat])!);
          if (x < -40 || y < -40 || x > width + 40 || y > HEIGHT + 40) return null;
          const meta = categoryMeta[place.category];
          return (
            <button key={place.key} className={`geo-pin ${selected === place.key ? "selected" : ""}`} style={{ left: x, top: y, "--pin": meta.color } as React.CSSProperties} onClick={() => setSelected(place.key)} aria-label={`${place.label}: ${money(place.total, trip.home_currency)}`}>
              <span>{place.order}</span><small>{place.label.split(",")[0]}</small>
            </button>
          );
        })}

        {!geo && !loadError && <div className="map-overlay"><MapPin size={22} /><strong>Loading the map…</strong><small>{sizeMB} MB of about 2.7 MB</small></div>}
        {loadError && <div className="map-overlay"><strong>{loadError}</strong><button className="button primary small" onClick={load}>Try again</button></div>}
        {geo && !places.length && <div className="map-overlay soft"><MapPin size={22} /><strong>No places yet</strong><small>Add a location to an expense, like "Rovaniemi, Finland", and it appears here.</small></div>}

        {placing && <div className="placing-banner"><Crosshair size={16} /><span>Tap the map where <strong>{placingPlace?.label}</strong> is. Drag or pinch to find it first.</span><button onClick={(event) => { event.stopPropagation(); setPlacing(null); }} aria-label="Cancel placing"><X size={16} /></button></div>}

        <div className="map-controls">
          <button onClick={() => zoomBy(1.6)} aria-label="Zoom in"><Plus size={18} /></button>
          <button onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom out"><Minus size={18} /></button>
          <button onClick={resetView} aria-label="Fit all places"><RotateCcw size={16} /></button>
        </div>
        {geo && places.length > 0 && !placing && <div className="map-badge"><Move size={14} /><span><strong>{located.length} of {places.length} places on the map</strong><small>Drag to move · pinch or scroll to zoom</small></span></div>}
      </section>

      {selectedPlace && (
        <section className="place-detail">
          <div className="place-detail-head">
            <span className="place-order" style={{ background: categoryMeta[selectedPlace.category].color }}>{selectedPlace.order}</span>
            <div><strong>{selectedPlace.label}</strong><small>{selectedPlace.hit ? (selectedPlace.hit.source === "manual" ? "Pinned by you" : `Shown at ${selectedPlace.hit.label}`) : "Not on the map yet"}</small></div>
            <b>{money(selectedPlace.total, trip.home_currency)}</b>
            <button className="icon-button" onClick={() => setSelected(null)} aria-label="Close place"><X size={18} /></button>
          </div>
          <ul>
            {selectedPlace.expenses.map((expense) => { const meta = categoryMeta[expense.category]; const Icon = meta.Icon; return (
              <li key={expense.id}><span style={{ background: meta.color }}><Icon size={13} /></span><span>{expense.title}<small>{new Date(expense.timestamp).toLocaleDateString(undefined, { day: "numeric", month: "short" })}{expense.paid_by_name ? ` · ${expense.paid_by_name}` : ""}</small></span><b>{money(expense.amount_home, trip.home_currency)}</b></li>
            ); })}
          </ul>
          <div className="place-detail-actions">
            <button className="button secondary small" onClick={() => startPlacing(selectedPlace)}><Hand size={15} /> {selectedPlace.hit ? "Move pin" : "Place on map"}</button>
            {selectedPlace.hit?.source === "manual" && <button className="text-button" onClick={() => removePin(selectedPlace.key)}><RotateCcw size={14} /> Use automatic location</button>}
          </div>
        </section>
      )}

      {missing.length > 0 && geo && (
        <div className="map-missing">
          <strong>{missing.length} place{missing.length === 1 ? "" : "s"} couldn't be found automatically</strong>
          <p>Small spots like ski resorts or cafés aren't in the built-in list. Tap "Place on map" and tap where it is; it's remembered for next time.</p>
        </div>
      )}

      <div className="location-grid">
        {places.map((place) => {
          const meta = categoryMeta[place.category];
          return (
            <article key={place.key} className={selected === place.key ? "selected" : ""}>
              <button className="location-main" onClick={() => (place.hit ? focus(place) : setSelected(place.key))}>
                <span className="place-order" style={{ background: meta.color }}>{place.order}</span>
                <div><strong>{place.label}</strong><small>{place.expenses.length} entr{place.expenses.length === 1 ? "y" : "ies"} · {place.hit ? (place.hit.source === "manual" ? "Pinned by you" : place.hit.label) : geo ? "Not on map" : "Finding…"}</small></div>
                <b>{money(place.total, trip.home_currency)}</b>
              </button>
              {geo && !place.hit && <button className="button secondary small place-btn" onClick={() => startPlacing(place)}><LocateFixed size={14} /> Place on map</button>}
            </article>
          );
        })}
      </div>
      {withoutLocation > 0 && <p className="map-footnote">{withoutLocation} expense{withoutLocation === 1 ? " has" : "s have"} no location. Edit {withoutLocation === 1 ? "it" : "them"} and fill in "Location" to add {withoutLocation === 1 ? "it" : "them"} to the map.</p>}
    </motion.div>
  );
}
