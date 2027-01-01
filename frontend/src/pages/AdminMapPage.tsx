import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import L from 'leaflet';
import { X, MapPin } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { HouseholdStatusBadge, SeverityBadge } from '../components/StatusBadge';
import { householdStatusShort, volunteerAvailabilityLabel } from '../lib/statusLabels';

const STATUS_COLORS: Record<string, string> = {
  'Confirmed Safe': '#16A34A',
  'Assistance Required': '#DC2626',
  'No Response': '#F59E0B',
  'Not Yet Contacted': '#2563EB',
};

function makeDot(color: string, label: string, size = 22) {
  return L.divIcon({
    className: 'suraksha-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:800;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export const AdminMapPage: React.FC = () => {
  const { selectedDistrictCode } = useOutletContext<{ selectedDistrictCode: string }>();
  const { refreshTick, notify } = useApp();
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapObj = useRef<L.Map | null>(null);
  const groupObj = useRef<L.LayerGroup | null>(null);

  const [data, setData] = useState<any>(null);
  const [selected, setSelected] = useState<{ kind: string; item: any } | null>(null);
  const [layers, setLayers] = useState({ families: true, reports: true, workers: true, shelters: true, emergencies: true });

  useEffect(() => {
    api
      .getMapData({ district_code: selectedDistrictCode || undefined })
      .then(setData)
      .catch((err) => notify('error', err.message));
  }, [selectedDistrictCode, refreshTick]);

  useEffect(() => {
    if (!mapEl.current || mapObj.current) return;
    const m = L.map(mapEl.current).setView([17.65, 79.45], 7);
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

  const lastDistrictRef = useRef<string | null>(null);

  useEffect(() => {
    const g = groupObj.current;
    if (!g || !data) return;
    if (data.center && mapObj.current && lastDistrictRef.current !== selectedDistrictCode) {
      mapObj.current.setView([data.center.lat, data.center.lng], data.zoom || 7, { animate: true });
      lastDistrictRef.current = selectedDistrictCode;
    }
    g.clearLayers();

    if (layers.families) {
      (data.households || []).forEach((h: any) => {
        L.marker([h.lat, h.lng], { icon: makeDot(STATUS_COLORS[h.response_status] || '#2563EB', 'F', 21) })
          .on('click', () => setSelected({ kind: 'Family', item: h }))
          .bindTooltip(`${h.head_name} — ${householdStatusShort(h.response_status)}`)
          .addTo(g);
      });
    }
    if (layers.reports) {
      (data.reports || []).forEach((r: any) => {
        L.marker([r.lat, r.lng], { icon: makeDot('#7E22CE', 'P', 22) })
          .on('click', () => setSelected({ kind: 'Emergency Report from the Public', item: r }))
          .bindTooltip(`Public Report: ${r.village_name || r.village} (${r.reporter_name})`)
          .addTo(g);
      });
    }
    if (layers.workers) {
      (data.volunteers || []).forEach((v: any) => {
        L.marker([v.lat, v.lng], { icon: makeDot('#0D9488', 'R', 22) })
          .on('click', () => setSelected({ kind: 'Assigned Rescue Worker', item: v }))
          .bindTooltip(`Assigned Rescue Worker: ${v.name}`)
          .addTo(g);
      });
    }
    (data.locations || []).forEach((loc: any) => {
      if (loc.kind === 'Incident' && layers.emergencies) {
        L.marker([loc.lat, loc.lng], { icon: makeDot('#B91C1C', '!', 24) })
          .on('click', () => setSelected({ kind: 'Reported Emergency Location', item: loc }))
          .bindTooltip(`Reported Emergency Location: ${loc.name}`)
          .addTo(g);
      } else if (loc.kind !== 'Incident' && layers.shelters) {
        L.marker([loc.lat, loc.lng], { icon: makeDot('#0F2942', 'S', 22) })
          .on('click', () => setSelected({ kind: 'Safe Shelter', item: loc }))
          .bindTooltip(`Safe Shelter: ${loc.name}`)
          .addTo(g);
      }
    });
  }, [data, layers]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">
            Map Showing Family Safety and Rescue Locations
          </h1>
          <p className="text-xs text-slate-600">
            Map pins show approximate village or district areas. Always use the written House Address for door-to-door rescue.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {(
            [
              ['families', 'Families'],
              ['reports', 'Public Reports'],
              ['workers', 'Rescue Workers'],
              ['shelters', 'Safe Shelters'],
              ['emergencies', 'Reported Emergency Locations'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setLayers((prev) => ({ ...prev, [k]: !prev[k] }))}
              className={`px-3 py-1.5 rounded-xl border transition ${
                layers[k] ? 'bg-[#0F2942] text-white border-[#0F2942]' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {label}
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
                <button onClick={() => setSelected(null)} aria-label="Close details"><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              {selected.kind === 'Family' && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.head_name}</h3>
                  <HouseholdStatusBadge status={selected.item.response_status} />
                  <p className="text-slate-800 font-medium">{selected.item.house_address || selected.item.address}</p>
                  <p className="text-slate-600">
                    {[selected.item.village_name || selected.item.village, selected.item.mandal_name, selected.item.district_name, selected.item.state_name]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  <p className="font-mono text-slate-700">{selected.item.phone}</p>
                  {selected.item.assistance_need && (
                    <div className="p-2.5 rounded-xl bg-red-50 text-red-800 font-semibold">{selected.item.assistance_need}</div>
                  )}
                </>
              )}
              {selected.kind === 'Emergency Report from the Public' && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.report_code} • {selected.item.reported_category || selected.item.ai_suggested_category}</h3>
                  <SeverityBadge severity={selected.item.ai_severity} />
                  {selected.item.house_address && <p className="text-slate-800 font-medium">{selected.item.house_address}</p>}
                  <p className="text-slate-600">
                    {[selected.item.village_name || selected.item.village, selected.item.mandal_name, selected.item.district_name].filter(Boolean).join(', ')}
                  </p>
                  <p className="text-slate-800">{selected.item.description}</p>
                  <p className="text-slate-500">Reported by {selected.item.reporter_name} {selected.item.phone ? `(${selected.item.phone})` : ''}</p>
                </>
              )}
              {selected.kind === 'Assigned Rescue Worker' && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.name}</h3>
                  <div className="font-bold text-teal-700">{volunteerAvailabilityLabel(selected.item.availability)}</div>
                  <p className="text-slate-600">{[selected.item.mandal_name, selected.item.district_name].filter(Boolean).join(', ')}</p>
                  <p className="font-mono text-slate-700">{selected.item.phone}</p>
                  <p className="text-slate-600">{selected.item.skills}</p>
                </>
              )}
              {(selected.kind === 'Reported Emergency Location' || selected.kind === 'Safe Shelter') && (
                <>
                  <h3 className="text-base font-extrabold text-[#0F172A]">{selected.item.name}</h3>
                  {selected.item.severity && <SeverityBadge severity={selected.item.severity} />}
                  <p className="text-slate-600">{selected.item.description}</p>
                  {selected.item.capacity > 0 && (
                    <div className="font-bold text-slate-800">Spaces used: {selected.item.occupied} of {selected.item.capacity}</div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="py-16 text-center space-y-2.5 text-xs text-slate-600">
              <MapPin className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="font-bold text-slate-800">Click any pin on the map to see details</div>
              <div className="space-y-1 text-left max-w-[240px] mx-auto pt-2">
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-emerald-600 shrink-0" /> Green: Family Is Safe</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-red-600 shrink-0" /> Red: Requested Emergency Help</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-amber-500 shrink-0" /> Amber: Has Not Responded</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-blue-600 shrink-0" /> Blue: Waiting to Confirm Safety</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-purple-700 shrink-0" /> Purple (P): Public Emergency Report</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-teal-600 shrink-0" /> Teal: Assigned Rescue Worker</div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-[#0F2942] shrink-0" /> Dark Blue: Safe Shelter</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
