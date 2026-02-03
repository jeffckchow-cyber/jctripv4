
import * as React from 'react';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Trip, ItineraryEvent, EventCategory, Expense, FlightInfo, OtherTransport, Accommodation, HighlightLabel, Attachment, TabType, ModalMode } from './types';
import { analyzeTravelDocument, getCityWeather } from './geminiService';
import { APP_VERSION } from './constants';

// --- System Constants ---
const Palette = {
  accent: '#C6934B',
  darkCard: '#121212',
  creamBase: '#E6DDD3',
  textMain: '#121212',
  textLight: '#F3F4F4',
};

const TAG_CONFIG: Record<string, string> = {
  "Meal": '#C6934B',
  "Sightseeing": '#5F9598',
  "Transport": '#1D546D',
  "Shopping": '#9B2C2C',
  "Must Visit": '#4F5D4C',
  "Coffee": '#121212',
};

const DEFAULT_TAGS = Object.keys(TAG_CONFIG);

// --- Helpers ---
const useLongPress = (callback: () => void, ms = 600) => {
  const timeoutRef = useRef<any>(null);
  const start = () => { timeoutRef.current = setTimeout(callback, ms); };
  const stop = () => { if (timeoutRef.current) clearTimeout(timeoutRef.current); };
  return { onMouseDown: start, onMouseUp: stop, onMouseLeave: stop, onTouchStart: start, onTouchEnd: stop, onTouchMove: stop };
};

const getMapsDirectionsUrl = (origin: string, dest: string) => {
  const clean = (val: string) => encodeURIComponent(val.trim());
  return `https://www.google.com/maps/dir/?api=1&origin=${clean(origin)}&destination=${clean(dest)}&travelmode=driving`;
};

// --- Cloud Sync Logic (using JSONBlob) ---
const JSONBLOB_API = 'https://jsonblob.com/api/jsonBlob';

async function pushToCloud(trip: Trip): Promise<string> {
  const method = trip.cloudId ? 'PUT' : 'POST';
  const url = trip.cloudId ? `${JSONBLOB_API}/${trip.cloudId}` : JSONBLOB_API;
  
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(trip),
  });

  if (!response.ok) throw new Error('Sync failed');

  if (method === 'POST') {
    const location = response.headers.get('Location');
    const id = location?.split('/').pop();
    return id || '';
  }
  return trip.cloudId || '';
}

async function pullFromCloud(cloudId: string): Promise<Trip> {
  const response = await fetch(`${JSONBLOB_API}/${cloudId}`);
  if (!response.ok) throw new Error('Cloud Trip not found');
  return await response.json();
}

