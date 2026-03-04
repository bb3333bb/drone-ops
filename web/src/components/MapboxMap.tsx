
import React, { useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

interface MapboxMapProps {
    onLoad?: (map: mapboxgl.Map) => void;
    className?: string;
    is3d?: boolean;
}

export interface MapboxMapRef {
    getMap: () => mapboxgl.Map | null;
}

const MapboxMap = forwardRef<MapboxMapRef, MapboxMapProps>(({ onLoad, className, is3d }, ref) => {
    const mapContainer = useRef<HTMLDivElement>(null);
    const map = useRef<mapboxgl.Map | null>(null);

    useImperativeHandle(ref, () => ({
        getMap: () => map.current
    }));

    useEffect(() => {
        if (map.current) return; // initialize map only once
        const token = import.meta.env.VITE_MAPBOX_TOKEN;
        if (!token) {
            console.error("VITE_MAPBOX_TOKEN is missing");
            return;
        }
        mapboxgl.accessToken = token;

        const lng = parseFloat(import.meta.env.VITE_MAP_DEFAULT_CENTER_LNG || "0");
        const lat = parseFloat(import.meta.env.VITE_MAP_DEFAULT_CENTER_LAT || "0");
        const zoom = parseFloat(import.meta.env.VITE_MAP_DEFAULT_ZOOM || "2");

        map.current = new mapboxgl.Map({
            container: mapContainer.current!,
            style: 'mapbox://styles/mapbox/dark-v11',
            center: [lng, lat],
            zoom: zoom,
            pitch: is3d ? 60 : 0,
            bearing: is3d ? 20 : 0,
        });

        map.current.on('load', () => {
            if (onLoad && map.current) onLoad(map.current);
        });

        // Cleanup
        return () => {
            // map.current?.remove(); // React 18 strict mode double-invokes, so be careful removing
        };
    }, []);

    // Handle 2D/3D toggle
    useEffect(() => {
        if (!map.current) return;
        if (is3d) {
            map.current.easeTo({ pitch: 60, bearing: 20 });
        } else {
            map.current.easeTo({ pitch: 0, bearing: 0 });
        }
    }, [is3d]);

    return <div ref={mapContainer} className={className} style={{ width: '100%', height: '100%' }} />;
});

export default MapboxMap;
