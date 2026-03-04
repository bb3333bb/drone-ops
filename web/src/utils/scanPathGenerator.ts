/**
 * Lawnmower / Boustrophedon scan path generator.
 *
 * Given a zone polygon and a hub location, generates a flight path:
 *   Hub → first scan line → zigzag scan → last scan line → Hub
 *
 * The drone has a swath width of 20m (10m left + 10m right),
 * so scan lines are spaced ~20m apart (minus any overlap).
 */

const EARTH_RADIUS = 6371000; // meters
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** Haversine distance in meters */
function haversine(a: [number, number], b: [number, number]): number {
    const dLat = (b[1] - a[1]) * DEG2RAD;
    const dLng = (b[0] - a[0]) * DEG2RAD;
    const lat1 = a[1] * DEG2RAD;
    const lat2 = b[1] * DEG2RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return EARTH_RADIUS * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Offset a point by meters in north/east direction */
function offsetPoint(lngLat: [number, number], eastM: number, northM: number): [number, number] {
    const lat = lngLat[1];
    const dLat = northM / EARTH_RADIUS * RAD2DEG;
    const dLng = eastM / (EARTH_RADIUS * Math.cos(lat * DEG2RAD)) * RAD2DEG;
    return [lngLat[0] + dLng, lngLat[1] + dLat];
}

/** Meters per degree longitude at given latitude */
function metersPerDegLng(lat: number): number {
    return EARTH_RADIUS * Math.cos(lat * DEG2RAD) * DEG2RAD;
}

/** Meters per degree latitude (roughly constant) */
function metersPerDegLat(): number {
    return EARTH_RADIUS * DEG2RAD;
}

/**
 * Check if a point is inside a polygon (ray casting).
 * polygon: array of [lng, lat] rings (first ring is outer boundary).
 */
function pointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i][0], yi = polygon[i][1];
        const xj = polygon[j][0], yj = polygon[j][1];
        const intersect = ((yi > point[1]) !== (yj > point[1])) &&
            (point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

/**
 * Find intersections of a horizontal line (constant lat) with polygon edges.
 * Returns sorted array of lng values.
 */
function scanLineIntersections(lat: number, polygon: [number, number][]): number[] {
    const intersections: number[] = [];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const lat1 = polygon[j][1], lng1 = polygon[j][0];
        const lat2 = polygon[i][1], lng2 = polygon[i][0];

        if ((lat1 <= lat && lat2 > lat) || (lat2 <= lat && lat1 > lat)) {
            const t = (lat - lat1) / (lat2 - lat1);
            const lng = lng1 + t * (lng2 - lng1);
            intersections.push(lng);
        }
    }
    return intersections.sort((a, b) => a - b);
}

export interface ScanPathResult {
    /** Complete flight path [lng, lat][] from hub → scan → hub */
    path: [number, number][];
    /** Just the scan portion (zigzag inside the zone) */
    scanLines: [number, number][];
    /** Stats */
    stats: {
        totalDistanceM: number;
        scanDistanceM: number;
        transitDistanceM: number;
        numScanLines: number;
        estimatedTimeMinutes: number;
    };
}

/**
 * Generate a lawnmower scan flight path.
 *
 * @param zoneCoords - Zone polygon outer ring as [lng, lat][]
 * @param hubLocation - Hub position [lng, lat]
 * @param swathM - Total swath width in meters (default 20 = 10m each side)
 * @param droneSpeedMs - Drone speed in m/s (default 8)
 */
export function generateScanPath(
    zoneCoords: [number, number][],
    hubLocation: [number, number],
    swathM: number = 20,
    droneSpeedMs: number = 8,
): ScanPathResult {
    // Ensure polygon is closed
    const poly = [...zoneCoords];
    if (poly[0][0] !== poly[poly.length - 1][0] || poly[0][1] !== poly[poly.length - 1][1]) {
        poly.push(poly[0]);
    }

    // Compute bounding box
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const [lng, lat] of poly) {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
    }

    // Compute scan line spacing in degrees latitude
    const mPerDegLat = metersPerDegLat();
    const spacingDegLat = swathM / mPerDegLat;

    // Generate scan lines (horizontal, constant latitude)
    const scanLines: [number, number][] = [];
    let lineCount = 0;
    let leftToRight = true;

    for (let lat = minLat + spacingDegLat / 2; lat < maxLat; lat += spacingDegLat) {
        const inters = scanLineIntersections(lat, poly);

        // Process pairs of intersections (entry/exit points)
        if (inters.length >= 2) {
            // Take the outermost pair for each scan line
            const lngStart = inters[0];
            const lngEnd = inters[inters.length - 1];

            if (leftToRight) {
                scanLines.push([lngStart, lat], [lngEnd, lat]);
            } else {
                scanLines.push([lngEnd, lat], [lngStart, lat]);
            }
            leftToRight = !leftToRight;
            lineCount++;
        }
    }

    // Build the full path: hub → scan → hub
    const path: [number, number][] = [];

    // Transit: hub to first scan point
    path.push(hubLocation);
    if (scanLines.length > 0) {
        path.push(scanLines[0]);
    }

    // Scan lines
    for (const pt of scanLines) {
        path.push(pt);
    }

    // Transit: last scan point back to hub
    if (scanLines.length > 0) {
        path.push(hubLocation);
    }

    // Calculate distances
    let totalDist = 0;
    for (let i = 1; i < path.length; i++) {
        totalDist += haversine(path[i - 1], path[i]);
    }

    let scanDist = 0;
    for (let i = 1; i < scanLines.length; i++) {
        scanDist += haversine(scanLines[i - 1], scanLines[i]);
    }

    const transitDist = totalDist - scanDist;
    const estimatedTimeMin = totalDist / droneSpeedMs / 60;

    return {
        path,
        scanLines,
        stats: {
            totalDistanceM: totalDist,
            scanDistanceM: scanDist,
            transitDistanceM: transitDist,
            numScanLines: lineCount,
            estimatedTimeMinutes: estimatedTimeMin,
        },
    };
}
