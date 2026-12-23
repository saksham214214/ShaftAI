import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  BookmarkPlus,
  Car,
  Compass,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { auth } from '../firebase';

interface PlaceResult {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

interface SavedPlaceRow {
  id: number;
  name: string;
  address: string;
  latitude: string;
  longitude: string;
}

interface GoogleMapsWorkspaceProps {
  isOpen: boolean;
  onClose: () => void;
  userLocation: { latitude: number; longitude: number; label?: string } | null;
  homeAddress?: string;
  isAuthenticated: boolean;
  onRequestLocation: () => Promise<unknown>;
}

const DEFAULT_CENTER = { lat: 27.8974, lng: 78.088 }; // Aligarh fallback if neither GPS nor home is set

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface MapsPolylineLike {
  setMap: (map: unknown) => void;
  setOptions: (opts: Record<string, unknown>) => void;
}

function RoutePolylineController({
  origin,
  destination,
  travelMode,
  onSummary,
  onRouteError,
}: {
  origin: string | LatLngLiteral | null;
  destination: LatLngLiteral | null;
  travelMode: 'DRIVING' | 'WALKING';
  onSummary: (info: { km: string; mins: number } | null) => void;
  onRouteError: (msg: string | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as any;
  const polylinesRef = useRef<MapsPolylineLike[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<{ routes?: any[] }>;
  } | null>(null);
  const originRef = useRef(origin);
  const destRef = useRef(destination);
  const onSummaryRef = useRef(onSummary);
  const onErrorRef = useRef(onRouteError);

  useEffect(() => {
    originRef.current = origin;
    destRef.current = destination;
    onSummaryRef.current = onSummary;
    onErrorRef.current = onRouteError;
  });

  const originKey = origin
    ? typeof origin === 'string'
      ? origin.trim()
      : `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`
    : '';
  const destKey = destination ? `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}` : '';

  useEffect(() => {
    if (!originKey || !destKey || !routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      return;
    }

    const requestKey = `${originKey}->${destKey}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let activePromise: Promise<{ routes?: any[] }>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      const req = {
        origin: originRef.current!,
        destination: destRef.current!,
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };
      activePromise = routesLib.Route.computeRoutes(req);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);

    activePromise
      .then(({ routes }: { routes?: any[] }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const primary = routes?.[0];
        if (!primary) {
          onSummaryRef.current(null);
          onErrorRef.current('No route found between these points.');
          return;
        }
        const created: MapsPolylineLike[] = primary.createPolylines();
        created.forEach((p: MapsPolylineLike) => {
          p.setOptions({ strokeColor: '#2563eb', strokeWeight: 5 });
          p.setMap(map);
        });
        polylinesRef.current = created;
        if (primary.viewport) {
          map.fitBounds(primary.viewport);
        }
        onSummaryRef.current({
          km: ((primary.distanceMeters || 0) / 1000).toFixed(1),
          mins: Math.max(1, Math.round((primary.durationMillis || 0) / 60000)),
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        onSummaryRef.current(null);
        onErrorRef.current(err instanceof Error ? err.message : 'Unable to compute route.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function MapsInnerCanvas({
  userLocation,
  homeAddress,
  isAuthenticated,
  onRequestLocation,
}: Omit<GoogleMapsWorkspaceProps, 'isOpen' | 'onClose'>) {
  const map = useMap();
  const placesLib = useMapsLibrary('places') as any;

  const initialCenter = userLocation
    ? { lat: userLocation.latitude, lng: userLocation.longitude }
    : DEFAULT_CENTER;

  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<PlaceResult | null>(null);
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'WALKING'>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<{ km: string; mins: number } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceRow[]>([]);
  const [savingPlace, setSavingPlace] = useState(false);

  const lastQueryKeyRef = useRef<string | null>(null);

  const loadSavedPlaces = useCallback(async () => {
    if (!isAuthenticated || !auth.currentUser) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/saved-places', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSavedPlaces(data.places || []);
      }
    } catch {
      // ignore
    }
  }, [isAuthenticated]);

  useEffect(() => {
    loadSavedPlaces();
  }, [loadSavedPlaces]);

  useEffect(() => {
    if (map && userLocation) {
      map.panTo({ lat: userLocation.latitude, lng: userLocation.longitude });
      map.setZoom(13);
    }
  }, [map, userLocation]);

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q || !placesLib) return;

    const locationBiasCenter = userLocation
      ? { lat: userLocation.latitude, lng: userLocation.longitude }
      : initialCenter;
    const reqKey = `${q}@${locationBiasCenter.lat.toFixed(3)},${locationBiasCenter.lng.toFixed(3)}`;
    if (lastQueryKeyRef.current === reqKey) return;
    lastQueryKeyRef.current = reqKey;

    setSearching(true);
    setSearchError(null);
    setRouteSummary(null);
    setRouteError(null);

    try {
      const searchQuery =
        homeAddress && !userLocation && !q.toLowerCase().includes(homeAddress.toLowerCase())
          ? `${q} near ${homeAddress}`
          : q;

      const { places: found } = await placesLib.Place.searchByText({
        textQuery: searchQuery,
        fields: ['id', 'displayName', 'formattedAddress', 'location'],
        locationBias: {
          center: locationBiasCenter,
          radius: 15000,
        },
        maxResultCount: 8,
      });

      const mapped: PlaceResult[] = (found || [])
        .filter((p: any) => p.location)
        .map((p: any) => ({
          id: p.id || Math.random().toString(36).slice(2),
          name: p.displayName || 'Place',
          address: p.formattedAddress || '',
          lat: p.location!.lat(),
          lng: p.location!.lng(),
        }));

      setPlaces(mapped);
      if (mapped[0]) {
        setSelectedPlace(mapped[0]);
        map?.panTo({ lat: mapped[0].lat, lng: mapped[0].lng });
        map?.setZoom(14);
      } else {
        setSearchError('No matching places found nearby.');
      }
    } catch (err: unknown) {
      // Keep lastQueryKeyRef latched on error so we do not retry automatically
      setSearchError(err instanceof Error ? err.message : 'Places search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSavePlace = async (p: PlaceResult) => {
    if (!isAuthenticated || !auth.currentUser) return;
    setSavingPlace(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/saved-places', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: p.name,
          address: p.address,
          latitude: String(p.lat),
          longitude: String(p.lng),
          placeId: p.id,
        }),
      });
      if (res.ok) {
        await loadSavedPlaces();
      }
    } finally {
      setSavingPlace(false);
    }
  };

  const handleDeleteSaved = async (rowId: number) => {
    if (!isAuthenticated || !auth.currentUser) return;
    const token = await auth.currentUser.getIdToken();
    await fetch(`/api/saved-places/${rowId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    setSavedPlaces((prev) => prev.filter((x) => x.id !== rowId));
  };

  const routeOrigin: string | LatLngLiteral | null = userLocation
    ? { lat: userLocation.latitude, lng: userLocation.longitude }
    : homeAddress?.trim() || null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      {/* Left Sidebar Controls */}
      <div className="w-full lg:w-88 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col max-h-[42vh] lg:max-h-full overflow-y-auto shrink-0">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <form onSubmit={handlePlaceSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search places, cafes, landmarks..."
                className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !searchText.trim()}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
            </button>
          </form>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="truncate">
              {userLocation?.label
                ? `Origin: ${userLocation.label}`
                : homeAddress
                ? `Home: ${homeAddress}`
                : 'Origin not set'}
            </span>
            {!userLocation && (
              <button
                type="button"
                onClick={() => void onRequestLocation()}
                className="text-blue-600 hover:text-blue-700 font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Use GPS
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTravelMode('DRIVING')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                travelMode === 'DRIVING'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Drive</span>
            </button>
            <button
              type="button"
              onClick={() => setTravelMode('WALKING')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                travelMode === 'WALKING'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Footprints className="w-3.5 h-3.5" />
              <span>Walk</span>
            </button>
          </div>
        </div>

        {routeSummary && selectedPlace && (
          <div className="mx-4 mt-3 p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs space-y-1">
            <div className="font-semibold text-blue-900 flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-blue-600" />
              <span>Route to {selectedPlace.name}</span>
            </div>
            <div className="text-blue-800 tabular-nums">
              {routeSummary.km} km · approx {routeSummary.mins} min ({travelMode.toLowerCase()})
            </div>
          </div>
        )}

        {(searchError || routeError) && (
          <div className="mx-4 mt-3 p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs">
            {searchError || routeError}
          </div>
        )}

        <div className="p-4 space-y-2.5 flex-1">
          {places.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Search Results
              </div>
              {places.map((p) => {
                const active = selectedPlace?.id === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedPlace(p);
                      map?.panTo({ lat: p.lat, lng: p.lng });
                    }}
                    className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-blue-300'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
                          {p.address}
                        </div>
                      </div>
                      {isAuthenticated && (
                        <button
                          type="button"
                          disabled={savingPlace}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSavePlace(p);
                          }}
                          title="Save place"
                          className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg hover:bg-white shrink-0 cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {savedPlaces.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Saved Places
              </div>
              {savedPlaces.map((sp) => (
                <div
                  key={sp.id}
                  onClick={() => {
                    const target: PlaceResult = {
                      id: `saved_${sp.id}`,
                      name: sp.name,
                      address: sp.address,
                      lat: Number(sp.latitude),
                      lng: Number(sp.longitude),
                    };
                    setSelectedPlace(target);
                    map?.panTo({ lat: target.lat, lng: target.lng });
                    map?.setZoom(14);
                  }}
                  className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{sp.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{sp.address}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteSaved(sp.id);
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Google Map Canvas */}
      <div className="flex-1 min-h-[340px] relative">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={initialCenter}
          defaultZoom={13}
          gestureHandling="greedy"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          {userLocation && (
            <AdvancedMarker
              position={{ lat: userLocation.latitude, lng: userLocation.longitude }}
              title="Your Location"
            >
              <Pin background="#2563eb" borderColor="#1e40af" glyphColor="#ffffff" />
            </AdvancedMarker>
          )}

          {places.map((p) => (
            <AdvancedMarker
              key={p.id}
              position={{ lat: p.lat, lng: p.lng }}
              onClick={() => setSelectedPlace(p)}
              title={p.name}
            >
              <Pin background="#dc2626" borderColor="#991b1b" glyphColor="#ffffff" />
            </AdvancedMarker>
          ))}

          {selectedPlace && (
            <InfoWindow
              position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }}
              onCloseClick={() => setSelectedPlace(null)}
            >
              <div className="text-slate-900 max-w-[220px] p-0.5 space-y-1">
                <div className="font-semibold text-xs">{selectedPlace.name}</div>
                <div className="text-[11px] text-slate-600">{selectedPlace.address}</div>
              </div>
            </InfoWindow>
          )}

          <RoutePolylineController
            origin={routeOrigin}
            destination={selectedPlace ? { lat: selectedPlace.lat, lng: selectedPlace.lng } : null}
            travelMode={travelMode}
            onSummary={setRouteSummary}
            onRouteError={setRouteError}
          />
        </GoogleMap>
      </div>
    </div>
  );
}

export const GoogleMapsWorkspace: React.FC<GoogleMapsWorkspaceProps> = ({
  isOpen,
  onClose,
  ...rest
}) => {
  if (!isOpen) return null;

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-6xl h-[90dvh] bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-4 h-4 text-blue-600" />
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Interactive Google Maps &amp; Route Explorer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Maps"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mapsApiKey ? (
          <APIProvider apiKey={mapsApiKey}>
            <MapsInnerCanvas {...rest} />
          </APIProvider>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Compass className="w-8 h-8 text-blue-600" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Google Maps API Key Pending
            </h3>
            <p className="text-sm text-slate-600 max-w-md">
              Reload or restart the preview server once your provisioned Maps key is injected into the environment. You can continue using Maps &amp; Directions in chat anytime.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
