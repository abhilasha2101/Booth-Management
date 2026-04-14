/**
 * BoothMap.jsx — Full-Screen Map UI (Google Maps style)
 *
 * Everything lives ON the map as floating elements:
 *   • Floating top bar (title + breadcrumb + search)
 *   • Floating level pill
 *   • Floating back / reset buttons
 *   • Floating bottom sheet (booth details + sections)
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Map, { Marker, Popup, Source, Layer, NavigationControl } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Search, ChevronRight, ArrowLeft, RotateCcw, MapPin,
  Building2, Layers, CheckCircle, XCircle, X, ChevronDown, ChevronUp
} from 'lucide-react';
import * as api from '../services/api.js';

// ── Constants ───────────────────────────────────────────────────────────────
const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const DELHI     = { longitude: 77.1025, latitude: 28.7041, zoom: 10 };

// ── Cluster / point layers ──────────────────────────────────────────────────
const clusterCircle = {
  id: 'clusters', type: 'circle', source: 'booths',
  filter: ['has', 'point_count'],
  paint: {
    'circle-color': ['step', ['get', 'point_count'], '#f97316', 30, '#ef4444', 100, '#dc2626'],
    'circle-radius': ['step', ['get', 'point_count'], 24, 30, 34, 100, 46],
    'circle-stroke-width': 3, 'circle-stroke-color': '#fff', 'circle-opacity': 0.92,
  },
};
const clusterCount = {
  id: 'cluster-count', type: 'symbol', source: 'booths',
  filter: ['has', 'point_count'],
  layout: { 'text-field': '{point_count_abbreviated}', 'text-size': 14, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] },
  paint: { 'text-color': '#fff' },
};
const pointLayer = {
  id: 'booth-points', type: 'circle', source: 'booths',
  filter: ['!', ['has', 'point_count']],
  paint: {
    'circle-color': '#f97316', 'circle-radius': 11,
    'circle-stroke-width': 3, 'circle-stroke-color': '#fff', 'circle-opacity': 0.95,
  },
};

function toGeoJSON(items) {
  return {
    type: 'FeatureCollection',
    features: items.map(it => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [it.lng, it.lat] },
      properties: { ...it },
    })),
  };
}

// ── Glass panel style ───────────────────────────────────────────────────────
const glassStyle = {
  background: 'rgba(255,255,255,0.85)',
  backdropFilter: 'blur(12px)',
  WebkitBackdropFilter: 'blur(12px)',
  border: '1px solid rgba(255,255,255,0.4)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
};

// ── Map pin marker ──────────────────────────────────────────────────────────
function PinMarker({ lng, lat, color, ring, label, size = 44, onClick }) {
  return (
    <Marker longitude={lng} latitude={lat} anchor="center">
      <button onClick={onClick} title={label}
        style={{
          background: color, border: `3px solid ${ring ?? '#fff'}`,
          width: size, height: size, borderRadius: '50%',
          boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', transition: 'transform 0.2s',
          padding: 0,
        }}
        onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.1)'}
        onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
      >
        <span style={{
          color: '#fff', fontWeight: 700, lineHeight: 1.1, textAlign: 'center',
          fontSize: 9, maxWidth: size - 10, overflow: 'hidden',
          whiteSpace: 'nowrap', textOverflow: 'ellipsis',
        }}>
          {(label || '').slice(0, 6)}
        </span>
      </button>
    </Marker>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
export default function BoothMap() {
  const mapRef = useRef(null);

  const [level, setLevel]     = useState('DISTRICT');
  const [loading, setLoading] = useState(false);
  const [search, setSearch]   = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [sheetOpen, setSheetOpen]   = useState(false);

  const [districts, setDistricts] = useState([]);
  const [acs,       setAcs]       = useState([]);
  const [booths,    setBooths]    = useState([]);
  const [sections,  setSections]  = useState([]);

  const [selectedDistrict, setSelectedDistrict] = useState(null);
  const [selectedAC,       setSelectedAC]       = useState(null);
  const [selectedBooth,    setSelectedBooth]    = useState(null);

  const [viewState, setViewState] = useState(DELHI);

  // ── Init ──────────────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      setLoading(true);
      try { setDistricts(await api.fetchDistricts()); }
      catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, []);

  const flyTo = useCallback((lng, lat, zoom = 11, dur = 1800) =>
    mapRef.current?.flyTo({ center: [lng, lat], zoom, speed: 1.4, duration: dur }), []);

  // ── Handlers ─────────────────────────────────────────────────────────
  const handleSelectDistrict = useCallback(async (d) => {
    setSelectedDistrict(d); setSelectedAC(null); setSelectedBooth(null);
    setAcs([]); setBooths([]); setSections([]);
    setSheetOpen(false); setSearch('');
    setLevel('AC'); flyTo(d.lng, d.lat, 11);
    setLoading(true);
    try { setAcs(await api.fetchAcs(d)); }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [flyTo]);

  const handleSelectAC = useCallback(async (ac) => {
    setSelectedAC(ac); setSelectedBooth(null);
    setBooths([]); setSections([]);
    setSheetOpen(false); setSearch('');
    setLevel('BOOTH'); flyTo(ac.lng, ac.lat, 13);
    setLoading(true);
    try {
      const data = await api.fetchBooths(ac, selectedDistrict?.districtId);
      setBooths(data);
      if (data.length) flyTo(data[0].lng, data[0].lat, 13, 900);
    }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [flyTo, selectedDistrict]);

  const handleSelectBooth = useCallback(async (booth) => {
    setSelectedBooth(booth); setSheetOpen(true);
    flyTo(booth.lng, booth.lat, 16);
    setSections([]);
    setLoading(true);
    try { setSections(await api.fetchSections(booth.partId ?? booth.id)); }
    catch { setSections([]); }
    finally { setLoading(false); }
  }, [flyTo]);

  const handleBack = useCallback(() => {
    setSheetOpen(false); setSearch('');
    if (level === 'BOOTH' || level === 'SECTION') {
      setLevel('AC');
      setSelectedBooth(null); setSections([]);
      if (selectedAC) flyTo(selectedAC.lng, selectedAC.lat, 12);
    } else if (level === 'AC') {
      setLevel('DISTRICT');
      setSelectedDistrict(null); setSelectedAC(null); setAcs([]);
      flyTo(DELHI.longitude, DELHI.latitude, DELHI.zoom, 2000);
    }
  }, [level, selectedAC, flyTo]);

  const handleReset = useCallback(() => {
    setLevel('DISTRICT'); setSearch(''); setSheetOpen(false);
    setSelectedDistrict(null); setSelectedAC(null); setSelectedBooth(null);
    setAcs([]); setBooths([]); setSections([]);
    flyTo(DELHI.longitude, DELHI.latitude, DELHI.zoom, 2000);
  }, [flyTo]);

  // ── Map click ────────────────────────────────────────────────────────
  const onMapClick = useCallback(async (e) => {
    if (!mapRef.current || (level !== 'BOOTH' && level !== 'SECTION')) {
      if (level !== 'BOOTH' && level !== 'SECTION') setSheetOpen(false);
      return;
    }
    const style = mapRef.current.getStyle();
    const ids = (style?.layers ?? []).map(l => l.id);
    const q = ['clusters', 'booth-points'].filter(id => ids.includes(id));
    if (!q.length) return;
    const feats = mapRef.current.queryRenderedFeatures(e.point, { layers: q });
    if (!feats.length) { setSheetOpen(false); return; }
    const f = feats[0];
    if (f.layer.id === 'clusters') {
      mapRef.current.getSource('booths')?.getClusterExpansionZoom(f.properties.cluster_id, (err, zoom) => {
        if (!err) mapRef.current.easeTo({ center: f.geometry.coordinates, zoom, duration: 500 });
      });
    } else if (f.layer.id === 'booth-points') {
      await handleSelectBooth(f.properties);
    }
  }, [level, handleSelectBooth]);

  // ── Filtered markers ─────────────────────────────────────────────────
  const q = search.toLowerCase();
  const visibleDistricts = useMemo(() =>
    districts.filter(d => !q || (d.districtName||'').toLowerCase().includes(q)), [districts, q]);
  const visibleAcs = useMemo(() =>
    acs.filter(ac => !q || (ac.acName||ac.name||'').toLowerCase().includes(q)), [acs, q]);

  const boothGeoJSON = useMemo(() => toGeoJSON(booths), [booths]);

  // ── Level config ─────────────────────────────────────────────────────
  const levelConfig = {
    DISTRICT: { label: 'Districts',      color: '#2563eb', count: districts.length },
    AC:       { label: 'Constituencies', color: '#059669', count: acs.length },
    BOOTH:    { label: 'Booths',         color: '#f97316', count: booths.length },
    SECTION:  { label: 'Sections',       color: '#7c3aed', count: sections.length },
  }[level];

  // ─────────────────────────────────────────────────────────────────────
  return (
    <div style={{ position: 'relative', width: '100%', overflow: 'hidden', height: 'calc(100vh - 64px)' }}>

      {/* ── FULL SCREEN MAP ──────────────────────────────────────────── */}
      <Map
        ref={mapRef}
        {...viewState}
        onMove={e => setViewState(e.viewState)}
        mapStyle={MAP_STYLE}
        interactiveLayerIds={['clusters', 'booth-points']}
        onClick={onMapClick}
        style={{ position: 'absolute', inset: 0 }}
      >
        <NavigationControl position="bottom-right" />

        {/* District markers */}
        {level === 'DISTRICT' && visibleDistricts.map((d, i) => (
          <PinMarker key={d.districtId ?? i} lng={d.lng} lat={d.lat}
            color="#3b82f6" ring="#1d4ed8"
            label={d.districtName || d.name}
            onClick={() => handleSelectDistrict(d)} />
        ))}

        {/* AC markers */}
        {level === 'AC' && visibleAcs.map((ac, i) => (
          <PinMarker key={ac.acNumber ?? i} lng={ac.lng} lat={ac.lat}
            color="#10b981"
            ring={selectedAC?.acNumber === ac.acNumber ? '#047857' : '#fff'}
            label={ac.acName || ac.name}
            onClick={() => handleSelectAC(ac)} />
        ))}

        {/* Booth cluster layer */}
        {(level === 'BOOTH' || level === 'SECTION') && booths.length > 0 && (
          <Source id="booths" type="geojson" data={boothGeoJSON} cluster clusterMaxZoom={15} clusterRadius={50}>
            <Layer {...clusterCircle} />
            <Layer {...clusterCount} />
            <Layer {...pointLayer} />
          </Source>
        )}
      </Map>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* FLOATING UI — always on top of the map                        */}
      {/* ══════════════════════════════════════════════════════════════ */}

      {/* ── TOP BAR ────────────────────────────────────────────────── */}
      <div style={{
        ...glassStyle,
        position: 'absolute', top: 16, left: 16, right: 16, zIndex: 10,
        borderRadius: 16, padding: '12px 16px',
        display: 'flex', alignItems: 'center', gap: 12,
      }}>

        {/* Logo */}
        <div style={{
          width: 28, height: 28, borderRadius: 8, background: '#4f46e5',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <MapPin size={13} color="#fff" />
        </div>

        {/* Breadcrumb */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0, overflow: 'hidden' }}>
          <button onClick={handleReset}
            style={{
              fontSize: 12, fontWeight: 600, color: '#4f46e5', background: 'none',
              border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
              padding: 0, textDecoration: 'none',
            }}
            onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
            onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
          >
            Delhi
          </button>
          {selectedDistrict && (<>
            <ChevronRight size={11} color="#9ca3af" style={{ flexShrink: 0 }} />
            <button onClick={() => handleSelectDistrict(selectedDistrict)}
              style={{
                fontSize: 12, fontWeight: 600, color: '#4f46e5', background: 'none',
                border: 'none', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis',
                whiteSpace: 'nowrap', maxWidth: 90, padding: 0,
              }}
              onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
              onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
            >
              {selectedDistrict.districtName}
            </button>
          </>)}
          {selectedAC && (<>
            <ChevronRight size={11} color="#9ca3af" style={{ flexShrink: 0 }} />
            <button onClick={() => handleSelectAC(selectedAC)}
              style={{
                fontSize: 12, fontWeight: 600, color: '#4f46e5', background: 'none',
                border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', padding: 0,
              }}
              onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
              onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
            >
              AC {selectedAC.acNumber}
            </button>
          </>)}
          {selectedBooth && (<>
            <ChevronRight size={11} color="#9ca3af" style={{ flexShrink: 0 }} />
            <span style={{
              fontSize: 12, fontWeight: 600, color: '#6b7280',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 100,
            }}>
              {selectedBooth.partName}
            </span>
          </>)}
        </div>

        {/* Level pill */}
        <span style={{
          display: 'inline-flex', alignItems: 'center', fontSize: 10, fontWeight: 700,
          padding: '4px 10px', borderRadius: 999, color: '#fff', flexShrink: 0,
          background: levelConfig.color,
        }}>
          {levelConfig.label} · {levelConfig.count}
        </span>

        {/* Search toggle */}
        <button onClick={() => setShowSearch(s => !s)}
          style={{
            width: 32, height: 32, borderRadius: 12,
            background: 'rgba(79,70,229,0.08)', border: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', flexShrink: 0, transition: 'background 0.2s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(79,70,229,0.15)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(79,70,229,0.08)'}
        >
          <Search size={14} color="#4f46e5" />
        </button>
      </div>

      {/* ── SEARCH DROPDOWN ──────────────────────────────────────────── */}
      {showSearch && (
        <div style={{
          ...glassStyle,
          position: 'absolute', top: 80, right: 16, zIndex: 10,
          borderRadius: 16, padding: 12, width: 256,
        }}>
          <div style={{ position: 'relative' }}>
            <Search size={13} color="#9ca3af" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
            <input autoFocus value={search} onChange={e => setSearch(e.target.value)}
              placeholder={`Search ${level === 'DISTRICT' ? 'districts' : level === 'AC' ? 'ACs' : 'booths'}…`}
              style={{
                width: '100%', padding: '8px 32px 8px 32px', fontSize: 12, borderRadius: 12,
                border: '1px solid #e5e7eb', background: 'rgba(255,255,255,0.7)',
                outline: 'none', boxSizing: 'border-box',
              }}
              onFocus={e => e.target.style.boxShadow = '0 0 0 2px rgba(99,102,241,0.4)'}
              onBlur={e => e.target.style.boxShadow = 'none'}
            />
            {search && (
              <button onClick={() => setSearch('')}
                style={{
                  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af', padding: 0,
                }}>
                <X size={12} />
              </button>
            )}
          </div>
          {/* Quick result pills */}
          {level === 'DISTRICT' && search && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflowY: 'auto' }}>
              {visibleDistricts.map((d, i) => (
                <button key={i} onClick={() => { handleSelectDistrict(d); setShowSearch(false); }}
                  style={{
                    textAlign: 'left', fontSize: 12, padding: '6px 12px', borderRadius: 8,
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: '#374151', transition: 'background 0.15s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(79,70,229,0.08)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'none'}
                >
                  {d.districtName}
                </button>
              ))}
            </div>
          )}
          {level === 'AC' && search && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflowY: 'auto' }}>
              {visibleAcs.map((ac, i) => (
                <button key={i} onClick={() => { handleSelectAC(ac); setShowSearch(false); }}
                  style={{
                    textAlign: 'left', fontSize: 12, padding: '6px 12px', borderRadius: 8,
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: '#374151', transition: 'background 0.15s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(16,185,129,0.08)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'none'}
                >
                  {ac.acName || ac.name} <span style={{ color: '#9ca3af' }}>· AC {ac.acNumber}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── BACK + RESET buttons (bottom-left) ───────────────────────── */}
      <div style={{ position: 'absolute', bottom: 24, left: 16, zIndex: 10, display: 'flex', gap: 8 }}>
        {level !== 'DISTRICT' && (
          <button onClick={handleBack}
            style={{
              ...glassStyle,
              display: 'flex', alignItems: 'center', gap: 6,
              fontSize: 12, fontWeight: 600, padding: '10px 16px', borderRadius: 12,
              color: '#374151', border: '1px solid rgba(255,255,255,0.4)', cursor: 'pointer',
              transition: 'background 0.2s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.95)'}
            onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.85)'}
          >
            <ArrowLeft size={13} /> Back
          </button>
        )}
        <button onClick={handleReset}
          style={{
            ...glassStyle,
            display: 'flex', alignItems: 'center', gap: 6,
            fontSize: 12, fontWeight: 600, padding: '10px 16px', borderRadius: 12,
            color: '#4f46e5', border: '1px solid rgba(255,255,255,0.4)', cursor: 'pointer',
            transition: 'background 0.2s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.95)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.85)'}
        >
          <RotateCcw size={13} /> Reset
        </button>
      </div>

      {/* ── LOADING SPINNER (center) ─────────────────────────────────── */}
      {loading && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 20,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          pointerEvents: 'none',
        }}>
          <div style={{ ...glassStyle, padding: 16, borderRadius: 16 }}>
            <div style={{
              width: 32, height: 32, borderRadius: '50%',
              border: '3px solid #6366f1', borderTopColor: 'transparent',
              animation: 'boothmap-spin 0.8s linear infinite',
            }} />
          </div>
        </div>
      )}

      {/* ── BOTTOM SHEET — booth detail card ─────────────────────────── */}
      {sheetOpen && selectedBooth && (
        <div style={{
          ...glassStyle,
          position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
          zIndex: 10, borderRadius: 16, width: '100%', maxWidth: 420,
        }}>

          {/* Handle / collapse */}
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '16px 20px 8px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: '0.1em', color: '#f97316', marginBottom: 2,
              }}>
                Booth {selectedBooth.partNumber}
              </div>
              <h3 style={{
                fontSize: 16, fontWeight: 800, color: '#1f2937', lineHeight: 1.2,
                margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {selectedBooth.partName}
              </h3>
              {selectedBooth.pollingStationName && (
                <p style={{ fontSize: 12, color: '#6b7280', margin: '2px 0 0' }}>{selectedBooth.pollingStationName}</p>
              )}
              {selectedBooth.pollingStationAddress && (
                <p style={{
                  fontSize: 12, color: '#9ca3af', margin: '2px 0 0',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{selectedBooth.pollingStationAddress}</p>
              )}
            </div>
            <button onClick={() => setSheetOpen(false)}
              style={{
                marginLeft: 12, width: 28, height: 28, borderRadius: '50%',
                background: '#f3f4f6', border: 'none',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', flexShrink: 0, transition: 'background 0.2s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#e5e7eb'}
              onMouseLeave={e => e.currentTarget.style.background = '#f3f4f6'}
            >
              <X size={13} color="#6b7280" />
            </button>
          </div>

          {/* Section info */}
          <div style={{ padding: '0 20px 16px' }}>
            {loading ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#9ca3af' }}>
                <div style={{
                  width: 12, height: 12, borderRadius: '50%',
                  border: '2px solid #d1d5db', borderTopColor: '#6366f1',
                  animation: 'boothmap-spin 0.8s linear infinite',
                }} />
                Loading sections…
              </div>
            ) : sections.length > 0 ? (
              <>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  fontSize: 12, fontWeight: 700, color: '#047857',
                  background: 'rgba(16,185,129,0.1)', padding: '4px 12px',
                  borderRadius: 999, marginBottom: 12,
                }}>
                  <CheckCircle size={12} /> {sections.length} Section{sections.length > 1 ? 's' : ''} Available
                </span>
                <div style={{
                  display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6,
                  maxHeight: 128, overflowY: 'auto',
                }}>
                  {sections.map((s, i) => (
                    <div key={s.sectionId ?? i}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8,
                        background: '#f9fafb', borderRadius: 8, padding: '6px 10px',
                      }}>
                      <span style={{
                        width: 20, height: 20, borderRadius: 4,
                        background: 'rgba(99,102,241,0.1)', color: '#4338ca',
                        fontSize: 10, fontWeight: 700,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      }}>
                        {s.sectionId}
                      </span>
                      <span style={{
                        fontSize: 12, color: '#4b5563',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{s.sectionName}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                fontSize: 12, fontWeight: 700, color: '#dc2626',
                background: 'rgba(239,68,68,0.1)', padding: '4px 12px', borderRadius: 999,
              }}>
                <XCircle size={12} /> No sections available for this booth
              </span>
            )}
          </div>
        </div>
      )}

      {/* ── AC level floating info strip ─────────────────────────────── */}
      {level === 'AC' && !sheetOpen && (
        <div style={{
          ...glassStyle,
          position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
          zIndex: 10, borderRadius: 16, padding: '12px 20px',
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <Building2 size={14} color="#10b981" style={{ flexShrink: 0 }} />
          <div>
            <p style={{ fontSize: 12, fontWeight: 700, color: '#1f2937', margin: 0 }}>{selectedDistrict?.districtName}</p>
            <p style={{ fontSize: 10, color: '#9ca3af', margin: 0 }}>{acs.length} Assembly Constituencies — click to view booths</p>
          </div>
        </div>
      )}

      {/* ── DISTRICT level hint ───────────────────────────────────────── */}
      {level === 'DISTRICT' && (
        <div style={{
          ...glassStyle,
          position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
          zIndex: 10, borderRadius: 16, padding: '12px 20px',
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <Layers size={14} color="#3b82f6" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: 12, color: '#4b5563', fontWeight: 500, margin: 0 }}>
            Click a district marker to explore Assembly Constituencies
          </p>
        </div>
      )}

      {/* ── Keyframes for spinner ─────────────────────────────────────── */}
      <style>{`
        @keyframes boothmap-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
