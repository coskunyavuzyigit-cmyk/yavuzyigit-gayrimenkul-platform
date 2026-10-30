import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND_NAME } from '@/lib/brand';

// Audio tour state surfaced to the UI.
export type AudioTourState = 'idle' | 'playing' | 'paused' | 'speaking' | 'ended' | 'error';

export interface AudioTourConfig {
  // Pre-recorded narration audio URL (MP3/OGG). Takes priority over TTS.
  narrationUrl?: string | null;
  // TTS text spoken via Web Speech API when no narration URL is provided.
  ttsText?: string | null;
  // Whether the device is mobile (controls autoplay policy behavior).
  isMobile?: boolean;
}

// Manages the full audio tour lifecycle:
// 1. A low-volume ambient drone synthesized via the Web Audio API (oscillators).
// 2. Voice narration — either a pre-recorded <audio> element or Web Speech TTS.
// 3. Ducking: when voice narration starts, the ambient track volume drops;
//    when narration ends, ambient volume smoothly returns.
//
// Audio is NOT started automatically. The user must call start() (e.g. by
// tapping the "Sesli Rehber" button), satisfying browser autoplay policies.
export function useAudioTour(config: AudioTourConfig) {
  const [state, setState] = useState<AudioTourState>('idle');
  const [enabled, setEnabled] = useState(false);

  // Web Audio ambient
  const ctxRef = useRef<AudioContext | null>(null);
  const ambientGainRef = useRef<GainNode | null>(null);
  const ambientNodesRef = useRef<OscillatorNode[]>([]);

  // Pre-recorded narration <audio> element
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Ducking ramp timer
  const duckTimerRef = useRef<number | null>(null);

  const AMBIENT_VOLUME = 0.06;
  const DUCKED_VOLUME = 0.015;
  const RAMP_MS = 800;

  // ---- Ambient drone (Web Audio API) ----
  const startAmbient = useCallback(() => {
    if (ctxRef.current) return; // already running
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);

      // Two detuned oscillators for a warm, low drone.
      const freqs = [110, 110.5, 165];
      const oscs: OscillatorNode[] = [];
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        // gentle low-pass for warmth
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 500;
        osc.connect(lp);
        lp.connect(gain);
        osc.start();
        oscs.push(osc);
      }
      ctxRef.current = ctx;
      ambientGainRef.current = gain;
      ambientNodesRef.current = oscs;

      // Fade in ambient
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(AMBIENT_VOLUME, now + RAMP_MS / 1000);
    } catch {
      /* Web Audio unavailable — narration still works via TTS */
    }
  }, []);

  const stopAmbient = useCallback(() => {
    const ctx = ctxRef.current;
    const gain = ambientGainRef.current;
    if (!ctx || !gain) return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + RAMP_MS / 1000);
    window.setTimeout(() => {
      for (const osc of ambientNodesRef.current) {
        try { osc.stop(); } catch { /* noop */ }
      }
      ambientNodesRef.current = [];
      try { ctx.close(); } catch { /* noop */ }
      ctxRef.current = null;
      ambientGainRef.current = null;
    }, RAMP_MS + 50);
  }, []);

  // ---- Ducking ----
  const duck = useCallback((ducked: boolean) => {
    const gain = ambientGainRef.current;
    const ctx = ctxRef.current;
    if (!gain || !ctx) return;
    const now = ctx.currentTime;
    const target = ducked ? DUCKED_VOLUME : AMBIENT_VOLUME;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(target, now + RAMP_MS / 1000);
  }, []);

  // ---- Narration playback ----
  const startNarration = useCallback(() => {
    const url = (config.narrationUrl ?? '').trim();
    const ttsText = (config.ttsText ?? '').trim();

    if (url) {
      // Pre-recorded audio track
      let el = audioElRef.current;
      if (!el || el.src !== url) {
        if (el) { el.pause(); el.src = ''; }
        el = new Audio(url);
        el.crossOrigin = 'anonymous';
        el.preload = 'auto';
        audioElRef.current = el;
      }
      el.onplay = () => { setState('speaking'); duck(true); };
      el.onpause = () => { duck(false); };
      el.onended = () => { setState('ended'); duck(false); };
      el.onerror = () => { setState('error'); duck(false); };
      el.currentTime = 0;
      el.play().then(() => { setState('speaking'); duck(true); }).catch(() => {
        // If the pre-recorded track fails, try TTS fallback.
        if (ttsText) speakTTS(ttsText);
        else setState('error');
      });
    } else if (ttsText) {
      speakTTS(ttsText);
    } else {
      // No narration content — just ambient.
      setState('playing');
    }
  }, [config.narrationUrl, config.ttsText, duck]);

  const speakTTS = (text: string) => {
    if (!('speechSynthesis' in window)) {
      setState('error');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'tr-TR';
      utter.rate = 0.92;
      utter.pitch = 1.0;
      utter.volume = 1.0;

      // Pick a Turkish voice if available.
      const voices = window.speechSynthesis.getVoices();
      const trVoice = voices.find((v) => v.lang === 'tr-TR' || v.lang.startsWith('tr'));
      if (trVoice) utter.voice = trVoice;

      utter.onstart = () => { setState('speaking'); duck(true); };
      utter.onend = () => { setState('ended'); duck(false); };
      utter.onerror = () => { setState('error'); duck(false); };
      window.speechSynthesis.speak(utter);
    } catch {
      setState('error');
    }
  };

  const stopNarration = useCallback(() => {
    const el = audioElRef.current;
    if (el) { el.pause(); el.currentTime = 0; }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    }
    duck(false);
  }, [duck]);

  // ---- Public controls ----
  const start = useCallback(() => {
    setEnabled(true);
    startAmbient();
    // Slight delay so ambient fades in first.
    window.setTimeout(() => startNarration(), 300);
    setState('playing');
  }, [startAmbient, startNarration]);

  const pause = useCallback(() => {
    const el = audioElRef.current;
    if (el) el.pause();
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.pause(); } catch { /* noop */ }
    }
    duck(false);
    setState('paused');
  }, [duck]);

  const resume = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.play().catch(() => { /* noop */ });
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.resume(); } catch { /* noop */ }
    }
    duck(true);
    setState('playing');
  }, [duck]);

  const stop = useCallback(() => {
    stopNarration();
    stopAmbient();
    setEnabled(false);
    setState('idle');
  }, [stopNarration, stopAmbient]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const el = audioElRef.current;
      if (el) { el.pause(); el.src = ''; }
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch { /* noop */ }
      }
      stopAmbient();
      if (duckTimerRef.current) window.clearTimeout(duckTimerRef.current);
    };
  }, [stopAmbient]);

  // Some browsers load voices asynchronously.
  useEffect(() => {
    if ('speechSynthesis' in window) {
      // Trigger voice loading
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
    }
  }, []);

  return { state, enabled, start, pause, resume, stop };
}

