const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving/";
const routeCache = new Map();

export async function getRoadRoute(points) {
    if (!Array.isArray(points) || points.length < 2) {
        throw new Error("At least two route points are required.");
    }

    const validPoints = points.map(point => ({
        latitude: Number(point.latitude),
        longitude: Number(point.longitude)
    }));

    if (validPoints.some(point =>
        !Number.isFinite(point.latitude) ||
        !Number.isFinite(point.longitude) ||
        point.latitude < -90 ||
        point.latitude > 90 ||
        point.longitude < -180 ||
        point.longitude > 180
    )) {
        throw new Error("Invalid GPS coordinates.");
    }

    const cacheKey = validPoints
        .map(point => `${point.latitude.toFixed(6)},${point.longitude.toFixed(6)}`)
        .join("|");

    if (routeCache.has(cacheKey)) {
        return routeCache.get(cacheKey);
    }

    const coordinates = validPoints
        .map(point => `${point.longitude},${point.latitude}`)
        .join(";");

    const url = `${OSRM_BASE}${coordinates}?overview=full&geometries=geojson&steps=true`;

    const response = await fetch(url, {
        headers: { Accept: "application/json" }
    });

    if (!response.ok) {
        throw new Error(`Road routing service returned HTTP ${response.status}.`);
    }

    const data = await response.json();

    if (data.code !== "Ok" ||
        !Array.isArray(data.routes) ||
        !data.routes[0]?.geometry?.coordinates) {
        throw new Error("No road route was found for these stops.");
    }

    const roadCoordinates = data.routes[0].geometry.coordinates.map(
        ([longitude, latitude]) => [latitude, longitude]
    );

    const result = {
        coordinates: roadCoordinates,
        distance: data.routes[0].distance,
        duration: data.routes[0].duration,
        legs: data.routes[0].legs || []
    };

    routeCache.set(cacheKey, result);

    if (routeCache.size > 100) {
        routeCache.delete(routeCache.keys().next().value);
    }

    return result;
}
