import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import L from 'leaflet';
import { X, MapPin } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge } from '../components/StatusBadge';

const STATUS_COLORS: Record<string, string> = {
  'Confirmed Safe': '#16A34A',
  'Assistance Required': '#DC2626',
  'No Response': '#F59E0B',
  'Not Yet Contacted': '#2563EB',
};

function makeDot(color: string, label: string, size = 20) {
  return L.divIcon({
    className: 'suraksha-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:9px;font-weight:800;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export const AdminMapPage: React.FC = () => {
  const { selectedArea } = useOutletContext<{ selectedArea: string }>();
  const { refreshTick, notify } = useApp();
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapObj = useRef<L.Map | null>(null);
  const groupObj = useRef<L.LayerGroup | null>(null);

  const [data, setData] = useState<any>(null);
  const [selected, setSelected] = useState<{ kind: string; item: any } | null>(null);
  const [layers, setLayers] = useState({ households: true, shelters: true, incidents: true, volunteers: true });

  useEffect(() => {
    api
      .getMapData(selectedArea)
      .then(setData)
      .catch((err) => notify('error', err.message));
  }, [selectedArea, refreshTick]);

  useEffect(() => {
    if (!mapEl.current || mapObj.current) return;
    const m = L.map(mapEl.current).setView([16.53, 81.65], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
    }).addTo(m);
    groupObj.current = L.layerGroup().addTo(m);
    mapObj.current = m;
    return () => {
      m.remove();
      mapObj.current = null;
      groupObj.current = null;
    };
  }, []);

  useEffect(() => {
    const g = groupObj.current;
    if (!g || !data) return;
    g.clearLayers();

    if (layers.households) {
      (data.households || []).forEach((h: any) => {
        L.marker([h.lat, h.lng], { icon: makeDot(STATUS_COLORS[h.response_status] || '#2563EB', 'H', 20) })
          .on('click', () => setSelected({ kind: 'Household', item: h }))
          .bindTooltip(`${h.head_name} (${h.response_status})`)
          .addTo(g);
      });
    }
    if (layers.volunteers) {
      (data.volunteers || []).forEach((v: any) => {
        L.marker([v.lat, v.lng], { icon: makeDot('#0D9488', 'V', 22) })
          .on('click', () => setSelected({ kind: 'Volunteer', item: v }))
          .bindTooltip(`Responder: ${v.name}`)
          .addTo(g);
      });
    }
    (data.locations || []).forEach((loc: any) => {
      if (loc.kind === 'Incident' && layers.incidents) {
        L.marker([loc.lat, loc.lng], { icon: makeDot('#B91C1C', '!', 24) })
          .on('click', () => setSelected({ kind: 'Incident', item: loc }))
          .bindTooltip(loc.name)
          .addTo(g);
      } else if (loc.kind !== 'Incident' && layers.shelters) {
        L.marker([loc.lat, loc.lng], { icon: makeDot('#0F2942', 'S', 22) })
          .on('click', () => setSelected({ kind: 'Shelter', item: loc }))
          .bindTooltip(loc.name)
          .addTo(g);
      }
    });
  }, [data, layers]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Live Response Map</h1>
          <p className="text-xs text-slate-500">Tap any marker to view household, shelter, or incident status.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {(['households', 'volunteers', 'shelters', 'incidents'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setLayers((prev) => ({ ...prev, [k]: !prev[k] }))}
              className={`px-3 py-1.5 rounded-xl border capitalize transition ${
                layers[k] ? 'bg-[#0F2942] text-white border-[#0F2942]' : 'bg-white text-slate-500 border-slate-200'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card-clean overflow-hidden lg:col-span-2 h-[540px]">
          <div ref={mapEl} className="w-full h-full" />
        </div>

        <div className="card-clean p-5">
          {selected ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 font-bold text-[#0F2942]">{selected.kind}</span>
                <button onClick={() => setSelected(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              {selected.kind === 'Household' && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.head_name}</h3>
                  <HouseholdStatusBadge status={selected.item.response_status} />
                  <p className="text-slate-600">{selected.item.address}, {selected.item.village}</p>
                  <p className="font-mono text-slate-700">{selected.item.phone}</p>
                  {selected.item.assistance_need && (
                    <div className="p-2.5 rounded-xl bg-red-50 text-red-800 font-semibold">{selected.item.assistance_need}</div>
                  )}
                </>
              )}
              {selected.kind === 'Volunteer' && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.name}</h3>
                  <div className="font-bold text-teal-700">{selected.item.availability} • {selected.item.village}</div>
                  <p className="font-mono text-slate-700">{selected.item.phone}</p>
                  <p className="text-slate-600">{selected.item.skills}</p>
                </>
              )}
              {(selected.kind === 'Incident' || selected.kind === 'Shelter') && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.name}</h3>
                  {selected.item.severity && <SeverityBadge severity={selected.item.severity} />}
                  <p className="text-slate-600">{selected.item.description}</p>
                  {selected.item.capacity > 0 && (
                    <div className="font-bold text-slate-800">Occupancy: {selected.item.occupied} / {selected.item.capacity}</div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="py-16 text-center space-y-2 text-xs text-slate-500">
              <MapPin className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="font-bold text-slate-700">Select a pin on the map</div>
              <div>Green: Safe • Red: Help • Amber: No Response • Blue: Pending</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
