// services/workerGeoSearch.js
// Checks the area with Google, then ranks workers by distance from it.
// Needs GOOGLE_MAPS_API_KEY (server key, Geocoding API enabled).

const cache = new Map();
const TTL = 30 * 24 * 60 * 60 * 1000;
const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Returns { lat, lng, name, state, exact } or null when there is no such place.
const geocode = async (area, state) => {
  const key = `${norm(area)}|${norm(state)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const address = encodeURIComponent(`${area}, ${state}, Nigeria`);
  const res = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?address=${address}&components=country:NG&key=${process.env.GOOGLE_MAPS_API_KEY}`,
    { signal: AbortSignal.timeout(5000) }
  );
  const json = await res.json();
  if (!["OK", "ZERO_RESULTS"].includes(json.status)) throw new Error(`Geocoding: ${json.status}`);

  const r = json.results?.[0];
  let value = null;
  // A state or country result means Google did not find the area itself.
  if (r && !r.types.includes("administrative_area_level_1") && !r.types.includes("country")) {
    value = {
      ...r.geometry.location,
      name: r.address_components[0].long_name,
      state: r.address_components.find((c) => c.types.includes("administrative_area_level_1"))?.long_name || "",
      exact: norm(r.formatted_address).includes(norm(area)),
    };
  }
  cache.set(key, { at: Date.now(), value });
  return value;
};

const km = (a, b) => {
  const [lat1, lng1, lat2, lng2] = [a.lat, a.lng, b.lat, b.lng].map((v) => (Number(v) * Math.PI) / 180);
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)) * 10) / 10;
};

export const searchWorkersNearby = async ({ out, location }, { trade, state, area }, deps) => {
  const { matchState, consented, hiddenIds, loadSeekers, score, safeCandidate } = deps;
  const fullState = matchState(state);
  const wanted = String(trade || "").trim().slice(0, 60);
  const asked = String(area || "").split(",")[0].trim().slice(0, 80);
  if (!wanted || !fullState) return { error: "I need the type of worker and the Nigerian state." };
  if (!asked) return { error: `Ask the owner: which area in ${fullState}, or all of ${fullState}?` };

  // 1. Work out the point to measure from.
  const nearMe = /\b(near ?me|nearby|my (area|location)|around me|here)\b/i.test(asked);
  const wholeState = /^(all|any|anywhere|whole)\b/i.test(asked) || matchState(asked) === fullState;
  let centre = null;
  if (nearMe) {
    if (!Number.isFinite(Number(location?.lat)) || !Number.isFinite(Number(location?.lng))) {
      return { error: "Their location is not available. Ask them to type the area." };
    }
    centre = location;
  } else if (!wholeState) {
    const found = await geocode(asked, fullState);
    if (!found) return { error: `Tell the owner there is no place called "${asked}" in ${fullState}. Ask them to check the spelling.` };
    if (found.state && !norm(fullState).includes(norm(found.state)) && !/capital/i.test(found.state)) {
      return { error: `Tell the owner "${found.name}" is in ${found.state}, not ${fullState}, and ask which they mean.` };
    }
    if (!found.exact) return { error: `Do not search yet. Ask the owner: "Did you mean ${found.name}?"` };
    centre = found;
  }

  // 2. Consented, visible workers in the state with a matching trade.
  const profiles = await run(consented().limit(500));
  const hidden = await hiddenIds(profiles.map((p) => p.id));
  const seekers = await loadSeekers(profiles.filter((p) => !hidden.has(p.id)));
  const place = fullState.startsWith("FCT") ? "abuja" : norm(fullState);
  const job = { title: wanted, role_category: wanted, location: "", candidate_locations: [], candidate_state: fullState };

  const matched = seekers
    .filter((c) => ` ${norm(`${c.area} ${c.home}`)} `.includes(` ${place} `))
    .map((c) => ({ c, s: score(job, c) }))
    .filter((x) => x.s.matches)
    .slice(0, 40); // limits Google calls

  // 3. Distance to each worker's first service area.
  if (centre) {
    await Promise.all(matched.map(async (x) => {
      const own = String(x.c.area || "").split(",")[0].trim();
      const point = own ? await geocode(own, fullState).catch(() => null) : null;
      x.distance = point ? km(centre, point) : null;
    }));
    matched.sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
  }

  // 4. Closest first: 10 km, then 25 km, then the rest of the state.
  let list = matched;
  let note = `Searched all of ${fullState}.`;
  if (centre) {
    const within = (r) => matched.filter((x) => x.distance != null && x.distance <= r);
    const radius = [10, 25].find((r) => within(r).length);
    if (radius) list = within(radius);
    note = radius
      ? `Workers within ${radius} km (straight line).`
      : `Nobody found within 25 km. These are elsewhere in ${fullState}; tell the owner that.`;
  }

  out.candidates = list.slice(0, 8).map((x) => ({
    ...safeCandidate(x.c, x.s),
    // Only skills that relate to the trade searched for.
    skills: (x.c.skills || []).filter((k) => score(job, { skills: [k] }).matches),
    distance_km: x.distance ?? null,
    can_message: false, // needs a paid, approved job first
  }));
  return { candidates: out.candidates, note };
};

const run = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};