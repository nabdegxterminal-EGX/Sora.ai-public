import React, { useState, useEffect } from 'react';
import { Mic, MicOff, X, Volume2, Sparkles, Radio } from 'lucide-react';
import { NovaAsterisk } from './NovaAsterisk';
import { VOICE_BRAND } from '../lib/agentBrand';

interface AudioVoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendTranscript: (text: string) => void;
  isDark: boolean;
}

export const AudioVoiceModal: React.FC<AudioVoiceModalProps> = ({
  isOpen,
  onClose,
  onSendTranscript,
  isDark
}) => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [waveAnimation, setWaveAnimation] = useState([12, 28, 44, 20, 36, 18, 48, 24]);

  useEffect(() => {
    let interval: any;
    if (isListening) {
      interval = setInterval(() => {
        setWaveAnimation([
          Math.floor(Math.random() * 40) + 10,
          Math.floor(Math.random() * 50) + 15,
          Math.floor(Math.random() * 60) + 20,
          Math.floor(Math.random() * 50) + 15,
          Math.floor(Math.random() * 45) + 10,
          Math.floor(Math.random() * 55) + 20,
          Math.floor(Math.random() * 40) + 10,
          Math.floor(Math.random() * 30) + 10,
        ]);
      }, 120);
    } else {
      setWaveAnimation([12, 16, 20, 16, 14, 18, 12, 10]);
    }
    return () => clearInterval(interval);
  }, [isListening]);

  if (!isOpen) return null;

  const toggleMic = () => {
    if (!isListening) {
      // Check speech recognition
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        try {
          const rec = new SpeechRecognition();
          rec.continuous = false;
          rec.interimResults = true;
          rec.lang = 'en-US';

          rec.onstart = () => setIsListening(true);
          rec.onresult = (e: any) => {
            const current = e.results[0][0].transcript;
            setTranscript(current);
          };
          rec.onend = () => {
            setIsListening(false);
          };
          rec.onerror = () => setIsListening(false);
          rec.start();
        } catch {
          setIsListening(true);
        }
      } else {
        // Fallback simulation
        setIsListening(true);
        setTimeout(() => {
          setTranscript('Build a modern REST API with rate limiting and JWT auth');
          setIsListening(false);
        }, 2500);
      }
    } else {
      setIsListening(false);
    }
  };

  const handleSend = () => {
    if (transcript.trim()) {
      onSendTranscript(transcript);
      setTranscript('');
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <div className={`relative w-full max-w-md rounded-3xl p-8 shadow-2xl z-10 flex flex-col items-center text-center space-y-6 ${
        isDark ? 'bg-[#131313] text-white border border-neutral-800' : 'bg-white text-neutral-900 border border-neutral-200'
      }`}>
        <button 
          onClick={onClose}
          className="absolute top-4 end-4 p-2 rounded-full hover:bg-neutral-500/10 transition-colors"
        >
          <X className="w-5 h-5 text-neutral-400" />
        </button>

        {/* Pulsing Asterisk */}
        <div className="relative mt-2">
          <NovaAsterisk size={72} />
          {isListening && (
            <span className="absolute -inset-2 rounded-full border-2 border-red-500/40 animate-ping" />
          )}
        </div>

        <div>
          <h3 className="font-serif text-2xl font-normal tracking-tight">Sora Voice</h3>
          <p className="text-xs text-neutral-400 mt-1 flex items-center justify-center gap-1.5 font-sans">
            <Radio className="w-3.5 h-3.5 text-red-500 animate-pulse" />
            {VOICE_BRAND.name} · {VOICE_BRAND.role}
          </p>
        </div>

        {/* Live Audio Waves */}
        <div className="flex items-center justify-center gap-1.5 h-16 w-full">
          {waveAnimation.map((h, i) => (
            <div
              key={i}
              className="w-1.5 bg-accent rounded-full transition-all duration-100"
              style={{ height: `${h}px` }}
            />
          ))}
        </div>

        {/* Transcript Box */}
        <div className={`w-full p-4 rounded-2xl min-h-[70px] text-sm text-start flex items-center justify-center font-sans ${
          isDark ? 'bg-neutral-900/80 text-neutral-200' : 'bg-neutral-100 text-neutral-800'
        }`}>
          {transcript ? (
            <p className="italic">"{transcript}"</p>
          ) : (
            <p className="text-neutral-400 text-xs text-center">
              {isListening ? 'Listening to your voice...' : 'Tap the microphone below and speak your prompt.'}
            </p>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-4">
          <button
            onClick={toggleMic}
            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shadow-lg active:scale-95 ${
              isListening
                ? 'bg-accent text-on-accent animate-pulse shadow-red-600/30'
                : isDark ? 'bg-neutral-800 hover:bg-neutral-700 text-on-accent' : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
            }`}
          >
            {isListening ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6 text-neutral-400" />}
          </button>

          {transcript && (
            <button
              onClick={handleSend}
              className="px-6 py-3.5 rounded-full bg-accent hover:bg-accent-hover text-on-accent font-medium text-sm shadow-md transition-all active:scale-95"
            >
              Send to Nova
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