// --- Components ---
const LabelBadge: React.FC<{ label: HighlightLabel; isDark?: boolean }> = ({ label, isDark }) => (
  <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-widest border transition-all ${isDark ? 'bg-white/10 text-white/80 border-white/10' : 'bg-black/10 text-black/60 border-black/10'}`}>
    {label.text}
  </span>
);

type TimelineItem = (ItineraryEvent & { isFlight: false }) | { isFlight: true; flight: FlightInfo; startTime: string };

const DayScroller: React.FC<{ startDate: string; endDate: string; selectedDate: string; isMinimized: boolean; onSelect: (d: string) => void }> = ({ startDate, endDate, selectedDate, isMinimized, onSelect }) => {
  const dates = useMemo(() => {
    const arr = [];
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) { arr.push(new Date(d).toISOString().split('T')[0]); }
    return arr;
  }, [startDate, endDate]);

  return (
    <div className={`flex gap-1.5 overflow-x-auto hide-scrollbar px-6 bg-[#E6DDD3]/95 backdrop-blur-xl sticky top-[48px] z-40 border-b border-black/5 transition-all duration-300 ${isMinimized ? 'py-1 shadow-sm' : 'py-3'}`}>
      {dates.map((dateStr) => {
        const d = new Date(dateStr);
        const isSelected = dateStr === selectedDate;
        return (
          <button key={dateStr} onClick={() => onSelect(dateStr)} className={`flex flex-col items-center min-w-[44px] rounded-[16px] transition-all duration-300 ${isSelected ? 'bg-[#121212] text-white shadow-lg scale-105' : 'bg-black/5 text-black/40'} ${isMinimized ? 'py-1' : 'py-2'}`}>
            <span className={`font-black opacity-50 mb-0.5 ${isMinimized ? 'text-[5px]' : 'text-[7px]'}`}>{d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span>
            <span className={`font-black ${isMinimized ? 'text-xs' : 'text-base'}`}>{d.getDate()}</span>
          </button>
        );
      })}
    </div>
  );
};

const TimelineCard: React.FC<{ event: TimelineItem, onEdit: (e: TimelineItem) => void, onLongPress: (e: TimelineItem) => void }> = ({ event, onEdit, onLongPress }) => {
  const isFlight = event.isFlight === true;
  const timeStr = new Date(isFlight ? event.flight.departureTime : event.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const bubbleColor = isFlight ? Palette.darkCard : (event.color || Palette.darkCard);
  const isLight = bubbleColor === Palette.accent || bubbleColor === '#E6DDD3';
  const attachments = isFlight ? event.flight.attachments : (event as ItineraryEvent).attachments;
  const props = useLongPress(() => onLongPress(event));

  const openDoc = (e: React.MouseEvent, att: Attachment) => {
    e.stopPropagation();
    const win = window.open();
    if (win) win.document.write(`<iframe src="${att.data}" frameborder="0" style="border:0; top:0px; left:0px; bottom:0px; right:0px; width:100%; h-eight:100%;" allowfullscreen></iframe>`);
  };

  return (
    <div className="px-4 py-1 flex gap-4 items-start relative group">
      {/* Time Column */}
      <div className="w-12 pt-3 flex flex-col items-end flex-shrink-0 z-10">
        <span className="text-[11px] font-black tracking-tighter text-black/40 tabular-nums">
          {timeStr}
        </span>
      </div>

      {/* Bubble */}
      <div {...props} onClick={() => onEdit(event)} className={`flex-1 rounded-[24px] p-4 shadow-sm relative active:scale-[0.98] transition-all flex flex-col gap-2 ${isLight ? 'text-[#121212]' : 'text-[#F3F4F4]'}`} style={{ backgroundColor: bubbleColor }}>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0 pr-2">
            <h4 className="text-base font-black leading-tight uppercase tracking-tighter truncate">
              {isFlight ? `${event.flight.flightNo} DEP` : event.title}
            </h4>
            <div className="text-[10px] font-bold opacity-60 truncate">
              {isFlight ? `${event.flight.departure} → ${event.flight.arrival}` : (event.location || event.notes || "")}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
            <div className="flex flex-wrap justify-end gap-1">
              {isFlight ? <LabelBadge label={{ text: 'Flight', type: 'system' }} isDark={!isLight} /> : event.labels?.map((l, i) => <LabelBadge key={i} label={l} isDark={!isLight} />)}
            </div>
          </div>
        </div>

        {/* Scanned Document Thumbnails */}
        {attachments && attachments.length > 0 && (
          <div className="flex gap-2 mt-1">
            {attachments.map((att) => (
              <button 
                key={att.id} 
                onClick={(e) => openDoc(e, att)}
                className="w-10 h-10 rounded-lg overflow-hidden border border-white/20 bg-black/20 flex items-center justify-center group/att"
              >
                {att.mimeType.startsWith('image/') ? (
                  <img src={att.data} alt="doc" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[8px] font-black">PDF</span>
                )}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/att:opacity-100 transition-opacity flex items-center justify-center">
                  <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabType>('itinerary');
  const [trip, setTrip] = useState<Trip | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isScrolled, setIsScrolled] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [itemToDelete, setItemToDelete] = useState<{ mode: ModalMode; item: any } | null>(null);
  const [selectedColor, setSelectedColor] = useState(Palette.darkCard);
  const [eventLabels, setEventLabels] = useState<HighlightLabel[]>([]);
  const [isProcessingDoc, setIsProcessingDoc] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [localWeather, setLocalWeather] = useState<{ temp: number; condition: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  useEffect(() => {
    const handleScroll = () => { if (scrollContainerRef.current) setIsScrolled(scrollContainerRef.current.scrollTop > 180); };
    const container = scrollContainerRef.current;
    container?.addEventListener('scroll', handleScroll);
    return () => container?.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('wanderSync_lifestyle_v4_final');
    if (saved) {
      const data = JSON.parse(saved);
      setTrip(data);
      setSelectedDate(data.startDate);
    } else {
      const initial: Trip = {
        id: 'trip-' + Date.now(),
        name: 'JC US Trip 2026',
        destination: 'US and Toronto',
        startDate: '2026-05-15',
        endDate: '2026-05-29',
        headerImagePosition: 50,
        flights: [],
        otherTransport: [],
        accommodations: [],
        events: [
          { id: '1', title: 'Arrival Dinner', category: EventCategory.DINING, startTime: '2026-05-15T20:00:00', isCompleted: false, labels: [{ text: 'Meal', type: 'Meal' }], color: Palette.accent, location: 'Toronto', mapLink: 'https://www.google.com/maps/search/?api=1&query=Toronto' }
        ],
        participants: ['JC', 'Wife'],
        expenses: [],
        budget: 50000,
        tripNotes: ''
      };
      setTrip(initial);
      setSelectedDate(initial.startDate);
    }
  }, []);

  useEffect(() => { if (trip) localStorage.setItem('wanderSync_lifestyle_v4_final', JSON.stringify(trip)); }, [trip]);

  const filteredEvents = useMemo(() => {
    if (!trip || !selectedDate) return [];
    const events = trip.events.filter(e => e.startTime.startsWith(selectedDate)).map(e => ({ ...e, isFlight: false as const }));
    const flights = trip.flights.filter(f => f.departureTime.startsWith(selectedDate)).map(f => ({ flight: f, isFlight: true as const, startTime: f.departureTime }));
    return [...events, ...flights].sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [trip, selectedDate]);

  const currentCityStatus = useMemo(() => {
    if (filteredEvents.length === 0) return null;
    const lastItem = [...filteredEvents].reverse().find(e => e.isFlight ? !!e.flight.arrival : !!(e as ItineraryEvent).location);
    if (!lastItem) return null;
    return lastItem.isFlight ? lastItem.flight.arrival : (lastItem as ItineraryEvent).location;
  }, [filteredEvents]);

  useEffect(() => {
    if (currentCityStatus && isOnline) {
      setLocalWeather(null);
      getCityWeather(currentCityStatus).then(setLocalWeather);
    } else {
      setLocalWeather(null);
    }
  }, [currentCityStatus, isOnline]);

  const handleBannerUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !trip) return;
    const reader = new FileReader();
    reader.onloadend = () => { 
      setTrip({ ...trip, headerImage: reader.result as string });
      setModalMode(null);
    };
    reader.readAsDataURL(file);
  };

  const handleDocScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; 
    if (!file || !isOnline) return;
    setIsProcessingDoc(true);
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const base64 = reader.result as string;
        const results = await analyzeTravelDocument(base64, file.type);
        if (results && results.length > 0) {
          const main = results[0];
          const newAttachment: Attachment = {
            id: 'att-' + Date.now(),
            name: file.name,
            mimeType: file.type,
            data: base64
          };
          
          setEditingItem((prev: any) => {
            const base = prev || { attachments: [] };
            const updatedAttachments = [...(base.attachments || []), newAttachment];
            
            if (modalMode === 'event') {
              setEventLabels(main.labels?.slice(0, 1) || []);
              if (main.labels?.[0]?.text && TAG_CONFIG[main.labels[0].text]) setSelectedColor(TAG_CONFIG[main.labels[0].text]);
              return { ...base, title: main.title || base.title, startTime: main.startTime || base.startTime || `${selectedDate}T12:00`, location: main.location || base.location, notes: main.notes || base.notes, attachments: updatedAttachments };
            } else if (modalMode === 'accommodation') {
              return { ...base, name: main.title || base.name, startDate: main.startTime?.split('T')[0] || base.startDate || selectedDate, endDate: main.endTime?.split('T')[0] || base.endDate || selectedDate, location: main.location || base.location, notes: main.notes || base.notes, attachments: updatedAttachments };
            } else if (modalMode === 'flight') {
              return { ...base, flightNo: main.flightNo || main.title || base.flightNo, departure: main.location || base.departure, arrival: main.locationEnd || base.arrival, departureTime: main.startTime || base.departureTime || `${selectedDate}T12:00`, arrivalTime: main.endTime || base.arrivalTime || `${selectedDate}T14:00`, attachments: updatedAttachments };
            } else if (modalMode === 'expense') {
              return { ...base, description: main.title || base.description, amount: main.amount || base.amount || 0, date: main.startTime?.split('T')[0] || base.date || selectedDate, attachments: updatedAttachments };
            }
            return base;
          });
        }
      } catch (err) {
        console.error("Scan failed", err);
        setErrorMsg("Smart scan failed. Please try again.");
      } finally { 
        setIsProcessingDoc(false); 
        if (docInputRef.current) docInputRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSync = async () => {
    if (!isOnline || !trip) return;
    setSyncing(true);
    setErrorMsg(null);
    try {
      if (trip.cloudId) {
        const cloudTrip = await pullFromCloud(trip.cloudId);
        if (cloudTrip.lastSynced && trip.lastSynced && cloudTrip.lastSynced > trip.lastSynced) {
          setTrip(cloudTrip);
          setSyncing(false);
          return;
        }
      }
      const newCloudId = await pushToCloud({ ...trip, lastSynced: new Date().toISOString() });
      setTrip(prev => prev ? { ...prev, cloudId: newCloudId, lastSynced: new Date().toISOString() } : null);
    } catch (err) {
      console.error(err);
      setErrorMsg("Cloud Sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const handleJoinCloud = async (id: string) => {
    if (!isOnline || !id) return;
    setSyncing(true);
    try {
      const cloudTrip = await pullFromCloud(id);
      setTrip(cloudTrip);
      setModalMode(null);
    } catch (err) {
      setErrorMsg("Invalid Cloud ID.");
    } finally {
      setSyncing(false);
    }
  };

  const saveItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip) return;
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const isExisting = !!editingItem?.id;
    const id = isExisting ? editingItem.id : 'item-' + Date.now();
    let updatedTrip = { ...trip };

    if (modalMode === 'trip') {
      updatedTrip = { ...trip, name: fd.get('name') as string, destination: fd.get('destination') as string, startDate: fd.get('startDate') as string, endDate: fd.get('endDate') as string, budget: parseFloat(fd.get('budget') as string) || trip.budget, cloudId: fd.get('cloudId') as string || trip.cloudId };
    } else if (modalMode === 'event') {
      const newEvent: ItineraryEvent = { 
        id, 
        title: fd.get('title') as string, 
        startTime: fd.get('startTime') as string, 
        location: fd.get('location') as string, 
        mapLink: fd.get('mapLink') as string, 
        notes: fd.get('notes') as string, 
        category: EventCategory.ACTIVITY, 
        isCompleted: editingItem?.isCompleted || false, 
        labels: eventLabels, 
        color: selectedColor,
        attachments: editingItem?.attachments || []
      };
      updatedTrip.events = isExisting ? trip.events.map(ev => ev.id === id ? newEvent : ev) : [...trip.events, newEvent];
    } else if (modalMode === 'accommodation') {
      const newAcc: Accommodation = { id, name: fd.get('name') as string, startDate: fd.get('startDate') as string, endDate: fd.get('endDate') as string, location: fd.get('location') as string, mapLink: fd.get('mapLink') as string, notes: fd.get('notes') as string, attachments: editingItem?.attachments || [] };
      updatedTrip.accommodations = isExisting ? trip.accommodations.map(a => a.id === id ? newAcc : a) : [...trip.accommodations, newAcc];
    } else if (modalMode === 'flight') {
      const newFlight: FlightInfo = { id, flightNo: fd.get('flightNo') as string, departure: fd.get('departure') as string, arrival: fd.get('arrival') as string, departureTime: fd.get('departureTime') as string, arrivalTime: fd.get('arrivalTime') as string, attachments: editingItem?.attachments || [] };
      updatedTrip.flights = isExisting ? trip.flights.map(f => f.id === id ? newFlight : f) : [...trip.flights, newFlight];
    } else if (modalMode === 'expense') {
      const newExpense: Expense = { id, description: fd.get('description') as string, amount: parseFloat(fd.get('amount') as string), category: fd.get('category') as string, date: fd.get('date') as string };
      updatedTrip.expenses = isExisting ? trip.expenses.map(ex => ex.id === id ? newExpense : ex) : [...trip.expenses, newExpense];
    }
    setTrip(updatedTrip); setModalMode(null);
  };

  const executeDelete = () => {
    if (!trip || !itemToDelete) return;
    const { mode, item } = itemToDelete;
    let updated = { ...trip };
    if (mode === 'event') updated.events = trip.events.filter(e => e.id !== item.id);
    else if (mode === 'accommodation') updated.accommodations = trip.accommodations.filter(a => a.id !== item.id);
    else if (mode === 'flight') updated.flights = trip.flights.filter(f => f.id !== item.id);
    else if (mode === 'expense') updated.expenses = trip.expenses.filter(ex => ex.id !== item.id);
    setTrip(updated); setItemToDelete(null);
  };

  const totalSpent = trip?.expenses.reduce((sum, e) => sum + e.amount, 0) || 0;

  return (
    <div className="max-w-md mx-auto h-screen flex flex-col bg-[#E6DDD3] text-[#121212] overflow-hidden">
      {!isOnline && <div className="bg-red-500 text-white text-[9px] font-black uppercase tracking-widest text-center py-1.5 z-[100] animate-pulse">Offline Mode • Changes Saved Locally</div>}
      <div ref={scrollContainerRef} className="flex-grow overflow-y-auto hide-scrollbar pb-40">
        <header className="relative pt-32 pb-10 px-8 text-center border-b border-black/5 overflow-hidden">
          {trip?.headerImage && <div className="absolute inset-0 z-0"><img src={trip.headerImage} alt="Trip Header" className="w-full h-full object-cover" /><div className="absolute inset-0 bg-gradient-to-b from-transparent to-[#E6DDD3]"></div></div>}
          <div className="absolute top-10 left-0 right-0 flex justify-between px-8 z-20 items-center">
            <div className="flex gap-2">
              <button onClick={handleSync} disabled={!isOnline} className={`p-2 rounded-full ios-blur border border-black/5 ${syncing ? 'animate-spin opacity-50' : ''} ${!isOnline ? 'opacity-20' : ''}`}><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg></button>
              {trip?.cloudId && <div className="flex flex-col justify-center"><span className="text-[6px] font-black uppercase opacity-30 tracking-tighter">Sync Active</span><span className="text-[5px] font-bold opacity-20">{trip.lastSynced?.split('T')[1].slice(0, 5)}</span></div>}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[7px] font-black uppercase opacity-20 tracking-widest">{APP_VERSION}</span>
              <button onClick={() => setModalMode('trip')} className="p-2 rounded-full ios-blur border border-black/5"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg></button>
            </div>
          </div>
          <div className="relative z-10" onClick={() => setModalMode('trip')}><h1 className="text-[26px] font-black tracking-tighter mb-1 leading-none uppercase">{trip?.name}</h1><p className="text-black/40 text-[9px] font-black tracking-[0.3em] uppercase">{trip?.destination}</p></div>
        </header>
        <nav className="flex px-4 border-b border-black/5 text-[8px] font-black sticky top-0 bg-[#E6DDD3]/95 backdrop-blur-3xl z-50 py-0.5">{['itinerary', 'stay', 'transport', 'budget', 'notes'].map((tab) => (<button key={tab} onClick={() => setActiveTab(tab as TabType)} className={`flex-1 py-3 transition-all uppercase ${activeTab === tab ? 'text-[#121212] border-b-[2px] border-[#C6934B]' : 'text-black/15'}`}>{tab}</button>))}</nav>
        {activeTab === 'itinerary' && trip && (
          <>
            <DayScroller startDate={trip.startDate} endDate={trip.endDate} selectedDate={selectedDate} onSelect={setSelectedDate} isMinimized={isScrolled} />
            {currentCityStatus && <div className="px-6 py-1.5 animate-in fade-in slide-in-from-top-2 duration-300"><div className="bg-white/60 border border-black/5 rounded-[16px] px-4 py-2 flex items-center justify-center shadow-sm"><span className="text-[10px] font-black uppercase tracking-widest text-black/60">{currentCityStatus}</span></div></div>}
            <div className="flex flex-col pt-4 relative">
              {/* Central Timeline Line */}
              <div className="absolute left-[3.35rem] top-0 bottom-0 w-[1px] bg-black/5 z-0"></div>
              
              {filteredEvents.length > 0 ? filteredEvents.map((e, idx) => {
                const nextItem = filteredEvents[idx + 1];
                const originLoc = e.isFlight ? e.flight.arrival : ((e as ItineraryEvent).location || (e as ItineraryEvent).title);
                const destLoc = nextItem ? (nextItem.isFlight ? nextItem.flight.departure : ((nextItem as ItineraryEvent).location || (nextItem as ItineraryEvent).title)) : null;
                const showDirections = !!(originLoc && destLoc);
                return (
                  <React.Fragment key={e.isFlight ? e.flight.id : (e as ItineraryEvent).id}>
                    <TimelineCard event={e} onEdit={(item) => {
                      if (item.isFlight) { setEditingItem(item.flight); setEventLabels([]); setSelectedColor(Palette.darkCard); setModalMode('flight'); }
                      else { const ev = item as ItineraryEvent; setEditingItem(ev); setEventLabels(ev.labels || []); setSelectedColor(ev.color || Palette.darkCard); setModalMode('event'); }
                    }} onLongPress={(item) => setItemToDelete({ mode: item.isFlight ? 'flight' : 'event', item: item.isFlight ? item.flight : item })} />
                    {showDirections && (
                      <div className="relative h-10 flex items-center">
                        <div className="ml-[4.2rem] flex-grow flex justify-center pr-4">
                          <a href={getMapsDirectionsUrl(originLoc!, destLoc!)} target="_blank" rel="noreferrer" className="z-10 bg-white px-3 py-1 rounded-full border border-black/10 shadow-sm active:scale-95 flex items-center gap-1.5 transition-all hover:bg-black/5">
                            <svg className="w-2.5 h-2.5 text-[#C6934B]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 20l-5.447-2.724A2 2 0 013 15.483V4a2 2 0 012.96-1.701L10 5l5-2.5a2 2 0 011.96.12L21 5.417V17a2 2 0 01-1.04 1.764L15 21l-6-1z" /></svg>
                            <span className="text-[7px] font-black uppercase tracking-widest text-black/40">Direction</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              }) : <div className="text-center py-10 opacity-20 uppercase font-black text-[9px] tracking-widest">No plans yet for today</div>}
            </div>
          </>
        )}
        {activeTab === 'stay' && trip && (
          <div className="p-8 space-y-4 animate-in fade-in">
             <div className="flex justify-between items-center"><h3 className="text-black/30 text-[10px] font-black uppercase tracking-widest">Accommodations</h3><button onClick={() => { setEditingItem(null); setModalMode('accommodation'); }} className="text-[#C6934B] text-[10px] font-black uppercase">+ ADD</button></div>
             {trip.accommodations.map((acc) => (
               <div key={acc.id} onClick={() => { setEditingItem(acc); setModalMode('accommodation'); }} className="bg-[#121212] p-6 rounded-[32px] shadow-xl text-white uppercase active:scale-[0.98] transition-all">
                 <div className="flex justify-between items-start"><div><p className="font-black text-lg">{acc.name}</p><p className="text-[9px] text-white/30 font-black">{acc.startDate} – {acc.endDate}</p></div>{acc.mapLink && (<button onClick={(e) => { e.stopPropagation(); window.open(acc.mapLink, '_blank'); }} className="p-2 rounded-full bg-white/10 border border-white/10 hover:bg-white/20 transition-all"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg></button>)}</div>
                 <div className="mt-2 text-[8px] opacity-40 font-bold truncate">{acc.location}</div>
               </div>
             ))}
          </div>
        )}
        {activeTab === 'transport' && trip && (
          <div className="p-8 space-y-4 animate-in fade-in">
             <div className="flex justify-between items-center"><h3 className="text-black/30 text-[10px] font-black uppercase tracking-widest">Flights & Transport</h3><button onClick={() => { setEditingItem(null); setModalMode('flight'); }} className="text-[#C6934B] text-[10px] font-black uppercase">+ ADD</button></div>
             {trip.flights.map((f) => (
               <div key={f.id} onClick={() => { setEditingItem(f); setModalMode('flight'); }} className="bg-[#121212] p-6 rounded-[32px] shadow-xl text-white uppercase active:scale-[0.98] transition-all"><p className="font-black text-lg">{f.flightNo}</p><p className="text-[10px] font-black">{f.departure} → {f.arrival}</p></div>
             ))}
          </div>
        )}
        {activeTab === 'budget' && trip && (
          <div className="p-8 space-y-6 animate-in fade-in">
             <div className="bg-[#121212] p-8 rounded-[40px] text-white uppercase shadow-2xl relative overflow-hidden"><div className="absolute top-0 right-0 w-32 h-32 bg-[#C6934B]/20 blur-[64px] rounded-full"></div><h3 className="text-[10px] font-black opacity-30 tracking-[0.2em] mb-4">Total Spending</h3><div className="flex items-baseline gap-2"><span className="text-4xl font-black">${totalSpent.toLocaleString()}</span><span className="text-xs opacity-30 font-bold">/ ${trip.budget.toLocaleString()}</span></div><div className="mt-6 h-1 w-full bg-white/5 rounded-full overflow-hidden"><div className="h-full bg-[#C6934B]" style={{ width: `${Math.min(100, (totalSpent / trip.budget) * 100)}%` }}></div></div></div>
             <div className="flex justify-between items-center"><h3 className="text-black/30 text-[10px] font-black uppercase tracking-widest">Expenses</h3><button onClick={() => { setEditingItem(null); setModalMode('expense'); }} className="text-[#C6934B] text-[10px] font-black uppercase">+ ADD</button></div>
             {trip.expenses.map(ex => (<div key={ex.id} onClick={() => { setEditingItem(ex); setModalMode('expense'); }} className="bg-white/40 border border-black/5 p-5 rounded-[24px] flex justify-between items-center active:scale-[0.98] transition-all"><div><p className="text-xs font-black uppercase">{ex.description}</p></div><p className="text-sm font-black">${ex.amount.toLocaleString()}</p></div>))}
          </div>
        )}
        {activeTab === 'notes' && trip && (<div className="p-8 animate-in fade-in"><h3 className="text-black/30 text-[10px] font-black uppercase tracking-widest mb-4">Global Scratchpad</h3><textarea className="w-full h-80 bg-white/40 border border-black/5 rounded-[32px] p-8 text-sm font-bold outline-none transition-all resize-none shadow-sm" placeholder="Tips, ideas..." value={trip.tripNotes} onChange={(e) => setTrip({ ...trip, tripNotes: e.target.value })} /></div>)}
      </div>
      <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-[60]"><button onClick={() => { setEditingItem(null); setEventLabels([]); setSelectedColor(Palette.darkCard); setModalMode('event'); }} className="w-16 h-16 bg-[#C6934B] text-[#121212] rounded-full flex items-center justify-center shadow-2xl active:scale-95 transition-all"><svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={6} d="M12 4v16m8-8H4" /></svg></button></div>
      {modalMode && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-xl" onClick={() => setModalMode(null)}></div>
          <div className="relative w-full max-w-md bg-[#E6DDD3] rounded-[40px] p-8 pb-12 shadow-4xl max-h-[85vh] overflow-y-auto animate-in slide-in-from-bottom duration-500">
            <div className="flex justify-between items-center mb-6"><h2 className="text-xl font-black uppercase">{editingItem?.id ? 'Edit' : 'Add'} {modalMode}</h2><button onClick={() => setModalMode(null)} className="text-black/30 font-black text-[9px] uppercase">Close</button></div>
            {errorMsg && <div className="mb-4 text-red-600 text-[10px] font-black uppercase tracking-wider bg-red-50 p-3 rounded-xl border border-red-100">{errorMsg}</div>}
            {modalMode === 'trip' && (
              <div className="space-y-4 mb-6">
                <button onClick={() => bannerInputRef.current?.click()} className="w-full py-4 border-2 border-dashed border-black/10 rounded-[24px] flex items-center justify-center gap-3"><span className="text-xl">🖼️</span><span className="text-[10px] font-black uppercase tracking-widest">Change Banner Photo</span><input type="file" ref={bannerInputRef} className="hidden" accept="image/*" onChange={handleBannerUpload} /></button>
                <div className="bg-black/5 p-4 rounded-[24px]"><label className="text-[8px] font-black uppercase opacity-30 mb-2 block">Cloud ID</label><div className="flex gap-2"><input id="cloudIdInput" placeholder="ID" className="flex-grow bg-white/50 rounded-xl px-4 py-2 text-[10px] font-bold outline-none" defaultValue={trip?.cloudId || ''} /><button type="button" onClick={() => handleJoinCloud((document.getElementById('cloudIdInput') as HTMLInputElement).value)} className="bg-[#121212] text-white px-4 py-2 rounded-xl text-[9px] font-black uppercase">Join</button></div></div>
              </div>
            )}
            {isOnline && (modalMode === 'event' || modalMode === 'accommodation' || modalMode === 'flight' || modalMode === 'expense') && (<button onClick={() => docInputRef.current?.click()} className="w-full mb-6 py-4 border-2 border-dashed border-black/10 rounded-[24px] flex items-center justify-center gap-3"><span className="text-xl">{isProcessingDoc ? '⚙️' : '📸'}</span><span className="text-[10px] font-black uppercase tracking-widest">{isProcessingDoc ? 'Scanning...' : 'Smart Scan Ticket'}</span><input type="file" ref={docInputRef} className="hidden" accept="image/*,application/pdf" onChange={handleDocScan} /></button>)}
            <form onSubmit={saveItem} className="space-y-4">
              {modalMode === 'trip' && (<><div><label className="text-[8px] font-black uppercase opacity-30">Name</label><input required name="name" defaultValue={trip?.name} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div><label className="text-[8px] font-black uppercase opacity-30">Destination</label><input name="destination" defaultValue={trip?.destination} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div className="flex gap-4"><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">Start</label><input type="date" name="startDate" defaultValue={trip?.startDate} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">End</label><input type="date" name="endDate" defaultValue={trip?.endDate} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div></div></>)}
              {modalMode === 'event' && (<><div><label className="text-[8px] font-black uppercase opacity-30">Title</label><input required name="title" value={editingItem?.title || ''} onChange={e => setEditingItem({...editingItem, title: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div><label className="text-[8px] font-black uppercase opacity-30">Time</label><input required type="datetime-local" name="startTime" value={editingItem?.startTime || `${selectedDate}T12:00`} onChange={e => setEditingItem({...editingItem, startTime: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div><label className="text-[8px] font-black uppercase opacity-30">Location</label><input name="location" value={editingItem?.location || ''} onChange={e => setEditingItem({...editingItem, location: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div><label className="text-[8px] font-black uppercase opacity-30">Maps Link</label><input name="mapLink" value={editingItem?.mapLink || ''} onChange={e => setEditingItem({...editingItem, mapLink: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div><label className="text-[8px] font-black uppercase opacity-30">Tags</label><div className="flex flex-wrap gap-2 mt-2">{DEFAULT_TAGS.map(t => (<button key={t} type="button" onClick={() => { setEventLabels([{ text: t, type: 'category' }]); setSelectedColor(TAG_CONFIG[t]); }} className={`px-3 py-2 rounded-full text-[9px] font-black uppercase border-2 ${eventLabels.some(l => l.text === t) ? 'shadow-lg border-black/20' : 'opacity-40 border-transparent bg-black/5'}`} style={{ color: TAG_CONFIG[t] }}>{t}</button>))}</div></div></>)}
              {modalMode === 'flight' && (<><div><label className="text-[8px] font-black uppercase opacity-30">Flight #</label><input required name="flightNo" value={editingItem?.flightNo || ''} onChange={e => setEditingItem({...editingItem, flightNo: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold uppercase" /></div><div className="flex gap-4"><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">From</label><input name="departure" value={editingItem?.departure || ''} onChange={e => setEditingItem({...editingItem, departure: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">To</label><input name="arrival" value={editingItem?.arrival || ''} onChange={e => setEditingItem({...editingItem, arrival: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div></div><div><label className="text-[8px] font-black uppercase opacity-30">Departure</label><input required type="datetime-local" name="departureTime" value={editingItem?.departureTime || `${selectedDate}T12:00`} onChange={e => setEditingItem({...editingItem, departureTime: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div></>)}
              {modalMode === 'accommodation' && (<><div><label className="text-[8px] font-black uppercase opacity-30">Stay</label><input required name="name" value={editingItem?.name || ''} onChange={e => setEditingItem({...editingItem, name: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div className="flex gap-4"><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">In</label><input type="date" name="startDate" value={editingItem?.startDate || selectedDate} onChange={e => setEditingItem({...editingItem, startDate: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div><div className="flex-1"><label className="text-[8px] font-black uppercase opacity-30">Out</label><input type="date" name="endDate" value={editingItem?.endDate || selectedDate} onChange={e => setEditingItem({...editingItem, endDate: e.target.value})} className="w-full bg-black/5 rounded-xl px-4 py-3 font-bold" /></div></div></>)}
              <div className="flex gap-3 pt-4">{editingItem?.id && (<button type="button" onClick={() => setItemToDelete({ mode: modalMode, item: editingItem })} className="w-16 h-16 bg-red-500/10 text-red-600 rounded-[20px] flex items-center justify-center"><svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>)}<button type="submit" className="flex-grow py-5 bg-[#121212] text-white rounded-[24px] font-black uppercase tracking-widest shadow-2xl">Save {modalMode}</button></div>
            </form>
          </div>
        </div>
      )}
      {itemToDelete && (<div className="fixed inset-0 z-[200] flex items-center justify-center p-8"><div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setItemToDelete(null)}></div><div className="relative bg-white rounded-[32px] p-8 text-center w-full max-w-sm"><h3 className="text-lg font-black uppercase mb-2">Remove?</h3><div className="flex flex-col gap-2 mt-8"><button onClick={executeDelete} className="w-full py-4 bg-red-600 text-white rounded-[18px] font-black uppercase">Delete</button><button onClick={() => setItemToDelete(null)} className="w-full py-4 text-black/30 font-black uppercase">Cancel</button></div></div></div>)}
    </div>
  );
};

export default App;
