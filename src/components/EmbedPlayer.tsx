import React, { useState, useRef, useEffect } from 'react';
import { Play } from 'lucide-react';
import { useTheme } from '@/contexts/AuthContext';

interface EmbedPlayerProps {
  src: string;
}

const getYoutubeIdFromSrc = (url: string): string | null => {
  if (!url) return null;
  const match = url.match(/(?:embed\/|v\/|watch\?v=|youtu\.be\/|shorts\/)([\w-]{11})/i);
  return match ? match[1] : null;
};

const EmbedPlayer: React.FC<EmbedPlayerProps> = ({ src }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { autoplayVideos } = useTheme();

  const ytId = getYoutubeIdFromSrc(src);
  const isYoutube = !!ytId;

  useEffect(() => {
    // Reset play state if src changes
    setIsPlaying(false);
  }, [src]);

  useEffect(() => {
    const handleOtherVideoPlaying = (e: CustomEvent) => {
      if (e.detail?.src !== src) {
        // Send pause command to YouTube iframes
        if (iframeRef.current?.contentWindow) {
          iframeRef.current.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
            '*'
          );
        }
      }
    };
    window.addEventListener('single-video-play' as any, handleOtherVideoPlaying);
    return () => window.removeEventListener('single-video-play' as any, handleOtherVideoPlaying);
  }, [src]);

  useEffect(() => {
    if (!isPlaying) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.3) {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
            '*'
          );
        } else if (entry.intersectionRatio >= 0.5 && autoplayVideos) {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
            '*'
          );
          window.dispatchEvent(new CustomEvent('single-video-play', { detail: { src } }));
        }
      },
      { threshold: [0.3, 0.5, 0.8], rootMargin: "-10% 0px -10% 0px" }
    );

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => observer.disconnect();
  }, [autoplayVideos, src, isPlaying]);

  const handleStartPlay = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setIsPlaying(true);
    window.dispatchEvent(new CustomEvent('single-video-play', { detail: { src } }));
  };

  const getEmbedUrl = () => {
    if (isYoutube) {
      return `https://www.youtube.com/embed/${ytId}?autoplay=1&enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1`;
    }
    let enhancedUrl = src;
    if (enhancedUrl.includes('?') && !enhancedUrl.includes('autoplay=1')) {
      enhancedUrl += '&autoplay=1';
    } else if (!enhancedUrl.includes('?')) {
      enhancedUrl += '?autoplay=1';
    }
    return enhancedUrl;
  };

  return (
    <div ref={containerRef} className="w-full aspect-video relative bg-black rounded-lg overflow-hidden group select-none">
      {!isPlaying && isYoutube ? (
        <div 
          onClick={handleStartPlay}
          className="w-full h-full relative cursor-pointer flex items-center justify-center bg-gray-950"
        >
          <img
            src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
            alt="YouTube Video Thumbnail"
            loading="lazy"
            className="w-full h-full object-cover brightness-90 group-hover:brightness-100 group-hover:scale-105 transition-all duration-300"
            onError={(e) => {
              // Fallback to standard definition or mqdefault if hqdefault fails
              const target = e.currentTarget;
              if (!target.src.includes('mqdefault')) {
                target.src = `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`;
              }
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
          
          {/* YouTube Brand Aesthetic Play Button */}
          <div className="absolute z-10 w-16 h-12 bg-[#FF0000] group-hover:bg-[#CC0000] transition-colors rounded-2xl flex items-center justify-center shadow-2xl group-hover:scale-110 duration-200">
            <Play className="w-6 h-6 text-white fill-white ml-0.5" />
          </div>

          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none text-white text-xs font-semibold drop-shadow-md">
            <span className="bg-black/70 px-2 py-0.5 rounded backdrop-blur-sm">YouTube</span>
            <span className="bg-black/70 px-2 py-0.5 rounded backdrop-blur-sm">Tap to Play</span>
          </div>
        </div>
      ) : isPlaying || !isYoutube ? (
        <iframe
          ref={iframeRef}
          src={getEmbedUrl()}
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          loading="lazy"
          title="video-embed"
        />
      ) : null}
    </div>
  );
};

export default EmbedPlayer;