// Generates a TTS narration script from listing highlights.
// Used in the admin dashboard as an auto-fill preview.
export function generateTtsNarration(l: {
  title: string;
  district: string;
  neighborhood: string;
  area_m2: number;
  price: number;
  zoning_status: string | null;
  taks: number | null;
  gabari: string | null;
  estimated_roi_percentage: number | null;
  description: string | null;
}): string {
  const parts: string[] = [];

  // Opening — location approach
  parts.push(
    `${l.district} ${l.neighborhood}'nde, ${l.title.toLowerCase()} arsamıza yaklaşıyoruz.`,
  );

  // Area + zoning
  if (l.area_m2 > 0) {
    const areaStr = new Intl.NumberFormat('tr-TR').format(l.area_m2);
    parts.push(`${areaStr} metrekarelik müstakil parselimiz`);
  }
  if (l.zoning_status) {
    const z = l.zoning_status;
    let zoningDesc = z;
    if (l.taks != null && l.taks > 0) {
      zoningDesc = `%${Math.round(l.taks * 100)} imarlı, ${z}`;
    }
    parts.push(zoningDesc);
  }
  if (l.gabari) {
    parts.push(`gabari ${l.gabari}`);
  }

  // Investment angle
  if (l.estimated_roi_percentage && l.estimated_roi_percentage > 0) {
    parts.push(`Tahmini yıllık yatırım getirisi %${l.estimated_roi_percentage} seviyesindedir.`);
  }

  // Price
  if (l.price > 0) {
    const priceStr = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(l.price);
    parts.push(`Liste fiyatı ${priceStr}.`);
  }

  // Closing
  parts.push(`${BRAND_NAME} güvencesiyle, Coşkun Yavuzyiğit ile detaylı bilgi ve randevu için iletişime geçebilirsiniz.`);

  return parts.join(' ');
}
