import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const SITE_ORIGIN = 'https://next-nexto.vercel.app';

interface RouteSEO {
  title: string;
  description: string;
  canonicalPath: string;
}

const getRouteSEO = (pathname: string): RouteSEO => {
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  if (cleanPath === '/' || cleanPath.startsWith('/post/')) {
    return {
      title: 'Next (Next Nexto) – Free Social Media, Cinema & Meet',
      description:
        'Join Next (Next Nexto) for free: synchronized Cinema watch parties, encrypted P2P Meet, live typing Inbox, Nexto AI, Friends, and Next Lab.',
      canonicalPath: cleanPath === '/' ? '/' : cleanPath,
    };
  }
  if (cleanPath === '/lab') {
    return {
      title: 'Next Lab – Code Runner, E-Books, IELTS & Studio | Next',
      description:
        'Explore Next Lab: free Cambridge IELTS mock tests, offline HTML/CSS/JS code runner, e-books library, camera studio, and board results.',
      canonicalPath: '/lab',
    };
  }
  if (cleanPath === '/nexto') {
    return {
      title: 'Nexto AI – 3D Floating Robot & Sylheti AI | Next',
      description:
        'Meet Nexto AI on Next: interactive 3D floating assistant, creative AI chatbot, English voice tutor, and Sylheti AI dialect companion.',
      canonicalPath: '/nexto',
    };
  }
  if (cleanPath === '/friends') {
    return {
      title: 'Friends – Connect & Discover People | Next',
      description:
        'Find friends, manage friend requests, and connect with creators and communities across Next (Next Nexto).',
      canonicalPath: '/friends',
    };
  }
  if (cleanPath === '/messages' || cleanPath.startsWith('/messages/')) {
    return {
      title: 'Inbox – Real-Time Live Typing Messenger | Next',
      description:
        'Chat in real time on Next Inbox with character-by-character live typing, view-once confidential notes, voice messages, and group chats.',
      canonicalPath: '/messages',
    };
  }
  if (cleanPath === '/cinema' || cleanPath.startsWith('/cinema/')) {
    return {
      title: 'Next Cinema – Synchronized Watch Parties & Live Call',
      description:
        'Watch movies and YouTube videos in perfect sync with friends in Next Cinema featuring live audio/video calls and real-time chat.',
      canonicalPath: '/cinema',
    };
  }
  if (cleanPath === '/meet' || cleanPath.startsWith('/meet/')) {
    return {
      title: 'Next Meet – Private Encrypted P2P Video Meetings',
      description:
        'Host serverless peer-to-peer encrypted video meetings, audio calls, and private discussions with Next Meet.',
      canonicalPath: '/meet',
    };
  }
  if (cleanPath === '/reels' || cleanPath.startsWith('/reels/')) {
    return {
      title: 'Next Reels – Short Videos & Creators | Next',
      description:
        'Watch and share trending short videos and creator clips on Next Reels.',
      canonicalPath: '/reels',
    };
  }
  if (cleanPath === '/features' || cleanPath === '/about') {
    return {
      title:
        cleanPath === '/about'
          ? 'About Next & Abdullah Al Mamun (ceoofnext) | Next'
          : '12 Core Features of Next (Next Nexto) | Next',
      description:
        'Discover all 12 innovations of Next (Next Nexto) built by Abdullah Al Mamun: Cinema, Meet, Inbox, Nexto AI, Lab, IELTS, and Safe Guardian.',
      canonicalPath: cleanPath,
    };
  }
  if (cleanPath === '/child-safety') {
    return {
      title: 'Child Safety & Anti-CSAE Policy | Next',
      description:
        'Read Next (Next Nexto) child safety standards, proactive anti-NSFW moderation, and zero-tolerance policy.',
      canonicalPath: '/child-safety',
    };
  }
  if (cleanPath === '/login') {
    return {
      title: 'Log In | Next (Next Nexto)',
      description:
        'Sign in to your Next account to access your feed, Inbox, Friends, Cinema watch parties, and Meet rooms.',
      canonicalPath: '/login',
    };
  }
  if (cleanPath === '/register') {
    return {
      title: 'Create Account | Next (Next Nexto)',
      description:
        'Create a free Next account in seconds and connect with friends, Cinema, Meet, Nexto AI, and Next Lab.',
      canonicalPath: '/register',
    };
  }
  if (cleanPath.startsWith('/profile/')) {
    const handle = cleanPath.replace('/profile/', '');
    return {
      title: `${handle} – Profile | Next`,
      description: `View ${handle}'s posts, reels, and profile on Next (Next Nexto).`,
      canonicalPath: cleanPath,
    };
  }

  return {
    title: 'Next (Next Nexto) – Free Social Media, Cinema & Meet',
    description:
      'Join Next (Next Nexto) for free: synchronized Cinema watch parties, encrypted P2P Meet, live typing Inbox, Nexto AI, Friends, and Next Lab.',
    canonicalPath: '/',
  };
};

const upsertMeta = (attr: 'name' | 'property', key: string, value: string) => {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
};

export const SEOHead: React.FC = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    const seo = getRouteSEO(pathname);
    const canonicalUrl = `${SITE_ORIGIN}${seo.canonicalPath}`;

    document.title = seo.title;
    upsertMeta('name', 'title', seo.title);
    upsertMeta('name', 'description', seo.description);
    upsertMeta('property', 'og:title', seo.title);
    upsertMeta('property', 'og:description', seo.description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('name', 'twitter:title', seo.title);
    upsertMeta('name', 'twitter:description', seo.description);

    let canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);
  }, [pathname]);

  return null;
};

export default SEOHead;
