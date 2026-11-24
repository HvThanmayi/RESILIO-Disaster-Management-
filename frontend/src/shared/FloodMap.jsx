import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

// Fix default Leaflet icon paths in Vite
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Color mapping for flood hazard zones
const THREAT_COLORS = {
  EVACUATE: { color: '#DC2626', fillColor: '#EF4444', fillOpacity: 0.45 },
  WARNING: { color: '#EA580C', fillColor: '#F97316', fillOpacity: 0.4 },
  WATCH: { color: '#D97706', fillColor: '#F59E0B', fillOpacity: 0.35 },
  SAFE: { color: '#059669', fillColor: '#10B981', fillOpacity: 0.25 },
};

export default function FloodMap({
  floodZones = [],
  shelters = [],
  sosTickets = [],
  userLocation = null,
  center = [13.015, 80.22],
  zoom = 12,
  interactive = true,
  className = 'w-full h-full',
  onSelectShelter = null,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const layersRef = useRef({
    zones: null,
    shelters: null,
    sos: null,
    user: null,
  });

  // Initialize Leaflet map instance
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center,
      zoom,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      attributionControl: false,
    });

    // Light CartoDB Positron tiles for high-contrast emergency typography
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
    }).addTo(map);

    layersRef.current.zones = L.layerGroup().addTo(map);
    layersRef.current.shelters = L.layerGroup().addTo(map);
    layersRef.current.sos = L.layerGroup().addTo(map);
    layersRef.current.user = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update Flood Zones GeoJSON layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layersRef.current.zones;
    if (!map || !group) return;

    group.clearLayers();

    floodZones.forEach((zone) => {
      if (!zone.geojson) return;

      const styleConfig = THREAT_COLORS[zone.threat_level] || THREAT_COLORS.SAFE;

      const geoLayer = L.geoJSON(zone.geojson, {
        style: {
          color: styleConfig.color,
          weight: 2,
          opacity: 0.85,
          fillColor: styleConfig.fillColor,
          fillOpacity: styleConfig.fillOpacity,
        },
      });

      const popupContent = `
        <div class="p-2 min-w-[200px] font-sans">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded text-white" style="background-color: ${styleConfig.color}">
              ${zone.threat_level}
            </span>
            <span class="text-xs font-semibold text-slate-700">${zone.rainfall_mmh} mm/h</span>
          </div>
          <h4 class="font-bold text-slate-900 text-sm leading-tight">${zone.name}</h4>
          <p class="text-xs text-slate-700 mt-1">Status: Geofenced Flood Catchment</p>
        </div>
      `;
      geoLayer.bindPopup(popupContent);
      group.addLayer(geoLayer);
    });
  }, [floodZones]);

  // Update Shelters Layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layersRef.current.shelters;
    if (!map || !group) return;

    group.clearLayers();

    shelters.forEach((shelter) => {
      if (shelter.lat == null || shelter.lng == null) return;

      const isOpen = shelter.status === 'OPEN' && shelter.capacity_available > 0;
      const markerColor = isOpen ? '#2563EB' : '#64748B';
      const badgeColor = isOpen ? 'bg-blue-600' : 'bg-slate-500';

      const customIcon = L.divIcon({
        className: 'shelter-custom-pin',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-8 h-8 rounded-full shadow-lg flex items-center justify-center text-white border-2 border-white" style="background-color: ${markerColor}">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
              </svg>
            </div>
            ${isOpen ? `<span class="absolute -top-1 -right-1 flex h-3 w-3"><span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span><span class="relative inline-flex rounded-full h-3 w-3 bg-blue-500"></span></span>` : ''}
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([shelter.lat, shelter.lng], { icon: customIcon });

      const popupContent = `
        <div class="p-2 min-w-[220px] font-sans">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded text-white ${isOpen ? 'bg-emerald-600' : 'bg-slate-500'}">
              ${shelter.status}
            </span>
            <span class="text-xs font-semibold text-slate-700">${shelter.capacity_available} spots left</span>
          </div>
          <h4 class="font-bold text-slate-900 text-sm">${shelter.name}</h4>
          <div class="w-full bg-slate-200 rounded-full h-1.5 mt-2">
            <div class="${isOpen ? 'bg-blue-600' : 'bg-slate-400'} h-1.5 rounded-full" style="width: ${(shelter.capacity_used / shelter.capacity_total) * 100}%"></div>
          </div>
          <p class="text-xs text-slate-700 mt-1">Occupancy: ${shelter.capacity_used} / ${shelter.capacity_total}</p>
        </div>
      `;
      marker.bindPopup(popupContent);

      if (onSelectShelter) {
        marker.on('click', () => onSelectShelter(shelter));
      }

      group.addLayer(marker);
    });
  }, [shelters, onSelectShelter]);

  // Update SOS Tickets Layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layersRef.current.sos;
    if (!map || !group) return;

    group.clearLayers();

    sosTickets.forEach((ticket) => {
      if (ticket.lat == null || ticket.lng == null) return;

      const sosIcon = L.divIcon({
        className: 'sos-custom-pin',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-7 h-7 rounded-full bg-red-600 shadow-xl flex items-center justify-center text-white border-2 border-white pulsing-sos-pin">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
            </div>
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([ticket.lat, ticket.lng], { icon: sosIcon });
      const popupContent = `
        <div class="p-2 min-w-[220px] font-sans">
          <div class="flex items-center justify-between gap-1 mb-1">
            <span class="text-xs font-bold px-2 py-0.5 rounded bg-red-600 text-white uppercase">${ticket.status}</span>
            <span class="text-[10px] text-slate-700">${ticket.gps_source}</span>
          </div>
          <p class="text-xs text-slate-800 font-medium my-1">${ticket.note || 'Urgent distress signal reported.'}</p>
          ${ticket.media_url ? `<a href="${ticket.media_url}" target="_blank" class="text-xs text-blue-600 hover:underline block mt-1 font-semibold">View Field Photo &rarr;</a>` : ''}
        </div>
      `;
      marker.bindPopup(popupContent);
      group.addLayer(marker);
    });
  }, [sosTickets]);

  // Update User Location Marker
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layersRef.current.user;
    if (!map || !group) return;

    group.clearLayers();

    if (userLocation && userLocation.lat != null && userLocation.lng != null) {
      const userIcon = L.divIcon({
        className: 'user-location-pin',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md"></div>
            <div class="absolute w-8 h-8 rounded-full bg-blue-400 opacity-40 animate-ping"></div>
          </div>
        `,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });

      const marker = L.marker([userLocation.lat, userLocation.lng], { icon: userIcon });
      marker.bindPopup('<div class="p-1 text-xs font-bold text-slate-800">Your Current GPS Location</div>');
      group.addLayer(marker);
    }
  }, [userLocation]);

  return <div ref={mapContainerRef} className={className} />;
}
